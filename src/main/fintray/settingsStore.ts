// Phase 320 (M27-4): FinTray settings on disk (`fintray-config.json` in the Quot3 data folder). Nothing secret is ever written here.
// Missing file = defaults. A corrupt file is moved aside (never read as truth, never lost) and defaults are used with an error shown.
// Unknown top-level keys are kept on disk (FinTray's `merge`). Writes are atomic (tmp + rename).
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { applyFintrayPatch, dropSecretKeys, fintrayDefaults, readFintraySettings, type FintraySettings } from '../../shared/fintray/settings'
import type { FintrayImportedSettings } from './import'

export interface FintrayConfigStore {
  /** Current settings (cached; re-read after `reload`). */
  get(): FintraySettings
  /** Errors found while reading the file (shown once in the pages). */
  loadErrors(): string[]
  /** Apply a patch; bad sections are reported and not saved. */
  set(patch: unknown): { settings: FintraySettings; errors: string[] }
  /** True when a config file already exists (the importer then keeps it: M27-4b). */
  exists(): boolean
  /** Importer port: replace the settings with the imported ones (only called when none exist). */
  save(s: FintrayImportedSettings): void
  reload(): void
}

export function createFintrayConfigStore(opts: { file: string; now?: () => number }): FintrayConfigStore {
  const now = opts.now ?? Date.now
  let cur: FintraySettings = fintrayDefaults()
  let extra: Record<string, unknown> = {}
  let errors: string[] = []

  function write(): void {
    mkdirSync(dirname(opts.file), { recursive: true })
    const tmp = `${opts.file}.tmp`
    writeFileSync(tmp, JSON.stringify({ ...extra, ...cur }, null, 2), 'utf8')
    renameSync(tmp, opts.file)
  }

  function reload(): void {
    errors = []
    extra = {}
    cur = fintrayDefaults()
    if (!existsSync(opts.file)) return
    let raw: unknown
    try {
      raw = JSON.parse(readFileSync(opts.file, 'utf8'))
    } catch {
      try { renameSync(opts.file, `${opts.file}.corrupt-${now()}`) } catch { /* leave it */ }
      errors = ['The FinTray settings file could not be read. It was kept aside and the defaults are in use.']
      return
    }
    const r = readFintraySettings(raw)
    cur = r.settings
    extra = dropSecretKeys(r.extra) as Record<string, unknown>
    errors = r.errors
  }
  reload()

  return {
    get: () => structuredClone(cur),
    loadErrors: () => [...errors],
    set(patch) {
      const r = applyFintrayPatch(cur, patch)
      if (JSON.stringify(r.settings) !== JSON.stringify(cur)) { cur = r.settings; write() }
      return { settings: structuredClone(cur), errors: r.errors }
    },
    exists: () => existsSync(opts.file),
    save(s) {
      const { version: _v, ...sections } = s // eslint-disable-line @typescript-eslint/no-unused-vars
      const r = applyFintrayPatch(fintrayDefaults(), sections)
      cur = r.settings
      write()
    },
    reload
  }
}

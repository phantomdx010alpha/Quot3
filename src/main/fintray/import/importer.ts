// Phase 318 (M27-4b, D15): "Import my FinTray data". Main process only, no IPC and no UI yet (Phase 320 wires, 322 shows).
// Reads the OLD FinTray folder (fintray.db + config.json + rules.json) through a COPY, never opens or changes the source,
// copies in batches of 500 (one transaction per batch), is idempotent on sha256, and returns counts before / after.
// The App Password is NOT importable (Windows protects it per user); the first-run wizard asks for it once.
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { validateRules } from '../../../shared/fintray/rules'
import type { FintrayRules } from '../../../shared/fintray/types'
import type { FintrayDb } from '../db/open'
import { openFintrayDb } from '../db/open'
import { copyAll, countTables, REQUIRED_TABLES, TABLES, type TableName } from './copyTables'
import { mapOldConfig, type FintrayImportedSettings } from './settingsMap'

export const APP_PASSWORD_NOTE = 'The App Password could not be copied; enter it once.'
export const BATCH_SIZE = 500

export interface TableCount { table: TableName; found: number; added: number; skipped: number }
/** unconfirmed = the old Gmail address could not be read (no usable config.json), so the cursor was not continued. */
export type CursorResult = 'copied' | 'kept' | 'different-mailbox' | 'unconfirmed' | 'none'

export interface FintrayImportReport {
  /** Folder NAME only (never the full path). */
  sourceLabel: string
  tables: TableCount[]
  before: Record<TableName, number>
  after: Record<TableName, number>
  settings: { found: boolean; applied: boolean; errors: string[] }
  rules: { found: boolean; applied: boolean; errors: string[] }
  cursor: CursorResult
  appPasswordNote: string
  /** Nothing to add anywhere (and no settings / rules to apply). */
  nothingToImport: boolean
}
export interface FintrayImportResult extends FintrayImportReport {
  /** Path of the pre-import copy of fintray.db, or null when nothing was written (then no backup is made). */
  backupFile: string | null
}

export class FintrayImportError extends Error {
  constructor(public readonly code: 'NO_SOURCE' | 'NOT_FINTRAY' | 'TOO_NEW' | 'COPY_FAILED' | 'ROLLED_BACK', message: string) {
    super(message)
    this.name = 'FintrayImportError'
  }
}

export interface FintrayImporterDeps {
  /** The live Quot3 `fintray.db` (already open, migrated). */
  db: FintrayDb
  /** Folder for the `pre-import` copy of fintray.db (used when `backup` is not given). */
  backupDir: string
  /** Optional override for the backup step (Phase 320 may route it through its own scheduler). Returns the file path. */
  backup?: () => Promise<string | null>
  /** Where the imported rules go (`fintray\\rules.json`). Written only when the file does not exist yet. */
  rulesFile?: string
  /** Settings port (`fintray\\config.json`, D20). `exists()` true = Quot3 already has settings: they are kept, never overwritten. */
  settings?: { exists(): boolean; save(s: FintrayImportedSettings): void }
  /** The Gmail address Quot3 is already set up with, if any (lower case). Empty = fresh install: the imported address wins. */
  currentMailUser?: () => string
  tmpRoot?: string
  now?: () => number
  onProgress?: (p: { table: TableName; done: number; total: number }) => void
  log?: { info(m: string): void; warn(m: string): void }
}

export interface FintrayImporter {
  /** Counts only; writes nothing to the live database, makes no backup. */
  preview(sourceDir: string): Promise<FintrayImportReport>
  run(sourceDir: string): Promise<FintrayImportResult>
}

type RawDb = FintrayDb

function readJson(file: string): { found: boolean; value: unknown; bad: boolean } {
  if (!existsSync(file)) return { found: false, value: null, bad: false }
  try { return { found: true, value: JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, '')), bad: false } } catch { return { found: true, value: null, bad: true } }
}

/** Copies fintray.db (+ -wal / -shm if present) into a private temp folder; the source is only READ. */
function copySource(srcDir: string, tmpRoot: string): { dir: string; file: string } {
  const src = join(srcDir, 'fintray.db')
  if (!existsSync(src)) throw new FintrayImportError('NO_SOURCE', 'There is no fintray.db in that folder.')
  const dir = mkdtempSync(join(tmpRoot, 'ft318-'))
  try {
    const file = join(dir, 'fintray.db')
    copyFileSync(src, file)
    for (const ext of ['-wal', '-shm']) if (existsSync(src + ext)) copyFileSync(src + ext, file + ext)
    return { dir, file }
  } catch (e) {
    rmSync(dir, { recursive: true, force: true })
    if (e instanceof FintrayImportError) throw e
    throw new FintrayImportError('COPY_FAILED', 'Could not read the old FinTray data (is it locked?).')
  }
}

function openSource(file: string): RawDb {
  const notFintray = new FintrayImportError('NOT_FINTRAY', 'That file is not a FinTray database.')
  let src: RawDb | null = null
  try {
    src = openFintrayDb(file, { readOnly: true })
    const have = new Set((src.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as Array<{ name: string }>).map((r) => r.name))
    if (!REQUIRED_TABLES.every((t) => have.has(t))) throw notFintray
    return src
  } catch {
    try { src?.close() } catch { /* ignore */ }
    throw notFintray
  }
}

function atomicWrite(file: string, text: string): void {
  mkdirSync(dirname(file), { recursive: true })
  const tmp = file + '.tmp'
  writeFileSync(tmp, text)
  renameSync(tmp, file)
}

export function createFintrayImporter(deps: FintrayImporterDeps): FintrayImporter {
  const now = deps.now ?? Date.now
  const tmpRoot = deps.tmpRoot ?? tmpdir()

  async function pass(sourceDir: string, dryRun: boolean): Promise<{ report: FintrayImportReport; rules: FintrayRules | null; settings: FintrayImportedSettings | null }> {
    const copy = copySource(sourceDir, tmpRoot)
    let src: RawDb | null = null
    try {
      src = openSource(copy.file)
      const cfg = readJson(join(sourceDir, 'config.json'))
      const rl = readJson(join(sourceDir, 'rules.json'))
      const mapped = cfg.found && !cfg.bad ? mapOldConfig(cfg.value) : null
      const sourceUser = mapped ? mapped.settings.mail.user.toLowerCase() : ''
      const destUser = (deps.currentMailUser?.() ?? '').trim().toLowerCase()
      const before = countTables(deps.db)
      const res = copyAll(src, deps.db, { dryRun, batch: BATCH_SIZE, now, cursorOk: !!sourceUser && (!destUser || destUser === sourceUser), onProgress: deps.onProgress })
      const after = dryRun ? { ...before } : countTables(deps.db)
      if (dryRun) for (const t of res.tables) after[t.table] = before[t.table] + t.added

      let rules: FintrayRules | null = null
      const rulesErrors: string[] = rl.bad ? ['rules.json is not valid JSON; it was not imported'] : []
      let rulesApplied = false
      if (rl.found && !rl.bad) {
        const v = validateRules(rl.value)
        rules = v.rules
        rulesErrors.push(...v.errors)
        rulesApplied = !!deps.rulesFile && !existsSync(deps.rulesFile)
      }
      const settingsErrors: string[] = cfg.bad ? ['config.json is not valid JSON; it was not imported'] : [...(mapped?.errors ?? [])]
      const settingsApplied = !!mapped && !!deps.settings && !deps.settings.exists()
      const nothing = res.tables.every((t) => t.added === 0) && res.cursor !== 'copied' && !rulesApplied && !settingsApplied
      const report: FintrayImportReport = {
        sourceLabel: basename(sourceDir), tables: res.tables, before, after,
        settings: { found: cfg.found, applied: settingsApplied, errors: settingsErrors },
        rules: { found: rl.found, applied: rulesApplied, errors: rulesErrors },
        cursor: res.cursor === 'different-mailbox' && !sourceUser ? 'unconfirmed' : res.cursor, appPasswordNote: APP_PASSWORD_NOTE, nothingToImport: nothing
      }
      return { report, rules: rulesApplied ? rules : null, settings: settingsApplied ? mapped!.settings : null }
    } catch (e) {
      if (e instanceof FintrayImportError) throw e
      throw new FintrayImportError('ROLLED_BACK', 'The import stopped and the last step was rolled back. Nothing already imported is lost; run it again to continue.')
    } finally {
      try { src?.close() } catch { /* ignore */ }
      rmSync(copy.dir, { recursive: true, force: true })
    }
  }

  async function defaultBackup(): Promise<string> {
    mkdirSync(deps.backupDir, { recursive: true })
    const stamp = new Date(now()).toISOString().replace(/[:.]/g, '-')
    const file = join(deps.backupDir, `fintray-pre-import-${stamp}.db`)
    await deps.db.backup(file)
    return file
  }

  return {
    preview: async (sourceDir) => (await pass(sourceDir, true)).report,
    async run(sourceDir) {
      // 1. dry pass (rolled back): decides whether anything is to be written, so an empty import makes no backup.
      const plan = await pass(sourceDir, true)
      if (plan.report.nothingToImport) return { ...plan.report, backupFile: null }
      // 2. ONE pre-import backup of the live fintray.db.
      const backupFile = await (deps.backup ?? defaultBackup)()
      // 3. the real pass: one transaction per batch of 500 (idempotent: a failed run is finished by running it again).
      const done = await pass(sourceDir, false)
      if (done.rules && deps.rulesFile) atomicWrite(deps.rulesFile, JSON.stringify(done.rules, null, 2))
      if (done.settings && deps.settings) deps.settings.save(done.settings)
      deps.log?.info(`FinTray import done (${done.report.tables.reduce((n, t) => n + t.added, 0)} rows added)`)
      return { ...done.report, backupFile }
    }
  }
}

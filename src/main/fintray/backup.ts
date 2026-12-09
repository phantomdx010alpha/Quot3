// Phase 320: a backup of `fintray.db` (consistent snapshot through better-sqlite3's online backup), rotated by `backup.keep`.
// Only files this module made (`fintray-backup-*.db`) are ever rotated. Also used as the importer's `pre-import` backup.
import { mkdirSync, readdirSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { FintrayDb } from './db/open'

export interface FintrayBackup {
  run(tag?: string): Promise<string>
  info(): { dir: string; count: number; lastFile: string | null }
}

const stamp = (ms: number): string => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\..*$/, '').replace('T', '-')

export function createFintrayBackup(deps: { db: FintrayDb; dir: () => string; keep: () => number; now?: () => number }): FintrayBackup {
  const now = deps.now ?? Date.now
  const list = (dir: string): string[] => {
    try { return readdirSync(dir).filter((f) => /^fintray-backup-.*\.db$/.test(f)).sort() } catch { return [] }
  }
  return {
    async run(tag = 'auto') {
      const dir = deps.dir()
      mkdirSync(dir, { recursive: true })
      const safeTag = tag.replace(/[^a-z0-9-]/gi, '').slice(0, 20) || 'auto'
      const file = join(dir, `fintray-backup-${stamp(now())}-${safeTag}.db`)
      await deps.db.backup(file)
      const all = list(dir)
      const keep = Math.max(1, deps.keep())
      for (const f of all.slice(0, Math.max(0, all.length - keep))) { try { rmSync(join(dir, f), { force: true }) } catch { /* in use */ } }
      return file
    },
    info() {
      const dir = deps.dir()
      const all = list(dir)
      const last = all[all.length - 1] ?? null
      if (last) { try { statSync(join(dir, last)) } catch { /* gone */ } }
      return { dir, count: all.length, lastFile: last }
    }
  }
}

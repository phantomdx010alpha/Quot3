/** Opens the phone database on SQLite (Phase 306, Milestone 26). Loaded by `openPhoneDb` through a dynamic `import()` only in the app, so the browser bundle never runs it.
 *  Same `PhoneDb` as the IndexedDB path: the repos cannot tell the two apart. */
import { DB_NAME, PhoneDbError, type OpenOptions, type PhoneDb } from '../db'
import { ensureSqlSchema, readUserVersion } from './schema'
import { createSqlStore, type SqlExec } from './sqlStore'

export interface SqlOpenOptions extends OpenOptions {
  /** Tests: a ready `SqlExec` (e.g. better-sqlite3 or the fake plugin). The app leaves it out and the Capacitor adapter is loaded. */
  readonly exec?: SqlExec & { close?: () => void | Promise<void> }
}

export async function openSqlPhoneDb(opts: SqlOpenOptions = {}): Promise<PhoneDb> {
  const exec = opts.exec ?? (await (await import('./capacitorExec')).openCapacitorExec({ name: opts.name ?? DB_NAME, manager: opts.manager }))
  try {
    await ensureSqlSchema(exec) // a NEWER database throws PhoneDbError('newer-version'): "Update the app"
  } catch (e) {
    try {
      await (exec as { close?: () => void | Promise<void> }).close?.()
    } catch {
      /* nothing more to do */
    }
    throw e instanceof PhoneDbError ? e : new PhoneDbError('unavailable', `Could not open the phone database: ${e instanceof Error ? e.message : String(e)}`)
  }
  const writer = opts.writer
  const db: PhoneDb = {
    store: createSqlStore(exec, { assertWritable: () => db.assertWritable() }),
    canWrite: () => writer?.held ?? true,
    assertWritable: () => {
      if (!db.canWrite()) throw new PhoneDbError('read-only', 'Quot3 is open in another tab. Close it to make changes here.')
    },
    close: () => void (exec as { close?: () => void | Promise<void> }).close?.(),
    sizeBytes: () => sqlDbSize(exec),
    schemaVersion: async () => { try { return await readUserVersion(exec) } catch { return null } }
  }
  return db
}

/** Phase 307: `PRAGMA page_count` x `PRAGMA page_size`. Never throws; null when either answer is missing. [A] The -wal file is not counted. */
export async function sqlDbSize(exec: Pick<SqlExec, 'query'>): Promise<number | null> {
  try {
    const [c] = await exec.query<{ page_count: number }>('PRAGMA page_count')
    const [z] = await exec.query<{ page_size: number }>('PRAGMA page_size')
    const n = Number(c?.page_count) * Number(z?.page_size)
    return Number.isFinite(n) && n >= 0 ? n : null
  } catch {
    return null
  }
}

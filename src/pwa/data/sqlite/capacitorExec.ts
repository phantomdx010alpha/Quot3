/** `SqlExec` over the Capacitor SQLite plugin (Phase 306, Milestone 26). APP ONLY: loaded through a dynamic `import()` by `openSqlDb.ts`, and only when `isNativeApp()`.
 *  Every statement of a transaction goes through the SAME connection with `transaction = false` (we own begin / commit / rollback, the store's queue runs one at a time).
 *  The database is opened UNENCRYPTED (`mode: 'no-encryption'`, D10). Plugin errors become `PhoneDbError('unavailable')`. */
import { PhoneDbError } from '../db'
import type { SqlExec, SqlValue } from './sqlStore'

/** The part of the plugin's `SQLiteDBConnection` we use (a fake with these names backs the tests). */
export interface PluginConnection {
  open(): Promise<void>
  close(): Promise<void>
  execute(statements: string, transaction?: boolean): Promise<unknown>
  run(statement: string, values?: unknown[], transaction?: boolean): Promise<unknown>
  query(statement: string, values?: unknown[]): Promise<{ values?: unknown[] }>
  executeSet(set: { statement?: string; values?: unknown[] }[], transaction?: boolean): Promise<unknown>
  beginTransaction(): Promise<unknown>
  commitTransaction(): Promise<unknown>
  rollbackTransaction(): Promise<unknown>
}

/** The part of the plugin's `SQLiteConnection` (the connection manager) we use. */
export interface PluginConnectionManager {
  isConnection(database: string, readonly: boolean): Promise<{ result?: boolean }>
  retrieveConnection(database: string, readonly: boolean): Promise<PluginConnection>
  createConnection(database: string, encrypted: boolean, mode: string, version: number, readonly: boolean): Promise<PluginConnection>
  closeConnection(database: string, readonly: boolean): Promise<void>
}

/** Rows per `executeSet` call: keeps one bridge message small; all chunks run inside the caller's transaction, so the batch stays all-or-nothing [A]. */
export const ROWS_PER_BATCH = 500

export interface CapacitorExec extends SqlExec {
  close(): Promise<void>
}

const describe = (e: unknown): string => (e instanceof Error ? e.message : typeof e === 'string' ? e : JSON.stringify(e) ?? 'unknown error')

export function mapPluginError(e: unknown): PhoneDbError {
  if (e instanceof PhoneDbError) return e
  return new PhoneDbError('unavailable', `The phone database could not be used: ${describe(e)}`)
}

async function guard<T>(p: () => Promise<T>): Promise<T> {
  try {
    return await p()
  } catch (e) {
    throw mapPluginError(e)
  }
}

export function createCapacitorExec(conn: PluginConnection, onClose?: () => Promise<void>): CapacitorExec {
  const vals = (p?: readonly SqlValue[]): unknown[] => (p ? [...p] : [])
  return {
    // No parameters (DDL, PRAGMA, DELETE all): `execute`; with parameters: `run`. Neither opens its own transaction.
    run: (sql, p) =>
      guard(async () => {
        if (p && p.length > 0) await conn.run(sql, vals(p), false)
        else await conn.execute(sql, false)
      }),
    runMany: (sql, rows) =>
      guard(async () => {
        for (let i = 0; i < rows.length; i += ROWS_PER_BATCH) {
          await conn.executeSet(rows.slice(i, i + ROWS_PER_BATCH).map((r) => ({ statement: sql, values: vals(r) })), false)
        }
      }),
    query: <T>(sql: string, p?: readonly SqlValue[]) => guard(async () => ((await conn.query(sql, vals(p))).values ?? []) as T[]),
    begin: () => guard(async () => void (await conn.beginTransaction())),
    commit: () => guard(async () => void (await conn.commitTransaction())),
    rollback: () => guard(async () => void (await conn.rollbackTransaction())),
    close: () =>
      guard(async () => {
        await conn.close()
        await onClose?.()
      })
  }
}

/** Opens (or re-uses, after a WebView reload) the named connection. The real manager is made here; tests pass a fake `manager`. */
export async function openCapacitorExec(opts: { name: string; manager?: PluginConnectionManager }): Promise<CapacitorExec> {
  try {
    let manager = opts.manager
    if (!manager) {
      const mod = await import('@capacitor-community/sqlite')
      manager = new mod.SQLiteConnection(mod.CapacitorSQLite) as unknown as PluginConnectionManager
    }
    const m = manager
    const existing = (await m.isConnection(opts.name, false)).result === true // the native side survives a WebView reload
    const conn = existing ? await m.retrieveConnection(opts.name, false) : await m.createConnection(opts.name, false, 'no-encryption', 1, false)
    await conn.open()
    return createCapacitorExec(conn, () => m.closeConnection(opts.name, false))
  } catch (e) {
    throw e instanceof PhoneDbError ? e : new PhoneDbError('unavailable', `Could not open the phone database: ${describe(e)}`)
  }
}

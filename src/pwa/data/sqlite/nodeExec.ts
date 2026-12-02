/** better-sqlite3 implementation of the `SqlExec` port (Phase 305, Milestone 26).
 *  TESTS AND TOOLS ONLY: app code never imports this file (the one named exception in `src/__tests__/importBoundaries.test.ts`).
 *  better-sqlite3 is synchronous; the methods return promises only to match the port. */
import Database from 'better-sqlite3'
import type { SqlExec, SqlValue } from './sqlStore'

export interface NodeExec extends SqlExec {
  close(): void
}

/** `path` defaults to an in-memory database. */
export function createNodeExec(path = ':memory:'): NodeExec {
  const db = new Database(path)
  const params = (p?: readonly SqlValue[]): SqlValue[] => (p ? [...p] : [])
  return {
    run: async (sql, p) => {
      db.prepare(sql).run(...params(p))
    },
    runMany: async (sql, rows) => {
      const stmt = db.prepare(sql)
      for (const r of rows) stmt.run(...params(r))
    },
    query: async <T>(sql: string, p?: readonly SqlValue[]) => db.prepare(sql).all(...params(p)) as T[],
    begin: async () => {
      db.prepare('BEGIN').run()
    },
    commit: async () => {
      db.prepare('COMMIT').run()
    },
    rollback: async () => {
      if (db.inTransaction) db.prepare('ROLLBACK').run()
    },
    close: () => db.close()
  }
}

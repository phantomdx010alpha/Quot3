/** SQL schema for the phone store (Phase 305, Milestone 26; frozen in `API_CONTRACTS.md` M26-1).
 *  Generated from the SAME `STORE_DEFS` the IndexedDB driver uses, so the two drivers cannot drift apart.
 *  One table per store: `k` = the encoded primary key (see `encodeKey` in `sqlStore.ts`), `v` = the record as JSON text,
 *  and one `ix_<index>` text column per index (NULL when the record has no valid index key, exactly as an IndexedDB index skips it).
 *  Versioning: `PRAGMA user_version`. Steps are ADD-ONLY (new tables / indexes); a step that has shipped is never edited.
 *  Pure SQL strings + the `SqlExec` port: no native or Node import here. */
import { DB_VERSION, STORE_DEFS_V1, STORE_DEFS_V2, STORE_DEFS_V3, PhoneDbError, type StoreDef } from '../db'
import type { SqlExec } from './sqlStore'

/** The schema version this app writes. Equal to the IndexedDB `DB_VERSION` on purpose: one list of stores, one version number. */
export const SQL_SCHEMA_VERSION = DB_VERSION

const quote = (id: string): string => `"${id.replace(/"/g, '""')}"`

export const tableName = (store: string): string => quote(`s_${store}`)
/** Column holding one index's encoded key. */
export const indexColumn = (index: string): string => quote(`ix_${index}`)

/** `CREATE TABLE` + `CREATE INDEX` statements for the given stores. */
export function createStatements(defs: Readonly<Record<string, StoreDef>>): string[] {
  const out: string[] = []
  for (const [store, def] of Object.entries(defs)) {
    const cols = ['k TEXT NOT NULL PRIMARY KEY', 'v TEXT NOT NULL', ...def.indexes.map((ix) => `${indexColumn(ix.name)} TEXT`)]
    out.push(`CREATE TABLE ${tableName(store)} (${cols.join(', ')}) WITHOUT ROWID`)
    for (const ix of def.indexes) {
      // Index order = index key, then primary key: exactly the order `query` promises.
      const cols2 = ix.unique ? indexColumn(ix.name) : `${indexColumn(ix.name)}, k`
      out.push(`CREATE ${ix.unique ? 'UNIQUE ' : ''}INDEX ${quote(`s_${store}__${ix.name}`)} ON ${tableName(store)} (${cols2})`)
    }
  }
  return out
}

/** Upgrade steps by target version. ADD-ONLY: never edit a step that has shipped; new stores / indexes go in a new step. */
export const SQL_UPGRADE_STEPS: readonly { readonly version: number; readonly statements: readonly string[] }[] = [
  { version: 1, statements: createStatements(STORE_DEFS_V1) },
  { version: 2, statements: createStatements(STORE_DEFS_V2) },
  { version: 3, statements: createStatements(STORE_DEFS_V3) } // Phase 325: FinTray (read-only on the phone)
]

export async function readUserVersion(exec: SqlExec): Promise<number> {
  const rows = await exec.query<{ user_version: number }>('PRAGMA user_version')
  return Number(rows[0]?.user_version ?? 0)
}

/** Brings the database to `target`. Each step runs in its own transaction together with the version bump, so a crash leaves a whole step or none.
 *  A database NEWER than this app throws `PhoneDbError('newer-version')` and is left untouched. */
export async function ensureSqlSchema(exec: SqlExec, target: number = SQL_SCHEMA_VERSION): Promise<{ from: number; to: number }> {
  const from = await readUserVersion(exec)
  if (from > target) throw new PhoneDbError('newer-version', 'Update the app: this data was saved by a newer version.')
  for (const step of SQL_UPGRADE_STEPS) {
    if (step.version <= from || step.version > target) continue
    await exec.begin()
    try {
      for (const sql of step.statements) await exec.run(sql)
      await exec.run(`PRAGMA user_version = ${step.version}`) // a number we wrote ourselves, never user input
      await exec.commit()
    } catch (e) {
      try {
        await exec.rollback()
      } catch {
        /* already rolled back */
      }
      throw e
    }
  }
  return { from, to: Math.max(from, Math.min(target, SQL_SCHEMA_VERSION)) }
}

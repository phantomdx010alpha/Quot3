// Legacy replacement of src/main/db/migrate (M28-F7, schema guard, design D4). Swapped in by SWAP_MAP; the modern file is untouched.
// Same exports and same behaviour as the original (load the journal, read / apply `user_version`), PLUS the guard: a database whose
// `user_version` is higher than the number of migrations this build ships was made by a newer Quot3 and is REFUSED with a typed error
// before anything is written (no migration, no backup, no seed). The original connection code would open it read-only instead.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import Database from 'better-sqlite3'

export interface MigrationFile {
  tag: string
  statements: string[]
}

export const SCHEMA_TOO_NEW_MESSAGE = 'This database was made by a newer Quot3. Update the Windows 7 edition, or open it with the current Quot3.'

export class SchemaTooNewError extends Error {
  readonly code = 'SCHEMA_TOO_NEW'
  constructor(readonly found: number, readonly known: number) {
    super(SCHEMA_TOO_NEW_MESSAGE)
    this.name = 'SchemaTooNewError'
  }
}

export function isSchemaTooNew(err: unknown): err is SchemaTooNewError {
  return err instanceof SchemaTooNewError || (typeof err === 'object' && err !== null && (err as { code?: unknown }).code === 'SCHEMA_TOO_NEW')
}

/** How many migrations this build knows; set by `loadMigrations` (the connection always loads them before it reads the version). */
let knownCount = Number.POSITIVE_INFINITY

function journalOf(dir: string): { entries: { idx: number; tag: string }[] } {
  const journalPath = join(dir, 'meta', '_journal.json')
  if (!existsSync(journalPath)) throw new Error(`Migration journal not found: ${journalPath}`)
  return JSON.parse(readFileSync(journalPath, 'utf8')) as { entries: { idx: number; tag: string }[] }
}

export function loadMigrations(dir: string): MigrationFile[] {
  const out = [...journalOf(dir).entries]
    .sort((a, b) => a.idx - b.idx)
    .map((e) => ({
      tag: e.tag,
      statements: readFileSync(join(dir, `${e.tag}.sql`), 'utf8')
        .split('--> statement-breakpoint')
        .map((s) => s.trim())
        .filter(Boolean)
    }))
  knownCount = out.length
  return out
}

/** Reads `user_version`; throws `SchemaTooNewError` when it is above what this build knows (read only, nothing written). */
export function getUserVersion(db: Database.Database): number {
  const v = db.pragma('user_version', { simple: true }) as number
  if (v > knownCount) throw new SchemaTooNewError(v, knownCount)
  return v
}

/** Same as the original; additionally refuses (before any write) a database that is ahead of `migrations`. */
export function applyMigrations(db: Database.Database, migrations: MigrationFile[]): number {
  const from = db.pragma('user_version', { simple: true }) as number
  if (from > migrations.length) throw new SchemaTooNewError(from, migrations.length)
  let ran = 0
  for (let i = from; i < migrations.length; i++) {
    const m = migrations[i]!
    db.transaction(() => {
      for (const stmt of m.statements) db.exec(stmt)
      db.pragma(`user_version = ${i + 1}`)
    })()
    ran++
  }
  return ran
}

export interface GuardResult { ok: boolean; userVersion: number; known: number; exists: boolean }

/** Pre-flight check of a database FILE (opened read-only, never written, never created). A missing file is fine (a new database). */
export function checkDatabaseFile(file: string, migrationsDir: string): GuardResult {
  const known = journalOf(migrationsDir).entries.length
  if (!existsSync(file)) return { ok: true, userVersion: 0, known, exists: false }
  const h = new Database(file, { readonly: true, fileMustExist: true })
  try {
    const userVersion = Number(h.pragma('user_version', { simple: true }))
    return { ok: userVersion <= known, userVersion, known, exists: true }
  } finally {
    h.close()
  }
}

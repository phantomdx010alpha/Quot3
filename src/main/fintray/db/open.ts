import Database from 'better-sqlite3'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { applyMigrations, getUserVersion } from '../../db/migrate'
import { FINTRAY_MIGRATIONS } from './migrations'

export type FintrayDb = Database.Database

export interface OpenFintrayDbOptions {
  /** Opens read-only and runs no migration (used by the importer on a COPY, Phase 318). */
  readOnly?: boolean
}

/** Thrown when `fintray.db` was written by a newer build (downgrade guard, same rule as the bill database). */
export class FintrayDbTooNewError extends Error {
  constructor(public readonly found: number, public readonly supported: number) {
    super(`fintray.db has schema version ${found}, this build supports ${supported}`)
    this.name = 'FintrayDbTooNewError'
  }
}

/**
 * Opens (and migrates) `fintray.db`. Pragmas follow FinTray: WAL, foreign keys ON, busy timeout 5 s, synchronous NORMAL.
 * `file` may be ':memory:' (tests). One writer (the main process).
 */
export function openFintrayDb(file: string, opts: OpenFintrayDbOptions = {}): FintrayDb {
  const readOnly = !!opts.readOnly
  if (!readOnly && file !== ':memory:') mkdirSync(dirname(file), { recursive: true })
  const db = new Database(file, { readonly: readOnly })
  try {
    if (!readOnly && file !== ':memory:') db.pragma('journal_mode = WAL')
    db.pragma('foreign_keys = ON')
    db.pragma('busy_timeout = 5000')
    if (!readOnly) db.pragma('synchronous = NORMAL')
    if (!readOnly) {
      const v = getUserVersion(db)
      if (v > FINTRAY_MIGRATIONS.length) throw new FintrayDbTooNewError(v, FINTRAY_MIGRATIONS.length)
      applyMigrations(db, FINTRAY_MIGRATIONS)
    }
    return db
  } catch (e) {
    db.close()
    throw e
  }
}

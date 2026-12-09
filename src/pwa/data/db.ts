/** Phone database (Phase 175). One IndexedDB database, `quot3-phone`, versioned by IndexedDB's own upgrade step.
 *  Not counted in the desktop `schema: N` line. Store list: docs/DATA_MODEL.md (Milestone 17 phone store).
 *  No helper library: this file is the whole promise wrapper. Pure browser APIs only (no Node, no Electron). */
import type { PhoneStore, Key } from './store'
import { createIdbStore } from './idbStore'
import { isNativeApp } from '../native/platform'

export const DB_NAME = 'quot3-phone'
/** Bump only by adding a new upgrade step in `UPGRADES`; never edit a step that has shipped. */
export const DB_VERSION = 3

export interface IndexDef {
  readonly name: string
  readonly keyPath: string | readonly string[]
  readonly unique?: boolean
}
export interface StoreDef {
  readonly keyPath: string | readonly string[]
  readonly indexes: readonly IndexDef[]
}

/** Stores created by upgrade step 1. FROZEN: step 1 has shipped, never add or change an entry here (new stores go in a new step, see `STORE_DEFS_V2`). */
export const STORE_DEFS_V1 = {
  meta: { keyPath: 'key', indexes: [] },
  settings: { keyPath: 'key', indexes: [] },
  bills: {
    keyPath: 'id',
    indexes: [
      { name: 'bill_date', keyPath: 'bill_date' },
      { name: 'party_id', keyPath: 'party_id' },
      { name: 'po_number', keyPath: 'po_number' },
      { name: 'deleted_at', keyPath: 'deleted_at' }
    ]
  },
  bill_rows: { keyPath: 'id', indexes: [{ name: 'bill_id_idx', keyPath: ['bill_id', 'idx'] }] },
  bill_revisions: { keyPath: ['bill_id', 'revision'], indexes: [] },
  parties: {
    keyPath: 'id',
    indexes: [
      { name: 'name_norm', keyPath: 'name_norm' },
      { name: 'phone', keyPath: 'phone' }
    ]
  },
  drafts: { keyPath: 'id', indexes: [] },
  sync_record_state: { keyPath: ['kind', 'rec_id'], indexes: [] },
  sync_outbox: { keyPath: 'id', indexes: [] },
  sync_aside: { keyPath: ['kind', 'rec_id'], indexes: [] }
} as const satisfies Record<string, StoreDef>

/**
 * Stores created by upgrade step 2 (Phase 244, M23 Price List). Records are kept exactly as the shared record (`shared/sync/priceListRecords.ts`),
 * so what is stored is what is sent: no phone-only field that could change a content hash. Rows are looked up by tab and position; tabs by category.
 */
export const STORE_DEFS_V2 = {
  price_tiers: { keyPath: 'id', indexes: [] },
  price_categories: { keyPath: 'id', indexes: [] },
  price_tabs: { keyPath: 'id', indexes: [{ name: 'category_id_idx', keyPath: 'categoryId' }] },
  price_rows: { keyPath: 'id', indexes: [{ name: 'tab_idx', keyPath: ['tabId', 'idx'] }] }
} as const satisfies Record<string, StoreDef>

/**
 * Stores created by upgrade step 3 (Phase 325, M27-14: FinTray on the phone). READ ONLY data that came from the office computer through `qt_fintray_pull`:
 * `fintray_txn` = the `txn` body of a `fintray_txn` record (key = the record id), `fintray_meta` = the `meta` body of a `fintray_meta` record (key = the transaction id).
 * Money is integer paise. The phone never writes these except by applying a pulled record, and deletes them all when the `seeFintray` right turns off.
 */
export const STORE_DEFS_V3 = {
  fintray_txn: {
    keyPath: 'id',
    indexes: [
      { name: 'occurredAt', keyPath: 'occurredAt' },
      { name: 'dir', keyPath: 'dir' },
      { name: 'accountLast4', keyPath: 'accountLast4' }
    ]
  },
  fintray_meta: { keyPath: 'txnId', indexes: [] }
} as const satisfies Record<string, StoreDef>

export const STORE_DEFS = { ...STORE_DEFS_V1, ...STORE_DEFS_V2, ...STORE_DEFS_V3 } as const satisfies Record<string, StoreDef>

export type StoreName = keyof typeof STORE_DEFS
export const STORE_NAMES = Object.keys(STORE_DEFS) as StoreName[]

export type PhoneDbErrorCode =
  | 'newer-version' // the stored database is newer than this app: show "Update the app"
  | 'blocked' // another tab holds an older version open and will not let go
  | 'unavailable' // no IndexedDB, or the browser refused to open it
  | 'read-only' // this tab does not hold the single-writer lock
  | 'bad-backup' // a backup file that is not a Quot3 phone backup / is corrupt
  | 'newer-backup' // a backup written by a newer app

export class PhoneDbError extends Error {
  readonly code: PhoneDbErrorCode
  constructor(code: PhoneDbErrorCode, message: string) {
    super(message)
    this.name = 'PhoneDbError'
    this.code = code
  }
}

/** The part of the single-writer lock the data layer needs (see platform/writerLock.ts). */
export interface WriterState {
  readonly held: boolean
}

export interface PhoneDb {
  /** The store interface every repo uses (Phase 300; `idb` was removed from this type in Phase 304: IndexedDB stays inside this file and `idbStore.ts`). */
  readonly store: PhoneStore
  /** False when another tab holds the writer lock. Reads always work. */
  canWrite(): boolean
  /** Throws `PhoneDbError('read-only')` when this tab may not write. Every repo write calls it first. */
  assertWritable(): void
  close(): void
  /** Phase 307: size of the database file in bytes (SQLite: page count x page size). Absent on IndexedDB, where the browser reports usage. Null = could not be read. */
  sizeBytes?(): Promise<number | null>
  /** Phase 310: the database's schema version (`PRAGMA user_version`). Absent on IndexedDB. Null = could not be read. The web updater refuses a bundle whose `schemaMax` is lower. */
  schemaVersion?(): Promise<number | null>
}

/** Upgrade steps by target version. A step may only ADD stores / indexes; data steps run inside the upgrade transaction. */
function createStores(db: IDBDatabase, defs: Record<string, StoreDef>): void {
  for (const name of Object.keys(defs)) {
    const def = defs[name] as StoreDef
    const store = db.createObjectStore(name, { keyPath: def.keyPath as string | string[] })
    for (const ix of def.indexes) store.createIndex(ix.name, ix.keyPath as string | string[], { unique: ix.unique ?? false })
  }
}

/** Upgrade steps by target version. A step may only ADD stores / indexes; data steps run inside the upgrade transaction. */
const UPGRADES: Record<number, (db: IDBDatabase, tx: IDBTransaction) => void> = {
  1: (db) => createStores(db, STORE_DEFS_V1),
  2: (db) => createStores(db, STORE_DEFS_V2),
  3: (db) => createStores(db, STORE_DEFS_V3)
}

export function runUpgrades(db: IDBDatabase, tx: IDBTransaction, oldVersion: number, newVersion: number): void {
  for (let v = oldVersion + 1; v <= newVersion; v++) UPGRADES[v]?.(db, tx)
}

export interface OpenOptions {
  /** Defaults to the global `indexedDB`; tests pass a fake factory. */
  readonly factory?: IDBFactory
  readonly name?: string
  /** Defaults to "always writable". The app passes the writer lock state. */
  readonly writer?: WriterState
  /** Phase 300: reject values that are not JSON-safe in `db.store` writes (tests; off by default so nothing in production changes). */
  readonly jsonSafe?: boolean
  /** Phase 306: which driver. Default: SQLite in the Android app (`isNativeApp()`), IndexedDB everywhere else. An explicit `factory` always means IndexedDB. */
  readonly driver?: 'indexeddb' | 'sqlite'
  /** Phase 306, tests: a ready SQL connection for the SQLite driver (`SqlExec`; see `sqlite/sqlStore.ts`). Implies `driver: 'sqlite'`. */
  readonly exec?: import('./sqlite/sqlStore').SqlExec
  /** Phase 306, tests: a fake plugin connection manager for the app path (the app leaves it out and the real plugin is loaded). */
  readonly manager?: import('./sqlite/capacitorExec').PluginConnectionManager
}

export function openPhoneDb(opts: OpenOptions = {}): Promise<PhoneDb> {
  const driver = opts.driver ?? (opts.exec ? 'sqlite' : opts.factory ? 'indexeddb' : isNativeApp() ? 'sqlite' : 'indexeddb')
  // The SQL side is a separate lazy chunk: the browser path below is untouched and never loads it.
  if (driver === 'sqlite') return import('./sqlite/openSqlDb').then((m) => m.openSqlPhoneDb(opts))
  const factory = opts.factory ?? (typeof indexedDB === 'undefined' ? undefined : indexedDB)
  if (!factory) return Promise.reject(new PhoneDbError('unavailable', 'This browser has no IndexedDB.'))
  return new Promise<PhoneDb>((resolve, reject) => {
    let req: IDBOpenDBRequest
    try {
      req = factory.open(opts.name ?? DB_NAME, DB_VERSION)
    } catch (e) {
      reject(new PhoneDbError('unavailable', `Could not open the phone database: ${String(e)}`))
      return
    }
    req.onupgradeneeded = (ev) => {
      const tx = req.transaction
      if (tx) runUpgrades(req.result, tx, ev.oldVersion, DB_VERSION)
    }
    req.onblocked = () => reject(new PhoneDbError('blocked', 'Close the other Quot3 tab or window, then try again.'))
    req.onerror = () => {
      const err = req.error
      if (err?.name === 'VersionError') reject(new PhoneDbError('newer-version', 'Update the app: this data was saved by a newer version.'))
      else reject(new PhoneDbError('unavailable', `Could not open the phone database: ${err?.message ?? 'unknown error'}`))
    }
    req.onsuccess = () => {
      const idb = req.result
      // Another tab upgrading must never be stalled by this connection.
      idb.onversionchange = () => idb.close()
      const writer = opts.writer
      const db: PhoneDb = {
        store: createIdbStore(idb, { assertWritable: () => db.assertWritable() }, { jsonSafe: opts.jsonSafe ?? false }),
        canWrite: () => writer?.held ?? true,
        assertWritable: () => {
          if (!db.canWrite()) throw new PhoneDbError('read-only', 'Quot3 is open in another tab. Close it to make changes here.')
        },
        close: () => idb.close()
      }
      resolve(db)
    }
  })
}

// ---- small helpers over the store, shared by the repos ----

export async function getRecord<T>(db: PhoneDb, store: StoreName, key: IDBValidKey): Promise<T | undefined> {
  return db.store.get<T>(store, key as Key)
}

export async function getAllRecords<T>(db: PhoneDb, store: StoreName): Promise<T[]> {
  return db.store.getAll<T>(store)
}

export async function putRecord(db: PhoneDb, store: StoreName, value: unknown): Promise<void> {
  await db.store.put(store, value) // the store asserts writability
}

export async function deleteRecord(db: PhoneDb, store: StoreName, key: IDBValidKey): Promise<void> {
  await db.store.delete(store, key as Key)
}

export async function countRecords(db: PhoneDb, store: StoreName): Promise<number> {
  return db.store.count(store)
}

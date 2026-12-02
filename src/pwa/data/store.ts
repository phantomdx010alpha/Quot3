/** Phone store interface (Phase 300, Milestone 26; frozen in `API_CONTRACTS.md` M26-1).
 *  One small async interface between the repos and the database, so the PWA (IndexedDB) and the Android app (native SQLite) can use the same repo code.
 *  Types only: no runtime code, no browser or native import. Drivers: `idbStore.ts` (IndexedDB, Phase 300), a SQLite store (Phase 305). */
export type { StoreName } from './db'
import type { StoreName } from './db'

/** Keys in use are strings, numbers, or arrays of them (`[billId, revision]`). */
export type Key = string | number | readonly (string | number)[]

/** A bare `Key` = exact match. `{ lower, upper }` = inclusive bounds; either may be left out. Open bounds and cursors are NOT part of the contract. */
export type KeyRangeLike = Key | { readonly lower?: Key; readonly upper?: Key }

export interface QueryOptions {
  readonly direction?: 'next' | 'prev'
  readonly limit?: number
}

export interface StoreReader {
  get<T>(store: StoreName, key: Key): Promise<T | undefined>
  /** The whole store, or a PRIMARY-key range. Result in primary-key order. */
  getAll<T>(store: StoreName, range?: KeyRangeLike): Promise<T[]>
  /** Every primary key, in key order. */
  getAllKeys(store: StoreName): Promise<Key[]>
  count(store: StoreName): Promise<number>
  /** `index` is a name from `STORE_DEFS[store].indexes`. Result order = index key, then primary key. */
  query<T>(store: StoreName, index: string, range: KeyRangeLike, opts?: QueryOptions): Promise<T[]>
}

export interface StoreWriter {
  /** Upsert by the store's key path. Values are JSON-safe plain data (see `assertJsonSafe`). */
  put(store: StoreName, value: unknown): Promise<void>
  /** ONE batch (restore, first sync, applier). */
  putMany(store: StoreName, values: readonly unknown[]): Promise<void>
  delete(store: StoreName, key: Key): Promise<void>
  clear(store: StoreName): Promise<void>
}

/** Bound to ONE transaction. Only these methods may be awaited inside `PhoneStore.transaction`. */
export interface StoreTx extends StoreReader, StoreWriter {}

export interface PhoneStore extends StoreReader, StoreWriter {
  /**
   * All-or-nothing over `stores`. Inside `fn` ONLY `tx` methods may be awaited (no fetch, no timer, no other store call):
   * anything else lets an IndexedDB transaction commit early. A throw rolls everything back and is rethrown UNCHANGED.
   * `readwrite` in a read-only tab throws `PhoneDbError('read-only')`. Transactions with overlapping stores never interleave.
   */
  transaction<R>(stores: readonly StoreName[], mode: 'readonly' | 'readwrite', fn: (tx: StoreTx) => Promise<R>): Promise<R>
}

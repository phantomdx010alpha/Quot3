/** IndexedDB driver of `PhoneStore` (Phase 300, Milestone 26). The ONLY file (with `db.ts`) allowed to touch IndexedDB once Phase 304 is done.
 *  Atomicity is IndexedDB's own: one IDB transaction per `transaction()` call; a throw aborts it. Imports nothing from main / electron / Node. */
import type { PhoneStore, StoreTx, Key, KeyRangeLike, QueryOptions } from './store'
import type { StoreName } from './db'

/** The part of the database the driver needs: it throws `PhoneDbError('read-only')` when this tab may not write. */
export interface StoreWriterGate {
  assertWritable(): void
}

export interface IdbStoreOptions {
  /** Reject values that are not JSON-safe (tests; Phases 301+ turn it on as repos move to the store). Default off. */
  readonly jsonSafe?: boolean
}

const isPlain = (v: object): boolean => {
  const proto = Object.getPrototypeOf(v)
  return proto === Object.prototype || proto === null
}

/** Throws `Error('not JSON-safe: <path>: <why>')` for anything JSON cannot hold losslessly (M26-2). */
export function assertJsonSafe(value: unknown, path = 'value', depth = 0): void {
  if (depth > 64) throw new Error(`not JSON-safe: ${path}: too deep or circular`)
  if (value === null) return
  switch (typeof value) {
    case 'string':
    case 'boolean':
      return
    case 'number':
      if (!Number.isFinite(value)) throw new Error(`not JSON-safe: ${path}: ${String(value)}`)
      return
    case 'undefined':
      throw new Error(`not JSON-safe: ${path}: undefined`)
    case 'object':
      break
    default:
      throw new Error(`not JSON-safe: ${path}: ${typeof value}`)
  }
  if (Array.isArray(value)) {
    value.forEach((v, i) => assertJsonSafe(v, `${path}[${i}]`, depth + 1))
    return
  }
  if (!isPlain(value as object)) {
    const name = (value as object).constructor?.name ?? 'object'
    throw new Error(`not JSON-safe: ${path}: ${name}`)
  }
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) assertJsonSafe(v, `${path}.${k}`, depth + 1)
}

/** The one named exception: the PWA's vault key (a non-extractable CryptoKey) lives in `settings` under `secret.*` (design section 5 rule 1). */
const isVaultException = (store: StoreName, value: unknown): boolean =>
  store === 'settings' && typeof (value as { key?: unknown } | null)?.key === 'string' && (value as { key: string }).key.startsWith('secret.')

const isBounds = (r: KeyRangeLike): r is { lower?: Key; upper?: Key } => typeof r === 'object' && !Array.isArray(r)

function toRange(range: KeyRangeLike): IDBValidKey | IDBKeyRange {
  if (!isBounds(range)) return range as IDBValidKey
  const { lower, upper } = range
  if (lower !== undefined && upper !== undefined) return IDBKeyRange.bound(lower as IDBValidKey, upper as IDBValidKey)
  if (lower !== undefined) return IDBKeyRange.lowerBound(lower as IDBValidKey)
  if (upper !== undefined) return IDBKeyRange.upperBound(upper as IDBValidKey)
  return IDBKeyRange.lowerBound(-Infinity)
}

const req = <T>(r: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error ?? new Error('IndexedDB request failed'))
  })

const txDone = (tx: IDBTransaction): Promise<void> =>
  new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'))
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'))
  })

function readIndex<T>(idbTx: IDBTransaction, store: StoreName, index: string, range: KeyRangeLike, opts?: QueryOptions): Promise<T[]> {
  const ix = idbTx.objectStore(store).index(index)
  const r = toRange(range)
  if (opts?.direction !== 'prev') return req(opts?.limit !== undefined ? ix.getAll(r, opts.limit) : ix.getAll(r)) as Promise<T[]>
  return new Promise<T[]>((resolve, reject) => {
    const out: T[] = []
    const c = ix.openCursor(r, 'prev')
    c.onerror = () => reject(c.error ?? new Error('IndexedDB cursor failed'))
    c.onsuccess = () => {
      const cur = c.result
      if (!cur || (opts.limit !== undefined && out.length >= opts.limit)) return resolve(out)
      out.push(cur.value as T)
      cur.continue()
    }
  })
}

function bindTx(idbTx: IDBTransaction, writer: StoreWriterGate, opts: IdbStoreOptions): StoreTx {
  const checked = (store: StoreName, value: unknown): void => {
    if (opts.jsonSafe && !isVaultException(store, value)) assertJsonSafe(value, store)
  }
  return {
    get: (store, key) => req(idbTx.objectStore(store).get(key as IDBValidKey)) as Promise<never>,
    getAll: (store, range) => req(range === undefined ? idbTx.objectStore(store).getAll() : idbTx.objectStore(store).getAll(toRange(range))) as Promise<never[]>,
    getAllKeys: (store) => req(idbTx.objectStore(store).getAllKeys()) as Promise<Key[]>,
    count: (store) => req(idbTx.objectStore(store).count()),
    query: (store, index, range, o) => readIndex(idbTx, store, index, range, o) as Promise<never[]>,
    put: async (store, value) => {
      writer.assertWritable()
      checked(store, value)
      await req(idbTx.objectStore(store).put(value))
    },
    putMany: async (store, values) => {
      writer.assertWritable()
      for (const v of values) checked(store, v)
      const os = idbTx.objectStore(store)
      await Promise.all(values.map((v) => req(os.put(v))))
    },
    delete: async (store, key) => {
      writer.assertWritable()
      await req(idbTx.objectStore(store).delete(key as IDBValidKey))
    },
    clear: async (store) => {
      writer.assertWritable()
      await req(idbTx.objectStore(store).clear())
    }
  }
}

export function createIdbStore(idb: IDBDatabase, writer: StoreWriterGate, opts: IdbStoreOptions = {}): PhoneStore {
  async function transaction<R>(stores: readonly StoreName[], mode: 'readonly' | 'readwrite', fn: (tx: StoreTx) => Promise<R>): Promise<R> {
    if (stores.length === 0) throw new Error('transaction needs at least one store')
    if (mode === 'readwrite') writer.assertWritable()
    const idbTx = idb.transaction([...stores], mode)
    const done = txDone(idbTx)
    done.catch(() => undefined) // a failure is reported through `fn` or the await below; never an unhandled rejection
    let result: R
    try {
      result = await fn(bindTx(idbTx, writer, opts))
    } catch (e) {
      try {
        idbTx.abort()
      } catch {
        /* already finished */
      }
      throw e
    }
    await done
    return result
  }
  // Every plain call is its own tiny transaction over one store.
  const one = <R>(store: StoreName, mode: 'readonly' | 'readwrite', fn: (tx: StoreTx) => Promise<R>): Promise<R> => transaction([store], mode, fn)
  return {
    get: (store, key) => one(store, 'readonly', (tx) => tx.get(store, key)),
    getAll: (store, range) => one(store, 'readonly', (tx) => tx.getAll(store, range)),
    getAllKeys: (store) => one(store, 'readonly', (tx) => tx.getAllKeys(store)),
    count: (store) => one(store, 'readonly', (tx) => tx.count(store)),
    query: (store, index, range, o) => one(store, 'readonly', (tx) => tx.query(store, index, range, o)),
    put: (store, value) => one(store, 'readwrite', (tx) => tx.put(store, value)),
    putMany: (store, values) => one(store, 'readwrite', (tx) => tx.putMany(store, values)),
    delete: (store, key) => one(store, 'readwrite', (tx) => tx.delete(store, key)),
    clear: (store) => one(store, 'readwrite', (tx) => tx.clear(store)),
    transaction
  }
}

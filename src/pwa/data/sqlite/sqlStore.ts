/** SQL driver of `PhoneStore` (Phase 305, Milestone 26; frozen in `API_CONTRACTS.md` M26-1).
 *  Works over the tiny `SqlExec` port, so the SAME code runs on better-sqlite3 (Node tests / tools, `nodeExec.ts`) and, from Phase 306,
 *  on the Capacitor SQLite plugin. Imports nothing native and nothing from Node.
 *
 *  Storage: one table per store (`schema.ts`): `k` = the primary key encoded so that plain string comparison gives IndexedDB key order,
 *  `v` = the record as JSON text, one `ix_<name>` column per index. Values must be JSON-safe: this driver ALWAYS checks (no vault exception;
 *  a `CryptoKey` can never reach SQLite, the app keeps its vault key in Android Keystore, Phase 307).
 *  One connection = one transaction at a time: every call goes through a first-in-first-out queue. */
import { STORE_DEFS, type StoreName, type StoreDef } from '../db'
import { assertJsonSafe, type StoreWriterGate } from '../idbStore'
import type { Key, KeyRangeLike, PhoneStore, QueryOptions, StoreTx } from '../store'
import { indexColumn, tableName } from './schema'

export type SqlValue = string | number | null

/** The whole database surface the SQL store needs. Implementations: `nodeExec.ts` (tests / tools), `capacitorExec.ts` (Phase 306). */
export interface SqlExec {
  /** One statement, no result rows needed. */
  run(sql: string, params?: readonly SqlValue[]): Promise<void>
  /** ONE prepared statement run once per parameter set (the batch path of `putMany`). Called inside `begin`/`commit`; atomic there. */
  runMany(sql: string, rows: readonly (readonly SqlValue[])[]): Promise<void>
  query<T = Record<string, SqlValue>>(sql: string, params?: readonly SqlValue[]): Promise<T[]>
  begin(): Promise<void>
  commit(): Promise<void>
  rollback(): Promise<void>
}

// ---------------------------------------------------------------------------------------------------------------------
// Key encoding. IndexedDB orders keys: numbers < strings < arrays (arrays element by element, a shorter prefix first).
// The encoding below makes plain BINARY comparison of the encoded text give the same order:
//   number -> '1' + 16 hex digits (IEEE double bits, sign-fixed so hex order = numeric order)
//   string -> '2' + text + U+0001           (so "a" sorts before "ab")
//   array  -> '3' + each element encoded + U+0002   (U+0002 sorts before every element tag)
// [A] SQLite compares UTF-8 bytes, IndexedDB compares UTF-16 code units: the order differs only for text mixing
//     astral characters (emoji) with U+E000..U+FFFF. Keys in use are ids / ISO dates / dotted names, so this is not reachable.
// ---------------------------------------------------------------------------------------------------------------------

const f64 = new DataView(new ArrayBuffer(8))

function encodeNumber(n: number): string {
  if (!Number.isFinite(n)) throw new Error(`not a valid key: ${String(n)}`)
  f64.setFloat64(0, n === 0 ? 0 : n) // -0 and 0 are the same key
  const hi = f64.getUint32(0)
  const lo = f64.getUint32(4)
  const neg = (hi & 0x80000000) !== 0
  const h = (neg ? ~hi : hi ^ 0x80000000) >>> 0
  const l = (neg ? ~lo : lo) >>> 0
  return h.toString(16).padStart(8, '0') + l.toString(16).padStart(8, '0')
}

export function encodeKey(key: Key): string {
  if (typeof key === 'number') return `1${encodeNumber(key)}`
  if (typeof key === 'string') {
    if (key.includes('\u0000') || key.includes('\u0001')) throw new Error('not a valid key: text with a control character')
    return `2${key}\u0001`
  }
  if (Array.isArray(key)) return `3${(key as readonly (string | number)[]).map((k) => encodeKey(k)).join('')}\u0002`
  throw new Error(`not a valid key: ${typeof key}`)
}

const isValidKeyPart = (v: unknown): v is string | number | readonly (string | number)[] =>
  typeof v === 'string' || (typeof v === 'number' && Number.isFinite(v)) || (Array.isArray(v) && v.every((x) => typeof x === 'string' || (typeof x === 'number' && Number.isFinite(x))))

const readPath = (value: unknown, path: string): unknown => {
  let cur: unknown = value
  for (const part of path.split('.')) {
    if (cur === null || typeof cur !== 'object') return undefined
    cur = (cur as Record<string, unknown>)[part]
  }
  return cur
}

/** The primary key of a record, or `undefined` when the key path does not give a valid key (the write is then refused, as IndexedDB refuses it). */
export function keyOf(def: StoreDef, value: unknown): Key | undefined {
  const kp = def.keyPath
  if (typeof kp === 'string') {
    const v = readPath(value, kp)
    return isValidKeyPart(v) ? (v as Key) : undefined
  }
  const parts = kp.map((p) => readPath(value, p))
  return parts.every((p) => typeof p === 'string' || (typeof p === 'number' && Number.isFinite(p))) ? (parts as (string | number)[]) : undefined
}

/** One index's encoded key for a record, or `null` when the record is not in the index (a missing / invalid part, as in IndexedDB). */
function indexKeyOf(ix: { keyPath: string | readonly string[] }, value: unknown): string | null {
  const kp = ix.keyPath
  if (typeof kp === 'string') {
    const v = readPath(value, kp)
    return isValidKeyPart(v) ? encodeKey(v as Key) : null
  }
  const parts = kp.map((p) => readPath(value, p))
  return parts.every((p) => typeof p === 'string' || (typeof p === 'number' && Number.isFinite(p))) ? encodeKey(parts as (string | number)[]) : null
}

const isBounds = (r: KeyRangeLike): r is { lower?: Key; upper?: Key } => typeof r === 'object' && !Array.isArray(r)

/** `column = ?` for a bare key, `column >= ? AND column <= ?` for bounds, nothing for empty bounds. */
function rangeWhere(column: string, range: KeyRangeLike): { sql: string[]; params: SqlValue[] } {
  if (!isBounds(range)) return { sql: [`${column} = ?`], params: [encodeKey(range as Key)] }
  const sql: string[] = []
  const params: SqlValue[] = []
  if (range.lower !== undefined) {
    sql.push(`${column} >= ?`)
    params.push(encodeKey(range.lower))
  }
  if (range.upper !== undefined) {
    sql.push(`${column} <= ?`)
    params.push(encodeKey(range.upper))
  }
  return { sql, params }
}

const defOf = (store: StoreName): StoreDef => {
  const def = (STORE_DEFS as Record<string, StoreDef | undefined>)[store]
  if (!def) throw new Error(`unknown store: ${String(store)}`)
  return def
}

export interface SqlStoreOptions {
  /** Called with each transaction's outcome (tests: count commits / rollbacks). */
  readonly onTx?: (e: { stores: readonly StoreName[]; mode: 'readonly' | 'readwrite'; outcome: 'commit' | 'rollback' }) => void
}

export function createSqlStore(exec: SqlExec, writer: StoreWriterGate, opts: SqlStoreOptions = {}): PhoneStore {
  // First-in-first-out queue: one connection can run one transaction at a time. A failed job never blocks the next one.
  let tail: Promise<unknown> = Promise.resolve()
  const enqueue = <R>(job: () => Promise<R>): Promise<R> => {
    const run = tail.then(job, job)
    tail = run.catch(() => undefined)
    return run
  }

  function bind(scope: ReadonlySet<StoreName>, mode: 'readonly' | 'readwrite', alive: () => boolean): StoreTx {
    const inScope = (store: StoreName): StoreDef => {
      if (!alive()) throw new Error('the transaction has finished')
      if (!scope.has(store)) throw new Error(`store "${String(store)}" is not in this transaction`)
      return defOf(store)
    }
    const writable = (store: StoreName): StoreDef => {
      writer.assertWritable()
      if (mode === 'readonly') throw new Error('the transaction is read-only')
      return inScope(store)
    }
    const toRow = (def: StoreDef, value: unknown, store: StoreName): SqlValue[] => {
      assertJsonSafe(value, store)
      const key = keyOf(def, value)
      if (key === undefined) throw new Error(`the record has no valid key (${store})`)
      return [encodeKey(key), JSON.stringify(value), ...def.indexes.map((ix) => indexKeyOf(ix, value))]
    }
    const upsertSql = (store: StoreName, def: StoreDef): string =>
      `INSERT OR REPLACE INTO ${tableName(store)} (k, v${def.indexes.map((ix) => `, ${indexColumn(ix.name)}`).join('')}) VALUES (?, ?${def.indexes.map(() => ', ?').join('')})`
    const values = async <T>(sql: string, params: SqlValue[]): Promise<T[]> => (await exec.query<{ v: string }>(sql, params)).map((r) => JSON.parse(r.v) as T)

    return {
      get: async <T>(store: StoreName, key: Key) => {
        inScope(store)
        const rows = await exec.query<{ v: string }>(`SELECT v FROM ${tableName(store)} WHERE k = ?`, [encodeKey(key)])
        return rows[0] ? (JSON.parse(rows[0].v) as T) : undefined
      },
      getAll: async <T>(store: StoreName, range?: KeyRangeLike) => {
        inScope(store)
        const w = range === undefined ? { sql: [], params: [] } : rangeWhere('k', range)
        return values<T>(`SELECT v FROM ${tableName(store)}${w.sql.length ? ` WHERE ${w.sql.join(' AND ')}` : ''} ORDER BY k`, w.params)
      },
      getAllKeys: async (store) => {
        const def = inScope(store)
        const rows = await values<unknown>(`SELECT v FROM ${tableName(store)} ORDER BY k`, [])
        return rows.map((r) => keyOf(def, r) as Key)
      },
      count: async (store) => {
        inScope(store)
        const rows = await exec.query<{ n: number }>(`SELECT COUNT(*) AS n FROM ${tableName(store)}`)
        return Number(rows[0]?.n ?? 0)
      },
      query: async <T>(store: StoreName, index: string, range: KeyRangeLike, o?: QueryOptions) => {
        const def = inScope(store)
        if (!def.indexes.some((ix) => ix.name === index)) throw new Error(`store "${String(store)}" has no index "${index}"`)
        const col = indexColumn(index)
        const w = rangeWhere(col, range)
        const dir = o?.direction === 'prev' ? 'DESC' : 'ASC'
        const params = [...w.params]
        let limit = ''
        if (o?.limit !== undefined) {
          limit = ' LIMIT ?'
          params.push(Math.max(0, Math.floor(o.limit)))
        }
        const where = w.sql.length ? ` WHERE ${w.sql.join(' AND ')}` : ''
        return values<T>(`SELECT v FROM ${tableName(store)}${where} ORDER BY ${col} ${dir}, k ${dir}${limit}`, params)
      },
      put: async (store, value) => {
        const def = writable(store)
        await exec.run(upsertSql(store, def), toRow(def, value, store))
      },
      putMany: async (store, vals) => {
        const def = writable(store)
        const rows = vals.map((v) => toRow(def, v, store)) // everything is checked BEFORE the first row is written
        if (rows.length > 0) await exec.runMany(upsertSql(store, def), rows)
      },
      delete: async (store, key) => {
        writable(store)
        await exec.run(`DELETE FROM ${tableName(store)} WHERE k = ?`, [encodeKey(key)])
      },
      clear: async (store) => {
        writable(store)
        await exec.run(`DELETE FROM ${tableName(store)}`)
      }
    }
  }

  function transaction<R>(stores: readonly StoreName[], mode: 'readonly' | 'readwrite', fn: (tx: StoreTx) => Promise<R>): Promise<R> {
    if (stores.length === 0) return Promise.reject(new Error('transaction needs at least one store'))
    try {
      if (mode === 'readwrite') writer.assertWritable()
    } catch (e) {
      return Promise.reject(e)
    }
    return enqueue(async () => {
      let alive = true
      const tx = bind(new Set(stores), mode, () => alive)
      // Nothing else can touch the connection while this job runs, so a read-only transaction needs no BEGIN (fewer plugin round trips).
      if (mode === 'readonly') {
        try {
          return await fn(tx)
        } finally {
          alive = false
        }
      }
      await exec.begin()
      let result: R
      try {
        result = await fn(tx)
      } catch (e) {
        alive = false
        try {
          await exec.rollback()
        } catch {
          /* the connection already dropped the transaction */
        }
        opts.onTx?.({ stores, mode, outcome: 'rollback' })
        throw e // rethrown UNCHANGED
      }
      alive = false
      try {
        await exec.commit()
      } catch (e) {
        try {
          await exec.rollback()
        } catch {
          /* ignore */
        }
        opts.onTx?.({ stores, mode, outcome: 'rollback' })
        throw e
      }
      opts.onTx?.({ stores, mode, outcome: 'commit' })
      return result
    })
  }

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

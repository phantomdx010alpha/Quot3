import { IDBFactory, IDBKeyRange } from 'fake-indexeddb'
import { afterEach, describe, expect, it } from 'vitest'
import '../../shared/format'
import { createEmptyBill } from '../../shared/billModel'
import { row } from '../../shared/__fixtures__/bills'
import { PhoneDbError, openPhoneDb, STORE_NAMES, type PhoneDb } from '../data/db'
import { createSqlStore, encodeKey, type SqlExec } from '../data/sqlite/sqlStore'
import { SQL_SCHEMA_VERSION, SQL_UPGRADE_STEPS, ensureSqlSchema, readUserVersion } from '../data/sqlite/schema'
import { createNodeExec, type NodeExec } from '../data/sqlite/nodeExec'
import { createFakePlugin } from './fakeSqlitePlugin'
import { exportBackup, importBackup, parseBackup } from '../data/backup'
import { getMetaValue, setMetaValue } from '../data/metaRepo'
import { setSetting } from '../data/settingsRepo'
import { saveBill, getBill, listRevisions, type SaveBillInput } from '../data/billsRepo'
import { listPending, withOutbox } from '../sync/outbox'

// Browsers have `IDBKeyRange` as a global; the in-memory fake does not install one, so this file does (tests only).
;(globalThis as { IDBKeyRange?: unknown }).IDBKeyRange = IDBKeyRange

interface Driver {
  db: PhoneDb
  writer: { held: boolean }
  close(): void
}
const open: Record<string, () => Promise<Driver>> = {
  indexeddb: async () => {
    const writer = { held: true }
    const db = await openPhoneDb({ factory: new IDBFactory(), writer, jsonSafe: true })
    return { db, writer, close: () => db.close() }
  },
  sqlite: async () => {
    const exec = createNodeExec()
    await ensureSqlSchema(exec)
    const writer = { held: true }
    const gate = { assertWritable: () => db.assertWritable() }
    const db: PhoneDb = {
      store: createSqlStore(exec, gate),
      canWrite: () => writer.held,
      assertWritable: () => {
        if (!writer.held) throw new PhoneDbError('read-only', 'Quot3 is open in another tab. Close it to make changes here.')
      },
      close: () => exec.close()
    }
    return { db, writer, close: () => exec.close() }
  }
}

// Phase 306: the same suite also runs over the adapter and a fake plugin (better-sqlite3 behind the plugin's own method names).
open.capacitor = async () => {
  const plugin = createFakePlugin()
  const writer = { held: true }
  const db = await openPhoneDb({ manager: plugin.manager, writer, driver: 'sqlite' })
  return { db, writer, close: () => db.close() }
}

const row_ = (bill_id: string, idx: number) => ({ id: `${bill_id}-${idx}`, bill_id, idx })
const opened: Driver[] = []
afterEach(() => {
  for (const d of opened.splice(0)) {
    try {
      d.close()
    } catch {
      /* already closed */
    }
  }
})

describe.each(Object.keys(open))('PhoneStore contract: %s', (name) => {
  const fresh = async (): Promise<Driver> => {
    const d = await (open[name] as () => Promise<Driver>)()
    opened.push(d)
    return d
  }

  it('get / put / putMany / delete / count / clear / getAll / getAllKeys', async () => {
    const { store } = (await fresh()).db
    expect(await store.get('drafts', 'a')).toBeUndefined()
    await store.put('drafts', { id: 'a', n: 1 })
    await store.putMany('drafts', [{ id: 'b', n: 2 }, { id: 'c', n: 3 }])
    expect(await store.count('drafts')).toBe(3)
    expect(await store.get('drafts', 'b')).toEqual({ id: 'b', n: 2 })
    await store.put('drafts', { id: 'b', n: 9 }) // upsert
    expect(await store.get('drafts', 'b')).toEqual({ id: 'b', n: 9 })
    expect(await store.getAllKeys('drafts')).toEqual(['a', 'b', 'c'])
    expect((await store.getAll<{ id: string }>('drafts')).map((d) => d.id)).toEqual(['a', 'b', 'c'])
    expect((await store.getAll<{ id: string }>('drafts', { lower: 'b' })).map((d) => d.id)).toEqual(['b', 'c'])
    expect((await store.getAll<{ id: string }>('drafts', { upper: 'b' })).map((d) => d.id)).toEqual(['a', 'b'])
    expect((await store.getAll<{ id: string }>('drafts', 'c')).map((d) => d.id)).toEqual(['c'])
    await store.delete('drafts', 'a')
    expect(await store.count('drafts')).toBe(2)
    await store.clear('drafts')
    expect(await store.count('drafts')).toBe(0)
  })

  it('query: exact index match, compound range, direction and limit', async () => {
    const { store } = (await fresh()).db
    await store.putMany('bill_rows', [row_('B1', 2), row_('B1', 0), row_('B1', 1), row_('B2', 0), row_('A9', 5)])
    const rows = await store.query<{ id: string }>('bill_rows', 'bill_id_idx', { lower: ['B1', 0], upper: ['B1', Number.MAX_SAFE_INTEGER] })
    expect(rows.map((r) => r.id)).toEqual(['B1-0', 'B1-1', 'B1-2'])
    const rev = await store.query<{ id: string }>('bill_rows', 'bill_id_idx', { lower: ['B1', 0], upper: ['B1', 9] }, { direction: 'prev', limit: 2 })
    expect(rev.map((r) => r.id)).toEqual(['B1-2', 'B1-1'])
    const lim = await store.query<{ id: string }>('bill_rows', 'bill_id_idx', { lower: ['B1', 0], upper: ['B1', 9] }, { limit: 1 })
    expect(lim.map((r) => r.id)).toEqual(['B1-0'])
    await store.putMany('parties', [{ id: 'p1', name_norm: 'abc', phone: '1' }, { id: 'p2', name_norm: 'abc', phone: '2' }, { id: 'p3', name_norm: 'xyz', phone: '3' }])
    expect((await store.query<{ id: string }>('parties', 'name_norm', 'abc')).map((p) => p.id)).toEqual(['p1', 'p2'])
    expect((await store.query<{ id: string }>('parties', 'name_norm', 'abc', { direction: 'prev' })).map((p) => p.id)).toEqual(['p2', 'p1'])
  })

  it('a record without a value for an index is not in that index (a null date is not found by a date range)', async () => {
    const { store } = (await fresh()).db
    await store.putMany('bills', [{ id: 'x1', bill_date: '2026-01-02', deleted_at: null }, { id: 'x2', bill_date: '2026-01-03' }, { id: 'x3', bill_date: '2026-01-01', deleted_at: '2026-02-01' }])
    expect((await store.query<{ id: string }>('bills', 'bill_date', { lower: '2026-01-01', upper: '2026-12-31' })).map((b) => b.id)).toEqual(['x3', 'x1', 'x2'])
    expect((await store.query<{ id: string }>('bills', 'deleted_at', { lower: '0000' })).map((b) => b.id)).toEqual(['x3'])
  })

  it('getAll over primary-key ranges: compound key and string prefix', async () => {
    const { store } = (await fresh()).db
    await store.putMany('bill_revisions', [1, 2, 3].map((revision) => ({ bill_id: 'B1', revision })).concat([{ bill_id: 'B2', revision: 1 }]))
    expect((await store.getAll('bill_revisions', { lower: ['B1', 0], upper: ['B1', Number.MAX_SAFE_INTEGER] })).length).toBe(3)
    await store.putMany('meta', [{ key: 'sync.pullFail.a', value: 1 }, { key: 'sync.pullFail.b', value: 2 }, { key: 'sync.other', value: 3 }])
    const p = 'sync.pullFail'
    expect((await store.getAll<{ key: string }>('meta', { lower: p, upper: `${p}￿` })).map((m) => m.key)).toEqual(['sync.pullFail.a', 'sync.pullFail.b'])
  })

  it('compound keys sort element by element, numbers numerically (negatives, fractions, big), not as text', async () => {
    const { store } = (await fresh()).db
    await store.putMany('bill_revisions', [['B1', 10], ['B1', 9], ['B1', 2], ['A', 100], ['B10', 1], ['B1', -3], ['B1', 0.5], ['B1', 1e21]].map(([bill_id, revision]) => ({ bill_id, revision })))
    expect(await store.getAllKeys('bill_revisions')).toEqual([['A', 100], ['B1', -3], ['B1', 0.5], ['B1', 2], ['B1', 9], ['B1', 10], ['B1', 1e21], ['B10', 1]])
    await store.putMany('bill_rows', [-1, -0.5, 0, 0.5, 2, 10, 1e21].reverse().map((idx) => ({ id: `r${idx}`, bill_id: 'Z', idx })))
    expect((await store.query<{ idx: number }>('bill_rows', 'bill_id_idx', { lower: ['Z', -Infinity === 0 ? 0 : -1e300], upper: ['Z', 1e300] })).map((r) => r.idx)).toEqual([-1, -0.5, 0, 0.5, 2, 10, 1e21])
    await store.putMany('sync_record_state', [{ kind: 'bill', rec_id: 'b' }, { kind: 'bill', rec_id: 'a' }, { kind: 'aaa', rec_id: 'z' }])
    expect(await store.getAllKeys('sync_record_state')).toEqual([['aaa', 'z'], ['bill', 'a'], ['bill', 'b']])
    // a key that is a prefix of another sorts first
    await store.putMany('drafts', [{ id: 'ab' }, { id: 'a' }, { id: 'b' }])
    expect(await store.getAllKeys('drafts')).toEqual(['a', 'ab', 'b'])
  })

  it('mixed key types follow IndexedDB order: numbers, then strings, then arrays', async () => {
    const { store } = (await fresh()).db
    await store.putMany('drafts', [{ id: ['x'] }, { id: 'a' }, { id: 7 }, { id: -2 }, { id: ['a', 1] }, { id: ['a'] }])
    expect(await store.getAllKeys('drafts')).toEqual([-2, 7, 'a', ['a'], ['a', 1], ['x']])
  })

  it('a value holding every JSON-safe type comes back equal', async () => {
    const { store } = (await fresh()).db
    const v = {
      id: 'all', s: 'text', empty: '', uni: 'Rs ₹ 日本語 😀 "quote" \\ back\nline', i: 42, neg: -7, f: 0.1 + 0.2, big: 1e21, small: 1e-9, max: Number.MAX_SAFE_INTEGER,
      t: true, fa: false, n: null, arr: [1, 'two', null, [3, [4]], { five: 5 }], emptyArr: [], emptyObj: {}, nested: { a: { b: { c: ['deep'] } } }
    }
    await store.put('drafts', v)
    expect(await store.get('drafts', 'all')).toEqual(v)
    expect((await store.getAll('drafts'))[0]).toEqual(v)
  })

  it('values that are not JSON-safe are rejected and write nothing', async () => {
    const { store } = (await fresh()).db
    const bad: unknown[] = [{ id: 'a', at: new Date() }, { id: 'a', m: new Map() }, { id: 'a', u: new Uint8Array(2) }, { id: 'a', f: () => 1 }, { id: 'a', x: undefined }, { id: 'a', n: NaN }, { id: 'a', i: Infinity }, { id: 'a', l: [1, undefined] }]
    for (const b of bad) await expect(store.put('drafts', b)).rejects.toThrow(/not JSON-safe/)
    await expect(store.putMany('drafts', [{ id: 'a' }, { id: 'b', x: undefined }])).rejects.toThrow(/not JSON-safe/)
    expect(await store.count('drafts')).toBe(0)
  })

  it('a record without its key is refused', async () => {
    const { store } = (await fresh()).db
    await expect(store.put('drafts', { nope: 1 })).rejects.toBeTruthy()
    expect(await store.count('drafts')).toBe(0)
  })

  it('a transaction commits all its writes, or none when fn throws (error rethrown unchanged)', async () => {
    const { store } = (await fresh()).db
    const out = await store.transaction(['drafts', 'meta'], 'readwrite', async (tx) => {
      await tx.put('drafts', { id: 'd1' })
      const seen = await tx.get('drafts', 'd1') // a read inside sees the write
      await tx.put('meta', { key: 'k', value: seen ? 1 : 0 })
      return 'ok'
    })
    expect(out).toBe('ok')
    expect(await store.get('meta', 'k')).toEqual({ key: 'k', value: 1 })
    const boom = new Error('boom')
    await expect(
      store.transaction(['drafts', 'meta'], 'readwrite', async (tx) => {
        await tx.put('drafts', { id: 'd2' })
        await tx.put('meta', { key: 'k2', value: 1 })
        await tx.delete('drafts', 'd1')
        await tx.clear('meta')
        throw boom
      })
    ).rejects.toBe(boom)
    expect(await store.get('drafts', 'd2')).toBeUndefined()
    expect(await store.get('meta', 'k2')).toBeUndefined()
    expect(await store.get('drafts', 'd1')).toEqual({ id: 'd1' }) // the delete and the clear were rolled back too
    expect(await store.get('meta', 'k')).toEqual({ key: 'k', value: 1 })
  })

  it('a failed write inside a transaction (bad value) rolls back the earlier writes of that transaction', async () => {
    const { store } = (await fresh()).db
    await expect(
      store.transaction(['drafts'], 'readwrite', async (tx) => {
        await tx.put('drafts', { id: 'ok' })
        await tx.put('drafts', { id: 'bad', at: new Date() })
      })
    ).rejects.toThrow(/not JSON-safe/)
    expect(await store.count('drafts')).toBe(0)
  })

  it('overlapping read-write transactions do not interleave and finish in the order they were started', async () => {
    const { store } = (await fresh()).db
    await store.put('meta', { key: 'n', value: 0 })
    const finished: number[] = []
    const bump = (i: number): Promise<void> =>
      store
        .transaction(['meta'], 'readwrite', async (tx) => {
          const cur = await tx.get<{ value: number }>('meta', 'n')
          await tx.put('meta', { key: 'n', value: (cur?.value ?? 0) + 1 })
          await tx.put('meta', { key: `last`, value: i })
        })
        .then(() => void finished.push(i))
    await Promise.all([0, 1, 2, 3, 4].map(bump))
    expect(await store.get('meta', 'n')).toEqual({ key: 'n', value: 5 })
    expect(finished).toEqual([0, 1, 2, 3, 4])
    expect(await store.get('meta', 'last')).toEqual({ key: 'last', value: 4 })
  })

  it('a failed transaction does not block the ones queued behind it', async () => {
    const { store } = (await fresh()).db
    const a = store.transaction(['drafts'], 'readwrite', async () => {
      throw new Error('first fails')
    })
    const b = store.transaction(['drafts'], 'readwrite', (tx) => tx.put('drafts', { id: 'after' }))
    await expect(a).rejects.toThrow('first fails')
    await b
    expect(await store.get('drafts', 'after')).toEqual({ id: 'after' })
  })

  it('a store outside the transaction scope, and an empty scope, are refused', async () => {
    const { store } = (await fresh()).db
    await expect(store.transaction(['drafts'], 'readonly', (tx) => tx.get('meta', 'x'))).rejects.toBeTruthy()
    await expect(store.transaction([], 'readonly', async () => 1)).rejects.toThrow(/at least one store/)
  })

  it('writes in a read-only tab throw "read-only"; reads still work', async () => {
    const { db, writer } = await fresh()
    await db.store.put('drafts', { id: 'a' })
    writer.held = false
    const code = async (p: Promise<unknown>): Promise<string | undefined> => p.then(() => undefined, (e: PhoneDbError) => e.code)
    expect(await code(db.store.put('drafts', { id: 'b' }))).toBe('read-only')
    expect(await code(db.store.putMany('drafts', [{ id: 'b' }]))).toBe('read-only')
    expect(await code(db.store.delete('drafts', 'a'))).toBe('read-only')
    expect(await code(db.store.clear('drafts'))).toBe('read-only')
    expect(await code(db.store.transaction(['drafts'], 'readwrite', async () => 1))).toBe('read-only')
    expect(await db.store.get('drafts', 'a')).toEqual({ id: 'a' })
    expect(await db.store.transaction(['drafts'], 'readonly', (tx) => tx.count('drafts'))).toBe(1)
  })

  it('putMany of 5,000 rows is one batch and every row is readable', async () => {
    const { store } = (await fresh()).db
    const rows = Array.from({ length: 5000 }, (_, i) => ({ id: `r-${String(i).padStart(5, '0')}`, bill_id: `B${i % 50}`, idx: i, note: `row ${i}` }))
    await store.putMany('bill_rows', rows)
    expect(await store.count('bill_rows')).toBe(5000)
    expect(await store.get('bill_rows', 'r-04999')).toEqual(rows[4999])
    expect((await store.getAll('bill_rows')).length).toBe(5000)
    expect((await store.query('bill_rows', 'bill_id_idx', { lower: ['B7', 0], upper: ['B7', 1e9] })).length).toBe(100)
  })
})

describe('SQL store only', () => {
  it('putMany is ONE batch call inside ONE transaction (counted, not timed)', async () => {
    const inner = createNodeExec()
    await ensureSqlSchema(inner)
    const calls: string[] = []
    const exec: SqlExec = {
      run: (s, p) => (calls.push('run'), inner.run(s, p)),
      runMany: (s, r) => (calls.push(`runMany:${r.length}`), inner.runMany(s, r)),
      query: (s, p) => (calls.push('query'), inner.query(s, p)),
      begin: () => (calls.push('begin'), inner.begin()),
      commit: () => (calls.push('commit'), inner.commit()),
      rollback: () => (calls.push('rollback'), inner.rollback())
    }
    const store = createSqlStore(exec, { assertWritable: () => undefined })
    await store.putMany('drafts', Array.from({ length: 5000 }, (_, i) => ({ id: `d${i}` })))
    expect(calls).toEqual(['begin', 'runMany:5000', 'commit'])
    calls.length = 0
    await store.get('drafts', 'd1')
    expect(calls).toEqual(['query']) // a plain read needs no BEGIN
    inner.close()
  })

  it('a record is stored as JSON text with the key and index columns filled', async () => {
    const exec = createNodeExec()
    await ensureSqlSchema(exec)
    const store = createSqlStore(exec, { assertWritable: () => undefined })
    await store.put('parties', { id: 'p1', name_norm: 'abc', phone: '99' })
    const raw = await exec.query<{ k: string; v: string; ix_name_norm: string; ix_phone: string }>('SELECT * FROM "s_parties"')
    expect(raw).toEqual([{ k: encodeKey('p1'), v: '{"id":"p1","name_norm":"abc","phone":"99"}', ix_name_norm: encodeKey('abc'), ix_phone: encodeKey('99') }])
    exec.close()
  })

  it('schema: fresh database reaches the current version; running it again changes nothing; a newer database is refused untouched', async () => {
    const exec = createNodeExec()
    expect(await readUserVersion(exec)).toBe(0)
    expect(await ensureSqlSchema(exec)).toEqual({ from: 0, to: SQL_SCHEMA_VERSION })
    expect(await readUserVersion(exec)).toBe(SQL_SCHEMA_VERSION)
    const tables = (await exec.query<{ name: string }>(`SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name`)).map((t) => t.name)
    expect(tables).toEqual(STORE_NAMES.map((s) => `s_${s}`).sort())
    expect(await ensureSqlSchema(exec)).toEqual({ from: SQL_SCHEMA_VERSION, to: SQL_SCHEMA_VERSION })
    await exec.run('PRAGMA user_version = 99')
    await expect(ensureSqlSchema(exec)).rejects.toMatchObject({ code: 'newer-version' })
    expect(await readUserVersion(exec)).toBe(99)
    exec.close()
  })

  it('schema: a version-1 database upgrades to 2 and keeps its data (add-only steps)', async () => {
    const exec = createNodeExec()
    await ensureSqlSchema(exec, 1)
    expect(await readUserVersion(exec)).toBe(1)
    const v1 = createSqlStore(exec, { assertWritable: () => undefined })
    await v1.put('drafts', { id: 'keep' })
    await ensureSqlSchema(exec)
    expect(await readUserVersion(exec)).toBe(SQL_SCHEMA_VERSION)
    expect(await v1.get('drafts', 'keep')).toEqual({ id: 'keep' })
    await v1.put('price_tabs', { id: 't1', categoryId: 'c1' })
    expect((await v1.query('price_tabs', 'category_id_idx', 'c1')).length).toBe(1)
    expect(SQL_UPGRADE_STEPS.map((s) => s.version)).toEqual([1, 2])
    exec.close()
  })

  it('schema: a failing step is rolled back whole (no half-made tables, version unchanged)', async () => {
    const inner = createNodeExec()
    let n = 0
    const exec: SqlExec = { ...inner, run: (s, p) => (++n === 3 ? Promise.reject(new Error('disk full')) : inner.run(s, p)) }
    await expect(ensureSqlSchema(exec)).rejects.toThrow('disk full')
    expect(await readUserVersion(inner)).toBe(0)
    expect(await inner.query(`SELECT name FROM sqlite_master WHERE type = 'table'`)).toEqual([])
    inner.close()
  })

  it('a batch with one keyless record writes nothing', async () => {
    const exec = createNodeExec()
    await ensureSqlSchema(exec)
    const store = createSqlStore(exec, { assertWritable: () => undefined })
    await expect(store.putMany('drafts', [{ id: 'a' }, { nope: 1 }])).rejects.toBeTruthy()
    expect(await store.count('drafts')).toBe(0)
    exec.close()
  })

  it('keys with a control character are refused', async () => {
    const exec = createNodeExec()
    await ensureSqlSchema(exec)
    const store = createSqlStore(exec, { assertWritable: () => undefined })
    await expect(store.put('drafts', { id: 'a\u0000b' })).rejects.toThrow(/not a valid key/)
    exec.close()
  })
})

// ---------------------------------------------------------------------------------------------------------------------
// (e) backup format parity and (f) repo-level smoke, on both stores
// ---------------------------------------------------------------------------------------------------------------------

let ids = 0
function input(name: string, rows = [row('widget', '2', '50')]): SaveBillInput {
  rows = rows.map((r, i) => ({ ...r, id: `row-${name}-${i}` })) // the fixture's own ids come from a global counter: pin them so both stores see the same data
  const b = createEmptyBill({ branchId: 'x', formatId: 'non_gst', billDate: '2026-10-21', newId: () => `id-${++ids}` })
  return {
    bill: { id: `bill-${name}`, party: { name, phone: '9', address: 'a', transport: '' }, formatId: b.formatId, extraCols: [], paperOverride: null, billDate: b.billDate, rows }
  }
}

async function seed(db: PhoneDb): Promise<void> {
  let tick = 0
  const now = () => new Date(Date.UTC(2026, 9, 21, 10, 0, tick++))
  let n = 0
  const newId = () => `gen-${++n}`
  await setMetaValue(db, 'branch_id', 'branch-phone')
  await setMetaValue(db, 'po_prefix', 'PH-')
  await setSetting(db, 'theme', 'dark')
  await saveBill(db, input('Alpha'), { now, newId, ...withOutbox({ now }) })
  await saveBill(db, input('Beta', [row('bolt', '5', '12.50'), row('nut', '1', '3')]), { now, newId, ...withOutbox({ now }) })
  await saveBill(db, { bill: { ...input('Alpha').bill }, expectedRevision: 1 }, { now, newId, ...withOutbox({ now }) }) // revision 2 of the same bill
}

const opts = (): { now: () => Date; newId: () => string } => {
  let tick = 0
  let n = 0
  return { now: () => new Date(Date.UTC(2026, 9, 21, 10, 0, tick++)), newId: () => `gen-${++n}` }
}

/** Every store's rows, with the two bookkeeping meta rows an export / import writes itself left out. */
async function dump(db: PhoneDb): Promise<Record<string, unknown[]>> {
  const out: Record<string, unknown[]> = {}
  for (const s of STORE_NAMES) {
    const rows = await db.store.getAll<{ key?: string }>(s)
    out[s] = s === 'meta' ? rows.filter((r) => !/^last_(export|import)_at$/.test(String(r.key))) : rows
  }
  return out
}

describe('backup format parity (IndexedDB <-> SQL)', () => {
  it('a backup from the IndexedDB store imports into the SQL store and back with identical rows', async () => {
    const a = await (open.indexeddb as () => Promise<Driver>)()
    const b = await (open.sqlite as () => Promise<Driver>)()
    const c = await (open.indexeddb as () => Promise<Driver>)()
    opened.push(a, b, c)
    await seed(a.db)
    const before = await dump(a.db)
    expect(before.bills?.length).toBe(2)
    expect(before.bill_revisions?.length).toBe(3)

    const exp1 = await exportBackup(a.db, { appVersion: '0.1.65', now: () => new Date('2026-10-22T00:00:00Z') })
    const text1 = await exp1.blob.text()
    await importBackup(b.db, text1)
    expect(await dump(b.db)).toEqual(before)

    const exp2 = await exportBackup(b.db, { appVersion: '0.1.65', now: () => new Date('2026-10-22T00:00:00Z') })
    const text2 = await exp2.blob.text()
    // the exported file's rows match store by store (the file lists stores in the same fixed order)
    const bookkeeping = (st: Record<string, unknown[]>): Record<string, unknown[]> => ({ ...st, meta: (st.meta ?? []).filter((r) => !/^last_(export|import)_at$/.test(String((r as { key?: string }).key))) })
    expect(bookkeeping((await parseBackup(text2)).stores as Record<string, unknown[]>)).toEqual(bookkeeping((await parseBackup(text1)).stores as Record<string, unknown[]>))
    await importBackup(c.db, text2)
    expect(await dump(c.db)).toEqual(before)
  })

  it('a backup keeps the local secret.* settings on the SQL store, like on IndexedDB', async () => {
    const a = await (open.indexeddb as () => Promise<Driver>)()
    const b = await (open.sqlite as () => Promise<Driver>)()
    opened.push(a, b)
    await seed(a.db)
    const file = await (await exportBackup(a.db, { appVersion: '0.1.65' })).blob.text()
    await b.db.store.put('settings', { key: 'secret.session', value: 'keep-me' })
    await importBackup(b.db, file)
    expect(await b.db.store.get('settings', 'secret.session')).toEqual({ key: 'secret.session', value: 'keep-me' })
  })

  it('a damaged record in a backup aborts the whole import on the SQL store and changes nothing', async () => {
    const b = await (open.sqlite as () => Promise<Driver>)()
    opened.push(b)
    await b.db.store.put('drafts', { id: 'mine' })
    const bad = JSON.stringify({ format: 'quot3-phone-backup', format_version: 2, app_version: '0.1.65', exported_at: '2026-10-22T00:00:00.000Z', stores: { drafts: [{ id: 'x' }, { no_key: true }] } })
    await expect(importBackup(b.db, bad)).rejects.toMatchObject({ code: 'bad-backup' })
    expect(await b.db.store.getAllKeys('drafts')).toEqual(['mine'])
  })
})

describe('repo smoke: saveBill + outbox row + PO counter give the same result on both stores', () => {
  it('same results, same rows', async () => {
    const results: Record<string, unknown> = {}
    for (const name of ['indexeddb', 'sqlite']) {
      const d = await (open[name] as () => Promise<Driver>)()
      opened.push(d)
      await seed(d.db)
      const o = opts()
      const extra = await saveBill(d.db, input('Gamma'), { ...o, ...withOutbox({ now: o.now }) })
      results[name] = {
        extra,
        po: await getMetaValue(d.db, 'po_counter'),
        bill: await getBill(d.db, 'bill-Alpha'),
        revisions: await listRevisions(d.db, 'bill-Alpha'),
        outbox: (await listPending(d.db)).map((r) => ({ ...r })),
        all: await dump(d.db)
      }
    }
    expect(results.sqlite).toEqual(results.indexeddb)
    expect((results.sqlite as { po: number }).po).toBe(3)
    expect((results.sqlite as { outbox: unknown[] }).outbox.length).toBeGreaterThan(0)
  })

  it('a save aborted by a throwing inTx leaves no bill, no outbox row and no PO gap on either store', async () => {
    for (const name of ['indexeddb', 'sqlite']) {
      const d = await (open[name] as () => Promise<Driver>)()
      opened.push(d)
      await seed(d.db)
      const poBefore = await getMetaValue(d.db, 'po_counter')
      const pendingBefore = (await listPending(d.db)).length
      const o = opts()
      await expect(saveBill(d.db, input('Doomed'), { ...o, inTx: async (tx) => { await tx.put('sync_outbox', { id: 'ghost' }); throw new Error('abort') } })).rejects.toThrow('abort')
      expect(await d.db.store.get('bills', 'bill-Doomed')).toBeUndefined()
      expect(await d.db.store.get('sync_outbox', 'ghost')).toBeUndefined()
      expect((await listPending(d.db)).length).toBe(pendingBefore)
      expect(await getMetaValue(d.db, 'po_counter')).toBe(poBefore)
      const ok = await saveBill(d.db, input('Fine'), { ...o, ...withOutbox({ now: o.now }) })
      expect(ok.poSeq).toBe((poBefore as number) + 1)
    }
  })
})

describe('SQL driver source scan', () => {
  it('sqlStore.ts and schema.ts import nothing native, from Node, main, electron, capacitor or supabase', async () => {
    const { readFileSync } = await import('node:fs')
    const { resolve } = await import('node:path')
    for (const f of ['sqlStore.ts', 'schema.ts']) {
      const src = readFileSync(resolve(__dirname, '../data/sqlite', f), 'utf8')
      const specs = [...src.matchAll(/(?:from|import)\s+['"]([^'"]+)['"]/g)].map((m) => m[1] as string)
      for (const s of specs) {
        expect(s.startsWith('./') || s.startsWith('../'), `${f} imports ${s}`).toBe(true)
        expect(/main|electron|node:|supabase|capacitor|better-sqlite3|nodeExec/i.test(s)).toBe(false)
      }
    }
  })
})

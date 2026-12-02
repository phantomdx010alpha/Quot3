import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb'
import { describe, expect, it } from 'vitest'
import { PhoneDbError, openPhoneDb, getRecord, putRecord, countRecords, type PhoneDb } from '../data/db'
import { assertJsonSafe } from '../data/idbStore'

// Browsers have `IDBKeyRange` as a global; the in-memory fake does not install one, so this file does (tests only).
;(globalThis as { IDBKeyRange?: unknown }).IDBKeyRange = IDBKeyRange
const fresh = (o: { writer?: { held: boolean }; jsonSafe?: boolean } = {}): Promise<PhoneDb> => openPhoneDb({ factory: new IDBFactory(), ...o })
const row = (bill_id: string, idx: number) => ({ id: `${bill_id}-${idx}`, bill_id, idx })

describe('PhoneStore over IndexedDB (Phase 300)', () => {
  it('get / put / putMany / delete / count / clear / getAll / getAllKeys', async () => {
    const { store } = await fresh()
    expect(await store.get('drafts', 'a')).toBeUndefined()
    await store.put('drafts', { id: 'a', n: 1 })
    await store.putMany('drafts', [{ id: 'b', n: 2 }, { id: 'c', n: 3 }])
    expect(await store.count('drafts')).toBe(3)
    expect(await store.get('drafts', 'b')).toEqual({ id: 'b', n: 2 })
    expect(await store.getAllKeys('drafts')).toEqual(['a', 'b', 'c'])
    expect((await store.getAll<{ id: string }>('drafts')).map((d) => d.id)).toEqual(['a', 'b', 'c'])
    expect((await store.getAll<{ id: string }>('drafts', { lower: 'b' })).map((d) => d.id)).toEqual(['b', 'c'])
    await store.delete('drafts', 'a')
    expect(await store.count('drafts')).toBe(2)
    await store.clear('drafts')
    expect(await store.count('drafts')).toBe(0)
  })

  it('query: exact index match, compound range, direction and limit', async () => {
    const { store } = await fresh()
    await store.putMany('bill_rows', [row('B1', 2), row('B1', 0), row('B1', 1), row('B2', 0), row('A9', 5)])
    const rows = await store.query<{ id: string }>('bill_rows', 'bill_id_idx', { lower: ['B1', 0], upper: ['B1', Number.MAX_SAFE_INTEGER] })
    expect(rows.map((r) => r.id)).toEqual(['B1-0', 'B1-1', 'B1-2'])
    const rev = await store.query<{ id: string }>('bill_rows', 'bill_id_idx', { lower: ['B1', 0], upper: ['B1', 9] }, { direction: 'prev', limit: 2 })
    expect(rev.map((r) => r.id)).toEqual(['B1-2', 'B1-1'])
    const lim = await store.query<{ id: string }>('bill_rows', 'bill_id_idx', { lower: ['B1', 0], upper: ['B1', 9] }, { limit: 1 })
    expect(lim.map((r) => r.id)).toEqual(['B1-0'])
    await store.putMany('parties', [{ id: 'p1', name_norm: 'abc', phone: '1' }, { id: 'p2', name_norm: 'abc', phone: '2' }, { id: 'p3', name_norm: 'xyz', phone: '3' }])
    expect((await store.query<{ id: string }>('parties', 'name_norm', 'abc')).map((p) => p.id)).toEqual(['p1', 'p2'])
  })

  it('getAll over primary-key ranges: compound key and string prefix', async () => {
    const { store } = await fresh()
    await store.putMany('bill_revisions', [1, 2, 3].map((revision) => ({ bill_id: 'B1', revision })).concat([{ bill_id: 'B2', revision: 1 }]))
    expect((await store.getAll('bill_revisions', { lower: ['B1', 0], upper: ['B1', Number.MAX_SAFE_INTEGER] })).length).toBe(3)
    await store.putMany('meta', [{ key: 'sync.pullFail.a', value: 1 }, { key: 'sync.pullFail.b', value: 2 }, { key: 'sync.other', value: 3 }])
    const p = 'sync.pullFail'
    expect((await store.getAll<{ key: string }>('meta', { lower: p, upper: `${p}￿` })).map((m) => m.key)).toEqual(['sync.pullFail.a', 'sync.pullFail.b'])
  })

  it('a transaction commits all its writes, or none when fn throws (error rethrown unchanged)', async () => {
    const { store } = await fresh()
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
        throw boom
      })
    ).rejects.toBe(boom)
    expect(await store.get('drafts', 'd2')).toBeUndefined()
    expect(await store.get('meta', 'k2')).toBeUndefined()
    expect(await store.count('drafts')).toBe(1)
  })

  it('two overlapping read-write transactions do not interleave', async () => {
    const { store } = await fresh()
    await store.put('meta', { key: 'n', value: 0 })
    const bump = (): Promise<void> =>
      store.transaction(['meta'], 'readwrite', async (tx) => {
        const cur = await tx.get<{ value: number }>('meta', 'n')
        await tx.put('meta', { key: 'n', value: (cur?.value ?? 0) + 1 })
      })
    await Promise.all([bump(), bump(), bump(), bump(), bump()])
    expect(await store.get('meta', 'n')).toEqual({ key: 'n', value: 5 })
  })

  it('a store outside the transaction scope, and an empty scope, are refused', async () => {
    const { store } = await fresh()
    await expect(store.transaction(['drafts'], 'readonly', (tx) => tx.get('meta', 'x'))).rejects.toBeTruthy()
    await expect(store.transaction([], 'readonly', async () => 1)).rejects.toThrow(/at least one store/)
  })

  it('writes in a read-only tab throw "read-only"; reads still work', async () => {
    const writer = { held: true }
    const db = await fresh({ writer })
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

  it('the old helpers now run over the store and behave as before', async () => {
    const writer = { held: true }
    const db = await fresh({ writer })
    await putRecord(db, 'drafts', { id: 'x' })
    expect(await getRecord(db, 'drafts', 'x')).toEqual({ id: 'x' })
    expect(await countRecords(db, 'drafts')).toBe(1)
    writer.held = false
    await expect(putRecord(db, 'drafts', { id: 'y' })).rejects.toMatchObject({ code: 'read-only' })
  })
})

describe('JSON-safe guard', () => {
  const bad: [string, unknown][] = [
    ['Date', { a: new Date() }],
    ['Map', { a: new Map() }],
    ['Set', { a: new Set() }],
    ['typed array', { a: new Uint8Array(2) }],
    ['function', { a: () => 1 }],
    ['undefined field', { a: undefined }],
    ['NaN', { a: NaN }],
    ['nested array undefined', { a: [1, undefined] }]
  ]
  it.each(bad)('assertJsonSafe rejects %s', (_n, v) => {
    expect(() => assertJsonSafe(v)).toThrow(/not JSON-safe/)
  })
  it('accepts plain data', () => {
    expect(() => assertJsonSafe({ a: 1, b: 'x', c: null, d: [true, { e: 0 }] })).not.toThrow()
  })
  it('the store rejects bad values when jsonSafe is on, and writes nothing', async () => {
    const { store } = await fresh({ jsonSafe: true })
    await expect(store.put('drafts', { id: 'a', at: new Date() })).rejects.toThrow(/not JSON-safe/)
    await expect(store.putMany('drafts', [{ id: 'a' }, { id: 'b', x: undefined }])).rejects.toThrow(/not JSON-safe/)
    expect(await store.count('drafts')).toBe(0)
  })
  it('the vault key row (settings "secret.*") is the one named exception', async () => {
    const { store } = await fresh({ jsonSafe: true })
    await expect(store.put('settings', { key: 'secret.syncVaultKey', value: new Uint8Array(2) })).resolves.toBeUndefined()
    await expect(store.put('settings', { key: 'theme', value: new Uint8Array(2) })).rejects.toThrow(/not JSON-safe/)
  })
  it('is off by default (production behaviour unchanged)', async () => {
    const { store } = await fresh()
    await expect(store.put('drafts', { id: 'a', at: new Date() })).resolves.toBeUndefined()
  })
})

describe('source scan', () => {
  it('store.ts and idbStore.ts import nothing from main / electron / node', () => {
    for (const f of ['store.ts', 'idbStore.ts']) {
      const src = readFileSync(resolve(__dirname, '../data', f), 'utf8')
      const specs = [...src.matchAll(/(?:from|import)\s+['"]([^'"]+)['"]/g)].map((m) => m[1] as string)
      for (const s of specs) {
        expect(s.startsWith('./'), `${f} imports ${s}`).toBe(true)
        expect(/main|electron|node:|supabase|capacitor|sqlite/i.test(s)).toBe(false)
      }
    }
  })
})

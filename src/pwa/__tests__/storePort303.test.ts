import { IDBFactory, IDBKeyRange } from 'fake-indexeddb'
import { describe, expect, it } from 'vitest'
import '../../shared/format'
import { row } from '../../shared/__fixtures__/bills'
import { OUTBOX_MAX_ATTEMPTS } from '../../shared/sync/outbox'
import { openPhoneDb, type PhoneDb } from '../data/db'
import { setMetaValue } from '../data/metaRepo'
import { saveBill } from '../data/billsRepo'
import type { StoreTx } from '../data/store'
import { enqueueManyTx, listFailed, listPending, markAttempt, outboxCounts, retryFailed, settleTx, withOutbox } from '../sync/outbox'
import { countStates, getState, getStateTx, listStates, putStateTx } from '../sync/recordState'
import { getRaw, listPullFails, putPullFail, removePullFail, setRawTx } from '../sync/syncMeta'
import { countAside, listAside, putAsideTx } from '../sync/aside'
import { encodeLocal, listLocalHashes } from '../sync/encode'

;(globalThis as { IDBKeyRange?: unknown }).IDBKeyRange = IDBKeyRange

async function freshDb(): Promise<PhoneDb> {
  const db = await openPhoneDb({ factory: new IDBFactory() })
  await setMetaValue(db, 'branch_id', 'branch-phone')
  await setMetaValue(db, 'po_prefix', 'PH-')
  return db
}
const st = (recId: string, v = 1) => ({ kind: 'bill', recId, baseVersion: v, baseHash: 'h', serverSeq: v, syncedAt: null })
const bill = (id: string) => ({ bill: { id, party: { name: 'Sync Co', phone: '', address: '', transport: '' }, formatId: 'non_gst', extraCols: [], paperOverride: null, billDate: '2026-12-02', rows: [row('widget', '2', '50')] } })

describe('Phase 303: outbox over the store', () => {
  it('enqueueManyTx (store tx) queues once, replaces on repeat (n counts), as ONE putMany', async () => {
    const db = await freshDb()
    const items = [{ kind: 'bill' as const, recId: 'a', op: 'upsert' as const, revision: 1 }, { kind: 'party' as const, recId: 'p', op: 'upsert' as const, revision: 0 }]
    await db.store.transaction(['sync_outbox'], 'readwrite', (tx) => enqueueManyTx(tx, items, '2026-12-02T00:00:00Z'))
    await db.store.transaction(['sync_outbox'], 'readwrite', (tx) => enqueueManyTx(tx, items, '2026-12-02T00:00:01Z'))
    const rows = await listPending(db)
    expect(rows.map((r) => `${r.kind}:${r.n}`)).toEqual(['party:2', 'bill:2']) // parties before bills
    let putMany = 0, put = 0
    await db.store.transaction(['sync_outbox'], 'readwrite', async (tx) => {
      const spy: StoreTx = { ...tx, put: (s, v) => { put++; return tx.put(s, v) }, putMany: (s, v) => { putMany++; return tx.putMany(s, v) } }
      await enqueueManyTx(spy, Array.from({ length: 300 }, (_, i) => ({ kind: 'bill' as const, recId: `x${i}`, op: 'upsert' as const, revision: 1 })), 'z')
    })
    expect(putMany).toBe(1)
    expect(put).toBe(0)
    expect((await outboxCounts(db)).pending).toBe(302)
  })

  it('enqueueManyTx queues a record with its revision', async () => {
    const db = await freshDb()
    await db.store.transaction(['sync_outbox'], 'readwrite', (tx) => enqueueManyTx(tx, [{ kind: 'bill', recId: 'r1', op: 'upsert', revision: 2 }], 't'))
    expect((await listPending(db)).map((r) => r.id)).toEqual(['bill:r1'])
  })

  it('markAttempt fails a row after the cap, retryFailed puts it back; a replaced row is not touched', async () => {
    const db = await freshDb()
    await db.store.transaction(['sync_outbox'], 'readwrite', (tx) => enqueueManyTx(tx, [{ kind: 'bill', recId: 'b', op: 'upsert', revision: 1 }], 't'))
    const r = (await listPending(db))[0]!
    expect(await markAttempt(db, { id: r.id, n: r.n + 5 }, 'stale')).toBeNull()
    let state: string | null = 'pending'
    for (let i = 0; i < OUTBOX_MAX_ATTEMPTS; i++) state = await markAttempt(db, r, 'x'.repeat(400))
    expect(state).toBe('failed')
    const failed = await listFailed(db)
    expect(failed).toHaveLength(1)
    expect(failed[0]!.lastError).toHaveLength(300)
    expect(await retryFailed(db)).toBe(1)
    expect(await listFailed(db)).toHaveLength(0)
    expect((await listPending(db))[0]!.attempts).toBe(0)
  })

  it('settle only removes the row that was sent; a throw after the state write rolls everything back (a failed push leaves the row)', async () => {
    const db = await freshDb()
    await saveBill(db, bill('b1'), { ...withOutbox(), now: () => new Date('2026-12-02T10:00:00Z') })
    const sent = (await listPending(db))[0]!
    await expect(db.store.transaction(['sync_record_state', 'sync_outbox'], 'readwrite', async (tx) => {
      await putStateTx(tx, st('b1'))
      await settleTx(tx, sent)
      throw new Error('boom')
    })).rejects.toThrow('boom')
    expect(await listPending(db)).toHaveLength(1)
    expect(await getState(db, 'bill', 'b1')).toBeUndefined()
    // a newer change replaced the row while the push was in flight: the old `n` must not remove it
    await saveBill(db, bill('b1'), { ...withOutbox(), now: () => new Date('2026-12-02T10:00:05Z') })
    await db.store.transaction(['sync_record_state', 'sync_outbox'], 'readwrite', async (tx) => { await putStateTx(tx, st('b1')); await settleTx(tx, sent) })
    expect(await listPending(db)).toHaveLength(1)
    const latest = (await listPending(db))[0]!
    await db.store.transaction(['sync_outbox'], 'readwrite', (tx) => settleTx(tx, latest))
    expect(await listPending(db)).toHaveLength(0)
  })
})

describe('Phase 303: record state, sync meta, aside, encode over the store', () => {
  it('record state: put/get in a tx, per-kind range list, count', async () => {
    const db = await freshDb()
    await db.store.transaction(['sync_record_state'], 'readwrite', async (tx) => { await putStateTx(tx, st('b1')); await putStateTx(tx, { ...st('p1'), kind: 'party' }) })
    await db.store.transaction(['sync_record_state'], 'readwrite', (tx) => putStateTx(tx, st('b2', 4)))
    expect((await listStates(db, 'bill')).map((s) => s.recId)).toEqual(['b1', 'b2'])
    expect(await countStates(db)).toBe(3)
    expect((await db.store.transaction(['sync_record_state'], 'readonly', (tx) => getStateTx(tx, 'bill', 'b2')))?.baseVersion).toBe(4)
  })

  it('sync meta: raw values, pull-fail prefix list and removal', async () => {
    const db = await freshDb()
    await db.store.transaction(['meta'], 'readwrite', (tx) => setRawTx(tx, 'sync.compare_done', 'now'))
    expect(await getRaw(db, 'sync.compare_done', null)).toBe('now')
    await putPullFail(db, 'bill', 'b1', { attempts: 1, held: false, error: 'e', payloadHash: 'h', raw: {} })
    await putPullFail(db, 'party', 'p.1', { attempts: 2, held: true, error: 'e', payloadHash: 'h', raw: {} })
    expect((await listPullFails(db)).map((f) => `${f.kind}/${f.recId}`).sort()).toEqual(['bill/b1', 'party/p.1'])
    await removePullFail(db, 'bill', 'b1')
    expect(await listPullFails(db)).toHaveLength(1)
  })

  it('aside keeps the HIGHER version', async () => {
    const db = await freshDb()
    const row1 = { kind: 'bill', recId: 'z', version: 5, minReaderVer: 9, payloadJson: '{}', seenAt: 's' }
    await db.store.transaction(['sync_aside'], 'readwrite', async (tx) => { await putAsideTx(tx, row1); await putAsideTx(tx, { ...row1, version: 3 }) })
    expect((await listAside(db))[0]!.version).toBe(5)
    expect(await countAside(db)).toEqual({ total: 1, bills: 1 })
  })

  it('encodeLocal / listLocalHashes read through the store and agree', async () => {
    const db = await freshDb()
    const { id } = await saveBill(db, bill('b9'), { now: () => new Date('2026-12-02T10:00:00Z') })
    const o = { offsetMs: null, appVer: 't' }
    const enc = await encodeLocal(db, 'bill', id, o)
    expect(enc?.recId).toBe(id)
    expect(await encodeLocal(db, 'bill', 'missing', o)).toBeNull()
    const hashes = await listLocalHashes(db, 'bill', o)
    expect(hashes).toEqual([{ recId: id, hash: enc!.payloadHash, deleted: false, revision: 1 }])
  })
})

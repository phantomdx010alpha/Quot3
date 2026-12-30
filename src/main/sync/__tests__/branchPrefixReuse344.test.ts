import { afterEach, describe, expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import { createSim, billInput, U, SIM_KEY, type Sim, type SimBranchV2 } from './sharedSim'
import { InMemorySharedTransport } from '../sharedTransport'
import { encodeRecord, asideEnvelopeJson } from '../../../shared/sync/codecV2'

/** 0.1.88: a seat set up again gets a NEW branch id with the OLD PO prefix; its bills must still arrive. */
const sims: Sim[] = []
afterEach(() => sims.splice(0).forEach((s) => s.close()))

/** Seat 2 is set up again (takeover) under a new branch id, same prefix, and sends one bill. */
async function reinstallAndSend(s: Sim, old: SimBranchV2, billId: string): Promise<{ newBranch: string; rec: ReturnType<typeof encodeRecord> }> {
  const t = new InMemorySharedTransport(s.server)
  await t.signIn({ email: 'seat2@example.com', password: 'pw2' })
  const newBranch = randomUUID()
  await t.activate({ license: SIM_KEY, branchId: newBranch, name: 'Rahul', poPrefix: 'BB', device: 'Phone', takeover: true })
  old.bills.save(billInput(billId, '3'))
  const { syncState: _s, ...bill } = old.billRepo.getRecord(billId) as unknown as Record<string, unknown>
  const rows = old.billRepo.getRows(billId)
  const rec = encodeRecord({ kind: 'bill', recId: billId, data: { bill: { ...(bill as Record<string, unknown>), branchId: newBranch, poSeq: 50, poNumber: 'BB50' }, rows }, deleted: false, editedAt: '2026-10-12T10:00:00.000Z', appVer: '1.0.0' })
  await t.push({ license: SIM_KEY, branchId: newBranch, items: [{ ...rec, baseVersion: 0 }] })
  return { newBranch, rec }
}

async function setup(aPulls = true): Promise<{ s: Sim; a: SimBranchV2; b: SimBranchV2 }> {
  const s = await createSim(); sims.push(s)
  const [a, b] = [s.bs[0]!, s.bs[1]!]
  b.bills.save(billInput(U('old-bill'), '1'))
  await b.push.runOnce()
  if (aPulls) await a.pull.runOnce() // A now remembers branch BB
  else a.repo.insertBranch({ id: b.id, name: 'Branch BB', poPrefix: 'BB', createdAt: '2026-10-12T10:00:00.000Z' }) // remembered before this app start
  return { s, a, b }
}

describe('a re-used PO prefix', () => {
  it('a bill from the new branch arrives; the old branch and its bill stay', async () => {
    const { s, a, b } = await setup()
    const oldNumber = a.q('SELECT po_number AS n FROM bills WHERE id = ?', U('old-bill'))
    const { newBranch } = await reinstallAndSend(s, b, U('new-bill'))
    expect(await a.pull.runOnce()).toMatchObject({ applied: 1, failed: 0 })
    expect(a.q('SELECT po_prefix AS p FROM branches WHERE id = ?', newBranch)).toEqual([{ p: 'BB' }])
    expect(a.q<{ p: string }>('SELECT po_prefix AS p FROM branches WHERE id = ?', b.id)[0]!.p).toMatch(/^BB~/)
    expect(a.q('SELECT po_number AS n FROM bills WHERE id = ?', U('old-bill'))).toEqual(oldNumber)
    expect(a.q('SELECT po_number AS n FROM bills WHERE id = ?', U('new-bill'))).toEqual([{ n: 'BB50' }])
  })

  it('a bill already set aside comes back on the next run, before the branch list is known', async () => {
    const { s, a, b } = await setup(false) // A's pull worker has not run yet: this is an app start
    const { newBranch, rec } = await reinstallAndSend(s, b, U('stuck-bill'))
    const raw = { kind: 'bill', recId: rec.recId, version: 1, serverSeq: 99, payload: rec.payload, schemaVer: rec.schemaVer, minReaderVer: rec.minReaderVer, appVer: rec.appVer, editedAt: rec.editedAt, deleted: false }
    a.records.putAside({ kind: 'bill', recId: rec.recId, version: 1, minReaderVer: 1, payloadJson: asideEnvelopeJson(raw), seenAt: '2026-10-12T10:00:00.000Z' })
    a.records.putState({ kind: 'bill', recId: rec.recId, baseVersion: 1, baseHash: rec.payloadHash, serverSeq: 99, syncedAt: null })
    a.sync.set('shared.cursor', '1000000') // nothing new to pull: only the retry can bring it back
    await a.pull.runOnce()
    expect(a.records.asideCount()).toBe(0)
    expect(a.q('SELECT branch_id AS id FROM bills WHERE id = ?', U('stuck-bill'))).toEqual([{ id: newBranch }])
  })
})

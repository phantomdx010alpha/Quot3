import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createSim, SIM_KEY, silent, type Sim } from '../../sync/__tests__/sharedSim'
import { InMemorySharedTransport } from '../../sync/sharedTransport'
import { createPushWorkerV2 } from '../../sync/pushWorkerV2'
import { openFintrayDb, type FintrayDb } from '../db/open'
import { storeTxn } from '../db/ingest'
import { reparseAll } from '../db/reparse'
import * as repo from '../db/repo'
import * as sql from '../db/syncRepo'
import { createFintraySync } from '../sync'
import { decodeRecord, encodeRecord, MIN_READER_VER_BY_KIND, RECORD_KINDS } from '../../../shared/sync/codecV2'
import { fintrayRecordId, fintrayTxnBody, FINTRAY_KINDS } from '../../../shared/fintray/syncRecords'
import type { ParsedTxn } from '../../../shared/fintray/types'

// Phase 323: two virtual PCs, each with a real fintray.db, over the in-memory shared server (no real Supabase). Invented data only.
const sims: Sim[] = []
const dbs: FintrayDb[] = []
afterEach(() => { sims.splice(0).forEach((s) => s.close()); dbs.splice(0).forEach((d) => d.close()) })

const T = Date.UTC(2026, 9, 12, 9, 0, 0)
const parsed = (refId: string | null, over: Partial<ParsedTxn> = {}): ParsedTxn => ({
  template: 'test', direction: 'credit', kind: 'UPI', amountPaise: 12_345, occurredAt: T, timeSource: 'body', accountLast4: '1234', counterparty: 'Invented Traders',
  counterpartyAcct: '999900001111', counterpartyBank: 'Example Bank', counterpartyIfsc: 'EXMP0000001', refId, origRefId: null, balancePaise: 50_000, combinedPaise: null,
  narration: 'invented', status: 'completed', parseStatus: 'ok', ...over
} as ParsedTxn)

async function world() {
  const sim = await createSim(); sims.push(sim)
  sim.server.setFintrayAllowed(sim.orgId, 2, true)
  const pcs = []
  for (const [i, b] of sim.bs.entries()) {
    const db = openFintrayDb(':memory:'); dbs.push(db)
    const transport = new InMemorySharedTransport(sim.server)
    await transport.signIn({ email: `seat${i + 1}@example.com`, password: `pw${i + 1}` })
    const creds = { license: SIM_KEY, branchId: b.id }
    const state = { share: true, kicks: 0, applied: [] as number[] }
    const engine = createFintraySync({
      db, share: () => state.share, mailUser: () => 'owner@example.com', orgId: () => sim.orgId, outbox: b.outboxRepo, records: b.records,
      kickPush: () => { state.kicks++ }, offsetMs: () => 0, appVer: '1.0.0', onApplied: (ids) => state.applied.push(...ids), now: () => sim.clock.t, log: (e, d) => { if (process.env.FT_DEBUG) console.log(e, JSON.stringify(d)) }
    })
    const push = createPushWorkerV2({
      outbox: b.outboxRepo, bills: b.billRepo, revisions: b.repo, records: b.records, sync: b.sync, fintray: engine,
      connect: async () => ({ transport, creds }), appVer: '1.0.0', newId: () => randomUUID(), log: silent
    })
    const mail = (id: string, p: ParsedTxn): number => {
      const emailId = repo.insertEmail(db, {
        accountKey: 'owner@example.com', folder: 'INBOX', uid: null, uidvalidity: null, messageId: `<${id}-${i}>`, sha256: id, receivedAt: T, from: 'alerts@bank.example',
        subject: 'invented', authResult: 'pass', bodyText: 'invented', raw: null, class: 'txn', parseStatus: 'ok', parserVersion: 1, now: T
      })
      return storeTxn(db, emailId, p, T).txnId
    }
    const round = async (): Promise<void> => { await engine.pull({ transport, creds, offsetMs: 0 }); await push.runOnce() }
    pcs.push({ db, engine, push, round, mail, state, transport, creds, b })
  }
  const [a, b] = pcs as [(typeof pcs)[number], (typeof pcs)[number]]
  const server = () => sim.server.records(sim.orgId)
  return { sim, a, b, server }
}
const rows = (db: FintrayDb) => repo.listTxns(db, { includeHidden: true, includeDup: true }).rows

describe('Phase 323 - records', () => {
  it('both kinds are known, readable by reader 1, and an id depends only on org, mailbox and identity', () => {
    for (const k of FINTRAY_KINDS) { expect(RECORD_KINDS).toContain(k); expect(MIN_READER_VER_BY_KIND[k]).toBe(1) }
    expect(fintrayRecordId('o', 'A@x.com', 'ref:1:credit')).toBe(fintrayRecordId('o', 'a@x.com', 'ref:1:credit'))
    expect(fintrayRecordId('o', 'a@x.com', 'ref:1:credit')).not.toBe(fintrayRecordId('p', 'a@x.com', 'ref:1:credit'))
  })
  it('a delete cannot be encoded or read, and money must be whole paise', () => {
    const recId = fintrayRecordId('o', 'a', 'ref:1:credit')
    const txn = fintrayTxnBody({ recId, direction: 'credit', kind: 'UPI', amountPaise: 100, occurredAt: T, receivedAt: T, accountLast4: null, counterparty: null, counterpartyBank: null, refId: '1', balancePaise: null, status: 'completed', narration: null, dupOf: null, reversalOf: null, parserVersion: 1 })
    const base = { kind: 'fintray_txn' as const, recId, editedAt: 'x', appVer: '1' }
    expect(() => encodeRecord({ ...base, data: { txn }, deleted: true })).toThrow(/permanent/)
    expect(() => encodeRecord({ ...base, data: { txn: { ...txn, amountPaise: 1.5 } }, deleted: false })).toThrow()
    const e = encodeRecord({ ...base, data: { txn }, deleted: false })
    expect(decodeRecord({ kind: e.kind, recId, version: 1, payload: { ...e.payload, deleted: true }, schemaVer: 1, minReaderVer: 1 }).outcome).toBe('invalid')
  })
})

describe('Phase 323 - sharing between two PCs', () => {
  it('OFF sends and receives nothing', async () => {
    const { a, server } = await world()
    a.state.share = false
    a.mail('m1', parsed('R1'))
    await a.round(); a.engine.localChanged()
    expect(server().filter((r) => r.kind.startsWith('fintray'))).toHaveLength(0)
    expect(a.engine.status()).toMatchObject({ total: 1, onlyHere: 1 })
  })

  it('the same mail on both PCs is ONE record and one row each; private fields never leave', async () => {
    const { a, b, server } = await world()
    a.mail('m1', parsed('R1')); b.mail('m1', parsed('R1'))
    await a.round(); await b.round(); await a.round()
    const recs = server().filter((r) => r.kind === 'fintray_txn')
    expect(recs).toHaveLength(1)
    expect(rows(a.db)).toHaveLength(1); expect(rows(b.db)).toHaveLength(1)
    const wire = JSON.stringify(recs[0]!.payload)
    for (const secret of ['999900001111', 'EXMP0000001', 'owner@example.com', 'alerts@bank.example']) expect(wire).not.toContain(secret)
    expect(a.engine.status()).toMatchObject({ onlyHere: 0, allowed: true })
    expect(b.engine.status()).toMatchObject({ onlyHere: 0 })
    expect(b.state.applied).toHaveLength(0)
    // The normal shared pull never carries them.
    expect((await a.transport.pull({ ...a.creds, afterSeq: 0 })).items.filter((i) => i.kind.startsWith('fintray'))).toHaveLength(0)
  })

  it('a transaction and its note reach the other PC; nothing echoes back; reparse leaves the received row alone', async () => {
    const { a, b, server } = await world()
    const id = a.mail('m1', parsed('R1'))
    repo.setMeta(a.db, id, { note: 'rent', category: 'Rent', tags: ['x'], hidden: true }, T + 1000)
    await a.round(); await b.round()
    expect(rows(b.db)[0]).toMatchObject({ amount_paise: 12_345, note: 'rent', category: 'Rent', hidden: 1, template: 'sync' })
    expect(b.state.applied.length).toBeGreaterThan(0)
    expect(b.b.pendingCount()).toBe(0)
    const seq = server().map((r) => r.serverSeq)
    await b.round(); await a.round(); await b.round()
    expect(server().map((r) => r.serverSeq)).toEqual(seq)
    expect(reparseAll(b.db).emails).toBe(0)
  })

  it('a later edit on either PC reaches the other', async () => {
    const { sim, a, b } = await world()
    const id = a.mail('m1', parsed('R1'))
    await a.round(); await b.round()
    sim.tick(60_000)
    repo.setMeta(b.db, rows(b.db)[0]!.id, { note: 'from B' }, sim.clock.t)
    b.engine.localChanged(); await b.push.runOnce(); await a.round()
    expect(repo.getTxn(a.db, id)?.note).toBe('from B')
  })

  it('a received payment is still NEW when this PC gets its own mail, and stays one row', async () => {
    const { a, b } = await world()
    a.mail('m1', parsed(null))
    await a.round(); await b.round()
    const emailId = repo.insertEmail(b.db, { accountKey: 'owner@example.com', folder: 'INBOX', uid: 1, uidvalidity: 1, messageId: '<late>', sha256: 'm1', receivedAt: T, from: 'alerts@bank.example', subject: 's', authResult: 'pass', bodyText: 'x', raw: null, class: 'txn', parseStatus: 'ok', parserVersion: 1, now: T })
    expect(storeTxn(b.db, emailId, parsed(null), T)).toMatchObject({ isNew: true, linked: true })
    expect(rows(b.db)).toHaveLength(1)
  })

  it('a seat without the right sends nothing, receives nothing and says so', async () => {
    const { sim, b, server } = await world()
    sim.server.setFintrayAllowed(sim.orgId, 2, false)
    b.mail('m2', parsed('R2'))
    await b.round(); b.engine.localChanged(); await b.push.runOnce()
    expect(b.engine.status()).toMatchObject({ allowed: false, onlyHere: 1 })
    expect(b.engine.status().error).toMatch(/Seat 1/)
    expect(server().filter((r) => r.kind.startsWith('fintray'))).toHaveLength(0)
    expect(b.b.pendingCount()).toBe(0)
    sim.server.setFintrayAllowed(sim.orgId, 2, true)
    await b.round()
    expect(server().filter((r) => r.kind === 'fintray_txn')).toHaveLength(1)
  })

  it('a project without SQL 24 queues nothing; switching off before sending drops the queue, switching on queues again', async () => {
    const { sim, a, server } = await world()
    a.mail('m1', parsed('R1'))
    sim.server.fintrayInstalled = false
    await a.round()
    expect(a.b.pendingCount()).toBe(0)
    expect(a.engine.status().error).toMatch(/24_fintray_records/)
    sim.server.fintrayInstalled = true
    await a.engine.pull({ transport: a.transport, creds: a.creds, offsetMs: 0 })
    expect(a.b.pendingCount()).toBe(1)
    a.state.share = false; await a.push.runOnce()
    expect(server().filter((r) => r.kind === 'fintray_txn')).toHaveLength(0)
    a.state.share = true; a.engine.shareChanged(); await a.round()
    expect(server().filter((r) => r.kind === 'fintray_txn')).toHaveLength(1)
  })

  it('fintray_sync rows cannot be deleted', async () => {
    const { a } = await world()
    sql.link(a.db, a.mail('m1', parsed('R1')), randomUUID())
    expect(() => a.db.prepare('DELETE FROM fintray_sync').run()).toThrow(/permanent/)
  })
})

describe('Phase 323 - SQL file 24 (static; never run)', () => {
  const src = readFileSync(join(__dirname, '../../../../supabase/sql/24_fintray_records.sql'), 'utf8')
  const fn = (name: string): string => { const i = src.indexOf(`function public.${name}(`); return src.slice(i, src.indexOf('\n$$;', i)) }
  it('widens both CHECKs and keeps every older kind', () => {
    for (const t of ['sn_records', 'sn_history']) {
      const m = new RegExp(`add constraint ${t}_kind_check\\s+check \\(kind in \\(([^)]*)\\)`).exec(src)
      for (const k of RECORD_KINDS) expect(m?.[1]).toContain(`'${k}'`)
    }
  })
  it('hides the kinds from sn_pull, gates qt_fintray_pull and sn_push, and keeps the grants tight', () => {
    expect(fn('sn_pull')).toContain("x.kind not in ('fintray_txn', 'fintray_meta')")
    expect(fn('qt_fintray_pull')).toContain("x.kind in ('fintray_txn', 'fintray_meta')")
    expect(fn('qt_fintray_pull')).toContain("errcode = 'Q3P03'")
    expect(fn('sn_push')).toContain('qt_fintray_allowed(v_org, v_seat)')
    expect(fn('sn_push')).toContain('qt_price_log_add')
    expect(src).toMatch(/revoke all on function public\.qt_fintray_allowed\(uuid, int\)\s+from public, anon, authenticated/)
    expect(src).not.toMatch(/grant execute on function public\.qt_fintray_allowed/)
    expect(src).not.toMatch(/service_role|\bto anon\b|delete from/i)
  })
})

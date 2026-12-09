import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { MAIL, SENDER } from '../../../../shared/fintray/__fixtures__/fintrayMails'
import { defaults } from '../../../../shared/fintray/rules'
import { awayText, splitAway, summarizeAway, type AwayItem } from '../../../../shared/fintray/away'
import { openFintrayDb, type FintrayDb } from '../../db/open'
import * as repo from '../../db/repo'
import { createWorker, type AlertPayload, type Worker } from '../worker'
import { FakeClient, cfg, makeClock, makeWorld, type TestClock, type World } from './fakeImap'
import type { EngineConfig } from '../types'
import { imapClientFactory } from '../defaultClient'

const H = 3600000
const until = async (f: () => boolean): Promise<void> => { for (let i = 0; i < 400 && !f(); i++) await new Promise((r) => setTimeout(r, 15)) }
const count = (db: FintrayDb, sql: string): number => (db.prepare(sql).get() as { c: number }).c

let db: FintrayDb, clock: TestClock, world: World, shown: AlertPayload[], events: Array<[string, unknown]>, conf: EngineConfig, w: Worker
const rfc = (i: number, ageMs: number, body: string, subject = 'Transaction alert', from = SENDER): Buffer =>
  Buffer.from([`From: Bank <${from}>`, 'To: owner@example.test', `Subject: ${subject}`, `Date: ${new Date(clock.now() - ageMs).toUTCString()}`, `Message-ID: <t${i}@example.test>`,
    'MIME-Version: 1.0', 'Content-Type: text/plain; charset=utf-8', '', body].join('\r\n'))
// an invented credit with its own amount and UTR so every mail is a different transaction
const credit = (i: number): string => MAIL.paymentReceived.replace('Rs.5,000.00', `Rs.${(i + 1) * 100}.00`).replace('UTR0001', `UTR${1000 + i}`)
const add = (i: number, ageMs: number, body = credit(i), subject?: string, from = SENDER): void => {
  world.messages.push({ uid: i, from, internalDate: new Date(clock.now() - ageMs), source: rfc(i, ageMs, body, subject, from) })
}
const processed = (): number => count(db, 'SELECT count(*) c FROM raw_emails')

beforeEach(() => {
  clock = makeClock(); world = makeWorld(); shown = []; events = []
  db = openFintrayDb(':memory:')
  conf = { ...cfg()(), mail: { host: 'h', port: 993, secure: true, user: 'owner@example.test', folder: 'INBOX', senders: [SENDER] }, backfill: { sinceDate: '2000-01-01' } }
  w = createWorker({ db, getConfig: () => conf, getRules: () => defaults(), getSecret: async () => 'pw', emit: (e, p) => events.push([e, p]),
    showAlerts: (p) => shown.push(...p), log: () => {}, clientFactory: () => new FakeClient(world), clock, flushMs: 60000 })
})
afterEach(async () => { await w.stop(); db.close() })

describe('worker: fresh mail, away digest, first run, rescan (M27-5 / D6)', () => {
  it('a fresh live mail gives one normal card, one alerts_shown row, a txn:new event, and never twice', async () => {
    add(1, 60000); expect(await w.start()).toBe(true)
    await until(() => processed() === 1); w.flush()
    expect(shown).toHaveLength(1); expect(shown[0]!.kind).toBe('credit'); expect(shown[0]!.title).toMatch(/^Received \u20B9200$/); expect(shown[0]!.txnId).toBeTruthy()
    expect(count(db, 'SELECT count(*) c FROM alerts_shown')).toBe(1); expect(events.some(([e]) => e === 'txn:new')).toBe(true)
    w.flush(); expect(shown).toHaveLength(1); expect(count(db, 'SELECT count(*) c FROM away_runs')).toBe(0)
  })
  it('first run with 40 old invented mails: ONE "While you were away" card, no per-mail cards, all 40 stored', async () => {
    for (let i = 1; i <= 40; i++) add(i, (30 + i) * H)
    await w.start(); await until(() => processed() === 40); w.flush()
    expect(shown).toHaveLength(1); expect(shown[0]!.kind).toBe('away'); expect(shown[0]!.title).toBe('While you were away'); expect(shown[0]!.detail).toMatch(/^40 received \u20B9/)
    expect(count(db, 'SELECT count(*) c FROM transactions')).toBe(40)
    const runs = repo.listAwayRuns(db); expect(runs).toHaveLength(1); expect(runs[0]!.creditCount).toBe(40); expect(runs[0]!.txnIds).toHaveLength(40); expect(runs[0]!.shownAt).not.toBeNull()
    expect(events.some(([e]) => e === 'away:new')).toBe(true)
  })
  it('resume after 3 h: mail that arrived while away (3 old + 1 fresh) gives one away card plus the normal card for the fresh one', async () => {
    add(1, 60000); await w.start(); await until(() => processed() === 1); w.flush(); shown.length = 0
    add(2, 7 * H, credit(2)); add(3, 8 * H, credit(3)); add(4, 9 * H, credit(4)); add(5, 30000, credit(5))
    clock.jumpWall(3 * H); await w.wake('resume'); await until(() => processed() === 5); w.flush()
    expect(shown.map((s) => s.kind).sort()).toEqual(['away', 'credit']); expect(shown.find((s) => s.kind === 'away')!.detail).toMatch(/^3 received/)
    expect(count(db, 'SELECT count(*) c FROM away_runs')).toBe(1)
  })
  it('a rescan adds nothing twice (same transactions, no second card, no second run)', async () => {
    for (let i = 1; i <= 5; i++) add(i, (20 + i) * H)
    await w.start(); await until(() => processed() === 5); w.flush(); shown.length = 0
    const before = count(db, 'SELECT count(*) c FROM transactions')
    const r = await w.rescanSince('2000-01-01'); w.flush()
    expect(r.total).toBe(5); expect(count(db, 'SELECT count(*) c FROM transactions')).toBe(before); expect(processed()).toBe(5)
    expect(shown).toHaveLength(0); expect(count(db, 'SELECT count(*) c FROM away_runs')).toBe(1)
  })
  it('first-run scan: no per-mail cards, ONE "Found N transactions since <date>" card, first_scan_done = 1, progress is reported', async () => {
    for (let i = 1; i <= 30; i++) add(i, i * H) // some of these are even "fresh": during a scan nothing pops up
    const prog: number[] = []
    const res = await w.backfill('2000-01-01', (p) => prog.push(p.done)); w.flush()
    expect(res.processed).toBe(30); expect(prog.at(-1)).toBe(30)
    expect(shown).toHaveLength(1); expect(shown[0]!.title).toBe('Found 30 transactions since 2000-01-01')
    expect(repo.getSync(db, 'first_scan_done')).toBe('1'); expect(repo.listAwayRuns(db)[0]!.kind).toBe('first_scan')
  })
  it('paused: stored, no card; the away run is kept (banner) with shown_at empty; resuming does not replay', async () => {
    for (let i = 1; i <= 3; i++) add(i, (10 + i) * H)
    w.pause(true); await w.start(); await until(() => processed() === 3); w.flush()
    expect(shown).toHaveLength(0); const runs = repo.listAwayRuns(db); expect(runs).toHaveLength(1); expect(runs[0]!.shownAt).toBeNull()
    w.pause(false); w.flush(); expect(shown).toHaveLength(0)
  })
  it('away off in settings: old mails are stored and (as before) shown as nothing; a dismissed run leaves the banner list', async () => {
    conf = { ...conf, alerts: { ...conf.alerts, away: { enabled: false } } }
    add(1, 40 * H); await w.start(); await until(() => processed() === 1); w.flush()
    expect(shown).toHaveLength(0); expect(count(db, 'SELECT count(*) c FROM away_runs')).toBe(0)
    const id = repo.insertAwayRun(db, { fromAt: 1, toAt: 2, creditCount: 1, creditPaise: 100, debitCount: 0, debitPaise: 0, txnIds: [1] }, clock.now())
    expect(repo.listAwayRuns(db)).toHaveLength(1); repo.dismissAway(db, id, clock.now()); expect(repo.listAwayRuns(db)).toHaveLength(0)
    expect(repo.listAwayRuns(db, { includeDismissed: true })).toHaveLength(1)
    expect(() => db.exec('DELETE FROM away_runs')).toThrow()
  })
})

describe('worker: sender gate, never-stored rules, not configured', () => {
  it('only the configured sender is fetched or stored; OTP / login mail is never stored (not even raw)', async () => {
    add(1, 60000, credit(1)); add(2, 60000, 'Rs.99.00 has been credited to your account XX1234 from SOMEONE', 'Hi', 'stranger@example.test')
    add(3, 50000, MAIL.otp, 'Your OTP for login'); add(4, 40000, 'Your login password reset code is 998877', 'Login verification')
    await w.start(); await until(() => repo.getSync(db, 'last_uid') === '4'); await new Promise((r) => setTimeout(r, 40))
    expect(world.fetches.every((f) => !f.range.split(',').includes('2'))).toBe(true)             // the stranger was never even fetched
    expect(count(db, 'SELECT count(*) c FROM transactions')).toBe(1)
    expect(count(db, "SELECT count(*) c FROM raw_emails WHERE body_text LIKE '%OTP%' OR subject LIKE '%OTP%' OR body_text LIKE '%998877%' OR subject LIKE '%Login%'")).toBe(0)
    expect(count(db, "SELECT count(*) c FROM raw_emails WHERE from_addr <> '" + SENDER + "'")).toBe(0)
  })
  it('a forged sender (auth verdict fail) is rejected when requireAuthPass is on', async () => {
    conf = { ...conf, mail: { ...conf.mail, requireAuthPass: true } }
    world.messages.push({ uid: 1, from: SENDER, internalDate: new Date(clock.now()), source: Buffer.from(rfc(1, 1000, credit(1)).toString().replace('MIME-Version', 'Authentication-Results: mx; dkim=fail; spf=fail; dmarc=fail\r\nMIME-Version')) })
    await w.start(); await until(() => repo.getSync(db, 'last_uid') === '1'); expect(processed()).toBe(0)
  })
  it('not configured (no password): never connects and reports unconfigured', async () => {
    const w2 = createWorker({ db, getConfig: () => conf, getRules: () => defaults(), getSecret: async () => null, emit: (e, p) => events.push([e, p]), showAlerts: () => {}, log: () => {},
      clientFactory: () => { throw new Error('must not connect') }, clock })
    expect(await w2.start()).toBe(false); expect(w2.status().configured).toBe(false)
  })
  it('the default factory is the real imapflow one (never run: no network)', () => { expect(typeof imapClientFactory).toBe('function') })
})

describe('pure away helpers (shared)', () => {
  const it0 = (id: number, dir: 'credit' | 'debit', paise: number, ageH: number, extra: Partial<AwayItem> = {}): AwayItem => ({ id, direction: dir, amount_paise: paise, receivedAt: 100 * H - ageH * H, isNewTxn: true, ...extra })
  it('awayText: compact rupees, empty side left out; echoes and re-confirmations are not counted', () => {
    const s = summarizeAway([it0(1, 'credit', 12000000, 9), it0(2, 'credit', 100, 9), it0(3, 'debit', 4000000, 9), it0(4, 'debit', 50, 9, { isNewTxn: false }), it0(5, 'debit', 50, 9, { dup_of: 1 })])
    expect(awayText(s)).toBe('2 received \u20B91,20,001, 1 sent \u20B940,000'); expect(s.ids).toEqual([1, 2, 3])
    expect(awayText({ creditCount: 0, creditPaise: 0, debitCount: 1, debitPaise: 100 })).toBe('1 sent \u20B91')
  })
  it('splitAway: old ones summarised, fresh ones untouched, minCount and enabled respected', () => {
    const items = [it0(1, 'credit', 100, 9), it0(2, 'credit', 100, 1), it0(3, 'debit', 100, 7)]
    const a = splitAway(items, { maxAgeHours: 6 }, 100 * H); expect(a.useAway).toBe(true); expect(a.old.map((x) => x.id)).toEqual([1, 3]); expect(a.fresh.map((x) => x.id)).toEqual([2])
    expect(splitAway(items, { maxAgeHours: 6, away: { minCount: 3 } }, 100 * H).useAway).toBe(false)
    expect(splitAway(items, { maxAgeHours: 6, away: { enabled: false } }, 100 * H).old).toEqual([])
    expect(splitAway(items, { maxAgeHours: 0 }, 100 * H).useAway).toBe(false)
  })
})

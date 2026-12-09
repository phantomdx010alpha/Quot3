import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { MAIL, SENDER } from '../../../../shared/fintray/__fixtures__/fintrayMails'
import { defaults, learnCategoryRule } from '../../../../shared/fintray/rules'
import { getUserVersion } from '../../../db/migrate'
import { ingestEmail, type IngestEmail } from '../ingest'
import { insightsFor, warnLine } from '../insights'
import { FINTRAY_MIGRATIONS } from '../migrations'
import { FintrayDbTooNewError, openFintrayDb, type FintrayDb } from '../open'
import { reparseAll, reparseEmail } from '../reparse'
import * as repo from '../repo'
import { loadRules, saveRules } from '../../rulesFile'

const T0 = Date.UTC(2026, 11, 4, 10, 0, 0)
let n = 0
const mail = (text: string, over: Partial<IngestEmail> = {}): IngestEmail => ({ from: `Bank <${SENDER}>`, subject: 'Transaction alert', text, date: T0, messageId: `<m${++n}@x>`, accountKey: 'me@example.com', ...over })
const CTX = { senders: [SENDER], now: T0 }
const count = (db: FintrayDb, table: string): number => (db.prepare(`SELECT count(*) c FROM ${table}`).get() as { c: number }).c

let db: FintrayDb
beforeEach(() => { db = openFintrayDb(':memory:') })
afterEach(() => db.close())

describe('migrations and open', () => {
  it('applies 0001 to 0004 once (user_version = 4) and a re-open is a no-op', () => {
    expect(FINTRAY_MIGRATIONS.map((m) => m.tag)).toEqual(['0001_init', '0002_review', '0003_away', '0004_sync'])
    expect(getUserVersion(db)).toBe(4)
    const dir = mkdtempSync(join(tmpdir(), 'ft317-'))
    try {
      const f = join(dir, 'sub', 'fintray.db')
      openFintrayDb(f).close()
      const again = openFintrayDb(f)
      expect(getUserVersion(again)).toBe(4)
      again.close()
      const ro = openFintrayDb(f, { readOnly: true })
      expect(() => ro.exec("INSERT INTO sync_state VALUES('k','v')")).toThrow()
      ro.close()
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })
  it('refuses a database written by a newer build', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ft317-'))
    try {
      const f = join(dir, 'fintray.db')
      const d = openFintrayDb(f)
      d.pragma('user_version = 99')
      d.close()
      expect(() => openFintrayDb(f)).toThrow(FintrayDbTooNewError)
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })
  it('creates STRICT tables, the FTS table and the five history triggers', () => {
    const names = (type: string): string[] => (db.prepare('SELECT name FROM sqlite_master WHERE type=? ORDER BY name').all(type) as { name: string }[]).map((r) => r.name)
    expect(names('table')).toEqual(expect.arrayContaining(['raw_emails', 'transactions', 'txn_links', 'user_meta', 'ignored_subjects', 'alerts_shown', 'sync_state', 'review_state', 'txn_fts']))
    expect(names('trigger')).toEqual(['no_del_away', 'no_del_links', 'no_del_meta', 'no_del_raw', 'no_del_review', 'no_del_sync', 'no_del_txn', 'raw_immutable'])
    expect(() => db.exec("INSERT INTO sync_state(key,value) VALUES('a', 5.5)")).not.toThrow() // STRICT TEXT coerces numerics
    expect(() => db.exec("INSERT INTO sync_state(key,value) VALUES('b', x'00')")).toThrow() // a blob is refused by STRICT
  })
})

describe('history is permanent (M27-15 test 7)', () => {
  it('DELETE on every protected table aborts; the raw mail is immutable; body_text is not frozen', () => {
    ingestEmail(db, mail(MAIL.paymentReceived), CTX)
    repo.setMeta(db, 1, { note: 'x' })
    repo.setReviewState(db, 1, 'reviewed')
    for (const t of ['user_meta', 'txn_links', 'transactions', 'raw_emails', 'review_state']) expect(() => db.exec('DELETE FROM ' + t), t).toThrow(/history is permanent/)
    expect(() => db.exec("UPDATE raw_emails SET subject='z'")).toThrow(/immutable/)
    expect(() => db.exec("UPDATE raw_emails SET parse_status='partial'")).not.toThrow()
  })
})

describe('ingest', () => {
  it('stores a mail once: txn + origin link + FTS row; the same mail again is a duplicate', () => {
    const r = ingestEmail(db, mail(MAIL.paymentReceived), CTX)
    expect(r).toMatchObject({ outcome: 'stored', isNewTxn: true, template: 'payment_received', parseStatus: 'ok' })
    expect(r.txn).toMatchObject({ amount_paise: 500000, direction: 'credit', ref_id: 'UTR0001' })
    expect([count(db, 'raw_emails'), count(db, 'transactions'), count(db, 'txn_links')]).toEqual([1, 1, 1])
    const again = ingestEmail(db, mail(MAIL.paymentReceived, { messageId: '<other@x>' }), CTX) // same text => same sha256
    expect(again.outcome).toBe('duplicate_email')
    expect(count(db, 'transactions')).toBe(1)
  })
  it('dedupes by message id when the text differs', () => {
    ingestEmail(db, mail(MAIL.debitAlert, { messageId: '<same@x>' }), CTX)
    expect(ingestEmail(db, mail(MAIL.creditAlert, { messageId: '<same@x>' }), CTX).outcome).toBe('duplicate_email')
  })
  it('stores the raw bytes and hashes them (sha256 of raw when given)', () => {
    const raw = new Uint8Array([1, 2, 3, 4])
    ingestEmail(db, mail(MAIL.debitAlert, { raw }), CTX)
    const row = db.prepare('SELECT sha256, raw FROM raw_emails').get() as { sha256: string; raw: Buffer }
    expect(row.sha256).toMatch(/^[0-9a-f]{64}$/)
    expect([...row.raw]).toEqual([1, 2, 3, 4])
  })
  it('wrong sender, OTP and ignored subjects are NEVER stored; only the ignored subject is counted', () => {
    expect(ingestEmail(db, mail(MAIL.debitAlert, { from: 'scam@evil.example' }), CTX)).toMatchObject({ outcome: 'ignored', template: 'wrong_sender' })
    expect(ingestEmail(db, mail(MAIL.otp), CTX).outcome).toBe('ignored')
    expect(ingestEmail(db, mail(MAIL.debitAlert, { subject: 'Your login alert' }), CTX).outcome).toBe('ignored')
    expect(count(db, 'raw_emails')).toBe(0)
    expect(repo.listIgnored(db).map((r) => r.subject).sort()).toEqual(['Transaction alert', 'Your login alert'].sort())
    expect(JSON.stringify(db.prepare('SELECT * FROM ignored_subjects').all())).not.toMatch(/123456/)
  })
  it('NEFT request then NEFT alert with one UTR = 1 txn + 2 links; NULLs filled, requested -> completed', () => {
    const req = 'Request for fund transfer to an account at another Bank received for processing on 04-12-2026 Debit A/c Number : XX1234 Amount : Rs.2,000.00 Transfer Type : NEFT Beneficiary Name : GAMMA CO Beneficiary A/c : 123456789 Beneficiary Bank : TESTBANK Unique Transaction Reference Number(UTR) : NEFT111 Available balance : Rs.9,000.00 Combined balance : Rs.9,000.00'
    const a = ingestEmail(db, mail(req, { date: T0 }), CTX)
    expect(a.txn?.status).toBe('requested')
    const b = ingestEmail(db, mail(MAIL.neftRequest, { date: T0 + 60000 }), CTX)
    expect(b).toMatchObject({ isNewTxn: false, linkedToExisting: true, txnId: a.txnId })
    expect(count(db, 'transactions')).toBe(1)
    expect(count(db, 'txn_links')).toBe(2)
    expect(repo.getTxnRow(db, a.txnId!)).toMatchObject({ status: 'completed', time_source: 'body', balance_paise: 900000 })
  })
  it('same no-ref alert re-delivered within 2 min = one txn; 10 min later = a second payment', () => {
    const a = ingestEmail(db, mail(MAIL.debitAlert, { messageId: '<a@x>' }), CTX)
    const b = ingestEmail(db, mail(MAIL.debitAlert + ' ', { messageId: '<b@x>', raw: new Uint8Array([9]) }), CTX)
    expect(b).toMatchObject({ isNewTxn: false, txnId: a.txnId })
    const c = ingestEmail(db, mail(MAIL.debitAlert, { messageId: '<c@x>', raw: new Uint8Array([8]), date: T0 + 10 * 60000 }), CTX)
    expect(c.isNewTxn).toBe(true)
    expect(count(db, 'transactions')).toBe(2)
  })
  it('echo duplicate: a no-ref alert mirroring a ref-bearing txn gets dup_of (badge only, still stored)', () => {
    const ref = ingestEmail(db, mail(MAIL.neftRequest, { date: Date.UTC(2026, 11, 4, 4, 45, 0) }), CTX) // 10:15 IST, GAMMA CO, 2000, debit
    const echo = ingestEmail(db, mail('Rs.2,000.00 has been debited from your Kotak Bank account XX1234 towards FUNDS TRANSFER TO GAMMA CO on 04-12-2026'), { ...CTX })
    expect(echo.dupOf).toBe(ref.txnId)
    expect(repo.getTxnRow(db, echo.txnId!)?.dup_of).toBe(ref.txnId)
    expect(count(db, 'transactions')).toBe(2)
  })
  it('cheque credit then same-amount cheque debit => reversal_of; the returned event attaches as a note either way', () => {
    const c = ingestEmail(db, mail(MAIL.chequeCredit, { date: Date.UTC(2026, 11, 1, 5, 0, 0) }), CTX)
    const d = ingestEmail(db, mail(MAIL.chequeDebit, { date: Date.UTC(2026, 11, 3, 5, 0, 0) }), CTX)
    expect(d.reversalOf).toBe(c.txnId)
    const ev = ingestEmail(db, mail(MAIL.chequeReturned, { date: Date.UTC(2026, 11, 3, 6, 0, 0) }), CTX)
    expect(ev.txnId).toBeNull()
    const link = db.prepare("SELECT txn_id, note FROM txn_links WHERE role='event'").get() as { txn_id: number; note: string }
    expect(link.txn_id).toBe(d.txnId)
    expect(link.note).toMatch(/^Returned: INSUFFICIENT FUNDS/)
  })
  it('an event that arrives BEFORE its cheque txn is adopted when the txn is stored', () => {
    ingestEmail(db, mail(MAIL.chequeReturned, { date: Date.UTC(2026, 11, 3, 6, 0, 0) }), CTX)
    expect(count(db, 'txn_links')).toBe(0)
    const d = ingestEmail(db, mail(MAIL.chequeDebit, { date: Date.UTC(2026, 11, 3, 5, 0, 0) }), CTX)
    expect((db.prepare("SELECT txn_id FROM txn_links WHERE role='event'").get() as { txn_id: number }).txn_id).toBe(d.txnId)
  })
  it('NEFT return links reversal_of the original debit by UTR', () => {
    const o = ingestEmail(db, mail(MAIL.neftRequest), CTX)
    const r = ingestEmail(db, mail(MAIL.neftReturn, { date: T0 + 86400000 }), CTX)
    expect(r.reversalOf).toBe(o.txnId)
    expect(r.txn).toMatchObject({ status: 'returned', direction: 'credit' })
  })
  it('unknown and partial mails are stored and land in the review queue', () => {
    ingestEmail(db, mail(MAIL.moneyNoAmount), CTX)
    ingestEmail(db, mail(MAIL.genericOnly), CTX)
    const q = repo.reviewQueue(db)
    expect(q.map((x) => x.class).sort()).toEqual(['txn', 'unknown'])
    repo.setReviewState(db, q[0]!.emailId, 'reviewed')
    expect(repo.reviewQueue(db)).toHaveLength(1)
    expect(repo.reviewQueue(db, { includeReviewed: true })).toHaveLength(2)
    expect(() => repo.setReviewState(db, 999, 'reviewed')).toThrow(/no such email/)
  })
  it('a failing insert rolls the whole mail back', () => {
    const bad = mail(MAIL.debitAlert)
    const orig = db.prepare.bind(db)
    ;(db as unknown as { prepare: unknown }).prepare = (sql: string) => { if (sql.startsWith('INSERT INTO txn_links')) throw new Error('boom'); return orig(sql) }
    expect(() => ingestEmail(db, bad, CTX)).toThrow('boom')
    ;(db as unknown as { prepare: unknown }).prepare = orig
    expect([count(db, 'raw_emails'), count(db, 'transactions')]).toEqual([0, 0])
  })
})

describe('reparse', () => {
  it('reparseAll keeps user_meta and adds / removes nothing when the rules did not change', () => {
    const r = ingestEmail(db, mail(MAIL.paymentReceived), CTX)
    repo.setMeta(db, r.txnId!, { note: 'keep me', tags: ['a'], hidden: true })
    const before = [count(db, 'raw_emails'), count(db, 'transactions'), count(db, 'txn_links')]
    const stats = reparseAll(db, { now: T0 })
    expect(stats).toMatchObject({ emails: 1, updated: 1, newTxns: 0, collisions: 0 })
    expect([count(db, 'raw_emails'), count(db, 'transactions'), count(db, 'txn_links')]).toEqual(before)
    expect(db.prepare('SELECT note, hidden FROM user_meta WHERE txn_id=?').get(r.txnId)).toEqual({ note: 'keep me', hidden: 1 })
  })
  it('a stored mail that an ignore rule would now drop is kept as unknown, never deleted', () => {
    ingestEmail(db, mail(MAIL.debitAlert), CTX)
    const rules = { ...defaults(), ignoreSubjects: ['Transaction alert'] }
    reparseAll(db, { rules })
    expect(count(db, 'raw_emails')).toBe(1)
    expect(db.prepare('SELECT class, parse_status FROM raw_emails').get()).toEqual({ class: 'unknown', parse_status: 'failed' })
  })
  it('reparseEmail turns an unknown mail into a transaction after a custom template is added', () => {
    const odd = 'Shop paid 50.25 to MARTA on 04-12-2026'
    const stored = ingestEmail(db, mail(odd), CTX)
    expect(stored).toMatchObject({ outcome: 'stored', txnId: null })
    expect(db.prepare('SELECT class FROM raw_emails').get()).toEqual({ class: 'unknown' })
    const rules = { ...defaults(), customTemplates: [{ id: 'sh', regex: 'Shop paid (?<amount>[\\d.]+) to (?<counterparty>\\w+)(?: on (?<date>[\\d-]+))?', direction: 'debit' as const }] }
    const res = reparseEmail(db, stored.emailId!, { rules })
    expect(res).toMatchObject({ class: 'txn', parseStatus: 'ok', newTxn: true, collision: false })
    expect(repo.getTxnRow(db, res.txnId!)).toMatchObject({ template: 'custom:sh', direction: 'debit', counterparty: 'MARTA', amount_paise: 5025 })
    expect(count(db, 'raw_emails')).toBe(1)
    expect(reparseEmail(db, stored.emailId!, { rules })).toMatchObject({ newTxn: false, txnId: res.txnId })
    expect(() => reparseEmail(db, 999)).toThrow(/no such email/)
  })
})

describe('repo reads', () => {
  function seed(): void {
    ingestEmail(db, mail(MAIL.paymentReceived, { date: Date.UTC(2026, 11, 3, 8, 0, 0) }), CTX)
    ingestEmail(db, mail(MAIL.debitAlert, { date: Date.UTC(2026, 11, 4, 4, 0, 0) }), CTX)
    ingestEmail(db, mail(MAIL.creditAlert, { date: Date.UTC(2026, 11, 4, 5, 0, 0) }), CTX)
  }
  it('listTxns: newest first, filters, hidden rows excluded by default, FTS + LIKE fallback', () => {
    seed()
    const all = repo.listTxns(db)
    expect(all.total).toBe(3)
    expect(all.rows.map((r) => r.counterparty)).toEqual(['DELTA STORES', 'BETA SUPPLIES', 'ACME TRADERS'])
    expect(repo.listTxns(db, { direction: 'credit' }).total).toBe(2)
    expect(repo.listTxns(db, { q: 'bet' }).rows.map((r) => r.counterparty)).toEqual(['BETA SUPPLIES'])
    expect(repo.listTxns(db, { q: '"' }).total).toBe(0) // bad FTS syntax falls back to LIKE, no throw
    expect(repo.listTxns(db, { limit: 1, offset: 1 }).rows).toHaveLength(1)
    repo.setMeta(db, all.rows[0]!.id, { hidden: true })
    expect(repo.listTxns(db).total).toBe(2)
    expect(repo.listTxns(db, { includeHidden: true }).total).toBe(3)
  })
  it('category / alias apply at read time; setMeta overrides and its note is searchable', () => {
    seed()
    let rules = { ...defaults(), aliases: [{ match: '^acme', name: 'Acme Ltd' }] }
    rules = learnCategoryRule(rules, { counterparty: 'ACME TRADERS', category: 'Sales / Customer Receipts', direction: 'credit' })
    const acme = repo.listTxns(db, { q: 'acme' }, rules).rows[0]!
    expect(acme).toMatchObject({ counterparty_display: 'Acme Ltd', category: 'Sales / Customer Receipts', category_user: null })
    repo.setMeta(db, acme.id, { category: 'Other Income', note: 'quarterly lump', tags: ['q4'] })
    const after = repo.getTxn(db, acme.id, rules)!
    expect(after).toMatchObject({ category: 'Other Income', category_user: 'Other Income', note: 'quarterly lump', tags: ['q4'] })
    expect(after.emails).toHaveLength(1)
    expect(repo.listTxns(db, { q: 'lump' }).total).toBe(1)
    expect(repo.listTxns(db, { category: 'Other Income' }, rules).total).toBe(1)
    expect(repo.getTxn(db, 999)).toBeNull()
  })
  it('summary and parties: integer paise, hidden never counted, reversals kept', () => {
    seed()
    const s = repo.summary(db)
    expect(s).toMatchObject({ inPaise: 530000, outPaise: 120000, count: 3 })
    expect(Object.keys(s.byMonth)).toEqual(['2026-12'])
    expect(s.byDay['2026-12-03']).toMatchObject({ inPaise: 500000 })
    const parties = repo.listParties(db)
    expect(parties[0]).toMatchObject({ name: 'ACME TRADERS', inPaise: 500000 })
    expect(repo.listAccounts(db)).toEqual(['1234'])
    expect(repo.listKinds(db)).toEqual(['NEFT', 'TRANSFER'])
    expect(repo.countTxns(db)).toBe(3)
  })
  it('latestBalances reads the newest mail that carried a balance', () => {
    ingestEmail(db, mail(MAIL.chequeCredit, { date: Date.UTC(2026, 11, 1, 5, 0, 0) }), CTX)
    ingestEmail(db, mail(MAIL.chequeDebit, { date: Date.UTC(2026, 11, 3, 5, 0, 0) }), CTX)
    expect(repo.latestBalances(db)).toEqual([{ account: '1234', balancePaise: 100000, at: Date.UTC(2026, 11, 3, 5, 0, 0) }])
  })
  it('sync_state and alerts_shown helpers (never INSERT OR REPLACE)', () => {
    expect(repo.getSync(db, 'last_uid')).toBeNull()
    repo.setSync(db, 'last_uid', 41); repo.setSync(db, 'last_uid', 42)
    expect(repo.getSync(db, 'last_uid')).toBe('42')
    const r = ingestEmail(db, mail(MAIL.debitAlert), CTX)
    expect(repo.wasAlertShown(db, r.txnId!)).toBe(false)
    repo.markAlertShown(db, r.txnId!, T0); repo.markAlertShown(db, r.txnId!, T0)
    expect(repo.wasAlertShown(db, r.txnId!)).toBe(true)
    expect(repo.latestTxnRow(db)?.id).toBe(r.txnId)
  })
  it('rowsBetween excludes hidden rows and (optionally) echoes', () => {
    const a = ingestEmail(db, mail(MAIL.debitAlert), CTX)
    ingestEmail(db, mail(MAIL.creditAlert, { date: T0 + 1000 }), CTX)
    repo.setMeta(db, a.txnId!, { hidden: true })
    expect(repo.rowsBetween(db, 0, T0 * 2)).toEqual([{ direction: 'credit', amount_paise: 30000 }])
  })
})

describe('insightsFor', () => {
  it('finds the balance gap that ends at a txn and writes one amber line', () => {
    ingestEmail(db, mail(MAIL.chequeCredit, { date: Date.UTC(2026, 11, 1, 5, 0, 0) }), CTX) // balance 1,700
    const d = ingestEmail(db, mail(MAIL.chequeDebit, { date: Date.UTC(2026, 11, 3, 5, 0, 0) }), CTX) // 700 out -> expect 1,000: no gap
    expect(insightsFor(db, d.txn!).gap).toBeNull()
    const skip = ingestEmail(db, mail('INR 100.00 is credited to your account XX1234 on 04-12-2026 on account of INST CHEQUE 000888 Available Balance: INR 1,500.00. Combined Available Balance: INR 1,500.00.', { date: Date.UTC(2026, 11, 4, 5, 0, 0) }), CTX)
    const ins = insightsFor(db, skip.txn!, { highlightRupees: 0 })
    expect(ins.gap).toMatchObject({ gapPaise: 40000, toId: skip.txnId })
    expect(warnLine(ins)).toMatch(/^\u26A0 balance gap \u20B9400 \(credit not seen\)/)
    expect(warnLine({ gap: null, hints: [] })).toBeNull()
  })
})

describe('rules file (main side of rules)', () => {
  it('missing file => defaults, bad JSON => defaults + error, save refuses invalid and writes atomically', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ft317-'))
    try {
      const f = join(dir, 'x', 'rules.json')
      expect(loadRules(f)).toMatchObject({ errors: [] })
      expect(saveRules(f, { aliases: [{ match: '(', name: 'x' }] }).ok).toBe(false)
      expect(saveRules(f, { aliases: [{ match: '^a', name: 'A' }] })).toEqual({ ok: true, errors: [] })
      expect(loadRules(f).rules.aliases).toEqual([{ match: '^a', name: 'A' }])
      writeFileSync(f, '{nope')
      expect(loadRules(f).errors[0]).toMatch(/not valid JSON/)
      expect(readFileSync(f, 'utf8')).toBe('{nope') // a corrupt file is left untouched
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })
})

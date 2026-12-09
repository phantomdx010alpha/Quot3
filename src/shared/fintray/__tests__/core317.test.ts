import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { MAIL } from '../__fixtures__/fintrayMails'
import {
  batch, cardText, decide, defaults, digestText, findGaps, formatRupees, fingerprint, hints, istClock, istDate, learnCategoryRule,
  median, namesOverlap, normalizeText, parseDate, parseEmail, parseRupees, parseTime, sha1Hex, sha256Hex, statusText, summarize,
  summaryPayload, toEpochIST, validateRules, applyAlias, applyCategory, istDayRange
} from '../index'

const hdr = Date.UTC(2026, 11, 4, 9, 59, 35)
const email = (text: string, subject = 'Alert') => ({ subject, text, date: hdr })

describe('money / dates / text (ported helpers)', () => {
  it('parseRupees keeps integer paise, no float math', () => {
    const rows: Array<[string, number]> = [['Rs.200000', 20000000], ['Rs. 214557', 21455700], ['INR 81187.00', 8118700], ['Rs.2,81,048.00', 28104800], ['Rs.0', 0], ['9,310,820.22', 931082022], ['19600.5', 1960050]]
    for (const [i, o] of rows) expect(parseRupees(i)).toBe(o)
    expect(parseRupees('abc')).toBeNull()
    expect(parseRupees(null)).toBeNull()
  })
  it('formatRupees uses Indian grouping', () => {
    expect(formatRupees(18430050)).toBe('\u20B91,84,300.50')
    expect(formatRupees(5292000, { compact: true })).toBe('\u20B952,920')
    expect(formatRupees(10000000000, { compact: true })).toBe('\u20B910,00,00,000')
    expect(formatRupees(-500, { signed: true })).toBe('-\u20B95.00')
    expect(formatRupees(500, { signed: true })).toBe('+\u20B95.00')
    expect(formatRupees(1.5)).toBe('')
  })
  it('parseDate handles the three day-first forms and rejects bad months', () => {
    expect(parseDate('04-12-2026')).toEqual({ y: 2026, m: 12, d: 4 })
    expect(parseDate('03-DEC-2026')).toEqual({ y: 2026, m: 12, d: 3 })
    expect(parseDate('18-Nov-2026')).toEqual({ y: 2026, m: 11, d: 18 })
    expect(parseDate('04-13-2026')).toBeNull()
    expect(parseDate('nope')).toBeNull()
  })
  it('toEpochIST: body time wins, header time-of-day otherwise, no date => header', () => {
    const r = toEpochIST({ y: 2026, m: 12, d: 3 }, parseTime('13:38:38'), 0)
    expect(r).toEqual({ ms: Date.UTC(2026, 11, 3, 8, 8, 38), timeSource: 'body' })
    expect(toEpochIST({ y: 2026, m: 12, d: 4 }, null, hdr)).toEqual({ ms: hdr, timeSource: 'header' })
    expect(toEpochIST(null, null, 123).ms).toBe(123)
    expect(istDate(Date.UTC(2026, 11, 4, 19, 0, 0))).toBe('2026-12-05')
  })
  it('normalizeText drops links, stars and line breaks', () => {
    expect(normalizeText('a *b*\r\n  c <https://x.example/y> d https://z.example')).toBe('a b c d')
    expect(normalizeText(null)).toBe('')
  })
})

describe('pure hashing equals node:crypto', () => {
  it('sha1 / sha256 over short, block-edge and long inputs (incl. UTF-8 and bytes)', () => {
    const inputs = ['', 'abc', 'a'.repeat(55), 'a'.repeat(56), 'a'.repeat(64), 'x'.repeat(1000), '\u20B9 rupee \u00e9']
    for (const s of inputs) {
      expect(sha1Hex(s)).toBe(createHash('sha1').update(s).digest('hex'))
      expect(sha256Hex(s)).toBe(createHash('sha256').update(s).digest('hex'))
    }
    const bytes = new Uint8Array([0, 1, 2, 250, 255])
    expect(sha256Hex(bytes)).toBe(createHash('sha256').update(bytes).digest('hex'))
  })
})

describe('parsers (invented samples)', () => {
  it('payment_received -> credit with UTR and body time', () => {
    const o = parseEmail(email(MAIL.paymentReceived))
    expect(o.class).toBe('txn')
    expect(o.reason).toBe('payment_received')
    expect(o.parsed).toMatchObject({ direction: 'credit', kind: 'NEFT', amountPaise: 500000, accountLast4: '1234', counterparty: 'ACME TRADERS', refId: 'UTR0001', counterpartyIfsc: 'ABCD0123456', timeSource: 'body', parseStatus: 'ok' })
    expect(o.parsed?.occurredAt).toBe(Date.UTC(2026, 11, 3, 8, 8, 38))
  })
  it('debit_alert / credit_alert strip the FUNDS TRANSFER prefix and use the header time', () => {
    const d = parseEmail(email(MAIL.debitAlert)).parsed
    expect(d).toMatchObject({ direction: 'debit', amountPaise: 120000, counterparty: 'BETA SUPPLIES', timeSource: 'header', refId: null })
    const c = parseEmail(email(MAIL.creditAlert)).parsed
    expect(c).toMatchObject({ direction: 'credit', counterparty: 'DELTA STORES' })
  })
  it('balance_alert keeps 0-capable balances and marks cheques', () => {
    const p = parseEmail(email(MAIL.chequeCredit)).parsed
    expect(p).toMatchObject({ kind: 'CHEQUE', balancePaise: 170000, combinedPaise: 170000, direction: 'credit' })
  })
  it('neft_alert (label form) and neft_return read labelled values', () => {
    expect(parseEmail(email(MAIL.neftRequest)).parsed).toMatchObject({ direction: 'debit', refId: 'NEFT111', counterparty: 'GAMMA CO', counterpartyAcct: '123456789' })
    expect(parseEmail(email(MAIL.neftReturn)).parsed).toMatchObject({ direction: 'credit', status: 'returned', refId: 'RET222', origRefId: 'NEFT111', counterpartyBank: 'TESTBANK' })
  })
  it('cheque_returned is an event, not a transaction', () => {
    const o = parseEmail(email(MAIL.chequeReturned))
    expect(o.class).toBe('event')
    expect(o.event).toMatchObject({ accountLast4: '1234', amountPaise: 70000 })
  })
  it('generic fallback is always partial; money words without an amount are unknown', () => {
    const g = parseEmail(email(MAIL.genericOnly))
    expect(g).toMatchObject({ class: 'txn', parseStatus: 'partial', reason: 'generic' })
    expect(g.parsed).toMatchObject({ direction: 'credit', amountPaise: 9950 })
    expect(parseEmail(email(MAIL.moneyNoAmount))).toMatchObject({ class: 'unknown', parseStatus: 'failed' })
  })
  it('OTP and ignored subjects are never parsed', () => {
    expect(parseEmail(email(MAIL.otp)).class).toBe('ignore')
    expect(parseEmail(email(MAIL.debitAlert, 'Your login alert')).class).toBe('ignore')
    expect(parseEmail(email('hello there')).class).toBe('ignore')
  })
  it('custom templates from rules are used (named groups) and bad regexes are skipped', () => {
    const rules = { ...defaults(), customTemplates: [{ id: 'x', regex: '(', direction: 'debit' as const }, { id: 'sh', regex: 'Shop paid (?<amount>[\\d.]+) to (?<counterparty>\\w+)', direction: 'debit' as const }] }
    const o = parseEmail(email('Shop paid 50.25 to MARTA on 04-12-2026'), { rules })
    expect(o.reason).toBe('custom:sh')
    expect(o.parsed).toMatchObject({ direction: 'debit', amountPaise: 5025, counterparty: 'MARTA' })
  })
})

describe('rules', () => {
  it('validateRules fills defaults and drops bad regexes with a report', () => {
    const { rules, errors } = validateRules({ ignoreSubjects: ['ok', '('], aliases: [{ match: 'a', name: 'A' }, { match: '[', name: 'B' }] })
    expect(rules.ignoreSubjects).toEqual(['ok'])
    expect(rules.aliases).toEqual([{ match: 'a', name: 'A' }])
    expect(errors.length).toBe(2)
    expect(rules.categoryRules.length).toBeGreaterThan(0)
    expect(validateRules(5).errors).toHaveLength(1)
  })
  it('alias and category apply at read time; learnCategoryRule goes first and replaces its own', () => {
    let r = defaults()
    r = { ...r, aliases: [{ match: '^acme', name: 'Acme Ltd' }] }
    expect(applyAlias(r, 'ACME TRADERS')).toBe('Acme Ltd')
    expect(applyAlias(r, null)).toBeNull()
    r = learnCategoryRule(r, { counterparty: 'ACME TRADERS', category: 'Sales', direction: 'credit' })
    r = learnCategoryRule(r, { counterparty: 'ACME TRADERS', category: 'Interest', direction: 'credit' })
    expect(r.categoryRules.filter((x) => x.match === '^ACME TRADERS$')).toHaveLength(1)
    expect(applyCategory(r, { direction: 'credit', counterparty: 'ACME TRADERS' })).toBe('Interest')
    expect(r.categories).toContain('Interest')
    expect(() => learnCategoryRule(r, { counterparty: '', category: 'x' })).toThrow()
  })
})

describe('fingerprint / names', () => {
  it('fingerprint is stable and name-normalised', () => {
    const a = { account_last4: '1234', occurred_at: hdr, amount_paise: 100, direction: 'debit', counterparty: 'Beta  Supplies.' }
    expect(fingerprint(a)).toBe(fingerprint({ ...a, counterparty: 'BETA SUPPLIES' }))
    expect(fingerprint(a)).not.toBe(fingerprint({ ...a, amount_paise: 101 }))
    expect(fingerprint(a)).toMatch(/^[0-9a-f]{40}$/)
  })
  it('namesOverlap needs a shared word of 3+ letters, blank matches all', () => {
    expect(namesOverlap('BETA SUPPLIES', 'Supplies Co')).toBe(true)
    expect(namesOverlap('BETA', 'GAMMA')).toBe(false)
    expect(namesOverlap(null, 'GAMMA')).toBe(true)
  })
})

describe('insights (pure)', () => {
  const row = (o: Record<string, unknown>) => ({ id: 1, account_last4: '1234', direction: 'credit' as const, amount_paise: 100, occurred_at: 0, balance_paise: null, dup_of: null, status: 'completed', ...o })
  it('findGaps reports money that arrived unseen', () => {
    const gaps = findGaps([
      row({ id: 1, occurred_at: 0, balance_paise: 100000 }),
      row({ id: 2, occurred_at: 600000, balance_paise: 150000, amount_paise: 20000 })
    ])
    expect(gaps).toHaveLength(1)
    expect(gaps[0]).toMatchObject({ fromId: 1, toId: 2, gapPaise: 30000, expectedPaise: 120000 })
  })
  it('findGaps ignores echoes, requested rows, tiny gaps and short windows', () => {
    expect(findGaps([row({ id: 1, balance_paise: 100000 }), row({ id: 2, occurred_at: 600000, balance_paise: 100100, amount_paise: 0, status: 'x' })])).toHaveLength(0)
    expect(findGaps([row({ id: 1, balance_paise: 100000 }), row({ id: 2, occurred_at: 60000, balance_paise: 500000 })])).toHaveLength(0)
    expect(findGaps([row({ id: 1, balance_paise: 100000 }), row({ id: 2, occurred_at: 600000, balance_paise: 900000, dup_of: 1 })])).toHaveLength(0)
  })
  it('hints: double payment, first payment, outlier amount, large payment', () => {
    const t = { counterparty: 'ACME', direction: 'debit' as const, amount_paise: 500000, occurred_at: 10 * 60000 }
    const prior = [{ counterparty: 'acme', direction: 'debit' as const, amount_paise: 500000, occurred_at: 5 * 60000 }]
    expect(hints(t, prior)[0]).toMatch(/possible double payment: same amount to same party 5 min ago/)
    expect(hints(t, [])).toContain('first payment to this party')
    const many = Array.from({ length: 5 }, (_, i) => ({ counterparty: 'ACME', direction: 'debit' as const, amount_paise: 1000, occurred_at: i }))
    expect(hints({ ...t, amount_paise: 9000 }, many).join('|')).toMatch(/9x the usual/)
    expect(hints({ ...t, counterparty: null }, [], { highlightPaise: 100000 })).toEqual(['large payment'])
    expect(median([3, 1, 2])).toBe(2)
    expect(median([1, 2, 3, 4])).toBe(2.5)
  })
  it('daily summary: IST day range, totals, skipped when empty', () => {
    const r = istDayRange(Date.UTC(2026, 11, 4, 20, 0, 0))
    expect(r.key).toBe('2026-12-05')
    expect(r.to - r.from).toBe(86400000)
    const s = summarize([{ direction: 'credit', amount_paise: 500 }, { direction: 'debit', amount_paise: 200 }])
    expect(s).toEqual({ count: 2, inPaise: 500, outPaise: 200 })
    expect(summaryPayload(s)).toMatchObject({ title: 'Today', detail: 'Received \u20B95 \u00B7 Sent \u20B92 \u00B7 2 transactions' })
    expect(summaryPayload(summarize([]))).toBeNull()
  })
})

describe('alert policy and card text', () => {
  const cfg = { credits: true, debits: true, minRupees: 0, highlightRupees: 500, maxAgeHours: 6 }
  const txn = { direction: 'credit' as const, amount_paise: 60000, occurred_at: 1000, dup_of: null }
  const now = 1000 + 60000
  it('decide applies each filter with its own reason', () => {
    expect(decide(cfg, txn, { now })).toEqual({ show: true, reason: 'ok', highlight: true })
    expect(decide(cfg, txn, { now, isNewTxn: false }).reason).toBe('not_new')
    expect(decide(cfg, txn, { now, isBackfill: true }).reason).toBe('backfill')
    expect(decide(cfg, txn, { now, paused: true }).reason).toBe('paused')
    expect(decide(cfg, { ...txn, dup_of: 9 }, { now }).reason).toBe('echo_duplicate')
    expect(decide(cfg, txn, { now: now + 7 * 3600000 }).reason).toBe('too_old')
    expect(decide({ ...cfg, credits: false }, txn, { now }).reason).toBe('credits_off')
    expect(decide({ ...cfg, debits: false }, { ...txn, direction: 'debit' }, { now }).reason).toBe('debits_off')
    expect(decide({ ...cfg, minRupees: 1000 }, txn, { now }).reason).toBe('below_minimum')
    expect(decide(cfg, null, { now }).reason).toBe('no_txn')
    expect(decide({ ...cfg, maxAgeHours: 0 }, txn, { now: now + 99 * 3600000 }).show).toBe(true)
  })
  it('batch collapses into a digest above the limit', () => {
    const items = Array.from({ length: 4 }, (_, i) => ({ txn: { direction: i === 0 ? ('debit' as const) : ('credit' as const), amount_paise: 100 }, highlight: false }))
    expect(batch(items, 4).digest).toBeNull()
    const b = batch(items, 3)
    expect(b.singles).toHaveLength(0)
    expect(b.digest).toEqual({ count: 4, inPaise: 300, outPaise: 100 })
    expect(digestText(b.digest!)).toMatchObject({ kind: 'digest', title: '4 new transactions', detail: 'in \u20B93 \u00B7 out \u20B91' })
  })
  it('cardText is one bold line plus grey detail and never prints null', () => {
    const c = cardText({ direction: 'credit', amount_paise: 123450, counterparty: 'ACME TRADERS', kind: 'NEFT', account_last4: '1234', balance_paise: 500000, occurred_at: Date.UTC(2026, 11, 3, 8, 8, 0) }, { rules: { aliases: [{ match: '^ACME', name: 'Acme' }] }, accounts: [{ last4: '1234', nickname: 'Main' }], highlight: true })
    expect(c.title).toBe('Received \u20B91,234.50')
    expect(c.detail).toBe('Acme \u00B7 NEFT \u00B7 A/c \u20261234 (Main) \u00B7 Bal \u20B95,000 \u00B7 1:38 PM')
    expect(c.highlight).toBe(true)
    const bare = cardText({ direction: 'debit', amount_paise: 500, kind: 'OTHER' })
    expect(bare).toMatchObject({ title: 'Sent \u20B95', detail: '' })
    expect(JSON.stringify(bare)).not.toMatch(/null|undefined/)
    expect(istClock(Date.UTC(2026, 0, 1, 18, 30, 0))).toBe('12:00 AM')
  })
})

describe('statusText', () => {
  it('words for each state', () => {
    const now = 10 * 3600000
    expect(statusText({ state: 'idling' }, { configured: false })).toMatch(/not set up/)
    expect(statusText({ state: 'idling', lastOkAt: now - 5 * 60000 }, { configured: true, now })).toBe('Listening \u00B7 last check 5 min ago')
    expect(statusText({ state: 'reconnecting', retryInMs: 4000 }, { configured: true, paused: true })).toBe('Offline, retrying in 4 s \u00B7 alerts paused')
    expect(statusText({ state: 'auth_failed' }, { configured: true })).toMatch(/Login rejected/)
  })
})

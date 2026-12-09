import { describe, expect, it } from 'vitest'
import {
  EMPTY_FILTER, bannerFor, dayTotals, emptyCopy, filterToInput, ignoreKeyWhileTyping, isFilterActive, istDayStart, mergeRows, parseTags, rowText, stepDay, stepRange,
  todayFilter, virtualWindow, type TxnItem
} from '../uiModel'
import type { FintrayStatus } from '../channels'

const NOW = Date.parse('2026-12-08T10:00:00+05:30')
const t = (o: Partial<TxnItem> = {}): TxnItem => ({
  id: 1, direction: 'credit', kind: 'upi', amount_paise: 120000, occurred_at: NOW, account_last4: '1234', counterparty: 'ASHA STORES', counterparty_display: 'Asha Stores',
  category: null, note: null, tags: [], hidden: 0, status: 'completed', parse_status: 'ok', dup_of: null, reversal_of: null, ref_id: 'R1', balance_paise: null, narration: null, ...o
})
const st = (o: Partial<FintrayStatus> = {}): FintrayStatus => ({ state: 'idling', lastOkAt: NOW - 120_000, lastError: null, retryInMs: null, paused: false, configured: true, newMails: 0, awayPending: 0, ...o })

describe('filters and dates (IST)', () => {
  it('a date range is inclusive and sent with an exclusive end at 00:00 IST', () => {
    const f = filterToInput({ ...EMPTY_FILTER, fromDate: '2026-12-08', toDate: '2026-12-08' })
    expect(f.from).toBe(Date.parse('2026-12-08T00:00:00+05:30'))
    expect(f.to).toBe(Date.parse('2026-12-09T00:00:00+05:30'))
    expect(f.limit).toBe(200)
    expect(f.offset).toBe(0)
  })
  it('empty and invalid fields are left out; the search text is trimmed and capped', () => {
    const f = filterToInput({ ...EMPTY_FILTER, q: '  asha  ', fromDate: '2026-13-40', includeHidden: true })
    expect(f).toEqual({ limit: 200, offset: 0, q: 'asha', includeHidden: true })
    expect(filterToInput({ ...EMPTY_FILTER, q: 'x'.repeat(500) }).q).toHaveLength(200)
    expect(istDayStart('nope')).toBeNull()
  })
  it('today is the current IST day, even just after midnight IST (previous UTC day)', () => {
    const f = todayFilter(Date.parse('2026-12-08T00:10:00+05:30'))
    expect(f.fromDate).toBe('2026-12-08')
    expect(f.toDate).toBe('2026-12-08')
  })
  it('stepDay crosses month and year ends', () => {
    expect(stepDay('2026-12-31', 1)).toBe('2027-01-01')
    expect(stepDay('2026-03-01', -1)).toBe('2026-02-28')
    expect(stepDay('bad', 1)).toBe('bad')
  })
  it('Left / Right: one day, or one whole month, or nothing for other ranges', () => {
    expect(stepRange(EMPTY_FILTER, -1, NOW)).toMatchObject({ fromDate: '2026-12-07', toDate: '2026-12-07' })
    expect(stepRange({ ...EMPTY_FILTER, fromDate: '2026-12-08', toDate: '2026-12-08' }, 1, NOW)).toMatchObject({ fromDate: '2026-12-09', toDate: '2026-12-09' })
    expect(stepRange({ ...EMPTY_FILTER, fromDate: '2026-12-01', toDate: '2026-12-31' }, 1, NOW)).toMatchObject({ fromDate: '2027-01-01', toDate: '2027-01-31' })
    expect(stepRange({ ...EMPTY_FILTER, fromDate: '2026-03-01', toDate: '2026-03-31' }, -1, NOW)).toMatchObject({ fromDate: '2026-02-01', toDate: '2026-02-28' })
    const odd = { ...EMPTY_FILTER, fromDate: '2026-12-03', toDate: '2026-12-20' }
    expect(stepRange(odd, 1, NOW)).toBe(odd)
  })
  it('isFilterActive ignores whitespace-only search', () => {
    expect(isFilterActive({ ...EMPTY_FILTER, q: '  ' })).toBe(false)
    expect(isFilterActive({ ...EMPTY_FILTER, direction: 'debit' })).toBe(true)
  })
})

describe('tags, rows, totals', () => {
  it('tags: trimmed, unique, at most 10 of 24 characters', () => {
    expect(parseTags(' rent, Rent ,milk,, a'.repeat(1))).toEqual(['rent', 'milk', 'a'])
    expect(parseTags(Array.from({ length: 15 }, (_, i) => 't' + i).join(','))).toHaveLength(10)
    expect(parseTags('x'.repeat(40))[0]).toHaveLength(24)
  })
  it('row text: signed integer-paise amount, name fallback, flags', () => {
    const r = rowText(t({ tags: ['rent'], category: 'Shop' }))
    expect(r.amount).toBe('+\u20B91,200.00')
    expect(r.title).toBe('Asha Stores')
    expect(r.detail).toBe('UPI · A/c 1234 · Shop · #rent')
    expect(r.time).toBe('10:00')
    const d = rowText(t({ direction: 'debit', amount_paise: 35000, counterparty: null, counterparty_display: null, hidden: 1, status: 'returned', dup_of: 9, parse_status: 'partial' }))
    expect(d.amount).toBe('-\u20B9350.00')
    expect(d.title).toBe('Money paid')
    expect(d.flags).toEqual(['hidden', 'returned', 'duplicate', 'partial'])
  })
  it('day totals skip hidden, duplicate and returned rows', () => {
    const rows = [t({ id: 1 }), t({ id: 2, direction: 'debit', amount_paise: 50000 }), t({ id: 3, hidden: 1 }), t({ id: 4, dup_of: 1 }), t({ id: 5, status: 'returned' })]
    expect(dayTotals(rows)).toEqual({ inPaise: 120000, outPaise: 50000, count: 2 })
  })
})

describe('status banner', () => {
  it('covers every state in plain words, never server text', () => {
    expect(bannerFor(null, NOW).text).toBe('Checking FinTray…')
    expect(bannerFor(st({ configured: false }), NOW)).toMatchObject({ tone: 'info', action: 'settings' })
    expect(bannerFor(st({ state: 'auth_failed', lastError: 'AUTHENTICATIONFAILED user@x.com' }), NOW)).toMatchObject({ tone: 'danger', text: 'Gmail rejected the login', action: 'settings' })
    const re = bannerFor(st({ state: 'reconnecting', retryInMs: 12_000 }), NOW)
    expect(re).toMatchObject({ tone: 'warn', text: 'Offline, reconnecting', action: 'checkNow' })
    expect(re.detail).toContain('Last check 2 min ago.')
    expect(re.detail).toContain('12 s')
    expect(bannerFor(st({ state: 'catching_up' }), NOW).text).toBe('Checking mail…')
    expect(bannerFor(st({ state: 'stopped' }), NOW)).toMatchObject({ tone: 'warn', action: 'resume' })
    expect(bannerFor(st({ paused: true }), NOW).text).toBe('Alerts are paused')
    expect(bannerFor(st(), NOW)).toMatchObject({ tone: 'ok', text: 'Listening' })
    expect(JSON.stringify(bannerFor(st({ state: 'auth_failed', lastError: 'user@x.com' }), NOW))).not.toContain('user@x.com')
  })
})

describe('first-use empty states', () => {
  it('not set up and empty -> set up; empty -> waiting; filtered -> clear; today -> History', () => {
    expect(emptyCopy('today', st({ configured: false }), 0, false).action).toBe('settings')
    expect(emptyCopy('history', st(), 0, false).title).toBe('Nothing here yet')
    expect(emptyCopy('history', st(), 40, true).action).toBe('clearFilters')
    expect(emptyCopy('today', st(), 40, false)).toMatchObject({ title: 'No transactions today', action: 'history' })
    expect(emptyCopy('history', st(), 40, false).action).toBeNull()
  })
})

describe('virtual list window and no whole-list re-render', () => {
  it('renders only the viewport plus overscan, with spacers for the rest', () => {
    const w = virtualWindow(10_000, 5200, 520, 52, 8)
    expect(w.start).toBe(92)
    expect(w.end).toBe(92 + 8 + 10 + 8)
    expect(w.padTop).toBe(92 * 52)
    expect(w.padBottom).toBe((10_000 - w.end) * 52)
    expect(w.end - w.start).toBeLessThan(40)
  })
  it('edges: empty list, top, bottom', () => {
    expect(virtualWindow(0, 0, 500, 52)).toEqual({ start: 0, end: 0, padTop: 0, padBottom: 0 })
    expect(virtualWindow(100, 0, 520, 52).start).toBe(0)
    const b = virtualWindow(100, 99 * 52, 520, 52)
    expect(b.end).toBe(100)
    expect(b.padBottom).toBe(0)
  })
  it('a refresh keeps the same object for every unchanged row and replaces only the edited one', () => {
    const prev = [t({ id: 1 }), t({ id: 2 }), t({ id: 3 })]
    const next = [t({ id: 1 }), t({ id: 2, note: 'paid' }), t({ id: 3 }), t({ id: 4 })]
    const m = mergeRows(prev, next)
    expect(m[0]).toBe(prev[0])
    expect(m[1]).toBe(next[1])
    expect(m[2]).toBe(prev[2])
    expect(m[3]).toBe(next[3])
  })
})

describe('typing guard for plain keys', () => {
  const plain = { ctrlKey: false, altKey: false, metaKey: false }
  it('ignores plain keys in text boxes, never ignores Alt / Ctrl keys', () => {
    expect(ignoreKeyWhileTyping(plain, { tagName: 'INPUT' })).toBe(true)
    expect(ignoreKeyWhileTyping(plain, { tagName: 'textarea' })).toBe(true)
    expect(ignoreKeyWhileTyping(plain, { tagName: 'DIV', isContentEditable: true })).toBe(true)
    expect(ignoreKeyWhileTyping(plain, { tagName: 'DIV' })).toBe(false)
    expect(ignoreKeyWhileTyping({ ...plain, altKey: true }, { tagName: 'INPUT' })).toBe(false)
    expect(ignoreKeyWhileTyping(plain, null)).toBe(false)
  })
})

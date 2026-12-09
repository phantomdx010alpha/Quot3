/**
 * Phase 325 (M27-14) - the pure view model of the phone's FinTray pages (Today, History, detail). No DOM, no database, no clock of its own.
 * READ ONLY: nothing here describes an edit. Money is integer paise printed by the ONE FinTray `formatRupees`; days are IST calendar dates
 * (the same helpers as the desktop pages). Words are plain, no emoji.
 */
import { istDate } from '../../../shared/fintray/dates'
import { formatRupees } from '../../../shared/fintray/money'
import { DAY_MS, dayLabel, isYmd, istDayStart, istTime, stepDay } from '../../../shared/fintray/uiModel'
import type { FintrayQuery, FintrayRow } from '../../data/fintrayRepo'

export const FINTRAY_WORDS = {
  readOnly: 'Read only. FinTray is managed on the office computer.',
  title: 'FinTray',
  profileNote: 'Bank alerts read on the office computer. This phone only looks at them.',
  open: 'Open FinTray',
  empty: 'Nothing here yet',
  emptyDesc: 'No FinTray transactions have reached this phone yet. They arrive after the office computer shares them.',
  noMatch: 'No transactions match',
  noMatchDesc: 'Try a shorter search or clear the filters.',
  noToday: 'No transactions today',
  noTodayDesc: 'Nothing has arrived yet today. Older ones are in History.',
  notifyTitle: 'Notifications',
  notifyOn: 'Notifications are on.',
  notifyOnOpenOnly: 'Notifications are on while the app is open. This app build cannot notify when it is closed.',
  notifyOff: 'Get a short alert when a new bank transaction arrives. It says only that something new came; the amount stays inside the app.',
  notifyDenied: 'Notifications are off for Quot3. Turn them on in the phone settings.',
  notifyButton: 'Turn on notifications',
  received: 'Received',
  sent: 'Sent'
} as const

/** A sync older than this shows the banner [A: 24 h]. */
export const FINTRAY_STALE_MS = 24 * 60 * 60 * 1000
export const TODAY_LAST_N = 10

export interface FintrayBanner { tone: 'warn' | 'info'; text: string; detail: string }

function agoWords(ms: number): string {
  const m = Math.max(0, Math.round(ms / 60000))
  if (m < 1) return 'just now'
  if (m < 60) return `${m} min ago`
  const h = Math.round(m / 60)
  return h < 48 ? `${h} h ago` : `${Math.round(h / 24)} days ago`
}

/** `lastPullAt` = when this phone last finished a FinTray pull (null = never). `total` = how many transactions it holds. */
export function syncBanner(lastPullAt: string | null, nowMs: number, total: number): FintrayBanner | null {
  const at = lastPullAt === null ? NaN : Date.parse(lastPullAt)
  if (!Number.isFinite(at)) return total === 0 ? { tone: 'info', text: 'Waiting for the first update', detail: 'Open the app with a connection and give it a moment.' } : { tone: 'warn', text: 'Not updated recently', detail: 'Connect to the internet to see the newest transactions.' }
  if (nowMs - at > FINTRAY_STALE_MS) return { tone: 'warn', text: 'Not updated recently', detail: `Last update ${agoWords(nowMs - at)}. Connect to the internet to see the newest transactions.` }
  return null
}

export interface RowView {
  readonly id: string
  readonly amount: string
  readonly tone: 'credit' | 'debit'
  readonly title: string
  readonly detail: string
  readonly time: string
  readonly day: string
  readonly note: string
  readonly flags: readonly ('hidden' | 'returned' | 'requested' | 'duplicate')[]
}

const KIND_WORDS: Record<string, string> = { upi: 'UPI', neft: 'NEFT', imps: 'IMPS', rtgs: 'RTGS', cheque: 'Cheque', atm: 'ATM', card: 'Card' }
export const kindWord = (k: string): string => (k ? (KIND_WORDS[k.toLowerCase()] ?? k.charAt(0).toUpperCase() + k.slice(1)) : '')

export function rowView(r: FintrayRow, nowMs: number): RowView {
  const t = r.txn
  const flags: ('hidden' | 'returned' | 'requested' | 'duplicate')[] = []
  if (r.meta?.hidden === true) flags.push('hidden')
  if (t.status === 'returned') flags.push('returned')
  if (t.status === 'requested') flags.push('requested')
  if (t.dupOf !== null && r.meta?.notDup !== true) flags.push('duplicate')
  const detail = [kindWord(t.kindName), t.accountLast4 ? `A/c ${t.accountLast4}` : '', r.meta?.category ?? '', ...(r.meta?.tags ?? []).map((x) => `#${x}`)].filter(Boolean).join(' · ')
  return {
    id: t.id,
    amount: Number.isInteger(t.amountPaise) ? (t.dir === 'credit' ? '+' : '-') + formatRupees(Math.abs(t.amountPaise)) : '',
    tone: t.dir,
    title: (t.counterparty ?? '').trim() || (t.dir === 'credit' ? 'Money received' : 'Money paid'),
    detail,
    time: istTime(t.occurredAt),
    day: dayLabel(t.occurredAt, nowMs),
    note: r.meta?.note ?? '',
    flags
  }
}

// ---- Today -----------------------------------------------------------------------------------------------------------------

/** The query for "today" in IST. */
export function todayQuery(nowMs: number): FintrayQuery {
  const from = istDayStart(istDate(nowMs)) ?? nowMs
  return { fromMs: from, toMs: from + DAY_MS }
}

// ---- History: day / month / range ------------------------------------------------------------------------------------------

export type RangeMode = 'day' | 'month' | 'range' | 'all'
export interface HistoryFilter { mode: RangeMode; day: string; from: string; to: string; q: string; direction: '' | 'credit' | 'debit'; account: string; category: string; includeHidden: boolean }

export const historyFilterFor = (nowMs: number): HistoryFilter => ({ mode: 'day', day: istDate(nowMs), from: istDate(nowMs), to: istDate(nowMs), q: '', direction: '', account: '', category: '', includeHidden: false })

/** `YYYY-MM` of a `YYYY-MM-DD`. */
const monthOf = (ymd: string): string => ymd.slice(0, 7)
function monthBounds(ymd: string): { from: number; to: number } | null {
  const first = istDayStart(`${monthOf(ymd)}-01`)
  if (first === null) return null
  const y = Number(ymd.slice(0, 4)), m = Number(ymd.slice(5, 7))
  const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`
  const to = istDayStart(next)
  return to === null ? null : { from: first, to }
}

/** The repo query for a History filter, or null while the dates are not valid (the page then shows the dates in error and asks for nothing). */
export function historyQuery(f: HistoryFilter): FintrayQuery | null {
  let fromMs: number | undefined, toMs: number | undefined
  if (f.mode === 'all') {
    // no dates: a search across every day
  } else if (f.mode === 'day') {
    const s = istDayStart(f.day)
    if (s === null) return null
    fromMs = s; toMs = s + DAY_MS
  } else if (f.mode === 'month') {
    const b = monthBounds(f.day)
    if (!isYmd(f.day) || b === null) return null
    fromMs = b.from; toMs = b.to
  } else {
    const a = istDayStart(f.from), b = istDayStart(f.to)
    if (a === null || b === null || b < a) return null
    fromMs = a; toMs = b + DAY_MS
  }
  const q: FintrayQuery = { includeHidden: f.includeHidden }
  if (fromMs !== undefined && toMs !== undefined) { q.fromMs = fromMs; q.toMs = toMs }
  if (f.q.trim() !== '') q.q = f.q
  if (f.direction !== '') q.direction = f.direction
  if (f.account !== '') q.accountLast4 = f.account
  if (f.category !== '') q.category = f.category
  return q
}

/** Previous / next day or month for the arrows. Range mode has none. */
export function stepFilter(f: HistoryFilter, delta: -1 | 1): HistoryFilter {
  if (f.mode === 'day') return { ...f, day: stepDay(f.day, delta) }
  if (f.mode === 'month') {
    const b = monthBounds(f.day)
    if (b === null) return f
    const target = delta === 1 ? b.to + 12 * 3600_000 : b.from - 12 * 3600_000
    return { ...f, day: istDate(target) }
  }
  return f
}

export function rangeLabel(f: HistoryFilter, nowMs: number): string {
  if (f.mode === 'day') { const s = istDayStart(f.day); return s === null ? f.day : dayLabel(s + 12 * 3600_000, nowMs) === 'Today' ? 'Today' : f.day }
  if (f.mode === 'month') return monthOf(f.day)
  if (f.mode === 'all') return 'All days'
  return `${f.from} to ${f.to}`
}

export function isFilterActive(f: HistoryFilter): boolean {
  return f.q.trim() !== '' || f.direction !== '' || f.account !== '' || f.category !== '' || f.includeHidden
}

// ---- detail ----------------------------------------------------------------------------------------------------------------

export interface DetailLine { readonly label: string; readonly value: string }
const when = (ms: number): string => `${istDate(ms)} ${istTime(ms)}`
const statusWord = (s: string): string => (s === 'returned' ? 'Returned' : s === 'requested' ? 'Requested' : 'Completed')

/** Every field of the record, as plain label / value lines (no ids shown to the person, no account number: the record does not carry one). Empty values are left out. */
export function detailLines(r: FintrayRow): DetailLine[] {
  const t = r.txn, m = r.meta
  const out: DetailLine[] = [
    { label: 'Direction', value: t.dir === 'credit' ? 'Money received' : 'Money paid' },
    { label: 'Amount', value: formatRupees(t.amountPaise) },
    { label: 'Type', value: kindWord(t.kindName) },
    { label: 'Status', value: statusWord(t.status) },
    { label: 'Happened', value: when(t.occurredAt) },
    { label: 'Read at', value: when(t.receivedAt) }
  ]
  const add = (label: string, value: string | null | undefined): void => { if (value !== null && value !== undefined && value !== '') out.push({ label, value }) }
  add('Account', t.accountLast4 ? `ending ${t.accountLast4}` : null)
  add('Name', t.counterparty)
  add('Bank', t.counterpartyBank)
  add('Reference', t.refId)
  add('Balance after', t.balancePaise === null ? null : formatRupees(t.balancePaise))
  add('Narration', t.narration)
  add('Possible duplicate', t.dupOf !== null ? (m?.notDup === true ? 'Marked as not a duplicate' : 'Yes') : null)
  add('Reversal of another payment', t.reversalOf !== null ? 'Yes' : null)
  add('Read by parser version', String(t.parserVersion))
  if (m) {
    add('Category', m.category)
    add('Note', m.note)
    add('Tags', m.tags.length > 0 ? m.tags.map((x) => `#${x}`).join(' ') : null)
    add('Hidden', m.hidden ? 'Yes' : null)
  }
  return out
}

/** Totals line words, e.g. "Received ₹1,200.00 · Sent ₹350.00 · 4 transactions". */
export function totalsWords(t: { inPaise: number; outPaise: number; count: number }): string {
  return `${FINTRAY_WORDS.received} ${formatRupees(t.inPaise)} · ${FINTRAY_WORDS.sent} ${formatRupees(t.outPaise)} · ${t.count} ${t.count === 1 ? 'transaction' : 'transactions'}`
}

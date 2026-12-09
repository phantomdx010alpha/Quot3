// Phase 321 (M27 D2): pure view-model for the FinTray desktop pages (Today, History, status banner, virtual list).
// No DOM, no Electron, no IPC. Money is integer paise; times are epoch ms; days are IST calendar dates.
import { formatRupees } from './money'
import { istDate } from './dates'
import type { FintrayStatus } from './channels'
import type { TxnFilterInput } from './ipc'

const IST_MS = 330 * 60 * 1000
export const DAY_MS = 86_400_000
export const PAGE_SIZE = 200

/** The fields of a transaction the pages show (a subset of the repo's `TxnView`; the bridge types rows as `unknown`, so the pages cast to this). */
export interface TxnItem {
  id: number
  direction: 'credit' | 'debit'
  kind: string
  amount_paise: number
  occurred_at: number
  account_last4: string | null
  counterparty: string | null
  counterparty_display: string | null
  category: string | null
  note: string | null
  tags: string[]
  hidden: number
  status: 'requested' | 'completed' | 'returned'
  parse_status: 'ok' | 'partial'
  dup_of: number | null
  reversal_of: number | null
  ref_id: string | null
  balance_paise: number | null
  narration: string | null
}

export interface UiFilter {
  q: string
  /** IST dates `YYYY-MM-DD`, inclusive; '' = open. */
  fromDate: string
  toDate: string
  direction: '' | 'credit' | 'debit'
  category: string
  account: string
  includeHidden: boolean
}

export const EMPTY_FILTER: UiFilter = { q: '', fromDate: '', toDate: '', direction: '', category: '', account: '', includeHidden: false }

const YMD = /^\d{4}-\d{2}-\d{2}$/
export const isYmd = (s: string): boolean => YMD.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z'))

/** Epoch ms of 00:00 IST on a `YYYY-MM-DD` date (null if the date is not valid). */
export function istDayStart(ymd: string): number | null {
  return isYmd(ymd) ? Date.parse(ymd + 'T00:00:00Z') - IST_MS : null
}

/** Move an IST date by whole days (used by the Left / Right keys in History). */
export function stepDay(ymd: string, delta: number): string {
  const s = istDayStart(ymd)
  return s === null ? ymd : istDate(s + delta * DAY_MS + 12 * 3600_000)
}

/** The IPC filter for a UI filter. Dates are inclusive on both ends; `to` is sent exclusive (next day 00:00 IST). */
export function filterToInput(f: UiFilter, page: { limit?: number; offset?: number } = {}): TxnFilterInput {
  const out: TxnFilterInput = { limit: page.limit ?? PAGE_SIZE, offset: page.offset ?? 0 }
  const q = f.q.trim()
  if (q) out.q = q.slice(0, 200)
  const from = istDayStart(f.fromDate)
  if (from !== null) out.from = from
  const to = istDayStart(f.toDate)
  if (to !== null) out.to = to + DAY_MS
  if (f.direction) out.direction = f.direction
  if (f.category) out.category = f.category
  if (f.account) out.account = f.account
  if (f.includeHidden) out.includeHidden = true
  return out
}

/** The Today page asks for the current IST day, nothing else. */
export function todayFilter(now: number): UiFilter {
  const d = istDate(now)
  return { ...EMPTY_FILTER, fromDate: d, toDate: d }
}

export function isFilterActive(f: UiFilter): boolean {
  return !!(f.q.trim() || f.fromDate || f.toDate || f.direction || f.category || f.account || f.includeHidden)
}

/** Tags typed as "a, b c" -> trimmed, unique (case-insensitive), at most 10 of 24 characters (the IPC limits). */
export function parseTags(text: string): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of text.split(/[,\n]/)) {
    const t = raw.trim().slice(0, 24)
    const k = t.toLowerCase()
    if (!t || seen.has(k)) continue
    seen.add(k)
    out.push(t)
    if (out.length === 10) break
  }
  return out
}

export interface RowText {
  /** "+₹1,200.00" / "-₹350.00" ("" when the amount is unknown). */
  amount: string
  tone: 'credit' | 'debit'
  title: string
  /** Small grey detail line: kind, account, category, status. */
  detail: string
  time: string
  note: string
  flags: Array<'hidden' | 'returned' | 'requested' | 'duplicate' | 'partial'>
}

const KIND_WORDS: Record<string, string> = { upi: 'UPI', neft: 'NEFT', imps: 'IMPS', rtgs: 'RTGS', cheque: 'Cheque', atm: 'ATM', card: 'Card' }
const kindWord = (k: string): string => (k ? (KIND_WORDS[k.toLowerCase()] ?? k.charAt(0).toUpperCase() + k.slice(1)) : '')

/** HH:MM in IST. */
export function istTime(ms: number): string {
  return new Date(ms + IST_MS).toISOString().slice(11, 16)
}

/** Everything a list row prints, computed once per row (the row component is memoised on the row object). */
export function rowText(t: TxnItem): RowText {
  const amount = Number.isInteger(t.amount_paise) ? (t.direction === 'credit' ? '+' : '-') + formatRupees(Math.abs(t.amount_paise)) : ''
  const flags: RowText['flags'] = []
  if (t.hidden) flags.push('hidden')
  if (t.status === 'returned') flags.push('returned')
  if (t.status === 'requested') flags.push('requested')
  if (t.dup_of !== null) flags.push('duplicate')
  if (t.parse_status === 'partial') flags.push('partial')
  const detail = [kindWord(t.kind), t.account_last4 ? 'A/c ' + t.account_last4 : '', t.category ?? '', ...t.tags.map((x) => '#' + x)].filter(Boolean).join(' · ')
  return {
    amount,
    tone: t.direction,
    title: (t.counterparty_display ?? t.counterparty ?? '').trim() || (t.direction === 'credit' ? 'Money received' : 'Money paid'),
    detail,
    time: istTime(t.occurred_at),
    note: t.note ?? '',
    flags
  }
}

export interface DayGroup { date: string; label: string }
/** Day heading for a row ("Today", "Yesterday" or the date). */
export function dayLabel(ms: number, now: number): string {
  const d = istDate(ms)
  const today = istDate(now)
  if (d === today) return 'Today'
  if (d === istDate(now - DAY_MS)) return 'Yesterday'
  return d
}

export type BannerTone = 'ok' | 'warn' | 'danger' | 'info'
export interface Banner {
  tone: BannerTone
  /** One bold line. */
  text: string
  /** Small grey detail. */
  detail: string
  /** What the button does (the page decides the label's key hint). */
  action: 'checkNow' | 'settings' | 'resume' | null
}

function agoWords(ms: number): string {
  const m = Math.max(0, Math.round(ms / 60000))
  if (m < 1) return 'just now'
  if (m < 60) return m + ' min ago'
  const h = Math.round(m / 60)
  return h < 48 ? h + ' h ago' : Math.round(h / 24) + ' days ago'
}

/** The status banner: last OK, reconnecting, auth failed, not set up, paused. No server text, no addresses. */
export function bannerFor(st: FintrayStatus | null, now: number): Banner {
  if (!st) return { tone: 'info', text: 'Checking FinTray…', detail: '', action: null }
  if (!st.configured) return { tone: 'info', text: 'FinTray is not set up yet', detail: 'Add your Gmail address and App Password in Settings to start.', action: 'settings' }
  if (st.state === 'auth_failed') return { tone: 'danger', text: 'Gmail rejected the login', detail: 'Check the App Password in Settings. Nothing is lost; mail is picked up again once it works.', action: 'settings' }
  if (st.state === 'reconnecting') {
    const retry = st.retryInMs ? ` Trying again in ${Math.max(1, Math.round(st.retryInMs / 1000))} s.` : ''
    return { tone: 'warn', text: 'Offline, reconnecting', detail: (st.lastOkAt ? 'Last check ' + agoWords(now - st.lastOkAt) + '.' : 'No check yet.') + retry, action: 'checkNow' }
  }
  if (st.state === 'connecting' || st.state === 'catching_up') return { tone: 'info', text: 'Checking mail…', detail: st.lastOkAt ? 'Last check ' + agoWords(now - st.lastOkAt) + '.' : '', action: null }
  if (st.state === 'stopped') return { tone: 'warn', text: 'FinTray is not listening', detail: 'Mail is not being checked right now.', action: 'resume' }
  if (st.paused) return { tone: 'warn', text: 'Alerts are paused', detail: 'New transactions are still saved; only the pop-up cards are off.', action: 'resume' }
  return { tone: 'ok', text: 'Listening', detail: st.lastOkAt ? 'Last check ' + agoWords(now - st.lastOkAt) + '.' : 'Waiting for the first check.', action: null }
}

export interface EmptyCopy { title: string; description: string; action: 'settings' | 'clearFilters' | 'history' | null }

/** First-use and no-result messages. `total` = all rows ever stored (facets.total), `shown` = rows for the current filter. */
export function emptyCopy(page: 'today' | 'history', st: FintrayStatus | null, total: number, filtered: boolean): EmptyCopy {
  if (st && !st.configured && total === 0) return { title: 'Set up FinTray', description: 'Add your Gmail address and App Password in Settings. Bank alert e-mails will then appear here by themselves.', action: 'settings' }
  if (total === 0) return { title: 'Nothing here yet', description: 'No transactions have been read so far. New bank alerts show up here as soon as they arrive.', action: null }
  if (filtered) return { title: 'No transactions match', description: 'Try a shorter search or clear the filters.', action: 'clearFilters' }
  if (page === 'today') return { title: 'No transactions today', description: 'Nothing has arrived yet today. Older ones are in History.', action: 'history' }
  return { title: 'No transactions to show', description: 'Hidden transactions stay out of this list unless you ask for them.', action: null }
}

export interface VirtualWindow { start: number; end: number; padTop: number; padBottom: number }

/** Which rows to render for a scroll position (fixed row height). Rows outside the window are spacers, so scrolling never re-renders the whole list. */
export function virtualWindow(count: number, scrollTop: number, viewport: number, rowHeight: number, overscan = 8): VirtualWindow {
  if (count <= 0 || rowHeight <= 0) return { start: 0, end: 0, padTop: 0, padBottom: 0 }
  const first = Math.max(0, Math.floor(scrollTop / rowHeight) - overscan)
  const last = Math.min(count, Math.ceil((scrollTop + Math.max(0, viewport)) / rowHeight) + overscan)
  const start = Math.min(first, count)
  const end = Math.max(start, last)
  return { start, end, padTop: start * rowHeight, padBottom: (count - end) * rowHeight }
}

/** Merge a freshly loaded page into the list by id without touching rows that did not change (same object kept => memo rows skip). */
export function mergeRows(prev: readonly TxnItem[], next: readonly TxnItem[]): TxnItem[] {
  const old = new Map(prev.map((r) => [r.id, r]))
  return next.map((r) => {
    const o = old.get(r.id)
    return o && sameRow(o, r) ? o : r
  })
}

function sameRow(a: TxnItem, b: TxnItem): boolean {
  return a.category === b.category && a.note === b.note && a.hidden === b.hidden && a.status === b.status && a.amount_paise === b.amount_paise
    && a.counterparty_display === b.counterparty_display && a.dup_of === b.dup_of && a.tags.length === b.tags.length && a.tags.every((t, i) => t === b.tags[i])
}

/** Day totals for the Today header (credits, debits, count) from the loaded rows; hidden and duplicate rows are not counted. */
export function dayTotals(rows: readonly TxnItem[]): { inPaise: number; outPaise: number; count: number } {
  let inPaise = 0
  let outPaise = 0
  let count = 0
  for (const r of rows) {
    if (r.hidden || r.dup_of !== null || r.status === 'returned' || !Number.isInteger(r.amount_paise)) continue
    count++
    if (r.direction === 'credit') inPaise += r.amount_paise
    else outPaise += r.amount_paise
  }
  return { inPaise, outPaise, count }
}

const lastDayOfMonth = (y: number, m: number): number => new Date(Date.UTC(y, m, 0)).getUTCDate()

/** Left / Right in History: one day when the range is a single day (or empty = today), one whole month when it is exactly a calendar month; any other range is left alone. */
export function stepRange(f: UiFilter, delta: number, now: number): UiFilter {
  if (!f.fromDate && !f.toDate) { const d = stepDay(istDate(now), delta); return { ...f, fromDate: d, toDate: d } }
  if (f.fromDate && f.fromDate === f.toDate) { const d = stepDay(f.fromDate, delta); return { ...f, fromDate: d, toDate: d } }
  if (isYmd(f.fromDate) && isYmd(f.toDate)) {
    const y = Number(f.fromDate.slice(0, 4)), m = Number(f.fromDate.slice(5, 7))
    if (f.fromDate.endsWith('-01') && f.toDate === `${f.fromDate.slice(0, 8)}${String(lastDayOfMonth(y, m)).padStart(2, '0')}`) {
      const t = y * 12 + (m - 1) + delta
      const ny = Math.floor(t / 12), nm = (t % 12) + 1
      const base = `${String(ny).padStart(4, '0')}-${String(nm).padStart(2, '0')}-`
      return { ...f, fromDate: base + '01', toDate: base + String(lastDayOfMonth(ny, nm)).padStart(2, '0') }
    }
  }
  return f
}

/** Unmodified keys ('/', Left, Right) must not fire while the person is typing. Modified keys (Alt / Ctrl) always fire. */
export function ignoreKeyWhileTyping(e: { ctrlKey: boolean; altKey: boolean; metaKey: boolean }, target: { tagName?: string; isContentEditable?: boolean } | null): boolean {
  if (e.ctrlKey || e.altKey || e.metaKey) return false
  if (!target) return false
  const tag = (target.tagName ?? '').toUpperCase()
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable === true
}

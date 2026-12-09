/**
 * Phase 325 (M27-14) - the phone's FinTray pages: Today, History (day / month / range / all days, search, filters, totals) and the transaction detail.
 * READ ONLY: no button here changes a transaction; the page says so in words. Reads through `data/fintrayRepo` only; works offline (it reads the phone).
 * The route is gated by `seeFintray` where it is registered (`gatedScreen`), and the Profile entry only shows with the right. Tokens only, Phosphor icons only, no emoji.
 * The list is capped at one page of rows with a "Show more" button (nothing is drawn that is not needed).
 */
import { useCallback, useEffect, useMemo, useState, type ReactElement } from 'react'
import type { FintrayPushController, PushUiState } from '../../native/fintrayPush'
import { ArrowLeft, CaretLeft, CaretRight, Eye, MagnifyingGlass } from '@phosphor-icons/react'
import type { PhoneDb } from '../../data/db'
import { countFintray, facetsOf, filterFintray, listFintray, readFintrayLastPullAt, totalsOf, type FintrayRow } from '../../data/fintrayRepo'
import { SegmentedControl } from '../kit/SegmentedControl'
import {
  FINTRAY_WORDS, TODAY_LAST_N, detailLines, historyFilterFor, historyQuery, isFilterActive, rangeLabel, rowView, stepFilter, syncBanner, todayQuery, totalsWords,
  type HistoryFilter, type RangeMode
} from './fintrayModel'
import './fintray.css'

const PAGE = 100
const REFRESH_MS = 20_000

interface Loaded { rows: readonly FintrayRow[]; total: number; lastPullAt: string | null }

function useFintray(db: PhoneDb | null): { data: Loaded | null; error: string | null } {
  const [data, setData] = useState<Loaded | null>(null)
  const [error, setError] = useState<string | null>(null)
  const load = useCallback(async (): Promise<void> => {
    if (!db) return
    try {
      const [rows, total, lastPullAt] = await Promise.all([listFintray(db, { includeHidden: true }), countFintray(db), readFintrayLastPullAt(db)])
      setData({ rows, total, lastPullAt }); setError(null)
    } catch { setError('FinTray could not be read on this phone.') }
  }, [db])
  useEffect(() => {
    void load()
    const h = setInterval(() => void load(), REFRESH_MS)
    return () => clearInterval(h)
  }, [load])
  return { data, error }
}

function Row(props: { row: FintrayRow; now: number; showDay?: boolean; onOpen: (id: string) => void }): ReactElement {
  const v = rowView(props.row, props.now)
  return (
    <li className="q3x-ft-li">
      <button type="button" className="q3x-ft-row" data-tone={v.tone} onClick={() => props.onOpen(v.id)}>
        <span className="q3x-ft-row-main">
          <span className="q3x-ft-title">{v.title}</span>
          <span className="q3x-ft-amount" data-tone={v.tone}>{v.amount}</span>
        </span>
        <span className="q3x-ft-sub">{[props.showDay ? v.day : '', v.time, v.detail].filter(Boolean).join(' · ')}</span>
        {v.note ? <span className="q3x-ft-sub">{v.note}</span> : null}
        {v.flags.length > 0 ? <span className="q3x-ft-flags">{v.flags.map((f) => <span key={f} className="q3x-ft-flag">{f === 'duplicate' ? 'Possible duplicate' : f === 'hidden' ? 'Hidden' : f === 'returned' ? 'Returned' : 'Requested'}</span>)}</span> : null}
      </button>
    </li>
  )
}

function Banner(props: { lastPullAt: string | null; total: number; now: number }): ReactElement | null {
  const b = syncBanner(props.lastPullAt, props.now, props.total)
  if (!b) return null
  return <div className="q3x-ft-banner" data-tone={b.tone} role="status"><strong>{b.text}</strong>{b.detail ? <span className="q3x-ft-sub">{b.detail}</span> : null}</div>
}

function Detail(props: { row: FintrayRow | null; onBack: () => void }): ReactElement {
  if (!props.row) return <div className="q3x-ft-page"><button type="button" className="q3x-ft-btn" onClick={props.onBack}><ArrowLeft size={18} aria-hidden="true" /> Back</button><p className="q3x-ft-empty">This transaction is no longer on this phone.</p></div>
  return (
    <div className="q3x-ft-page" data-testid="fintray-detail">
      <button type="button" className="q3x-ft-btn" onClick={props.onBack}><ArrowLeft size={18} aria-hidden="true" /> Back</button>
      <dl className="q3x-ft-dl">
        {detailLines(props.row).map((l) => <div key={l.label} className="q3x-ft-dl-row"><dt>{l.label}</dt><dd>{l.value}</dd></div>)}
      </dl>
      <p className="q3x-ft-hint">{FINTRAY_WORDS.readOnly}</p>
    </div>
  )
}

export function FintrayPages(props: { db: PhoneDb | null; now?: () => Date; /** Phase 326: a notification tap opens this transaction. */ initialId?: string }): ReactElement {
  const nowFn = props.now ?? ((): Date => new Date())
  const { data, error } = useFintray(props.db)
  const [tab, setTab] = useState<'today' | 'history'>('today')
  const [openId, setOpenId] = useState<string | null>(props.initialId ?? null)
  useEffect(() => { if (props.initialId) setOpenId(props.initialId) }, [props.initialId])
  const [filter, setFilter] = useState<HistoryFilter>(() => historyFilterFor(nowFn().getTime()))
  const [shown, setShown] = useState(PAGE)
  const now = nowFn().getTime()

  const rows = data?.rows
  const today = useMemo(() => (rows ? filterFintray(rows, todayQuery(now)) : []), [rows, now])
  const last = useMemo(() => (rows ? filterFintray(rows, { limit: TODAY_LAST_N }) : []), [rows])
  const query = useMemo(() => historyQuery(filter), [filter])
  const found = useMemo(() => (rows && query ? filterFintray(rows, query) : []), [rows, query])
  const facets = useMemo(() => (rows ? facetsOf(rows) : { accounts: [], categories: [] }), [rows])
  const upd = (p: Partial<HistoryFilter>): void => { setFilter((f) => ({ ...f, ...p })); setShown(PAGE) }

  if (!props.db) return <p className="q3-note q3-note-warn" role="alert">Your data could not be opened, so FinTray is unavailable.</p>
  if (error) return <p className="q3-note q3-note-warn" role="alert">{error}</p>
  if (!data) return <p className="q3-muted" role="status">Loading</p>

  if (openId !== null) return <Detail row={data.rows.find((r) => r.txn.id === openId) ?? null} onBack={() => setOpenId(null)} />

  const list = (items: readonly FintrayRow[], showDay: boolean): ReactElement => (
    <ul className="q3x-ft-list">{items.slice(0, shown).map((r) => <Row key={r.txn.id} row={r} now={now} showDay={showDay} onOpen={setOpenId} />)}</ul>
  )

  return (
    <section className="q3x-ft-page" aria-label="FinTray" data-testid="fintray-page">
      <Banner lastPullAt={data.lastPullAt} total={data.total} now={now} />
      <SegmentedControl<'today' | 'history'> ariaLabel="FinTray view" options={[{ id: 'today', label: 'Today' }, { id: 'history', label: 'History' }]} value={tab} onChange={setTab} />

      {tab === 'today' ? (
        <div className="q3x-ft-page" data-testid="fintray-today">
          <p className="q3x-ft-totals">{totalsWords(totalsOf(today))}</p>
          {data.total === 0 ? <div className="q3x-ft-emptyblock"><strong>{FINTRAY_WORDS.empty}</strong><span className="q3x-ft-sub">{FINTRAY_WORDS.emptyDesc}</span></div>
            : today.length === 0 ? <div className="q3x-ft-emptyblock"><strong>{FINTRAY_WORDS.noToday}</strong><span className="q3x-ft-sub">{FINTRAY_WORDS.noTodayDesc}</span></div> : null}
          {last.length > 0 ? (<><h2 className="q3x-ft-h2">Latest</h2>{list(last, true)}</>) : null}
        </div>
      ) : (
        <div className="q3x-ft-page" data-testid="fintray-history">
          <SegmentedControl<RangeMode> ariaLabel="Show" options={[{ id: 'day', label: 'Day' }, { id: 'month', label: 'Month' }, { id: 'range', label: 'Range' }, { id: 'all', label: 'All' }]} value={filter.mode} onChange={(mode) => upd({ mode })} />
          {filter.mode === 'day' || filter.mode === 'month' ? (
            <div className="q3x-ft-step">
              <button type="button" className="q3x-ft-icon" aria-label={filter.mode === 'day' ? 'Previous day' : 'Previous month'} onClick={() => upd(stepFilter(filter, -1))}><CaretLeft size={18} aria-hidden="true" /></button>
              <input className="q3x-ft-input" type="date" aria-label="Date" value={filter.day} onChange={(e) => upd({ day: e.target.value })} />
              <button type="button" className="q3x-ft-icon" aria-label={filter.mode === 'day' ? 'Next day' : 'Next month'} onClick={() => upd(stepFilter(filter, 1))}><CaretRight size={18} aria-hidden="true" /></button>
            </div>
          ) : null}
          {filter.mode === 'range' ? (
            <div className="q3x-ft-step">
              <input className="q3x-ft-input" type="date" aria-label="From" value={filter.from} onChange={(e) => upd({ from: e.target.value })} />
              <input className="q3x-ft-input" type="date" aria-label="To" value={filter.to} onChange={(e) => upd({ to: e.target.value })} />
            </div>
          ) : null}
          <label className="q3x-ft-search"><MagnifyingGlass size={18} aria-hidden="true" /><input className="q3x-ft-input" type="search" aria-label="Search transactions" placeholder="Name, note, reference" value={filter.q} onChange={(e) => upd({ q: e.target.value })} /></label>
          <div className="q3x-ft-step">
            <select className="q3x-ft-input" aria-label="Money in or out" value={filter.direction} onChange={(e) => upd({ direction: e.target.value as HistoryFilter['direction'] })}>
              <option value="">Received and sent</option><option value="credit">Received</option><option value="debit">Sent</option>
            </select>
            {facets.accounts.length > 0 ? <select className="q3x-ft-input" aria-label="Account" value={filter.account} onChange={(e) => upd({ account: e.target.value })}><option value="">All accounts</option>{facets.accounts.map((a) => <option key={a} value={a}>{`Account ${a}`}</option>)}</select> : null}
            {facets.categories.length > 0 ? <select className="q3x-ft-input" aria-label="Category" value={filter.category} onChange={(e) => upd({ category: e.target.value })}><option value="">All categories</option>{facets.categories.map((c) => <option key={c} value={c}>{c}</option>)}</select> : null}
          </div>
          <label className="q3x-ft-check"><input type="checkbox" checked={filter.includeHidden} onChange={(e) => upd({ includeHidden: e.target.checked })} /><Eye size={18} aria-hidden="true" /> Show hidden</label>
          {query === null ? <p className="q3-note q3-note-warn" role="alert">Check the dates.</p> : (
            <>
              <p className="q3x-ft-totals">{rangeLabel(filter, now)}: {totalsWords(totalsOf(found))}</p>
              {found.length === 0
                ? <div className="q3x-ft-emptyblock"><strong>{data.total === 0 ? FINTRAY_WORDS.empty : isFilterActive(filter) ? FINTRAY_WORDS.noMatch : 'No transactions in this period'}</strong><span className="q3x-ft-sub">{data.total === 0 ? FINTRAY_WORDS.emptyDesc : isFilterActive(filter) ? FINTRAY_WORDS.noMatchDesc : 'Try another day or month.'}</span></div>
                : list(found, filter.mode !== 'day')}
              {found.length > shown ? <button type="button" className="q3x-ft-btn" onClick={() => setShown((n) => n + PAGE)}>Show more</button> : null}
            </>
          )}
        </div>
      )}
      <p className="q3x-ft-hint">{FINTRAY_WORDS.readOnly}</p>
    </section>
  )
}

/** The Profile entry: one calm row, only drawn when the caller passes `onOpen` (the caller does that only with `seeFintray`). */
/** Phase 326: the notifications row on the Profile entry. Drawn only in the Android app (`state` is `ready`); the PWA gets nothing. */
function NotifyRow(props: { push: FintrayPushController }): ReactElement | null {
  const [st, setSt] = useState<PushUiState | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let off = false
    void props.push.state().then((s) => { if (!off) setSt(s) }, () => undefined)
    return () => { off = true }
  }, [props.push])
  if (!st || st.kind !== 'ready') return null
  const on = st.permission === 'granted'
  const enable = async (): Promise<void> => {
    setBusy(true)
    try { const r = await props.push.enable(); setNote(r.message); setSt(await props.push.state()) } finally { setBusy(false) }
  }
  return (
    <div data-testid="fintray-notify">
      <h3 className="q3-h2">{FINTRAY_WORDS.notifyTitle}</h3>
      <p className="q3-muted">{on ? (st.background ? FINTRAY_WORDS.notifyOn : FINTRAY_WORDS.notifyOnOpenOnly) : st.permission === 'denied' ? FINTRAY_WORDS.notifyDenied : FINTRAY_WORDS.notifyOff}</p>
      {!on ? <div className="q3-actions"><button type="button" className="q3-btn" data-testid="fintray-notify-enable" disabled={busy} onClick={() => void enable()}>{FINTRAY_WORDS.notifyButton}</button></div> : null}
      {note ? <p className="q3-note" role="status">{note}</p> : null}
    </div>
  )
}

export function FintrayProfileEntry(props: { onOpen: () => void; push?: FintrayPushController }): ReactElement {
  return (
    <section className="q3-set" aria-label={FINTRAY_WORDS.title} data-testid="profile-fintray">
      <h2 className="q3-h2">{FINTRAY_WORDS.title}</h2>
      <p className="q3-muted">{FINTRAY_WORDS.profileNote}</p>
      <div className="q3-actions"><button type="button" className="q3-btn" data-testid="fintray-open" onClick={props.onOpen}>{FINTRAY_WORDS.open}</button></div>
      {props.push ? <NotifyRow push={props.push} /> : null}
    </section>
  )
}

import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { istDate } from '@shared/fintray/dates'
import { rowText, virtualWindow, type TxnItem } from '@shared/fintray/uiModel'

const ROW_PX = 52 // matches --fintray-row-height (52px default); the window maths only needs the same number to place spacers
const FLAG_WORDS: Record<string, string> = { hidden: 'Hidden', returned: 'Returned', requested: 'Requested', duplicate: 'Duplicate', partial: 'Needs review' }

interface RowProps { row: TxnItem; selected: boolean; showDate: boolean; onSelect: (id: number) => void }

/** One row. Memoised on the row object: a refresh that did not change this transaction never re-renders it. */
const TxnRowView = memo(function TxnRowView({ row, selected, showDate, onSelect }: RowProps): React.JSX.Element {
  const t = rowText(row)
  const when = showDate ? `${istDate(row.occurred_at).slice(8)}/${istDate(row.occurred_at).slice(5, 7)} ${t.time}` : t.time
  return (
    <div
      role="option"
      aria-selected={selected}
      tabIndex={-1}
      data-id={row.id}
      className={`ft-row${selected ? ' ft-row--sel' : ''}`}
      style={showDate ? { gridTemplateColumns: '92px minmax(0, 1fr) auto' } : undefined}
      onClick={() => onSelect(row.id)}
    >
      <span className="ft-row__time">{when}</span>
      <span className="ft-row__main">
        <div className="ft-row__title" title={t.title}>
          {t.title}
          {t.flags.map((f) => <span key={f} className="ft-flag">{FLAG_WORDS[f]}</span>)}
        </div>
        <div className="ft-row__detail" title={t.note || t.detail}>{[t.detail, t.note].filter(Boolean).join(' · ')}</div>
      </span>
      <span className={`ft-row__amt ft-${t.tone}`}>{t.amount}</span>
    </div>
  )
})

export interface TxnListProps {
  rows: readonly TxnItem[]
  total: number
  selectedId: number | null
  showDate: boolean
  /** Arrow keys: move the selection only. */
  onSelect: (id: number) => void
  /** Click or Enter: open the details. */
  onOpen: (id: number) => void
  onEnd: () => void
}

/** Virtualised list: only the rows near the viewport exist in the DOM; Up / Down move the selection, Enter opens, Esc is handled by the page. */
export function TxnList({ rows, total, selectedId, showDate, onSelect, onOpen, onEnd }: TxnListProps): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  const [scroll, setScroll] = useState({ top: 0, height: 480 })
  const raf = useRef(0)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = (): void => setScroll({ top: el.scrollTop, height: el.clientHeight })
    measure()
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    ro?.observe(el)
    return () => { ro?.disconnect(); cancelAnimationFrame(raf.current) }
  }, [])

  const onScroll = useCallback(() => {
    cancelAnimationFrame(raf.current)
    raf.current = requestAnimationFrame(() => {
      const el = ref.current
      if (!el) return
      setScroll({ top: el.scrollTop, height: el.clientHeight })
      if (el.scrollTop + el.clientHeight >= el.scrollHeight - ROW_PX * 6) onEnd()
    })
  }, [onEnd])

  const w = virtualWindow(rows.length, scroll.top, scroll.height, ROW_PX)

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    if (e.ctrlKey || e.altKey || e.metaKey || rows.length === 0) return
    const i = rows.findIndex((r) => r.id === selectedId)
    let next = -1
    if (e.key === 'Enter' && i !== -1) { e.preventDefault(); onOpen(selectedId as number); return }
    if (e.key === 'ArrowDown') next = Math.min(rows.length - 1, i + 1)
    else if (e.key === 'ArrowUp') next = Math.max(0, i === -1 ? 0 : i - 1)
    else if (e.key === 'Home') next = 0
    else if (e.key === 'End') next = rows.length - 1
    else if (e.key === 'PageDown') next = Math.min(rows.length - 1, Math.max(0, i) + 10)
    else if (e.key === 'PageUp') next = Math.max(0, Math.max(0, i) - 10)
    if (next < 0) return
    e.preventDefault()
    const row = rows[next]
    if (!row) return
    onSelect(row.id)
    const el = ref.current
    if (el) {
      const top = next * ROW_PX
      if (top < el.scrollTop) el.scrollTop = top
      else if (top + ROW_PX > el.scrollTop + el.clientHeight) el.scrollTop = top + ROW_PX - el.clientHeight
    }
    if (next >= rows.length - 5 && rows.length < total) onEnd()
  }

  return (
    <div ref={ref} className="ft-list" role="listbox" aria-label="Transactions" tabIndex={0} onScroll={onScroll} onKeyDown={onKeyDown}>
      <div style={{ height: w.padTop }} aria-hidden="true" />
      {rows.slice(w.start, w.end).map((r) => (
        <TxnRowView key={r.id} row={r} selected={r.id === selectedId} showDate={showDate} onSelect={onOpen} />
      ))}
      <div style={{ height: w.padBottom }} aria-hidden="true" />
      {rows.length > 0 && rows.length < total && <div className="ft-more">Showing {rows.length} of {total}. Scroll for more.</div>}
    </div>
  )
}

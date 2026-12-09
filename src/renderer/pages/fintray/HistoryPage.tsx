import { useEffect, useRef, useState } from 'react'
import { Button } from '../../components/ui'
import { EMPTY_FILTER, isFilterActive, stepRange, type UiFilter } from '@shared/fintray/uiModel'
import { primaryKeys } from '@shared/shortcuts'
import { runFintray } from '../../stores/fintrayActions'
import { useFintrayStore } from '../../stores/fintrayStore'
import { TxnPane } from './TxnPane'

/** History: search, filters, notes, categories, tags, hide and export over every stored transaction. */
export default function HistoryPage(): React.JSX.Element {
  const [form, setForm] = useState<UiFilter>(() => useFintrayStore.getState().pendingFilter ?? EMPTY_FILTER)
  const [applied, setApplied] = useState<UiFilter>(form)
  const facets = useFintrayStore((s) => s.facets)
  const searchRef = useRef<HTMLInputElement>(null)
  const formRef = useRef(form)
  formRef.current = form

  // Search text waits 250 ms after the last key; the other filters apply at once.
  useEffect(() => {
    const t = window.setTimeout(() => setApplied(form), form.q === applied.q ? 0 : 250)
    return () => window.clearTimeout(t)
  }, [form, applied.q])

  useEffect(() => {
    useFintrayStore.setState({ pendingFilter: null })
    useFintrayStore.setState({
      ports: {
        focusSearch: () => { searchRef.current?.focus(); searchRef.current?.select() },
        step: (delta) => setForm((f) => stepRange(f, delta, Date.now()))
      }
    })
    return () => useFintrayStore.setState({ ports: { focusSearch: null, step: null } })
  }, [])
  useEffect(() => { useFintrayStore.setState({ currentFilter: applied }) }, [applied])

  const set = <K extends keyof UiFilter>(k: K, v: UiFilter[K]): void => setForm((f) => ({ ...f, [k]: v }))
  const clear = (): void => setForm(EMPTY_FILTER)

  return (
    <div className="ft-body">
      <div className="ft-toolbar" role="search">
        <input ref={searchRef} type="search" aria-label="Search transactions" placeholder="Search name, note, tag or reference (/)" value={form.q} maxLength={200} onChange={(e) => set('q', e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape' && form.q) { e.preventDefault(); e.stopPropagation(); set('q', '') } }} />
        <input type="date" aria-label="From date" value={form.fromDate} onChange={(e) => set('fromDate', e.target.value)} />
        <input type="date" aria-label="To date" value={form.toDate} onChange={(e) => set('toDate', e.target.value)} />
        <select aria-label="Money in or out" value={form.direction} onChange={(e) => set('direction', e.target.value as UiFilter['direction'])}>
          <option value="">In and out</option>
          <option value="credit">Money in</option>
          <option value="debit">Money out</option>
        </select>
        <select aria-label="Category" value={form.category} onChange={(e) => set('category', e.target.value)}>
          <option value="">All categories</option>
          {(facets?.categories ?? []).map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <select aria-label="Account" value={form.account} onChange={(e) => set('account', e.target.value)}>
          <option value="">All accounts</option>
          {(facets?.accounts ?? []).map((a) => <option key={a} value={a}>A/c {a}</option>)}
        </select>
        <label style={{ display: 'flex', gap: 'var(--space-1)', alignItems: 'center', color: 'var(--text-secondary)' }}>
          <input type="checkbox" checked={form.includeHidden} onChange={(e) => set('includeHidden', e.target.checked)} /> Show hidden
        </label>
        <Button size="sm" disabled={!isFilterActive(form)} onClick={clear}>Clear</Button>
        <span className="ft-spacer" />
        <Button size="sm" onClick={() => void runFintray('fintray.export')} shortcut={primaryKeys('fintray.export')}>Export CSV</Button>
      </div>
      <TxnPane page="history" filter={applied} filtered={isFilterActive(applied)} onClearFilters={clear} />
    </div>
  )
}

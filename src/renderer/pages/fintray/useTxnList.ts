import { useCallback, useEffect, useRef, useState } from 'react'
import { PAGE_SIZE, filterToInput, mergeRows, type TxnItem, type UiFilter } from '@shared/fintray/uiModel'
import { fintrayApi, useFintrayStore } from '../../stores/fintrayStore'

export interface TxnListState {
  rows: TxnItem[]
  total: number
  loading: boolean
  loaded: boolean
  error: string
  loadMore: () => void
  reload: () => void
}

/**
 * Loads one filter's transactions in pages of 200. A new filter replaces the rows; new data (`rev`) refetches the pages already loaded and
 * keeps every unchanged row object, so memoised rows do not re-render (no whole-list re-render). A late answer for an old filter is dropped.
 */
export function useTxnList(filter: UiFilter): TxnListState {
  const [rows, setRows] = useState<TxnItem[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState('')
  const seq = useRef(0)
  const rowsRef = useRef<TxnItem[]>([])
  rowsRef.current = rows
  const rev = useFintrayStore((s) => s.rev)
  const key = JSON.stringify(filter)
  const filterRef = useRef(filter)
  filterRef.current = filter

  const fetchPages = useCallback(async (count: number, keep: boolean): Promise<void> => {
    const api = fintrayApi()
    const mine = ++seq.current
    if (!api) { setLoaded(true); return }
    setLoading(true)
    try {
      const out: TxnItem[] = []
      let all = 0
      while (out.length < count) {
        const r = await api.txnList(filterToInput(filterRef.current, { limit: PAGE_SIZE, offset: out.length }))
        if (mine !== seq.current) return
        if (!r.ok) { setError(r.error.message); return }
        const page = r.data.rows as TxnItem[]
        all = r.data.total
        out.push(...page)
        if (page.length < PAGE_SIZE || out.length >= all) break
      }
      setError('')
      setTotal(all)
      setRows(keep ? mergeRows(rowsRef.current, out) : out)
    } catch {
      if (mine === seq.current) setError('Could not read the transactions.')
    } finally {
      if (mine === seq.current) { setLoading(false); setLoaded(true) }
    }
  }, [])

  useEffect(() => { void fetchPages(PAGE_SIZE, false) }, [key, fetchPages])
  const first = useRef(true)
  useEffect(() => {
    if (first.current) { first.current = false; return }
    void fetchPages(Math.max(rowsRef.current.length, PAGE_SIZE), true)
  }, [rev, fetchPages])

  const loadMore = useCallback(() => {
    const have = rowsRef.current.length
    if (loading || have === 0) return
    void (async () => {
      const api = fintrayApi()
      if (!api) return
      const mine = ++seq.current
      setLoading(true)
      try {
        const r = await api.txnList(filterToInput(filterRef.current, { limit: PAGE_SIZE, offset: have }))
        if (mine !== seq.current) return
        if (!r.ok) { setError(r.error.message); return }
        setTotal(r.data.total)
        setRows((prev) => [...prev, ...(r.data.rows as TxnItem[]).filter((x) => !prev.some((p) => p.id === x.id))])
      } finally { if (mine === seq.current) setLoading(false) }
    })()
  }, [loading])

  const reload = useCallback(() => { void fetchPages(Math.max(rowsRef.current.length, PAGE_SIZE), true) }, [fetchPages])
  return { rows, total, loading, loaded, error, loadMore, reload }
}

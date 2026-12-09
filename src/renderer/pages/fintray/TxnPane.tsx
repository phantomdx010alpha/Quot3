import { useCallback, useEffect, useState } from 'react'
import { ClockCounterClockwise, Tray } from '@phosphor-icons/react'
import { EmptyState, Button } from '../../components/ui'
import { emptyCopy, type UiFilter } from '@shared/fintray/uiModel'
import { runFintray } from '../../stores/fintrayActions'
import { useFintrayStore } from '../../stores/fintrayStore'
import { TxnList } from './TxnList'
import { TxnDrawer } from './TxnDrawer'
import { useTxnList } from './useTxnList'

export interface TxnPaneProps {
  page: 'today' | 'history'
  filter: UiFilter
  filtered: boolean
  onClearFilters: () => void
  /** Rendered between the page's own header and the list, with the loaded rows (Today shows its totals here). */
  header?: (rows: ReturnType<typeof useTxnList>['rows'], total: number) => React.ReactNode
}

/** The list + drawer + empty states both pages share. */
export function TxnPane({ page, filter, filtered, onClearFilters, header }: TxnPaneProps): React.JSX.Element {
  const list = useTxnList(filter)
  const status = useFintrayStore((s) => s.status)
  const facets = useFintrayStore((s) => s.facets)
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [openId, setOpenId] = useState<number | null>(null)
  const { rows, total, loaded, error, loadMore, reload } = list

  useEffect(() => { void useFintrayStore.getState().loadFacets() }, [])
  // A new filter closes the drawer (the row may not be in the new list).
  const fkey = JSON.stringify(filter)
  useEffect(() => { setSelectedId(null); setOpenId(null) }, [fkey])

  const open = openId === null ? null : rows.find((r) => r.id === openId) ?? null
  const onOpen = useCallback((id: number) => { setSelectedId(id); setOpenId(id) }, [])
  const copy = emptyCopy(page, status, facets?.total ?? (rows.length > 0 ? rows.length : 0), filtered)

  return (
    <>
      {header?.(rows, total)}
      {error && <div role="alert" className="ft-banner ft-banner--danger"><span className="ft-banner__text">{error}</span></div>}
      {loaded && rows.length === 0 ? (
        <EmptyState
          icon={page === 'today' ? Tray : ClockCounterClockwise}
          title={copy.title}
          description={copy.description}
          action={
            copy.action === 'clearFilters' ? <Button size="sm" onClick={onClearFilters}>Clear filters</Button>
              : copy.action === 'history' ? <Button size="sm" onClick={() => void runFintray('fintray.history')}>Open History</Button>
                : copy.action === 'settings' ? <Button size="sm" variant="primary" onClick={() => void runFintray('fintray.settings')}>Open Settings</Button>
                  : undefined
          }
        />
      ) : (
        <TxnList rows={rows} total={total} selectedId={selectedId} showDate={page === 'history'} onSelect={setSelectedId} onOpen={onOpen} onEnd={loadMore} />
      )}
      {open && (
        <TxnDrawer
          row={open}
          categories={facets?.categories ?? []}
          onClose={() => setOpenId(null)}
          onSaved={(hidden) => { if (hidden && !filter.includeHidden) setOpenId(null); reload() }}
        />
      )}
    </>
  )
}

import { useEffect, useMemo, useState } from 'react'
import { istDate } from '@shared/fintray/dates'
import { formatRupees } from '@shared/fintray/money'
import { dayTotals, todayFilter, EMPTY_FILTER } from '@shared/fintray/uiModel'
import { useFintrayStore } from '../../stores/fintrayStore'
import { TxnPane } from './TxnPane'

/** Today: this IST day's transactions with credit / debit totals. The day rolls over by itself at midnight IST. */
export default function TodayPage(): React.JSX.Element {
  const [day, setDay] = useState(() => istDate(Date.now()))
  useEffect(() => {
    const t = window.setInterval(() => setDay((d) => { const n = istDate(Date.now()); return n === d ? d : n }), 60_000)
    return () => window.clearInterval(t)
  }, [])
  const filter = useMemo(() => todayFilter(Date.parse(day + 'T12:00:00Z')), [day])
  useEffect(() => {
    useFintrayStore.setState({ currentFilter: filter, ports: { focusSearch: null, step: null } })
  }, [filter])

  return (
    <div className="ft-body">
      <TxnPane
        page="today"
        filter={filter}
        filtered={false}
        onClearFilters={() => useFintrayStore.setState({ currentFilter: EMPTY_FILTER })}
        header={(rows) => {
          const t = dayTotals(rows)
          return (
            <div className="ft-summary" aria-label="Today's totals">
              <span>{day}</span>
              <span className="ft-credit">In {formatRupees(t.inPaise)}</span>
              <span className="ft-debit">Out {formatRupees(t.outPaise)}</span>
              <span>{t.count} transaction{t.count === 1 ? '' : 's'}</span>
            </div>
          )
        }}
      />
    </div>
  )
}

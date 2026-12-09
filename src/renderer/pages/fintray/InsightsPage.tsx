import { useCallback, useEffect, useState } from 'react'
import { formatRupees } from '@shared/fintray/money'
import { accountName, gapWords, readGaps, readInsights, readParties, rescanFromAll, rescanFrom, istStamp, type GapView, type InsightsView } from '@shared/fintray/settingsModel'
import { Button } from '../../components/ui'
import { fintrayApi, useFintrayStore } from '../../stores/fintrayStore'
import { runScan } from '../../stores/fintraySettingsActions'

const rs = (p: number): string => formatRupees(p, { compact: true })

/** Insights: balances, this month, categories, top counterparties, and balance gaps that may mean a missed mail (with a rescan). */
export default function InsightsPage(): React.JSX.Element {
  const settings = useFintrayStore((s) => s.settings)
  const rev = useFintrayStore((s) => s.rev)
  const [v, setV] = useState<InsightsView | null>(null)
  const [parties, setParties] = useState<ReturnType<typeof readParties> | null>(null)
  const [gaps, setGaps] = useState<{ total: number; gaps: GapView[] }>({ total: 0, gaps: [] })
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const nick = (a: string): string => accountName(settings, a)

  const load = useCallback((): void => {
    const a = fintrayApi()
    if (!a) return
    void a.statsSummary({}).then((r) => { if (r.ok) setV(readInsights(r.data)) }).catch(() => undefined)
    void a.partiesList({}).then((r) => { if (r.ok) setParties(readParties(r.data)) }).catch(() => undefined)
    void a.insightsGaps(undefined).then((r) => { if (r.ok) setGaps(readGaps(r.data)) }).catch(() => undefined)
  }, [])
  useEffect(() => { void useFintrayStore.getState().loadSettings(); load() }, [load, rev])

  const rescan = async (from: string): Promise<void> => {
    setBusy(true); setNote('Reading mail again…')
    try { setNote((await runScan('rescan', from)).message); load() } finally { setBusy(false) }
  }
  const all = rescanFromAll(gaps.gaps)

  return (
    <div className="ft-page" data-testid="fintray-insights">
      <section className="ft-card" aria-label="Balance gaps">
        <h2 className="ft-card__title">Possible missed mails</h2>
        {gaps.gaps.length === 0 ? <p className="ft-card__hint">Every balance in the mail matches the money moved in between. Nothing looks missed.</p> : (
          <>
            <p className="ft-card__hint">{gaps.total} place{gaps.total === 1 ? '' : 's'} where the balance does not add up. Reading the mail again from the date shown usually fixes it.</p>
            <ul className="ft-list-plain">
              {gaps.gaps.map((g) => {
                const w = gapWords(g, nick)
                return (
                  <li key={`${g.account}-${g.fromAt}-${g.toAt}`} className="ft-gap">
                    <div><strong>{w.title}</strong><div className="ft-card__hint">{w.detail} Between {istStamp(g.fromAt)} and {istStamp(g.toAt)}.</div></div>
                    <Button size="sm" disabled={busy} onClick={() => void rescan(rescanFrom(g))}>Read again from {rescanFrom(g)}</Button>
                  </li>
                )
              })}
            </ul>
            {all && <div className="ft-inline"><Button size="sm" variant="primary" disabled={busy} onClick={() => void rescan(all)}>Read again from {all} for all</Button></div>}
          </>
        )}
        {note && <p className="ft-card__hint" role="status">{note}</p>}
      </section>
      <section className="ft-card" aria-label="Balances">
        <h2 className="ft-card__title">Latest balances</h2>
        {!v || v.balances.length === 0 ? <p className="ft-card__hint">No balance has been seen in the mail yet.</p> : (
          <ul className="ft-list-plain">{v.balances.map((b) => <li key={b.account} className="ft-kv"><span>{nick(b.account)}</span><span className="ft-num">{rs(b.balancePaise)}</span><span className="ft-card__hint">as of {istStamp(b.at)}</span></li>)}</ul>
        )}
      </section>
      <section className="ft-card" aria-label="Months">
        <h2 className="ft-card__title">Month by month</h2>
        {!v || v.months.length === 0 ? <p className="ft-card__hint">Nothing to total yet.</p> : (
          <ul className="ft-list-plain">{v.months.map((m) => <li key={m.month} className="ft-kv"><span>{m.month}</span><span className="ft-num ft-credit">{rs(m.inPaise)} in</span><span className="ft-num ft-debit">{rs(m.outPaise)} out</span><span className="ft-card__hint">{m.count} transactions</span></li>)}</ul>
        )}
      </section>
      <section className="ft-card" aria-label="Categories">
        <h2 className="ft-card__title">By category</h2>
        {!v || v.categories.length === 0 ? <p className="ft-card__hint">No categories yet.</p> : (
          <ul className="ft-list-plain">{v.categories.map((c) => <li key={c.name} className="ft-kv"><span>{c.name}</span><span className="ft-num ft-credit">{rs(c.inPaise)}</span><span className="ft-num ft-debit">{rs(c.outPaise)}</span><span className="ft-card__hint">{c.count}</span></li>)}</ul>
        )}
      </section>
      <section className="ft-card" aria-label="Counterparties">
        <h2 className="ft-card__title">Top names</h2>
        {!parties || (parties.received.length === 0 && parties.paid.length === 0) ? <p className="ft-card__hint">No names to show yet.</p> : (
          <div className="ft-two">
            <div><h3 className="ft-card__sub">Received from</h3><ul className="ft-list-plain">{parties.received.map((p) => <li key={p.name} className="ft-kv"><span>{p.name}</span><span className="ft-num ft-credit">{rs(p.inPaise)}</span></li>)}</ul></div>
            <div><h3 className="ft-card__sub">Paid to</h3><ul className="ft-list-plain">{parties.paid.map((p) => <li key={p.name} className="ft-kv"><span>{p.name}</span><span className="ft-num ft-debit">{rs(p.outPaise)}</span></li>)}</ul></div>
          </div>
        )}
      </section>
    </div>
  )
}

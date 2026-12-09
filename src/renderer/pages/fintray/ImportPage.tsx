import { useEffect, useState } from 'react'
import { CURSOR_WORDS, importHeadline, importLines, readImport, type ImportView } from '@shared/fintray/settingsModel'
import { primaryKeys } from '@shared/shortcuts'
import { Button } from '../../components/ui'
import { fintrayApi, useFintrayStore } from '../../stores/fintrayStore'
import { runFintray } from '../../stores/fintrayActions'

type Win = { quot3?: { on?: (c: string, cb: (p: unknown) => void) => () => void } }

/** Import my FinTray data (preview with counts, then import) and Export (everything as CSV). */
export function ImportPanel({ onDone }: { onDone?: () => void }): React.JSX.Element {
  const [view, setView] = useState<ImportView | null>(null)
  const [done, setDone] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)

  useEffect(() => {
    const on = (window as unknown as Win).quot3?.on
    if (!on) return undefined
    return on('fintray:progress', (p) => {
      const o = p as { job?: string; done?: number; total?: number } | null
      if (o && o.job === 'import' && typeof o.done === 'number' && typeof o.total === 'number') setProgress({ done: o.done, total: o.total })
    })
  }, [])

  const look = async (): Promise<void> => {
    const a = fintrayApi()
    if (!a) return
    setBusy(true); setMsg(''); setDone(false)
    try {
      const r = await a.importPreview({})
      if (!r.ok) { setMsg(r.error.message); setView(null); return }
      const v = readImport(r.data)
      if (!v) setMsg('That folder gave an answer FinTray did not understand.')
      setView(v)
    } catch { setMsg('Could not look at that folder.') } finally { setBusy(false) }
  }
  const run = async (): Promise<void> => {
    const a = fintrayApi()
    if (!a) return
    setBusy(true); setMsg(''); setProgress(null)
    try {
      const r = await a.importRun({})
      if (!r.ok) { setMsg(r.error.message); return }
      const v = readImport(r.data)
      if (v) { setView(v); setDone(true) }
      void useFintrayStore.getState().loadSettings()
      void useFintrayStore.getState().loadFacets()
      useFintrayStore.setState((s) => ({ rev: s.rev + 1 }))
      onDone?.()
    } catch { setMsg('The import stopped. Nothing was lost; running it again finishes the rest.') } finally { setBusy(false); setProgress(null) }
  }

  return (
    <section className="ft-card" aria-label="Import my FinTray data">
      <h2 className="ft-card__title">Import my FinTray data</h2>
      <p className="ft-card__hint">Brings the old FinTray app's mail, transactions, notes, rules and settings into Quot3. The old folder is only read, never changed or deleted. Running it again adds nothing twice.</p>
      <div className="ft-inline">
        <Button size="sm" disabled={busy} onClick={() => void look()}>Choose the old FinTray folder and look</Button>
        {view && !view.nothingToImport && !done && <Button size="sm" variant="primary" disabled={busy} onClick={() => void run()}>Import</Button>}
      </div>
      {progress && progress.total > 0 && <p className="ft-card__hint" role="status">Working: {progress.done} of {progress.total}</p>}
      {msg && <p className="ft-msg ft-msg--bad" role="alert">{msg}</p>}
      {view && (
        <div role="status">
          <p><strong>{importHeadline(view, done)}</strong></p>
          <p className="ft-card__hint">Folder: {view.sourceLabel || 'chosen folder'}</p>
          <ul className="ft-list-plain">{importLines(view).map((l) => <li key={l}>{l}</li>)}</ul>
          <p className="ft-card__hint">{CURSOR_WORDS[view.cursor] ?? CURSOR_WORDS.none}</p>
          <p className="ft-card__hint">Settings: {view.settings.found ? (view.settings.applied ? 'copied' : 'kept as they are here') : 'none found'}. Rules: {view.rules.found ? (view.rules.applied ? 'copied' : 'kept as they are here') : 'none found'}.</p>
          {[...view.settings.errors, ...view.rules.errors].map((e) => <p key={e} className="ft-card__hint">{e}</p>)}
          {done && view.backupFile && <p className="ft-card__hint">A safety copy of FinTray's file was made before the import.</p>}
          {view.appPasswordNote && <p className="ft-card__hint">{view.appPasswordNote}</p>}
        </div>
      )}
    </section>
  )
}

export default function ImportPage(): React.JSX.Element {
  const [msg, setMsg] = useState('')
  const exportAll = async (): Promise<void> => {
    const a = fintrayApi()
    if (!a) return
    const r = await a.exportCsv({ includeHidden: true, includeDup: true })
    setMsg(!r.ok ? r.error.message : r.data.path ? 'Saved every transaction as a CSV file.' : 'Export cancelled.')
  }
  return (
    <div className="ft-page" data-testid="fintray-import">
      <ImportPanel />
      <section className="ft-card" aria-label="Export">
        <h2 className="ft-card__title">Export</h2>
        <p className="ft-card__hint">Save a CSV file you can open in Excel. “Everything” includes hidden and suspected duplicate rows. The list on History uses its own filters.</p>
        <div className="ft-inline">
          <Button size="sm" variant="primary" onClick={() => void exportAll()}>Export everything as CSV</Button>
          <Button size="sm" onClick={() => void runFintray('fintray.export')} shortcut={primaryKeys('fintray.export')}>Export the list I was looking at</Button>
        </div>
        {msg && <p className="ft-msg" role="status">{msg}</p>}
      </section>
    </div>
  )
}

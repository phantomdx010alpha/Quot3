import { useEffect, useRef } from 'react'
import { ROUTES } from '@shared/routes'
import { ignoreKeyWhileTyping } from '@shared/fintray/uiModel'
import { shouldAutoOpenWizard } from '@shared/fintray/settingsModel'
import { matchShortcut, primaryKeys } from '@shared/shortcuts'
import { Button } from '../../components/ui'
import { useRouter } from '../../router/routerStore'
import { runFintray, FINTRAY_ACTION_IDS, type FintrayActionId } from '../../stores/fintrayActions'
import { subscribeFintrayEvents, useFintrayStore } from '../../stores/fintrayStore'
import { StatusBanner } from './StatusBanner'
import TodayPage from './TodayPage'
import HistoryPage from './HistoryPage'
import InsightsPage from './InsightsPage'
import SettingsPage from './SettingsPage'
import ImportPage from './ImportPage'
import Wizard from './Wizard'

const TABS: ReadonlyArray<{ id: string; label: string; route: string; action: FintrayActionId }> = [
  { id: 'today', label: 'Today', route: ROUTES.fintray, action: 'fintray.today' },
  { id: 'history', label: 'History', route: ROUTES.fintrayHistory, action: 'fintray.history' },
  { id: 'insights', label: 'Insights', route: ROUTES.fintrayInsights, action: 'fintray.insights' },
  { id: 'settings', label: 'Settings', route: ROUTES.fintraySettings, action: 'fintray.settings' },
  { id: 'import', label: 'Import', route: ROUTES.fintrayImport, action: 'fintray.import' }
]

/** FinTray's own shell (route /fintray/*): header, Today / History tabs, status banner. Scoped look via [data-app="fintray"] tokens. */
export default function FintrayShell({ path }: { path: string }): React.JSX.Element {
  const navigate = useRouter((s) => s.navigate)
  const notice = useFintrayStore((s) => s.notice)
  const paused = useFintrayStore((s) => s.status?.paused === true)
  const pathRef = useRef(path)
  pathRef.current = path
  const wizardOpen = useFintrayStore((s) => s.wizardOpen)
  const status = useFintrayStore((s) => s.status)
  const settings = useFintrayStore((s) => s.settings)
  const wizardClosed = useFintrayStore((s) => s.wizardClosed)

  useEffect(() => {
    void useFintrayStore.getState().loadStatus()
    void useFintrayStore.getState().loadFacets()
    void useFintrayStore.getState().loadSettings()
    return subscribeFintrayEvents((t) => navigate(t === 'today' ? ROUTES.fintray : ROUTES.fintrayHistory))
  }, [navigate])

  // First run: open the wizard once, by itself, while there is no Gmail address and no stored password.
  useEffect(() => { if (shouldAutoOpenWizard(status, settings, wizardClosed)) useFintrayStore.getState().openWizard() }, [status, settings, wizardClosed])

  // The `fintray` scope keys (registry entries); plain keys ('/', Left, Right) never fire while a text box has focus.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.defaultPrevented || e.isComposing) return
      const def = matchShortcut(e, ['fintray'])
      if (!def || def.scope !== 'fintray') return
      if (ignoreKeyWhileTyping(e, e.target as HTMLElement | null)) return
      if (!(FINTRAY_ACTION_IDS as readonly string[]).includes(def.action)) return
      // The list keys (search, day stepping) belong to Today / History only; on Insights, Settings and Import they stay quiet.
      if ((def.action === 'fintray.search' || def.action === 'fintray.prevDay' || def.action === 'fintray.nextDay') && pathRef.current !== ROUTES.fintray && pathRef.current !== ROUTES.fintrayHistory) return
      e.preventDefault()
      void runFintray(def.action as FintrayActionId)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <section data-app="fintray" aria-label="FinTray">
      <header className="ft-head">
        <h1 className="ft-title">FinTray</h1>
        <div className="ft-tabs" role="tablist" aria-label="FinTray pages">
          {TABS.map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={path === t.route} className={`ft-tab${path === t.route ? ' ft-tab--active' : ''}`} onClick={() => void runFintray(t.action)} title={primaryKeys(t.action)}>{t.label}</button>
          ))}
        </div>
        <span className="ft-spacer" />
        {notice && <span className="ft-banner__detail" role="status">{notice}</span>}
        <Button size="sm" onClick={() => void runFintray('fintray.checkNow')} shortcut={primaryKeys('fintray.checkNow')}>Check now</Button>
        <Button size="sm" onClick={() => void runFintray('fintray.pause')} shortcut={primaryKeys('fintray.pause')}>{paused ? 'Resume alerts' : 'Pause alerts'}</Button>
      </header>
      <StatusBanner />
      {wizardOpen ? <Wizard /> : path === ROUTES.fintrayHistory ? <HistoryPage /> : path === ROUTES.fintrayInsights ? <InsightsPage /> : path === ROUTES.fintraySettings ? <SettingsPage /> : path === ROUTES.fintrayImport ? <ImportPage /> : <TodayPage />}
    </section>
  )
}

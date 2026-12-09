import { useEffect } from 'react'
import { Button } from '../../components/ui'
import { FintrayAccountsSection } from '../../components/settings/FintrayAccountsSection'
import { FintrayAlertsSection } from '../../components/settings/FintrayAlertsSection'
import { FintrayBackupSection } from '../../components/settings/FintrayBackupSection'
import { FintrayMailSection } from '../../components/settings/FintrayMailSection'
import { FintrayRulesEditor } from '../../components/settings/FintrayRulesEditor'
import { useFintrayStore } from '../../stores/fintrayStore'

/** FinTray Settings: e-mail and server, alerts, accounts and nicknames, backup and start-up, rules. */
export default function SettingsPage(): React.JSX.Element {
  const loaded = useFintrayStore((s) => s.settings !== null)
  const openWizard = useFintrayStore((s) => s.openWizard)
  useEffect(() => { void useFintrayStore.getState().loadSettings() }, [])
  return (
    <div className="ft-page" data-testid="fintray-settings">
      <div className="ft-inline">
        <p className="ft-card__hint">Everything here is saved on this computer only.</p>
        <span className="ft-spacer" />
        <Button size="sm" onClick={openWizard}>Run the set-up wizard</Button>
      </div>
      {!loaded && <p className="ft-card__hint" role="status">Loading the settings…</p>}
      {loaded && (<>
        <FintrayMailSection />
        <FintrayAlertsSection />
        <FintrayAccountsSection />
        <FintrayBackupSection />
        <FintrayRulesEditor />
      </>)}
    </div>
  )
}

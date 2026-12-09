import { useEffect, useState } from 'react'
import { Input, Select, Button } from '../ui'
import { ALERT_POSITION_OPTIONS, ALERT_STYLE_OPTIONS, alertsDraft, buildAlertsPatch, type AlertsDraft } from '@shared/fintray/settingsModel'
import { fintrayDefaults } from '@shared/fintray/settings'
import { primaryKeys } from '@shared/shortcuts'
import { runFintray } from '../../stores/fintrayActions'
import { useFintrayStore } from '../../stores/fintrayStore'
import { saveSettings, type Done } from '../../stores/fintraySettingsActions'
import { ErrorList, FtCard, FtCheck, SaveBar } from './FintrayParts'

/** Alerts: which transactions pop a card, how big a one is "large", how long it stays, the away summary and the daily summary. */
export function FintrayAlertsSection(): React.JSX.Element {
  const settings = useFintrayStore((s) => s.settings)
  const [d, setD] = useState<AlertsDraft>(() => alertsDraft(settings ?? fintrayDefaults()))
  const [errors, setErrors] = useState<string[]>([])
  useEffect(() => { if (settings) setD(alertsDraft(settings)) }, [settings])
  const set = <K extends keyof AlertsDraft>(k: K, v: AlertsDraft[K]): void => setD((x) => ({ ...x, [k]: v }))
  const save = async (): Promise<Done> => {
    const b = buildAlertsPatch(d)
    if (!b.ok) { setErrors(b.errors); return { ok: false, message: 'Not saved.' } }
    setErrors([])
    return saveSettings(b.patch)
  }
  return (
    <FtCard title="Alerts" hint="One bold line and a small grey detail. Large amounts are shown in bold.">
      <div className="ft-grid">
        <Select label="Show alerts as" value={d.style} options={ALERT_STYLE_OPTIONS} onChange={(e) => set('style', e.target.value as AlertsDraft['style'])} />
        <Select label="Card position" value={d.position} options={ALERT_POSITION_OPTIONS} onChange={(e) => set('position', e.target.value as AlertsDraft['position'])} />
        <Input label="Smallest amount to alert (Rs)" inputMode="decimal" value={d.minRupees} onChange={(e) => set('minRupees', e.target.value)} />
        <Input label="Highlight from (Rs)" inputMode="decimal" value={d.highlightRupees} onChange={(e) => set('highlightRupees', e.target.value)} />
        <Input label="Card stays (seconds)" inputMode="numeric" value={d.durationSec} onChange={(e) => set('durationSec', e.target.value)} />
        <Input label="Cards at once" inputMode="numeric" value={d.maxStack} onChange={(e) => set('maxStack', e.target.value)} />
        <Input label="Treat a mail as old after (hours)" hint="Old mails are not shown one by one." inputMode="numeric" value={d.maxAgeHours} onChange={(e) => set('maxAgeHours', e.target.value)} />
        <Input label="Group into one card when more than" inputMode="numeric" value={d.digestAbove} onChange={(e) => set('digestAbove', e.target.value)} />
      </div>
      <div className="ft-checks">
        <FtCheck label="Alert for money received" checked={d.credits} onChange={(v) => set('credits', v)} />
        <FtCheck label="Alert for money sent" checked={d.debits} onChange={(v) => set('debits', v)} />
        <FtCheck label="Play a sound" checked={d.sound} onChange={(v) => set('sound', v)} />
        <FtCheck label="Show a “While you were away” card" checked={d.awayOn} onChange={(v) => set('awayOn', v)} />
        <FtCheck label="Daily summary" checked={d.dailyOn} onChange={(v) => set('dailyOn', v)} />
      </div>
      <div className="ft-grid">
        <Input label="Away card from (old mails)" inputMode="numeric" value={d.awayMin} onChange={(e) => set('awayMin', e.target.value)} />
        <Input label="Daily summary time (HH:MM)" value={d.dailyTime} onChange={(e) => set('dailyTime', e.target.value)} />
      </div>
      <ErrorList errors={errors} />
      <SaveBar onSave={save} extra={<Button size="sm" onClick={() => void runFintray('fintray.testAlert')} shortcut={primaryKeys('fintray.testAlert')}>Show a test card</Button>} />
    </FtCard>
  )
}

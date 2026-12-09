import { useCallback, useEffect, useState } from 'react'
import { WIZARD_STEPS, WIZARD_TITLES, canAdvance, isDay, nextStep, prevStep, type WizardStep } from '@shared/fintray/settingsModel'
import { Input, Button } from '../../components/ui'
import { FintrayMailSection } from '../../components/settings/FintrayMailSection'
import { useFintrayStore } from '../../stores/fintrayStore'
import { runScan, saveSettings } from '../../stores/fintraySettingsActions'
import { ImportPanel } from './ImportPage'

/** First-run wizard: Gmail, App Password, test the login, where to start reading, optional import. Skippable; every step can be redone from Settings. */
export default function Wizard(): React.JSX.Element {
  const settings = useFintrayStore((s) => s.settings)
  const close = useFintrayStore((s) => s.closeWizard)
  const [step, setStep] = useState<WizardStep>('welcome')
  const [mail, setMail] = useState({ mailOk: false, hasPassword: false, testPassed: false })
  const [since, setSince] = useState(settings?.backfill.sinceDate ?? '2025-04-01')
  const [scanMsg, setScanMsg] = useState('')
  const [scanning, setScanning] = useState(false)
  useEffect(() => { void useFintrayStore.getState().loadSettings() }, [])
  useEffect(() => { if (settings) setSince(settings.backfill.sinceDate) }, [settings])
  const onChanged = useCallback((s: { mailOk: boolean; hasPassword: boolean; testPassed: boolean }) => setMail(s), [])
  const ctx = { ...mail, scanDateOk: isDay(since) }
  const idx = WIZARD_STEPS.indexOf(step)

  const startScan = async (): Promise<void> => {
    if (!isDay(since)) { setScanMsg('Use a date like 2025-04-01.'); return }
    setScanning(true); setScanMsg('Saving the date and reading mail. This can take a minute…')
    try {
      const s = await saveSettings({ backfill: { sinceDate: since } })
      if (!s.ok) { setScanMsg(s.message); return }
      setScanMsg((await runScan('backfill', since)).message)
    } finally { setScanning(false) }
  }

  return (
    <div className="ft-wizard" role="dialog" aria-label="FinTray set-up" data-testid="fintray-wizard">
      <ol className="ft-steps" aria-label="Steps">
        {WIZARD_STEPS.map((s, i) => <li key={s} className={`ft-step${s === step ? ' ft-step--on' : i < idx ? ' ft-step--done' : ''}`} {...(s === step ? { 'aria-current': 'step' as const } : {})}>{WIZARD_TITLES[s]}</li>)}
      </ol>
      <div className="ft-wizard__body">
        {step === 'welcome' && <p>FinTray reads your bank's alert e-mails and keeps a clear list of every transaction on this computer. It needs your Gmail address and a Gmail App Password. This takes about two minutes, and you can skip it and come back later.</p>}
        {(step === 'mail' || step === 'password' || step === 'test') && <FintrayMailSection compact onChanged={onChanged} />}
        {step === 'scan' && (
          <div>
            <p>Choose the day FinTray should start reading from. Older mail is read once, quietly, and shown as one summary instead of many cards.</p>
            <div className="ft-inline">
              <Input label="Read mail from (date)" hint="YYYY-MM-DD" value={since} onChange={(e) => setSince(e.target.value)} />
              <Button size="sm" variant="primary" disabled={scanning} onClick={() => void startScan()}>Save and read now</Button>
            </div>
            {scanMsg && <p className="ft-msg" role="status">{scanMsg}</p>}
          </div>
        )}
        {step === 'import' && (<><p>Already used the old FinTray app? Bring its data over now. You can skip this.</p><ImportPanel /></>)}
        {step === 'done' && <p>FinTray is ready. New bank mail will appear on Today as it arrives. Everything can be changed later in Settings.</p>}
      </div>
      <div className="ft-wizard__nav">
        <Button size="sm" variant="ghost" onClick={close}>{step === 'done' ? 'Close' : 'Skip for now'}</Button>
        <span className="ft-spacer" />
        {idx > 0 && step !== 'done' && <Button size="sm" onClick={() => setStep(prevStep(step))}>Back</Button>}
        {step !== 'done' && <Button size="sm" variant="primary" disabled={!canAdvance(step, ctx)} onClick={() => setStep(nextStep(step))}>{step === 'import' ? 'Finish' : 'Next'}</Button>}
        {step === 'done' && <Button size="sm" variant="primary" onClick={close}>Open FinTray</Button>}
      </div>
    </div>
  )
}

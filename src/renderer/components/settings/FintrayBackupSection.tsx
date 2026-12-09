import { useEffect, useState } from 'react'
import { Input, Button } from '../ui'
import { SHARING_WORDS, sharingView, backupDraft, backupWords, buildBackupPatch, isDay, type BackupDraft } from '@shared/fintray/settingsModel'
import { fintrayDefaults } from '@shared/fintray/settings'
import { fintrayApi, useFintrayStore } from '../../stores/fintrayStore'
import { readSharing, runBackup, runScan, saveSettings, setSharing, type Done } from '../../stores/fintraySettingsActions'
import { ErrorList, FtCard, FtCheck, SaveBar } from './FintrayParts'

/** Backup, start with Quot3, the date to read mail from (with a rescan), the totals rules, and the sharing toggle. */
export function FintrayBackupSection(): React.JSX.Element {
  const settings = useFintrayStore((s) => s.settings)
  const [d, setD] = useState<BackupDraft>(() => backupDraft(settings ?? fintrayDefaults()))
  const [errors, setErrors] = useState<string[]>([])
  const [info, setInfo] = useState<{ lastAt: number | null; dir: string; count: number } | null>(null)
  const [note, setNote] = useState('')
  const [bg, setBg] = useState<boolean | null>(null)
  useEffect(() => { if (settings) setD(backupDraft(settings)) }, [settings])
  const refresh = (): void => {
    const a = fintrayApi()
    if (!a) return
    void a.backupInfo(undefined).then((r) => { if (r.ok) setInfo(r.data) }).catch(() => undefined)
    void a.appInfo(undefined).then((r) => { if (r.ok) setBg((r.data as { backgroundMode?: boolean }).backgroundMode === true) }).catch(() => undefined)
  }
  useEffect(refresh, [])
  const [sharing, setSharingInfo] = useState<unknown>(null)
  const [shareNote, setShareNote] = useState('')
  const [shareBusy, setShareBusy] = useState(false)
  useEffect(() => { void readSharing().then(setSharingInfo) }, [])
  const view = sharingView(sharing)
  const toggleShare = async (on: boolean): Promise<void> => {
    setShareBusy(true)
    setShareNote((await setSharing(on)).message)
    setSharingInfo(await readSharing())
    setShareBusy(false)
  }
  const set = <K extends keyof BackupDraft>(k: K, v: BackupDraft[K]): void => setD((x) => ({ ...x, [k]: v }))
  const save = async (): Promise<Done> => {
    const b = buildBackupPatch(d)
    if (!b.ok) { setErrors(b.errors); return { ok: false, message: 'Not saved.' } }
    setErrors([])
    return saveSettings(b.patch)
  }
  const backupNow = async (): Promise<void> => { const r = await runBackup(); setNote(r.message); refresh() }
  const rescan = async (): Promise<void> => {
    if (!isDay(d.sinceDate)) { setNote('Use a date like 2025-04-01.'); return }
    setNote('Reading mail…')
    setNote((await runScan('rescan', d.sinceDate)).message)
  }
  return (
    <>
      <FtCard title="Reading mail and backup" hint="FinTray reads mail only while Quot3 runs in the background. Backups are copies of the FinTray file; history is never deleted.">
        <FtCheck label="Start FinTray together with Quot3" checked={d.startWithQuot3} onChange={(v) => set('startWithQuot3', v)} />
        {bg === false && <p className="ft-card__hint">Quot3 background mode is off, so mail is only read while this window is open. Turn it on in Settings, Behaviour.</p>}
        <div className="ft-grid">
          <Input label="Read mail from (date)" hint="First scan starts here. YYYY-MM-DD" value={d.sinceDate} onChange={(e) => set('sinceDate', e.target.value)} />
          <Input label="Backups to keep" inputMode="numeric" value={d.keep} onChange={(e) => set('keep', e.target.value)} />
          <Input label="Backup every (hours)" inputMode="numeric" value={d.everyHours} onChange={(e) => set('everyHours', e.target.value)} />
          <Input label="Backup folder (empty = default)" value={d.dir} onChange={(e) => set('dir', e.target.value)} />
        </div>
        <FtCheck label="Make automatic backups" checked={d.enabled} onChange={(v) => set('enabled', v)} />
        <FtCheck label="Leave reversed transactions out of totals" checked={d.excludeReversals} onChange={(v) => set('excludeReversals', v)} />
        <FtCheck label="Leave suspected duplicates out of totals" checked={d.excludeDuplicates} onChange={(v) => set('excludeDuplicates', v)} />
        <ErrorList errors={errors} />
        <SaveBar onSave={save} extra={<>
          <Button size="sm" onClick={() => void backupNow()}>Back up now</Button>
          <Button size="sm" onClick={() => void rescan()}>Read mail again from that date</Button>
        </>} />
        <p className="ft-card__hint" role="status">{backupWords(info, Date.now())}{note ? ` ${note}` : ''}</p>
      </FtCard>
      <FtCard title={SHARING_WORDS.label} hint={SHARING_WORDS.note}>
        <FtCheck label={SHARING_WORDS.label} checked={view.share} disabled={shareBusy || view.disabled} onChange={(v) => void toggleShare(v)} />
        {view.lines.map((l) => <p key={l} className="ft-card__hint">{l}</p>)}
        {shareNote && <p className="ft-card__hint" role="status">{shareNote}</p>}
      </FtCard>
    </>
  )
}

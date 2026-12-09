import { useEffect, useState } from 'react'
import { Input } from '../ui'
import { Button } from '../ui'
import { PASSWORD_WORDS, buildMailPatch, mailDraft, testWords, type MailDraft } from '@shared/fintray/settingsModel'
import { fintrayDefaults } from '@shared/fintray/settings'
import { useFintrayStore } from '../../stores/fintrayStore'
import { clearPassword, hasPassword, saveSettings, storePassword, testLogin, type Done } from '../../stores/fintraySettingsActions'
import { ErrorList, FtCard, FtCheck, SaveBar } from './FintrayParts'

/** Gmail address, server, folder, senders, App Password and the login test. Used by Settings and by the first-run wizard (`compact`). */
export function FintrayMailSection({ compact = false, onChanged }: { compact?: boolean; onChanged?: (s: { mailOk: boolean; hasPassword: boolean; testPassed: boolean }) => void }): React.JSX.Element {
  const settings = useFintrayStore((s) => s.settings)
  const [d, setD] = useState<MailDraft>(() => mailDraft(settings ?? fintrayDefaults()))
  const [errors, setErrors] = useState<string[]>([])
  const [pw, setPw] = useState('')
  const [pwMsg, setPwMsg] = useState<Done | null>(null)
  const [has, setHas] = useState(false)
  const [test, setTest] = useState<{ ok: boolean; step?: string; message: string } | null>(null)
  const [testing, setTesting] = useState(false)

  useEffect(() => { if (settings) setD(mailDraft(settings)) }, [settings])
  useEffect(() => { void hasPassword().then(setHas) }, [])
  useEffect(() => { onChanged?.({ mailOk: buildMailPatch(d).ok && d.user.trim() !== '', hasPassword: has, testPassed: test?.ok === true }) }, [d, has, test, onChanged])

  const set = <K extends keyof MailDraft>(k: K, v: MailDraft[K]): void => { setD((x) => ({ ...x, [k]: v })); setTest(null) }
  const save = async (): Promise<Done> => {
    const b = buildMailPatch(d)
    if (!b.ok) { setErrors(b.errors); return { ok: false, message: 'Not saved.' } }
    setErrors([])
    return saveSettings(b.patch)
  }
  const keepPassword = async (): Promise<void> => {
    const r = await storePassword(pw)
    setPwMsg(r)
    if (r.ok) { setPw(''); setHas(true); setTest(null) }
  }
  const remove = async (): Promise<void> => { const r = await clearPassword(); setPwMsg(r); if (r.ok) { setHas(false); setTest(null) } }
  const runTest = async (): Promise<void> => {
    setTesting(true)
    try {
      const b = buildMailPatch(d)
      if (b.ok) { const r = await saveSettings(b.patch); if (!r.ok) { setTest({ ok: false, message: r.message }); return } } else { setErrors(b.errors); return }
      setErrors([])
      setTest(await testLogin())
    } finally { setTesting(false) }
  }

  return (
    <FtCard title="E-mail" hint="FinTray reads only mail from the sender addresses below. One-time-password and marketing mail is never kept.">
      <div className="ft-grid">
        <Input label="Gmail address" value={d.user} autoComplete="off" onChange={(e) => set('user', e.target.value)} placeholder="name@gmail.com" />
        {!compact && <Input label="Mail server" value={d.host} onChange={(e) => set('host', e.target.value)} />}
        {!compact && <Input label="Port" inputMode="numeric" value={d.port} onChange={(e) => set('port', e.target.value)} />}
        {!compact && <Input label="Folder" value={d.folder} onChange={(e) => set('folder', e.target.value)} />}
      </div>
      <label className="ft-area"><span>Sender addresses (one per line)</span>
        <textarea rows={compact ? 2 : 3} value={d.sendersText} onChange={(e) => set('sendersText', e.target.value)} spellCheck={false} />
      </label>
      {!compact && <FtCheck label="Use a secure connection" checked={d.secure} onChange={(v) => set('secure', v)} />}
      {!compact && <FtCheck label="Only keep mail that passed the sender check" checked={d.requireAuthPass} onChange={(v) => set('requireAuthPass', v)} />}
      <ErrorList errors={errors} />
      <SaveBar onSave={save} />
      <h3 className="ft-card__sub">App Password</h3>
      <p className="ft-card__hint">{PASSWORD_WORDS.why}</p>
      <div className="ft-inline">
        <Input label={has ? 'Replace the password' : 'App Password'} type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} />
        <Button size="sm" variant="primary" disabled={pw.trim() === ''} onClick={() => void keepPassword()}>Store it</Button>
        {has && <Button size="sm" variant="danger" onClick={() => void remove()}>Remove</Button>}
      </div>
      <p className="ft-card__hint">{has ? PASSWORD_WORDS.stored : PASSWORD_WORDS.none}{pwMsg ? ` ${pwMsg.message}` : ''}</p>
      <div className="ft-inline">
        <Button size="sm" disabled={testing || !has || d.user.trim() === ''} onClick={() => void runTest()}>{testing ? 'Testing…' : 'Test the login'}</Button>
        <span className={test?.ok ? 'ft-msg ft-msg--ok' : test ? 'ft-msg ft-msg--bad' : 'ft-msg'} role="status">{testWords(test as { ok: boolean; step?: string; message: string } | null)}</span>
      </div>
    </FtCard>
  )
}

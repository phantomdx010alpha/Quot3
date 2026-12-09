import { useState, type ReactNode } from 'react'
import { Button } from '../ui'
import type { Done } from '../../stores/fintraySettingsActions'

/** Phase 322: small shared pieces of the FinTray settings screens. Tokens only; plain words. */
export function FtCard({ title, hint, children }: { title: string; hint?: string; children: ReactNode }): React.JSX.Element {
  return (
    <section className="ft-card" aria-label={title}>
      <h2 className="ft-card__title">{title}</h2>
      {hint && <p className="ft-card__hint">{hint}</p>}
      <div className="ft-card__body">{children}</div>
    </section>
  )
}

export function FtCheck({ label, checked, onChange, disabled, title }: { label: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; title?: string }): React.JSX.Element {
  return (
    <label className={`ft-check${disabled ? ' ft-check--off' : ''}`} {...(title ? { title } : {})}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  )
}

/** A Save button that shows the plain result next to it (never a server text). */
export function SaveBar({ onSave, label = 'Save', extra }: { onSave: () => Promise<Done>; label?: string; extra?: ReactNode }): React.JSX.Element {
  const [busy, setBusy] = useState(false)
  const [res, setRes] = useState<Done | null>(null)
  const go = async (): Promise<void> => {
    setBusy(true)
    try { setRes(await onSave()) } finally { setBusy(false) }
  }
  return (
    <div className="ft-savebar">
      <Button variant="primary" size="sm" disabled={busy} onClick={() => void go()}>{busy ? 'Saving…' : label}</Button>
      {extra}
      {res && <span className={res.ok ? 'ft-msg ft-msg--ok' : 'ft-msg ft-msg--bad'} role="status">{res.message}</span>}
    </div>
  )
}

/** Validation errors from a draft, shown as a short list under the form. */
export function ErrorList({ errors }: { errors: readonly string[] }): React.JSX.Element | null {
  if (errors.length === 0) return null
  return <ul className="ft-errors" role="alert">{errors.map((e) => <li key={e}>{e}</li>)}</ul>
}

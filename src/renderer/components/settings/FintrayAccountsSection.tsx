import { useEffect, useState } from 'react'
import { Input, Button } from '../ui'
import { accountRows, buildAccountsPatch, type AccountRow } from '@shared/fintray/settingsModel'
import { useFintrayStore } from '../../stores/fintrayStore'
import { saveSettings, type Done } from '../../stores/fintraySettingsActions'
import { ErrorList, FtCard, FtCheck, SaveBar } from './FintrayParts'

/** Accounts and nicknames: the last 4 digits as the bank writes them, a short name, and whether the account counts in the totals. */
export function FintrayAccountsSection(): React.JSX.Element {
  const settings = useFintrayStore((s) => s.settings)
  const facets = useFintrayStore((s) => s.facets)
  const [rows, setRows] = useState<AccountRow[]>([])
  const [errors, setErrors] = useState<string[]>([])
  useEffect(() => { if (settings) setRows(accountRows(settings)) }, [settings])
  const seen = new Set(rows.map((r) => r.last4))
  const unnamed = (facets?.accounts ?? []).filter((a) => !seen.has(a))
  const patchRow = (i: number, p: Partial<AccountRow>): void => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...p } : x)))
  const save = async (): Promise<Done> => {
    const b = buildAccountsPatch(rows)
    if (!b.ok) { setErrors(b.errors); return { ok: false, message: 'Not saved.' } }
    setErrors([])
    return saveSettings(b.patch)
  }
  return (
    <FtCard title="Accounts and nicknames" hint="A nickname replaces the last 4 digits on every screen. Untick “Count in totals” for an account you do not want added up.">
      {rows.length === 0 && <p className="ft-card__hint">No accounts listed. Accounts found in your mail are shown below; add the ones you want to name.</p>}
      {rows.map((r, i) => (
        <div className="ft-inline" key={i}>
          <Input label="Last 4 digits" maxLength={4} inputMode="numeric" value={r.last4} onChange={(e) => patchRow(i, { last4: e.target.value })} />
          <Input label="Nickname" maxLength={40} value={r.nickname} onChange={(e) => patchRow(i, { nickname: e.target.value })} />
          <FtCheck label="Count in totals" checked={r.includeInTotals} onChange={(v) => patchRow(i, { includeInTotals: v })} />
          <Button size="sm" variant="ghost" onClick={() => setRows((x) => x.filter((_, j) => j !== i))}>Remove</Button>
        </div>
      ))}
      <div className="ft-inline">
        <Button size="sm" onClick={() => setRows((x) => [...x, { last4: '', nickname: '', includeInTotals: true }])}>Add an account</Button>
        {unnamed.map((a) => <Button key={a} size="sm" variant="ghost" onClick={() => setRows((x) => [...x, { last4: a, nickname: '', includeInTotals: true }])}>Add {a}</Button>)}
      </div>
      <ErrorList errors={errors} />
      <SaveBar onSave={save} />
    </FtCard>
  )
}

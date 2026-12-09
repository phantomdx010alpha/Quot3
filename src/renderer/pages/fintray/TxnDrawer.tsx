import { useEffect, useRef, useState } from 'react'
import { Button } from '../../components/ui'
import { formatRupees } from '@shared/fintray/money'
import { istDate } from '@shared/fintray/dates'
import { istTime, parseTags, rowText, type TxnItem } from '@shared/fintray/uiModel'
import { fintrayApi } from '../../stores/fintrayStore'

export interface TxnDrawerProps {
  row: TxnItem
  categories: readonly string[]
  onClose: () => void
  /** The row changed (saved, hidden): the list reloads. */
  onSaved: (hidden: boolean) => void
}

/** Notes, category, tags and hide for one transaction. Nothing here can delete a transaction: "hide" only sets a flag (OWNER_RULES). */
export function TxnDrawer({ row, categories, onClose, onSaved }: TxnDrawerProps): React.JSX.Element {
  const [category, setCategory] = useState(row.category ?? '')
  const [note, setNote] = useState(row.note ?? '')
  const [tags, setTags] = useState(row.tags.join(', '))
  const [learn, setLearn] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const noteRef = useRef<HTMLTextAreaElement>(null)
  const t = rowText(row)

  useEffect(() => { setCategory(row.category ?? ''); setNote(row.note ?? ''); setTags(row.tags.join(', ')); setError('') }, [row.id, row.category, row.note, row.tags])
  useEffect(() => { noteRef.current?.focus() }, [row.id])

  const options = category && !categories.includes(category) ? [category, ...categories] : categories

  const save = async (patch: { hidden?: boolean } = {}): Promise<void> => {
    const api = fintrayApi()
    if (!api || busy) return
    setBusy(true)
    setError('')
    const nextCat = category.trim()
    const r = await api.txnSetMeta({ id: row.id, category: nextCat === '' ? null : nextCat, note: note.trim() === '' ? null : note.trim().slice(0, 500), tags: parseTags(tags), ...patch })
    if (!r.ok) { setBusy(false); setError(r.error.message); return }
    if (learn && nextCat && nextCat !== (row.category ?? '')) await api.rulesLearnCategory({ id: row.id, category: nextCat })
    setBusy(false)
    onSaved(patch.hidden ?? row.hidden === 1)
  }

  return (
    <div
      className="ft-drawer"
      role="region"
      aria-label="Transaction details"
      onKeyDown={(e) => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose() }
        else if (e.key === 'Enter' && e.ctrlKey) { e.preventDefault(); void save() }
      }}
    >
      <div>
        <strong className={`ft-${t.tone}`}>{t.amount}</strong> {t.title}
        <div className="ft-row__detail">
          {istDate(row.occurred_at)} {istTime(row.occurred_at)}{row.ref_id ? ' · Ref ' + row.ref_id : ''}{row.balance_paise !== null ? ' · Balance ' + formatRupees(row.balance_paise) : ''}
        </div>
        {row.narration && <div className="ft-row__detail" title={row.narration}>{row.narration}</div>}
      </div>
      <label>Category
        <select value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">Automatic</option>
          {options.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
      </label>
      <label><span>Note (up to 500 characters)</span>
        <textarea ref={noteRef} rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      <label>Tags (separate with commas)
        <input value={tags} onChange={(e) => setTags(e.target.value)} />
      </label>
      <label style={{ display: 'flex', gap: 'var(--space-2)', alignItems: 'center' }}>
        <input type="checkbox" checked={learn} onChange={(e) => setLearn(e.target.checked)} />
        Use this category for similar payments later
      </label>
      {error && <div role="alert" className="ft-debit">{error}</div>}
      <div className="ft-drawer__actions">
        <Button variant="primary" size="sm" disabled={busy} onClick={() => void save()} shortcut="Ctrl+Enter">Save</Button>
        <Button size="sm" disabled={busy} onClick={() => void save({ hidden: row.hidden !== 1 })}>{row.hidden === 1 ? 'Show again' : 'Hide'}</Button>
        <Button variant="ghost" size="sm" onClick={onClose} shortcut="Escape">Close</Button>
      </div>
    </div>
  )
}

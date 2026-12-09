import { useEffect, useState } from 'react'
import { readRules, rulesToText, textToRulesPatch, CATEGORY_FIELDS, type RulesText } from '@shared/fintray/settingsModel'
import { fintrayApi } from '../../stores/fintrayStore'
import type { Done } from '../../stores/fintraySettingsActions'
import { ErrorList, FtCard, SaveBar } from './FintrayParts'

const EMPTY: RulesText = { ignore: '', categories: '', aliases: '', categoryRules: '' }

/** The rules editor: four plain text boxes (ignore list, categories, names, category rules). Every bad line is named; nothing is saved while one is bad. */
export function FintrayRulesEditor(): React.JSX.Element {
  const [t, setT] = useState<RulesText>(EMPTY)
  const [loaded, setLoaded] = useState(false)
  const [errors, setErrors] = useState<string[]>([])
  const [templates, setTemplates] = useState(0)
  useEffect(() => {
    const a = fintrayApi()
    if (!a) { setLoaded(true); return }
    void a.rulesGet(undefined).then((r) => {
      if (r.ok) { const v = readRules(r.data); setT(rulesToText(v.rules)); setTemplates(v.rules.templates); setErrors(v.errors) }
    }).catch(() => undefined).finally(() => setLoaded(true))
  }, [])
  const set = (k: keyof RulesText, v: string): void => setT((x) => ({ ...x, [k]: v }))
  const save = async (): Promise<Done> => {
    const a = fintrayApi()
    if (!a) return { ok: false, message: 'FinTray is not available in this window.' }
    const b = textToRulesPatch(t)
    if (!b.ok) { setErrors(b.errors); return { ok: false, message: 'Not saved. Fix the lines listed below.' } }
    setErrors([])
    const r = await a.rulesSet(b.patch)
    if (!r.ok) return { ok: false, message: r.error.message }
    const v = readRules(r.data)
    setT(rulesToText(v.rules))
    setErrors(v.errors)
    return { ok: v.errors.length === 0, message: v.errors.length === 0 ? 'Saved. New mail uses these rules at once.' : 'Saved, but some lines were dropped. See below.' }
  }
  return (
    <FtCard title="Rules" hint="Patterns are plain regular expressions and ignore capital letters. Old transactions are never rewritten; names and categories are applied when they are shown.">
      {!loaded && <p className="ft-card__hint">Loading…</p>}
      <label className="ft-area"><span>Ignore mails whose subject matches (one pattern per line)</span>
        <textarea rows={5} value={t.ignore} onChange={(e) => set('ignore', e.target.value)} spellCheck={false} />
      </label>
      <label className="ft-area"><span>Categories (one per line)</span>
        <textarea rows={5} value={t.categories} onChange={(e) => set('categories', e.target.value)} spellCheck={false} />
      </label>
      <label className="ft-area"><span>Names: pattern =&gt; Name (one per line)</span>
        <textarea rows={4} value={t.aliases} onChange={(e) => set('aliases', e.target.value)} spellCheck={false} />
      </label>
      <label className="ft-area"><span>Category rules: field :: pattern :: category :: credit or debit (one per line; fields: {CATEGORY_FIELDS.join(', ')})</span>
        <textarea rows={5} value={t.categoryRules} onChange={(e) => set('categoryRules', e.target.value)} spellCheck={false} />
      </label>
      {templates > 0 && <p className="ft-card__hint">{templates} custom mail template{templates === 1 ? '' : 's'} are kept as they are; they are not edited here.</p>}
      <ErrorList errors={errors} />
      <SaveBar onSave={save} />
    </FtCard>
  )
}

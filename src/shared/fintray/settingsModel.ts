// Phase 322 (M27): the PURE model behind the FinTray Settings, first-run wizard, Insights, Import and Export screens.
// No React, no Electron, no Node. Text <-> settings patch, plain-word checks, wizard steps, tolerant readers for the IPC answers
// whose row shapes are `unknown` on the bridge, and the words the screens show. Money is integer paise (parseRupees / formatRupees).
import { formatRupees, parseRupees } from './money'
import type { FintraySettings } from './settings'
import type { FintrayStatus } from './channels'

export const FT_PAGES = ['today', 'history', 'insights', 'settings', 'import'] as const
export type FtPage = (typeof FT_PAGES)[number]

const DAY = /^\d{4}-\d{2}-\d{2}$/
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/
const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)
const num = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : null)
const str = (x: unknown): string => (typeof x === 'string' ? x : '')

export const isDay = (s: string): boolean => DAY.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z'))

// ---------- text <-> list helpers ----------

/** One sender per line or comma separated; lower-cased, de-duplicated, empty lines dropped. */
export function textToSenders(t: string): string[] {
  return [...new Set(t.split(/[\n,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean))]
}
export const sendersToText = (a: readonly string[]): string => a.join('\n')

/** Whole rupees or rupees.paise typed by a person -> rupees as a number for the settings (which keep rupees). null = not a number. */
export function rupeesFromText(t: string): number | null {
  const s = t.trim()
  if (s === '') return 0
  if (!/^[\d,]+(\.\d{1,2})?$/.test(s)) return null
  const p = parseRupees(s)
  return p === null ? null : p / 100
}

// ---------- settings drafts (what the form boxes hold) ----------

export interface MailDraft { user: string; host: string; port: string; secure: boolean; folder: string; sendersText: string; requireAuthPass: boolean }
export interface AlertsDraft {
  style: FintraySettings['alerts']['style']; credits: boolean; debits: boolean; minRupees: string; highlightRupees: string; durationSec: string
  sound: boolean; position: FintraySettings['alerts']['position']; maxStack: string; maxAgeHours: string; digestAbove: string
  dailyOn: boolean; dailyTime: string; awayOn: boolean; awayMin: string
}
export interface AccountRow { last4: string; nickname: string; includeInTotals: boolean }
export interface BackupDraft { enabled: boolean; keep: string; everyHours: string; dir: string; startWithQuot3: boolean; sinceDate: string; excludeReversals: boolean; excludeDuplicates: boolean }

export const mailDraft = (s: FintraySettings): MailDraft => ({ user: s.mail.user, host: s.mail.host, port: String(s.mail.port), secure: s.mail.secure, folder: s.mail.folder, sendersText: sendersToText(s.mail.senders), requireAuthPass: s.mail.requireAuthPass })
export const alertsDraft = (s: FintraySettings): AlertsDraft => ({
  style: s.alerts.style, credits: s.alerts.credits, debits: s.alerts.debits, minRupees: String(s.alerts.minRupees), highlightRupees: String(s.alerts.highlightRupees),
  durationSec: String(s.alerts.durationSec), sound: s.alerts.sound, position: s.alerts.position, maxStack: String(s.alerts.maxStack), maxAgeHours: String(s.alerts.maxAgeHours),
  digestAbove: String(s.alerts.digestAbove), dailyOn: s.alerts.dailySummary.enabled, dailyTime: s.alerts.dailySummary.time, awayOn: s.alerts.away.enabled, awayMin: String(s.alerts.away.minCount)
})
export const accountRows = (s: FintraySettings): AccountRow[] => s.accounts.map((a) => ({ ...a }))
export const backupDraft = (s: FintraySettings): BackupDraft => ({ enabled: s.backup.enabled, keep: String(s.backup.keep), everyHours: String(s.backup.everyHours), dir: s.backup.dir, startWithQuot3: s.app.startWithQuot3, sinceDate: s.backfill.sinceDate, excludeReversals: s.totals.excludeReversals, excludeDuplicates: s.totals.excludeDuplicates })

export type Built<T> = { ok: true; patch: T } | { ok: false; errors: string[] }

function int(label: string, t: string, min: number, max: number, errors: string[]): number {
  const v = Number(t.trim())
  if (t.trim() === '' || !Number.isInteger(v) || v < min || v > max) { errors.push(`${label}: use a whole number from ${min} to ${max}`); return min }
  return v
}
function whole(label: string, t: string, min: number, max: number, errors: string[]): number {
  const v = Number(t.trim())
  if (t.trim() === '' || !Number.isFinite(v) || v < min || v > max) { errors.push(`${label}: use a number from ${min} to ${max}`); return min }
  return v
}

export function buildMailPatch(d: MailDraft): Built<{ mail: Record<string, unknown> }> {
  const errors: string[] = []
  const user = d.user.trim()
  if (user !== '' && !EMAIL.test(user)) errors.push('Gmail address: it should look like name@gmail.com')
  if (d.host.trim() === '') errors.push('Mail server: it cannot be empty')
  const port = int('Port', d.port, 1, 65535, errors)
  if (d.folder.trim() === '') errors.push('Folder: it cannot be empty')
  const senders = textToSenders(d.sendersText)
  if (senders.length === 0) errors.push('Senders: add at least one sender address')
  for (const s of senders) if (s.length < 3 || /\s/.test(s)) errors.push(`Sender "${s}": remove spaces`)
  if (errors.length) return { ok: false, errors }
  return { ok: true, patch: { mail: { user, host: d.host.trim(), port, secure: d.secure, folder: d.folder.trim(), senders, requireAuthPass: d.requireAuthPass } } }
}

export function buildAlertsPatch(d: AlertsDraft): Built<{ alerts: Record<string, unknown> }> {
  const errors: string[] = []
  const minR = rupeesFromText(d.minRupees), hiR = rupeesFromText(d.highlightRupees)
  if (minR === null) errors.push('Smallest amount to alert: type rupees, for example 500')
  if (hiR === null) errors.push('Highlight from: type rupees, for example 50000')
  const durationSec = whole('Card stays on screen (seconds)', d.durationSec, 2, 120, errors)
  const maxStack = int('Cards at once', d.maxStack, 1, 6, errors)
  const maxAgeHours = whole('Treat as old after (hours)', d.maxAgeHours, 0, 8760, errors)
  const digestAbove = int('Group when more than', d.digestAbove, 1, 50, errors)
  const minCount = int('Away summary from (mails)', d.awayMin, 1, 1000, errors)
  if (!HHMM.test(d.dailyTime)) errors.push('Daily summary time: use HH:MM, 24-hour')
  if (errors.length) return { ok: false, errors }
  return { ok: true, patch: { alerts: {
    style: d.style, credits: d.credits, debits: d.debits, minRupees: minR ?? 0, highlightRupees: hiR ?? 0, durationSec, sound: d.sound, position: d.position, maxStack, maxAgeHours, digestAbove,
    dailySummary: { enabled: d.dailyOn, time: d.dailyTime }, away: { enabled: d.awayOn, minCount }
  } } }
}

export function buildAccountsPatch(rows: readonly AccountRow[]): Built<{ accounts: AccountRow[] }> {
  const errors: string[] = []
  const seen = new Set<string>()
  const out: AccountRow[] = []
  for (const r of rows) {
    const last4 = r.last4.replace(/\D/g, '')
    if (last4 === '' && r.nickname.trim() === '') continue
    if (!/^\d{4}$/.test(last4)) { errors.push(`Account "${r.last4}": type the last 4 digits`); continue }
    if (seen.has(last4)) { errors.push(`Account ending ${last4} is listed twice`); continue }
    seen.add(last4)
    out.push({ last4, nickname: r.nickname.trim().slice(0, 40), includeInTotals: r.includeInTotals })
  }
  return errors.length ? { ok: false, errors } : { ok: true, patch: { accounts: out } }
}

export function buildBackupPatch(d: BackupDraft): Built<Record<string, Record<string, unknown>>> {
  const errors: string[] = []
  const keep = int('Backups to keep', d.keep, 1, 365, errors)
  const everyHours = whole('Backup every (hours)', d.everyHours, 1, 720, errors)
  if (!isDay(d.sinceDate)) errors.push('Read mail from: use a date like 2025-04-01')
  if (d.dir.length > 300) errors.push('Backup folder: the path is too long')
  if (errors.length) return { ok: false, errors }
  return { ok: true, patch: {
    backup: { enabled: d.enabled, keep, everyHours, dir: d.dir.trim() }, app: { startWithQuot3: d.startWithQuot3 },
    backfill: { sinceDate: d.sinceDate }, totals: { excludeReversals: d.excludeReversals, excludeDuplicates: d.excludeDuplicates }
  } }
}

/** What the screens may say about the server: words only. */
export const ALERT_STYLE_OPTIONS = [
  { value: 'card', label: 'Small card on the screen' },
  { value: 'native', label: 'Windows notification' },
  { value: 'both', label: 'Both' }
] as const
export const ALERT_POSITION_OPTIONS = [
  { value: 'bottom-right', label: 'Bottom right' }, { value: 'bottom-left', label: 'Bottom left' },
  { value: 'top-right', label: 'Top right' }, { value: 'top-left', label: 'Top left' }
] as const

// ---------- rules editor (rules.json as plain text boxes) ----------

export interface RulesText { ignore: string; categories: string; aliases: string; categoryRules: string }
export interface RulesView {
  ignoreSubjects: string[]; categories: string[]; aliases: Array<{ match: string; name: string }>
  categoryRules: Array<{ match: string; field?: string; category: string; direction?: string }>; templates: number
}
export const CATEGORY_FIELDS = ['counterparty', 'narration', 'kind', 'template'] as const

export function readRules(raw: unknown): { rules: RulesView; errors: string[] } {
  const o = isObj(raw) && isObj(raw.rules) ? raw.rules : isObj(raw) ? raw : {}
  const errors = isObj(raw) && Array.isArray(raw.errors) ? raw.errors.filter((e): e is string => typeof e === 'string') : []
  const list = (x: unknown): unknown[] => (Array.isArray(x) ? x : [])
  return {
    errors,
    rules: {
      ignoreSubjects: list(o.ignoreSubjects).filter((s): s is string => typeof s === 'string'),
      categories: list(o.categories).filter((s): s is string => typeof s === 'string'),
      aliases: list(o.aliases).filter(isObj).map((a) => ({ match: str(a.match), name: str(a.name) })).filter((a) => a.match !== ''),
      categoryRules: list(o.categoryRules).filter(isObj).map((r) => ({ match: str(r.match), category: str(r.category), ...(str(r.field) ? { field: str(r.field) } : {}), ...(str(r.direction) ? { direction: str(r.direction) } : {}) })).filter((r) => r.match !== ''),
      templates: list(o.customTemplates).length
    }
  }
}

export function rulesToText(r: RulesView): RulesText {
  return {
    ignore: r.ignoreSubjects.join('\n'),
    categories: r.categories.join('\n'),
    aliases: r.aliases.map((a) => `${a.match} => ${a.name}`).join('\n'),
    categoryRules: r.categoryRules.map((c) => [c.field ?? 'counterparty', c.match, c.category, c.direction ?? ''].filter((x, i) => i < 3 || x !== '').join(' :: ')).join('\n')
  }
}

function reOk(src: string): string | null {
  try { new RegExp(src, 'i'); return null } catch (e) { return e instanceof Error ? e.message : 'not a valid pattern' }
}

/** Text boxes -> the rules patch the IPC accepts. Every bad line is named by number; nothing is saved while any line is bad. */
export function textToRulesPatch(t: RulesText): Built<{ ignoreSubjects: string[]; categories: string[]; aliases: Array<{ match: string; name: string }>; categoryRules: Array<Record<string, string>> }> {
  const errors: string[] = []
  const lines = (s: string): string[] => s.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  const ignoreSubjects = [...new Set(lines(t.ignore))]
  ignoreSubjects.forEach((l, i) => { const e = reOk(l); if (e) errors.push(`Ignore list, line ${i + 1}: ${e}`) })
  const categories = [...new Set(lines(t.categories).map((c) => c.slice(0, 40)))]
  const aliases: Array<{ match: string; name: string }> = []
  lines(t.aliases).forEach((l, i) => {
    const at = l.lastIndexOf('=>')
    if (at < 0) { errors.push(`Names, line ${i + 1}: write  pattern => Name`); return }
    const match = l.slice(0, at).trim(), name = l.slice(at + 2).trim()
    if (!match || !name) { errors.push(`Names, line ${i + 1}: both sides are needed`); return }
    const e = reOk(match); if (e) { errors.push(`Names, line ${i + 1}: ${e}`); return }
    aliases.push({ match, name })
  })
  const categoryRules: Array<Record<string, string>> = []
  lines(t.categoryRules).forEach((l, i) => {
    const p = l.split(' :: ').map((x) => x.trim())
    if (p.length < 3 || p.length > 4) { errors.push(`Category rules, line ${i + 1}: write  field :: pattern :: category :: credit or debit (last part optional)`); return }
    const [field = '', match = '', category = '', direction = ''] = p
    if (!(CATEGORY_FIELDS as readonly string[]).includes(field)) { errors.push(`Category rules, line ${i + 1}: the field must be one of ${CATEGORY_FIELDS.join(', ')}`); return }
    if (!match || !category) { errors.push(`Category rules, line ${i + 1}: pattern and category are needed`); return }
    if (direction && direction !== 'credit' && direction !== 'debit') { errors.push(`Category rules, line ${i + 1}: the last part is credit or debit`); return }
    const e = reOk(match); if (e) { errors.push(`Category rules, line ${i + 1}: ${e}`); return }
    categoryRules.push({ field, match, category, ...(direction ? { direction } : {}) })
  })
  return errors.length ? { ok: false, errors } : { ok: true, patch: { ignoreSubjects, categories, aliases, categoryRules } }
}

// ---------- first-run wizard ----------

export type WizardStep = 'welcome' | 'mail' | 'password' | 'test' | 'scan' | 'import' | 'done'
export const WIZARD_STEPS: readonly WizardStep[] = ['welcome', 'mail', 'password', 'test', 'scan', 'import', 'done']
export const WIZARD_TITLES: Record<WizardStep, string> = {
  welcome: 'Welcome', mail: 'Your Gmail', password: 'App Password', test: 'Test the login', scan: 'Where to start reading', import: 'Bring your old FinTray data', done: 'All set'
}
export interface WizardCtx { mailOk: boolean; hasPassword: boolean; testPassed: boolean; scanDateOk: boolean }

/** Whether the wizard step may be left with "Next". The import step is optional, so it always can. */
export function canAdvance(step: WizardStep, c: WizardCtx): boolean {
  switch (step) {
    case 'mail': return c.mailOk
    case 'password': return c.hasPassword
    case 'test': return c.testPassed
    case 'scan': return c.scanDateOk
    default: return true
  }
}
export const nextStep = (s: WizardStep): WizardStep => WIZARD_STEPS[Math.min(WIZARD_STEPS.indexOf(s) + 1, WIZARD_STEPS.length - 1)] ?? 'done'
export const prevStep = (s: WizardStep): WizardStep => WIZARD_STEPS[Math.max(WIZARD_STEPS.indexOf(s) - 1, 0)] ?? 'welcome'

/** The wizard opens by itself only while FinTray has no Gmail address and no stored password (status.configured false) and the owner has not closed it this session. */
export function shouldAutoOpenWizard(st: FintrayStatus | null, settings: FintraySettings | null, closedThisSession: boolean): boolean {
  if (closedThisSession || !st || !settings) return false
  return !st.configured && settings.mail.user === ''
}

export function testWords(r: { ok: boolean; step?: string; message: string } | null): string {
  if (!r) return 'Not tested yet.'
  if (r.ok) return 'The login works.'
  const where = r.step === 'connect' ? 'Could not reach the mail server' : r.step === 'login' ? 'Gmail did not accept the login' : r.step === 'folder' ? 'The folder was not found' : 'The test did not pass'
  return r.message ? `${where}. ${r.message}` : `${where}.`
}

// ---------- tolerant readers for answers typed `unknown` on the bridge ----------

export interface ImportView {
  sourceLabel: string; tables: Array<{ table: string; found: number; added: number; skipped: number }>
  settings: { found: boolean; applied: boolean; errors: string[] }; rules: { found: boolean; applied: boolean; errors: string[] }
  cursor: string; appPasswordNote: string; nothingToImport: boolean; backupFile: string | null
  before: Record<string, number>; after: Record<string, number>
}
const part = (x: unknown): { found: boolean; applied: boolean; errors: string[] } => {
  const o = isObj(x) ? x : {}
  return { found: o.found === true, applied: o.applied === true, errors: Array.isArray(o.errors) ? o.errors.filter((e): e is string => typeof e === 'string') : [] }
}
const counts = (x: unknown): Record<string, number> => {
  const out: Record<string, number> = {}
  if (isObj(x)) for (const [k, v] of Object.entries(x)) { const n = num(v); if (n !== null) out[k] = n }
  return out
}
export function readImport(raw: unknown): ImportView | null {
  if (!isObj(raw) || !Array.isArray(raw.tables)) return null
  return {
    sourceLabel: str(raw.sourceLabel),
    tables: raw.tables.filter(isObj).map((t) => ({ table: str(t.table), found: num(t.found) ?? 0, added: num(t.added) ?? 0, skipped: num(t.skipped) ?? 0 })).filter((t) => t.table !== ''),
    settings: part(raw.settings), rules: part(raw.rules), cursor: str(raw.cursor) || 'none', appPasswordNote: str(raw.appPasswordNote),
    nothingToImport: raw.nothingToImport === true, backupFile: typeof raw.backupFile === 'string' ? raw.backupFile : null, before: counts(raw.before), after: counts(raw.after)
  }
}

const TABLE_WORDS: Record<string, string> = {
  raw_emails: 'Bank e-mails', transactions: 'Transactions', txn_links: 'Links between transactions', user_meta: 'Your notes, tags and categories',
  ignored_subjects: 'Ignored subjects', alerts_shown: 'Alerts already shown', review_state: 'Review marks', sync_state: 'Mail position'
}
export const tableWords = (t: string): string => TABLE_WORDS[t] ?? t.replace(/_/g, ' ')
export const CURSOR_WORDS: Record<string, string> = {
  copied: 'Reading continues exactly where the old FinTray stopped.', kept: 'This computer already has its own reading position; it was kept.',
  'different-mailbox': 'The old FinTray used another Gmail address, so reading starts fresh.', unconfirmed: 'The old Gmail address could not be read, so reading starts fresh.', none: 'There was no reading position to carry over.'
}

/** One line per table: "Transactions: 120 found, 118 new, 2 already here". */
export function importLines(v: ImportView): string[] {
  return v.tables.map((t) => `${tableWords(t.table)}: ${t.found} found, ${t.added} new, ${t.skipped} already here`)
}
export function importHeadline(v: ImportView, done: boolean): string {
  if (v.nothingToImport) return 'Nothing new to bring in. Everything from that folder is already here.'
  const added = v.tables.reduce((n, t) => n + t.added, 0)
  return done ? `Done. ${added} new rows were added. Nothing was changed or removed in the old folder.` : `${added} new rows would be added. Nothing is written until you press Import.`
}

export interface GapView { account: string; fromAt: number; toAt: number; gapPaise: number; expectedPaise: number; actualPaise: number }
export function readGaps(raw: unknown): { total: number; gaps: GapView[] } {
  const o = isObj(raw) ? raw : {}
  const gaps = (Array.isArray(o.gaps) ? o.gaps : []).filter(isObj).map((g) => ({
    account: str(g.account), fromAt: num(g.fromAt) ?? 0, toAt: num(g.toAt) ?? 0, gapPaise: num(g.gapPaise) ?? 0, expectedPaise: num(g.expectedPaise) ?? 0, actualPaise: num(g.actualPaise) ?? 0
  })).filter((g) => g.account !== '' && Number.isInteger(g.gapPaise))
  return { total: num(o.total) ?? gaps.length, gaps }
}
export function gapWords(g: GapView, nick: (last4: string) => string): { title: string; detail: string } {
  const name = nick(g.account)
  const sign = g.gapPaise > 0
  return {
    title: `${name}: ${formatRupees(Math.abs(g.gapPaise), { compact: true })} ${sign ? 'came in' : 'went out'} that was never seen`,
    detail: `Balance should have been ${formatRupees(g.expectedPaise, { compact: true })} but the next mail says ${formatRupees(g.actualPaise, { compact: true })}. A mail may have been missed.`
  }
}
/** IST date and time of a moment, "2026-12-08 14:05". */
export const istStamp = (ms: number): string => new Date(ms + 19_800_000).toISOString().slice(0, 16).replace('T', ' ')

/** The earliest date a gap suggests rescanning from (IST day of the earlier balance), as YYYY-MM-DD. */
export function rescanFrom(g: GapView): string {
  return new Date(g.fromAt + 19_800_000).toISOString().slice(0, 10)
}
/** The oldest of several gaps, so one rescan covers all. */
export function rescanFromAll(gaps: readonly GapView[]): string | null {
  return gaps.length ? gaps.map(rescanFrom).sort()[0] ?? null : null
}

export interface InsightsView {
  balances: Array<{ account: string; balancePaise: number; at: number }>
  inPaise: number; outPaise: number; count: number
  months: Array<{ month: string; inPaise: number; outPaise: number; count: number }>
  categories: Array<{ name: string; inPaise: number; outPaise: number; count: number }>
}
const bucket = (x: unknown): { inPaise: number; outPaise: number; count: number } => { const o = isObj(x) ? x : {}; return { inPaise: num(o.inPaise) ?? 0, outPaise: num(o.outPaise) ?? 0, count: num(o.count) ?? 0 } }
export function readInsights(raw: unknown): InsightsView {
  const o = isObj(raw) ? raw : {}
  const s = isObj(o.summary) ? o.summary : {}
  const rec = (x: unknown): Array<[string, unknown]> => (isObj(x) ? Object.entries(x) : [])
  const top = bucket(s)
  return {
    balances: (Array.isArray(o.balances) ? o.balances : []).filter(isObj).map((b) => ({ account: str(b.account), balancePaise: num(b.balancePaise) ?? 0, at: num(b.at) ?? 0 })).filter((b) => b.account !== ''),
    ...top,
    months: rec(s.byMonth).map(([month, b]) => ({ month, ...bucket(b) })).sort((a, b) => (a.month < b.month ? 1 : -1)).slice(0, 12),
    categories: rec(s.byCategory).map(([name, b]) => ({ name, ...bucket(b) })).sort((a, b) => b.inPaise + b.outPaise - (a.inPaise + a.outPaise)).slice(0, 10)
  }
}
export interface PartyView { name: string; inPaise: number; outPaise: number; count: number }
export function readParties(raw: unknown, top = 8): { received: PartyView[]; paid: PartyView[] } {
  const list = (isObj(raw) && Array.isArray(raw.parties) ? raw.parties : []).filter(isObj).map((p) => ({ name: str(p.name), inPaise: num(p.inPaise) ?? 0, outPaise: num(p.outPaise) ?? 0, count: num(p.count) ?? 0 })).filter((p) => p.name !== '')
  return {
    received: list.filter((p) => p.inPaise > 0).sort((a, b) => b.inPaise - a.inPaise).slice(0, top),
    paid: list.filter((p) => p.outPaise > 0).sort((a, b) => b.outPaise - a.outPaise).slice(0, top)
  }
}

/** Nickname for an account ending, from the saved accounts: "Current (1234)" or "Account 1234". */
export function accountName(settings: Pick<FintraySettings, 'accounts'> | null, last4: string): string {
  const n = settings?.accounts.find((a) => a.last4 === last4)?.nickname.trim()
  return n ? `${n} (${last4})` : `Account ${last4}`
}

// ---------- backup, sharing words ----------

export function backupWords(info: { lastAt: number | null; dir: string; count: number } | null, now: number): string {
  if (!info) return 'Backup details are not available.'
  const when = info.lastAt === null ? 'No backup has been made yet.' : `Last backup ${ageWords(now - info.lastAt)} ago.`
  return `${when} ${info.count} kept.`
}
export function ageWords(ms: number): string {
  const m = Math.max(0, Math.floor(ms / 60_000))
  if (m < 1) return 'less than a minute'
  if (m < 60) return `${m} min`
  const h = Math.floor(m / 60)
  return h < 48 ? `${h} h` : `${Math.floor(h / 24)} days`
}

/** The sharing toggle (Phase 323). One place for the words. */
export const SHARING_WORDS = {
  label: 'Share FinTray with my other devices',
  signedOut: 'Sign in to the shared notebook first (Settings, Sync).',
  notAllowed: 'Seat 1 has not allowed this seat to share FinTray.',
  note: 'Off unless you switch it on. When on, amounts, names, references, balances, narration and your notes are stored in your company Supabase project. The e-mails themselves and your Gmail address are not sent.',
  offNote: 'Switching off stops sending and receiving. What was already shared stays on the server.'
} as const

export interface SharingView { share: boolean; disabled: boolean; lines: string[] }
/** Reads the `fintray:sync:get` answer tolerantly. */
export function sharingView(v: unknown): SharingView {
  const o = (typeof v === 'object' && v !== null ? v : {}) as Record<string, unknown>
  const share = o['share'] === true
  const signedIn = o['signedIn'] === true
  const count = (k: string): number => (typeof o[k] === 'number' ? (o[k] as number) : 0)
  const lines: string[] = []
  if (!signedIn) lines.push(SHARING_WORDS.signedOut)
  else if (o['refused'] === true) lines.push(SHARING_WORDS.notAllowed)
  else if (typeof o['error'] === 'string') lines.push(o['error'])
  lines.push(`Only on this computer: ${count('onlyHere')} of ${count('total')} transactions.`)
  if (share) lines.push(SHARING_WORDS.offNote)
  // It can always be switched OFF; switching ON needs a signed-in computer.
  return { share, disabled: !share && !signedIn, lines }
}

export const PASSWORD_WORDS = {
  why: 'Use a Gmail App Password, not your normal password. It is kept in Windows secure storage on this computer only, and is never shown again.',
  stored: 'A password is stored on this computer.',
  none: 'No password is stored yet.'
} as const

/** One short plain line for a save result. */
export function saveWords(errors: readonly string[]): string {
  return errors.length === 0 ? 'Saved.' : errors.length === 1 ? `Not saved. ${errors[0]}` : `Not saved. ${errors.length} things need a look.`
}

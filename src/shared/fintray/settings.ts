// Phase 320 (M27-4): the FinTray settings schema. Pure (no Electron / Node). NOTHING SECRET lives here: the App Password and the
// FCM key are in the vault (`main/fintray/vault.ts`); keys that look secret are dropped before anything is saved or returned.
import { z } from 'zod'

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/
const DAY = /^\d{4}-\d{2}-\d{2}$/
const EMAIL = /^[^\s@]+@[^\s@]+$/

const mail = z.object({
  host: z.string().trim().min(1).max(120),
  port: z.number().int().min(1).max(65535),
  secure: z.boolean(),
  user: z.string().trim().max(200).refine((v) => v === '' || EMAIL.test(v), 'mail.user must look like an e-mail address'),
  folder: z.string().trim().min(1).max(120),
  senders: z.array(z.string().trim().toLowerCase().min(3).max(200)).min(1, 'At least one sender is needed').max(20),
  requireAuthPass: z.boolean()
}).strict()

const alerts = z.object({
  style: z.enum(['card', 'native', 'both']),
  credits: z.boolean(),
  debits: z.boolean(),
  minRupees: z.number().min(0).max(1e9),
  highlightRupees: z.number().min(0).max(1e9),
  durationSec: z.number().min(2).max(120),
  sound: z.boolean(),
  position: z.enum(['bottom-right', 'bottom-left', 'top-right', 'top-left']),
  maxStack: z.number().int().min(1).max(6),
  maxAgeHours: z.number().min(0).max(8760),
  digestAbove: z.number().int().min(1).max(50),
  dailySummary: z.object({ enabled: z.boolean(), time: z.string().regex(HHMM, 'Use HH:MM (24-hour)') }).strict(),
  away: z.object({ enabled: z.boolean(), minCount: z.number().int().min(1).max(1000) }).strict()
}).strict()

const app = z.object({ startWithQuot3: z.boolean() }).strict()
const account = z.object({ last4: z.string().regex(/^\d{4}$/, 'Use the last 4 digits'), nickname: z.string().trim().max(40), includeInTotals: z.boolean() }).strict()
const accounts = z.array(account).max(20).refine((a) => new Set(a.map((x) => x.last4)).size === a.length, 'Each account may be listed once')
const backup = z.object({ enabled: z.boolean(), keep: z.number().int().min(1).max(365), everyHours: z.number().min(1).max(720), dir: z.string().trim().max(300) }).strict()
const backfill = z.object({ sinceDate: z.string().regex(DAY, 'Use YYYY-MM-DD') }).strict()
const totals = z.object({ excludeReversals: z.boolean(), excludeDuplicates: z.boolean() }).strict()
const sync = z.object({ share: z.boolean() }).strict()
const push = z.object({ enabled: z.boolean(), includeAmount: z.boolean(), projectId: z.string().trim().max(80) }).strict()

export const SECTION_SCHEMAS = { mail, alerts, app, accounts, backup, backfill, totals, sync, push } as const
export type FintrayStr = z.infer<typeof mail>
export type FintrayAlertsSettings = z.infer<typeof alerts>

export interface FintraySettings {
  version: 1
  mail: z.infer<typeof mail>
  alerts: z.infer<typeof alerts>
  app: z.infer<typeof app>
  accounts: z.infer<typeof accounts>
  backup: z.infer<typeof backup>
  backfill: z.infer<typeof backfill>
  totals: z.infer<typeof totals>
  sync: z.infer<typeof sync>
  push: z.infer<typeof push>
}

export function fintrayDefaults(): FintraySettings {
  return {
    version: 1,
    mail: { host: 'imap.gmail.com', port: 993, secure: true, user: '', folder: 'INBOX', senders: ['bankalerts@kotak.bank.in'], requireAuthPass: true },
    alerts: { style: 'card', credits: true, debits: true, minRupees: 0, highlightRupees: 50000, durationSec: 6, sound: false, position: 'bottom-right',
      maxStack: 3, maxAgeHours: 6, digestAbove: 3, dailySummary: { enabled: false, time: '21:00' }, away: { enabled: true, minCount: 1 } },
    app: { startWithQuot3: true },
    accounts: [],
    backup: { enabled: true, keep: 14, everyHours: 24, dir: '' },
    backfill: { sinceDate: '2025-04-01' },
    totals: { excludeReversals: true, excludeDuplicates: false },
    sync: { share: false },
    push: { enabled: false, includeAmount: false, projectId: '' }
  }
}

/** Keys that look secret are dropped (FinTray rule), except the harmless `requireAuthPass`. Works on any JSON value. */
export const SECRET_KEY_RE = /pass|secret|token|key/i
export function dropSecretKeys(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(dropSecretKeys)
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      if (SECRET_KEY_RE.test(k) && k !== 'requireAuthPass') continue
      out[k] = dropSecretKeys(x)
    }
    return out
  }
  return v
}

type Obj = Record<string, unknown>
const isObj = (x: unknown): x is Obj => !!x && typeof x === 'object' && !Array.isArray(x)
const dedupe = (a: string[]): string[] => [...new Set(a)]

/**
 * The patch shape: only the section names are checked here (strict). VALUES are judged per section against the section schema, so one
 * bad value reports an error for its section and the other sections still apply. `accounts` and `mail.senders` are replaced as a whole.
 */
const rec = z.record(z.string(), z.unknown())
export const fintrayPatchSchema = z.object({
  mail: rec.optional(), alerts: rec.optional(), app: rec.optional(), accounts: z.array(z.unknown()).max(20).optional(),
  backup: rec.optional(), backfill: rec.optional(), totals: rec.optional(), sync: rec.optional(), push: rec.optional()
}).strict()
export type FintrayPatch = { [K in keyof z.infer<typeof fintrayPatchSchema>]?: unknown }

function issueText(path: string, e: z.ZodError): string[] {
  return e.issues.map((i) => `${[path, ...i.path].filter((p) => p !== '').join('.')}: ${i.message}`)
}

/**
 * Apply a patch section by section. A section with a bad value is reported and NOT saved (the old section stays); the other
 * sections still apply. Senders are lower-cased and de-duplicated. Never throws, never returns a secret-looking key.
 */
export function applyFintrayPatch(current: FintraySettings, patchIn: unknown): { settings: FintraySettings; errors: string[] } {
  const errors: string[] = []
  const parsed = fintrayPatchSchema.safeParse(dropSecretKeys(patchIn))
  if (!parsed.success) return { settings: current, errors: issueText('', parsed.error) }
  const patch = parsed.data
  const next: FintraySettings = structuredClone(current)
  const set = <K extends keyof typeof SECTION_SCHEMAS>(key: K, merged: unknown): void => {
    const r = (SECTION_SCHEMAS[key] as z.ZodType).safeParse(merged)
    if (r.success) (next as unknown as Obj)[key] = r.data
    else errors.push(...issueText(key, r.error))
  }
  if (patch.mail) {
    const m: Obj = { ...current.mail, ...patch.mail }
    if (Array.isArray(m.senders)) m.senders = dedupe((m.senders as unknown[]).map((s) => String(s).trim().toLowerCase()).filter(Boolean))
    set('mail', m)
  }
  if (patch.alerts) {
    const a = patch.alerts
    const sub = (k: 'dailySummary' | 'away'): Obj => ({ ...current.alerts[k], ...(isObj(a[k]) ? (a[k] as Obj) : {}) })
    set('alerts', { ...current.alerts, ...a, dailySummary: sub('dailySummary'), away: sub('away') })
  }
  if (patch.app) set('app', { ...current.app, ...patch.app })
  if (patch.accounts) {
    const list = patch.accounts.map((x) => (isObj(x) ? { last4: String(x.last4 ?? '').replace(/\D/g, '').slice(-4), nickname: String(x.nickname ?? '').trim(), includeInTotals: x.includeInTotals !== false } : x))
    set('accounts', list)
  }
  if (patch.backup) set('backup', { ...current.backup, ...patch.backup })
  if (patch.backfill) set('backfill', { ...current.backfill, ...patch.backfill })
  if (patch.totals) set('totals', { ...current.totals, ...patch.totals })
  if (patch.sync) set('sync', { ...current.sync, ...patch.sync })
  if (patch.push) set('push', { ...current.push, ...patch.push })
  return { settings: next, errors }
}

/**
 * Tolerant read of a stored `config.json` value: valid sections are kept, a bad section falls back to its default and is reported.
 * Unknown top-level keys are returned separately so the store can keep them on disk (FinTray's `merge`).
 */
export function readFintraySettings(raw: unknown): { settings: FintraySettings; errors: string[]; extra: Obj } {
  const d = fintrayDefaults()
  const o: Obj = isObj(raw) ? (dropSecretKeys(raw) as Obj) : {}
  const errors: string[] = []
  const extra: Obj = {}
  for (const [k, v] of Object.entries(o)) if (k !== 'version' && !(k in SECTION_SCHEMAS)) extra[k] = v
  const out: Obj = { ...d }
  for (const key of Object.keys(SECTION_SCHEMAS) as Array<keyof typeof SECTION_SCHEMAS>) {
    if (o[key] === undefined) continue
    const base = d[key]
    const merged = isObj(base) && isObj(o[key]) ? deepMerge(base as Obj, o[key] as Obj) : o[key]
    const r = (SECTION_SCHEMAS[key] as z.ZodType).safeParse(merged)
    if (r.success) out[key] = r.data
    else errors.push(...issueText(key, r.error))
  }
  return { settings: out as unknown as FintraySettings, errors, extra }
}

function deepMerge(a: Obj, b: Obj): Obj {
  const out: Obj = { ...a }
  for (const [k, v] of Object.entries(b)) out[k] = isObj(v) && isObj(a[k]) ? deepMerge(a[k] as Obj, v) : v
  return out
}

/** The slice the mail engine reads (`EngineConfig`). */
export function engineSlice(s: FintraySettings): { mail: FintraySettings['mail']; alerts: FintraySettings['alerts']; accounts: Array<{ last4: string; nickname: string }>; backfill: FintraySettings['backfill'] } {
  return { mail: s.mail, alerts: s.alerts, accounts: s.accounts.map((a) => ({ last4: a.last4, nickname: a.nickname })), backfill: s.backfill }
}

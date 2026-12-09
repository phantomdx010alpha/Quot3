// Phase 318: maps the OLD FinTray `config.json` onto the Quot3 FinTray settings shape (D20, M27-4b). DATA only:
// whitelisted sections, validated, secret-looking keys dropped. The App Password is never in config.json and never imported.
// `app` (autoStart, startHidden, dataDir) is NOT imported: Quot3 owns start-up (background mode) and the data folder (decision 9).

export interface FintrayImportedSettings {
  version: 1
  mail: { host: string; port: number; secure: boolean; user: string; folder: string; senders: string[]; requireAuthPass: boolean }
  alerts: {
    style: 'card' | 'native' | 'both'; credits: boolean; debits: boolean; minRupees: number; highlightRupees: number; durationSec: number
    sound: boolean; position: string; maxStack: number; maxAgeHours: number; digestAbove: number; dailySummary: { enabled: boolean; time: string }
  }
  accounts: Array<{ last4: string; nickname: string; includeInTotals: boolean }>
  backup: { enabled: boolean; keep: number; everyHours: number; dir: string }
  backfill: { sinceDate: string }
  totals: { excludeReversals: boolean; excludeDuplicates: boolean }
}

export function defaultImportedSettings(): FintrayImportedSettings {
  return {
    version: 1,
    mail: { host: 'imap.gmail.com', port: 993, secure: true, user: '', folder: 'INBOX', senders: ['bankalerts@kotak.bank.in'], requireAuthPass: true },
    alerts: { style: 'card', credits: true, debits: true, minRupees: 0, highlightRupees: 50000, durationSec: 6, sound: false, position: 'bottom-right',
      maxStack: 3, maxAgeHours: 6, digestAbove: 3, dailySummary: { enabled: false, time: '21:00' } },
    accounts: [],
    backup: { enabled: true, keep: 14, everyHours: 24, dir: '' },
    backfill: { sinceDate: '2025-04-01' },
    totals: { excludeReversals: true, excludeDuplicates: false }
  }
}

type Obj = Record<string, unknown>
const isObj = (x: unknown): x is Obj => !!x && typeof x === 'object' && !Array.isArray(x)
const bool = (v: unknown, d: boolean): boolean => (typeof v === 'boolean' ? v : d)
const str = (v: unknown, d: string): string => (typeof v === 'string' ? v.trim() : d)

function num(v: unknown, min: number, max: number, d: number, errs: string[], name: string): number {
  if (v === '' || v == null || typeof v === 'boolean') return d
  const n = Number(v)
  if (!Number.isFinite(n) || n < min || n > max) { errs.push(`${name} must be between ${min} and ${max}`); return d }
  return n
}

/** Never throws. Bad values fall back to the defaults and are listed in `errors` (plain words, no data). */
export function mapOldConfig(raw: unknown): { settings: FintrayImportedSettings; errors: string[] } {
  const d = defaultImportedSettings()
  const errors: string[] = []
  const o: Obj = isObj(raw) ? raw : {}
  const m: Obj = isObj(o.mail) ? o.mail : {}
  const a: Obj = isObj(o.alerts) ? o.alerts : {}
  const b: Obj = isObj(o.backup) ? o.backup : {}
  const t: Obj = isObj(o.totals) ? o.totals : {}
  const bf: Obj = isObj(o.backfill) ? o.backfill : {}

  let user = str(m.user, '')
  if (user && !/^[^\s@]+@[^\s@]+$/.test(user)) { errors.push('mail.user is not an email address'); user = '' }
  const sendersIn = Array.isArray(m.senders) ? m.senders : typeof m.senders === 'string' ? m.senders.split(/[\s,;]+/) : []
  let senders = [...new Set(sendersIn.map((s) => String(s).trim().toLowerCase()).filter(Boolean))]
  if (!senders.length) { if (m.senders !== undefined) errors.push('at least one sender is required'); senders = d.mail.senders.slice() }

  const style = a.style === 'card' || a.style === 'native' || a.style === 'both' ? a.style : d.alerts.style
  if (a.style !== undefined && style !== a.style) errors.push('alerts.style must be card, native or both')
  const pos = ['bottom-right', 'bottom-left', 'top-right', 'top-left'].includes(String(a.position)) ? String(a.position) : d.alerts.position
  const ds: Obj = isObj(a.dailySummary) ? a.dailySummary : {}
  let dsTime = String(ds.time ?? d.alerts.dailySummary.time)
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(dsTime)) { errors.push('alerts.dailySummary.time must be HH:MM (24-hour)'); dsTime = d.alerts.dailySummary.time }

  let since = String(bf.sinceDate ?? d.backfill.sinceDate)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(since)) { errors.push('backfill.sinceDate must be YYYY-MM-DD'); since = d.backfill.sinceDate }

  const seen = new Set<string>()
  const accounts = (Array.isArray(o.accounts) ? o.accounts : [])
    .map((x) => {
      const r: Obj = isObj(x) ? x : {}
      return { last4: String(r.last4 ?? '').replace(/\D/g, '').slice(-4), nickname: str(r.nickname, ''), includeInTotals: r.includeInTotals !== false }
    })
    .filter((x) => { if (x.last4.length !== 4 || seen.has(x.last4)) return false; seen.add(x.last4); return true })

  const settings: FintrayImportedSettings = {
    version: 1,
    mail: {
      host: str(m.host, d.mail.host) || d.mail.host,
      port: Math.round(num(m.port, 1, 65535, d.mail.port, errors, 'mail.port')),
      secure: bool(m.secure, true), user, folder: str(m.folder, 'INBOX') || 'INBOX', senders, requireAuthPass: bool(m.requireAuthPass, true)
    },
    alerts: {
      style, credits: bool(a.credits, true), debits: bool(a.debits, true), sound: bool(a.sound, false), position: pos,
      minRupees: num(a.minRupees, 0, 1e9, d.alerts.minRupees, errors, 'alerts.minRupees'),
      highlightRupees: num(a.highlightRupees, 0, 1e9, d.alerts.highlightRupees, errors, 'alerts.highlightRupees'),
      durationSec: num(a.durationSec, 2, 120, d.alerts.durationSec, errors, 'alerts.durationSec'),
      maxStack: Math.round(num(a.maxStack, 1, 6, d.alerts.maxStack, errors, 'alerts.maxStack')),
      maxAgeHours: num(a.maxAgeHours, 0, 24 * 365, d.alerts.maxAgeHours, errors, 'alerts.maxAgeHours'),
      digestAbove: Math.round(num(a.digestAbove, 1, 50, d.alerts.digestAbove, errors, 'alerts.digestAbove')),
      dailySummary: { enabled: bool(ds.enabled, false), time: dsTime }
    },
    accounts,
    backup: {
      enabled: bool(b.enabled, true), keep: Math.round(num(b.keep, 1, 365, d.backup.keep, errors, 'backup.keep')),
      everyHours: num(b.everyHours, 1, 24 * 30, d.backup.everyHours, errors, 'backup.everyHours'), dir: str(b.dir, '')
    },
    backfill: { sinceDate: since },
    totals: { excludeReversals: bool(t.excludeReversals, true), excludeDuplicates: bool(t.excludeDuplicates, false) }
  }
  return { settings, errors }
}

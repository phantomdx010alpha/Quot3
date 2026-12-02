import type { PhoneDb } from './db'
import { assertJsonSafe } from './idbStore'

/** Phone `settings` store: `{ key, value }`, value is any structured-cloneable JSON-like data.
 *  Keys starting with `secret.` hold session material (Phase 178) and are NEVER written into a backup file. */
export interface SettingDefaults {
  /** The phone's own company block for professional output (company settings do NOT sync, Phase 173 Q10). Phase 185 builds the entry. */
  'company.profile': { name: string; phone: string; address: string; logoDataUrl: string | null }
  /** Phase 272 (M24): the company default downloaded from the master (null = none). The phone only displays it [A]; `effectiveCompany` (sync/companyProfile.ts) is the one reader. Not secret, kept in the backup file. */
  'company.master': { version: number; name: string; phone: string; address: string; logoDataUrl: string | null } | null
  /** Remembered share choice [A]. */
  'share.defaults': { style: 'rough' | 'professional'; kind: 'image' | 'pdf' }
  /** Show the "last export is old" note after this many days. */
  'backup.reminderDays': number
  /** App lock (Phase 187) [A]: off by default. */
  'appLock.enabled': boolean
  /** A theme id (see ui/themes.ts); an unknown id is treated as the default at start. */
  'theme.name': string
  /** Phone layout (Phase 189): 'classic' | 'tidy' | 'guided' | 'inbox'. A plain string like `theme.name` (the data layer does not import the UI);
   *  `resolveLayout` (ui/layouts/layoutRegistry.ts) checks it at start, an unknown or unbuilt value is classic. Per phone, NOT synced, kept in the backup file. */
  'ui.layout': string
  /** Phase 245 (M23): the Price List settings the phone READS (mirrors of `PRICELIST_DEFAULTS`, checked by a test). The phone writes none of them yet; a value
   *  that fails its schema is read as the default (`readPriceListSettings`). Per phone, NOT synced, kept in the backup file. */
  'pricelist.enabled': boolean
  'pricelist.billing.mode': 'off' | 'suggest' | 'auto'
  'pricelist.billing.formatTier': Record<string, string | null>
  'pricelist.billing.strictness': 'strict' | 'normal' | 'loose'
  'pricelist.billing.maxSuggestions': number
  'pricelist.billing.markAutoFilled': boolean
  'pricelist.billing.fillName': boolean
  'pricelist.billing.excludedTabs': string[]
  /** This seat's Price List rights as last stored on the phone [A] (null = unknown). Phase 246 fills it from the server; Phase 245 only reads it. */
  'pricelist.seatFlags': { add: boolean; edit: boolean; overwrite: boolean; delete: boolean; structure: boolean } | null
}

export const SETTING_DEFAULTS: SettingDefaults = {
  'company.profile': { name: '', phone: '', address: '', logoDataUrl: null },
  'company.master': null,
  'share.defaults': { style: 'professional', kind: 'image' },
  'backup.reminderDays': 14,
  'appLock.enabled': false,
  'theme.name': 'navy-ember',
  'ui.layout': 'classic',
  'pricelist.enabled': true,
  'pricelist.billing.mode': 'auto',
  'pricelist.billing.formatTier': { non_gst: 'cash_wo', gst: 'cash_gst' },
  'pricelist.billing.strictness': 'normal',
  'pricelist.billing.maxSuggestions': 5,
  'pricelist.billing.markAutoFilled': true,
  'pricelist.billing.fillName': false,
  'pricelist.billing.excludedTabs': [],
  'pricelist.seatFlags': null
}

export type SettingKey = keyof SettingDefaults

export const SECRET_SETTING_PREFIX = 'secret.'

interface SettingRow {
  key: string
  value: unknown
}

export async function getSetting<K extends SettingKey>(db: PhoneDb, key: K): Promise<SettingDefaults[K]>
export async function getSetting<T>(db: PhoneDb, key: string, fallback: T): Promise<T>
export async function getSetting(db: PhoneDb, key: string, fallback?: unknown): Promise<unknown> {
  const row = await db.store.get<SettingRow>('settings', key)
  if (row) return row.value
  if (fallback !== undefined) return fallback
  return (SETTING_DEFAULTS as unknown as Record<string, unknown>)[key]
}

export async function setSetting<K extends SettingKey>(db: PhoneDb, key: K, value: SettingDefaults[K]): Promise<void>
export async function setSetting(db: PhoneDb, key: string, value: unknown): Promise<void>
export async function setSetting(db: PhoneDb, key: string, value: unknown): Promise<void> {
  // Phase 301 (M26-2): a value that JSON cannot hold losslessly (CryptoKey, Date, Map, typed array, undefined field) never reaches the store, so it can never reach SQLite silently.
  assertJsonSafe(value, `setting ${key}`)
  await db.store.put('settings', { key, value } satisfies SettingRow)
}

/** The ONE write path for session material that is not JSON (today: the PWA vault's non-extractable `CryptoKey`, key `secret.syncVaultKey`).
 *  Only `secret.*` keys are accepted. STUB for Phase 307, which replaces the app-side behaviour (Android Keystore) behind this name; the browser behaviour is today's. */
export async function setSecretRaw(db: PhoneDb, key: string, value: unknown): Promise<void> {
  if (!key.startsWith(SECRET_SETTING_PREFIX)) throw new Error(`setSecretRaw: only "${SECRET_SETTING_PREFIX}*" keys are allowed`)
  await db.store.put('settings', { key, value } satisfies SettingRow)
}

/** Removes the stored value so the default applies again. */
export async function resetSetting(db: PhoneDb, key: string): Promise<void> {
  await db.store.delete('settings', key)
}

export async function getAllSettings(db: PhoneDb): Promise<Record<string, unknown>> {
  const rows = await db.store.getAll<SettingRow>('settings')
  return Object.fromEntries(rows.map((r) => [r.key, r.value]))
}

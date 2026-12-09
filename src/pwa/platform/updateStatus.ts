/** The update STATUS LINE (Phase 311, Milestone 26; contract `API_CONTRACTS.md` M26-7).
 *  Pure words + a tiny store. It imports NOTHING native: the screens read it in every build, and the Android app's updater (`native/webUpdate.ts`,
 *  loaded lazily) writes into it. In a browser (PWA) nothing ever writes, so `showsUpdateStatus` stays false and no screen shows anything new.
 *  `nativeLevel = versionCode` (the app's build number); the bundle's `minNative` is compared against it in `decideWebUpdate`. */

export type UpdateState = 'idle' | 'checking' | 'up-to-date' | 'downloaded' | 'need-native' | 'offline' | 'refused' | 'failed'

export interface UpdateStatus {
  state: UpdateState
  /** ISO time of the last finished check; null = none yet. */
  checkedAt: string | null
  /** The web bundle that is running now (null = not read yet). */
  webVersion: string | null
  /** The version the installed APK file was built with (its `versionName`). */
  appFileVersion: string | null
  /** The APK's `versionCode` (= the native level). */
  nativeLevel: number | null
  /** The newer version found (downloaded, or needing a new app file). */
  newVersion: string | null
  /** Only set when `state` is `need-native`; always https (the manifest parser refuses anything else). */
  apkUrl: string | null
  /** Phase 316: the automatic APK download's words ("Quot3 0.1.70 is ready - tap to install"); null = nothing to say. */
  apkLine: string | null
  /** Phase 316: a checked app file is ready, so the Install button shows. */
  apkReady: boolean
}

export const EMPTY_UPDATE_STATUS: UpdateStatus = { state: 'idle', checkedAt: null, webVersion: null, appFileVersion: null, nativeLevel: null, newVersion: null, apkUrl: null, apkLine: null, apkReady: false }

/** The exact words (kept in one place so the tests pin them). */
export const UPDATE_WORDS = {
  upToDate: 'up to date',
  offline: 'Could not check: offline',
  downloaded: 'New version downloaded, reload when ready',
  needNative: 'A new app file is needed',
  notChecked: 'not checked yet',
  checking: 'checking now',
  schema: 'Not updated: this phone holds newer data than that version can read',
  failed: 'Could not update: the download did not pass its check',
  openApk: 'Download the new app file',
  checkButton: 'Check for updates',
  installButton: 'Install the update',
  autoSwitch: 'Download updates automatically',
  mobileDataSwitch: 'Also use mobile data'
} as const

const pad = (n: number): string => String(n).padStart(2, '0')

/** "14:05" in the phone's local time; anything unreadable is "". */
export function clockWords(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(iso)
  return Number.isFinite(d.getTime()) ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : ''
}

/** Has the app's updater written anything? False in every browser, so the PWA shows nothing new. */
export function showsUpdateStatus(s: UpdateStatus): boolean {
  return s.webVersion !== null || s.appFileVersion !== null || s.state !== 'idle'
}

/** "App 0.1.67 (web bundle 0.1.67, app file 0.1.66) - last checked 14:05, up to date". Pure. */
export function updateStatusLine(s: UpdateStatus): string {
  const web = s.webVersion ?? s.appFileVersion
  const head = web === null ? 'App' : `App ${web}`
  const parts = [s.webVersion !== null ? `web bundle ${s.webVersion}` : null, s.appFileVersion !== null ? `app file ${s.appFileVersion}` : null].filter((p): p is string => p !== null)
  const base = parts.length > 0 ? `${head} (${parts.join(', ')})` : head
  const at = clockWords(s.checkedAt)
  // Phase 316: while the app file is downloading, ready, or needs a word from the person, those words replace the tail (never "installed automatically": the person always taps Install).
  if (s.apkLine && s.state !== 'checking') return `${base} - ${s.apkLine}`
  switch (s.state) {
    case 'idle': return `${base} - ${UPDATE_WORDS.notChecked}`
    case 'checking': return `${base} - ${UPDATE_WORDS.checking}`
    case 'up-to-date': return `${base} - ${at !== '' ? `last checked ${at}, ` : ''}${UPDATE_WORDS.upToDate}`
    case 'downloaded': return `${base} - ${UPDATE_WORDS.downloaded}`
    case 'need-native': return `${base} - ${UPDATE_WORDS.needNative}${s.newVersion ? ` (${s.newVersion})` : ''}`
    case 'offline': return `${base} - ${UPDATE_WORDS.offline}`
    case 'refused': return `${base} - ${UPDATE_WORDS.schema}`
    case 'failed': return `${base} - ${UPDATE_WORDS.failed}`
  }
}

/** The kind word for diagnostics and the profile: the Android app or the browser app. */
export const updateKind = (native: boolean): 'App' | 'PWA' => (native ? 'App' : 'PWA')

/** Rows for the profile and the diagnostics text. The PWA gets none (nothing new). */
export function updateRows(s: UpdateStatus, native: boolean): { label: string; value: string }[] {
  if (!native) return []
  const rows = [
    { label: 'Update status', value: updateStatusLine(s) },
    { label: 'Native level', value: s.nativeLevel === null ? 'Unknown' : String(s.nativeLevel) },
    { label: 'Last update check', value: clockWords(s.checkedAt) || 'Never' }
  ]
  return rows
}

// ---- the tiny store (module level; written by the app's updater only) ----

export interface UpdateActions {
  /** Starts one check (never overlaps: the updater answers `busy`). */
  check: () => void
  /** Opens the manifest's `apkUrl` in the system browser. */
  openApk: (url: string) => void
  /** Phase 316: the Install button (Android's own installer opens; the person taps Install there). Absent when the downloader is not running. */
  installApk?: () => void
  getApkPrefs?: () => { autoDownload: boolean; useMobileData: boolean }
  setApkPrefs?: (p: Partial<{ autoDownload: boolean; useMobileData: boolean }>) => void
}

let current: UpdateStatus = EMPTY_UPDATE_STATUS
let actions: UpdateActions | null = null
const listeners = new Set<() => void>()

export const getUpdateStatus = (): UpdateStatus => current
export const getUpdateActions = (): UpdateActions | null => actions

export function setUpdateStatus(patch: Partial<UpdateStatus>): void {
  current = { ...current, ...patch }
  for (const l of [...listeners]) l()
}

export function setUpdateActions(a: UpdateActions | null): void {
  actions = a
  for (const l of [...listeners]) l()
}

/** For `useSyncExternalStore`: returns the unsubscribe function. */
export function subscribeUpdateStatus(l: () => void): () => void {
  listeners.add(l)
  return () => { listeners.delete(l) }
}

/** Tests only. */
export function resetUpdateStatusForTests(): void {
  current = EMPTY_UPDATE_STATUS
  actions = null
  listeners.clear()
}

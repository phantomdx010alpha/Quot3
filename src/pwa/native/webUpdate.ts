/** Web-layer updater for the Android app (Phase 310, Milestone 26; contract `API_CONTRACTS.md` M26-7 / M26-8).
 *  Finds `quot3-web.json` on the GitHub Release, downloads the zip through the live-update plugin (manual mode), checks the SHA-256, and hands the SAME
 *  banner handle (`UpdateHandle`) to the app. A bundle is applied only when the caller says no bill is unsaved. The plugin rolls back by itself when the new
 *  bundle never calls `notifyAppReady`. Everything is quiet: offline, 404, bad JSON, bad hash never throw to the screen.
 *  This file imports NO Capacitor package; the plugin is reached through `UpdaterPort` (real one: `updaterPlugin.ts`, loaded lazily). */
import type { UpdateHandle } from '../platform/swUpdate'
import { setUpdateActions, setUpdateStatus, type UpdateStatus } from '../platform/updateStatus'

/** [A] The repo is the owner's; if it is renamed change this constant and ship a new APK. */
export const DEFAULT_APP_FEED = 'https://github.com/phantomdx010alpha/Quot3/releases/latest/download/quot3-web.json'
export const FIRST_CHECK_MS = 45 * 1000
export const REPEAT_CHECK_MS = 6 * 60 * 60 * 1000
export const FETCH_TIMEOUT_MS = 15 * 1000
export const ROLLBACK_NOTE = 'The update did not start; the previous version was restored.'

/** `apkSha256` / `apkSize` / `apkVersionCode` are OPTIONAL (Phase 316, M27-10): a manifest from before 316 has none and simply never auto-downloads. */
export interface WebManifest { format: 1; version: string; webUrl: string; sha256: string; minNative: number; apkUrl: string; schemaMax: number; notes: string; apkSha256?: string; apkSize?: number; apkVersionCode?: number }
export interface Installed { version: string; versionCode: number; schemaVersion: number | null }

const VERSION = /^(\d+)\.(\d+)\.(\d+)$/
const HEX64 = /^[0-9a-f]{64}$/i

/** -1 / 0 / 1; null when either side is not X.Y.Z (a plugin's "builtin" is not a version). */
export function compareVersions(a: string, b: string): -1 | 0 | 1 | null {
  const x = VERSION.exec(a), y = VERSION.exec(b)
  if (!x || !y) return null
  for (let i = 1; i <= 3; i++) { const d = Number(x[i]) - Number(y[i]); if (d !== 0) return d < 0 ? -1 : 1 }
  return 0
}

/** A manifest that is not exactly the frozen shape (format 1) is ignored: null. Only https addresses are accepted. */
export function parseManifest(raw: unknown): WebManifest | null {
  if (typeof raw !== 'object' || raw === null) return null
  const m = raw as Record<string, unknown>
  if (m.format !== 1) return null
  const { version, webUrl, sha256, apkUrl, notes } = m
  if (typeof version !== 'string' || !VERSION.test(version)) return null
  if (typeof webUrl !== 'string' || !webUrl.startsWith('https://')) return null
  if (typeof apkUrl !== 'string' || !apkUrl.startsWith('https://')) return null
  if (typeof sha256 !== 'string' || !HEX64.test(sha256)) return null
  if (!Number.isInteger(m.minNative) || (m.minNative as number) < 1) return null
  if (!Number.isInteger(m.schemaMax) || (m.schemaMax as number) < 1) return null
  const out: WebManifest = { format: 1, version, webUrl, sha256: sha256.toLowerCase(), minNative: m.minNative as number, apkUrl, schemaMax: m.schemaMax as number, notes: typeof notes === 'string' ? notes.slice(0, 500) : '' }
  // Phase 316: the three APK fields count only as a complete, valid set; anything else leaves them out and the manifest stays valid.
  const { apkSha256, apkSize, apkVersionCode } = m
  if (typeof apkSha256 === 'string' && HEX64.test(apkSha256) && Number.isInteger(apkSize) && (apkSize as number) >= 1 && (apkSize as number) <= 400 * 1024 * 1024 && Number.isInteger(apkVersionCode) && (apkVersionCode as number) >= 1) {
    out.apkSha256 = apkSha256.toLowerCase(); out.apkSize = apkSize as number; out.apkVersionCode = apkVersionCode as number
  }
  return out
}

export type WebDecision =
  | { kind: 'download' }
  | { kind: 'up-to-date' }
  /** The bundle needs a newer APK: Phase 311 shows the "new app file" prompt with `apkUrl`. */
  | { kind: 'need-native'; apkUrl: string; version: string }
  /** The database is newer than this bundle can read: never downgrade a database. */
  | { kind: 'schema-refused' }
  | { kind: 'invalid' }

export function decideWebUpdate(manifest: WebManifest | null, installed: Installed, skipVersion: string | null = null): WebDecision {
  if (!manifest || !HEX64.test(manifest.sha256)) return { kind: 'invalid' }
  const cmp = compareVersions(manifest.version, installed.version)
  if (cmp === null) return { kind: 'invalid' }
  if (cmp <= 0) return { kind: 'up-to-date' }
  if (skipVersion === manifest.version) return { kind: 'up-to-date' } // this version failed to start here before; wait for a higher one
  if (manifest.minNative > installed.versionCode) return { kind: 'need-native', apkUrl: manifest.apkUrl, version: manifest.version }
  if (installed.schemaVersion !== null && installed.schemaVersion > manifest.schemaMax) return { kind: 'schema-refused' }
  return { kind: 'download' }
}

/** Fetches the manifest. Every failure (offline, timeout, 404, not JSON, wrong shape) is `null`. */
export async function fetchManifest(url: string, fetchFn: typeof fetch = fetch, timeoutMs: number = FETCH_TIMEOUT_MS): Promise<WebManifest | null> {
  const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null
  const timer = ctl ? setTimeout(() => ctl.abort(), timeoutMs) : null
  try {
    const res = await fetchFn(url, { cache: 'no-store', signal: ctl?.signal })
    if (!res.ok) return null
    return parseManifest(JSON.parse(await res.text()))
  } catch {
    return null
  } finally {
    if (timer) clearTimeout(timer)
  }
}

export interface UpdaterPort {
  current(): Promise<{ version: string; native: string }>
  download(o: { url: string; version: string; checksum: string }): Promise<{ id: string; version: string; checksum: string }>
  /** Applies the bundle: the page reloads from the new files (the real plugin never returns). */
  set(id: string): Promise<void>
  remove(id: string): Promise<void>
  notifyAppReady(): Promise<void>
  onFailed(handler: (b: { version: string }) => void): () => void
}

export type CheckResult =
  | { kind: 'staged'; version: string }
  | { kind: 'up-to-date' }
  | { kind: 'need-native'; apkUrl: string; version: string }
  | { kind: 'refused'; why: 'schema' | 'bad-hash' | 'invalid' | 'download-failed' | 'no-manifest' }
  | { kind: 'busy' }

export interface WebUpdaterDeps {
  readonly port: UpdaterPort
  readonly feedUrl?: string
  readonly fetchFn?: typeof fetch
  /** The native app's `versionCode` (from `NativePorts.appInfo`) and `versionName` (used when the plugin still runs the built-in files). */
  readonly appInfo: () => Promise<{ version: string; versionCode: number }>
  readonly schemaVersion: () => Promise<number | null>
  /** A downloaded, verified bundle is ready: give the same banner handle as the service worker's. */
  readonly onReady: (h: UpdateHandle, info: { version: string; notes: string }) => void
  readonly onNeedNative?: (apkUrl: string, version: string, manifest: WebManifest) => void
  readonly onRollback?: (note: string) => void
  /** Phase 311: the status line. Called when a check starts and when it ends (and once with the versions read). */
  readonly onStatus?: (patch: Partial<UpdateStatus>) => void
  readonly now?: () => Date
  readonly store?: { get(k: string): string | null; set(k: string, v: string): void }
  readonly setTimer?: (fn: () => void, ms: number) => unknown
  readonly clearTimer?: (t: unknown) => void
  readonly setRepeat?: (fn: () => void, ms: number) => unknown
}

const FAILED_KEY = 'quot3.webUpdate.failedVersion'
function safeStore(): NonNullable<WebUpdaterDeps['store']> {
  return {
    get: (k) => { try { return localStorage.getItem(k) } catch { return null } },
    set: (k, v) => { try { localStorage.setItem(k, v) } catch { /* private mode: the rollback guard is best effort */ } }
  }
}

/** What a finished check means for the status line (Phase 311). Pure. */
export function statusPatch(r: CheckResult): Partial<UpdateStatus> {
  switch (r.kind) {
    case 'staged': return { state: 'downloaded', newVersion: r.version, apkUrl: null }
    case 'up-to-date': return { state: 'up-to-date', newVersion: null, apkUrl: null }
    case 'need-native': return { state: 'need-native', newVersion: r.version, apkUrl: r.apkUrl }
    case 'busy': return {}
    case 'refused':
      if (r.why === 'no-manifest') return { state: 'offline' }
      if (r.why === 'schema') return { state: 'refused' }
      return { state: 'failed' }
  }
}

export interface WebUpdater {
  /** One check now (start-up timer, 6-hour timer, or a button). Never overlaps: a second call while one runs returns `busy`. */
  check(): Promise<CheckResult>
  start(): void
  stop(): void
}

export function createWebUpdater(d: WebUpdaterDeps): WebUpdater {
  const store = d.store ?? safeStore()
  const url = d.feedUrl ?? DEFAULT_APP_FEED
  let running = false
  let staged: string | null = null
  let timers: unknown[] = []
  let offFailed: (() => void) | null = null

  async function run(): Promise<CheckResult> {
    const manifest = await fetchManifest(url, d.fetchFn)
    if (!manifest) return { kind: 'refused', why: 'no-manifest' }
    let info: { version: string; versionCode: number }
    let cur: { version: string; native: string }
    try { info = await d.appInfo(); cur = await d.port.current() } catch { return { kind: 'refused', why: 'invalid' } }
    // The running web version: the plugin's bundle version once a bundle was applied, else the version the APK was built with.
    const runningVersion = compareVersions(cur.version, '0.0.0') !== null ? cur.version : info.version
    d.onStatus?.({ webVersion: runningVersion, appFileVersion: info.version, nativeLevel: info.versionCode })
    const schemaVersion = await d.schemaVersion().catch(() => null)
    const decision = decideWebUpdate(manifest, { version: runningVersion, versionCode: info.versionCode, schemaVersion }, store.get(FAILED_KEY))
    if (decision.kind === 'up-to-date') return { kind: 'up-to-date' }
    if (decision.kind === 'need-native') { d.onNeedNative?.(decision.apkUrl, decision.version, manifest); return decision }
    if (decision.kind === 'schema-refused') return { kind: 'refused', why: 'schema' }
    if (decision.kind === 'invalid') return { kind: 'refused', why: 'invalid' }
    if (staged === manifest.version) return { kind: 'staged', version: manifest.version } // already downloaded and shown
    let bundle: { id: string; version: string; checksum: string }
    try { bundle = await d.port.download({ url: manifest.webUrl, version: manifest.version, checksum: manifest.sha256 }) } catch { return { kind: 'refused', why: 'download-failed' } }
    if (!bundle.checksum || bundle.checksum.toLowerCase() !== manifest.sha256) {
      try { await d.port.remove(bundle.id) } catch { /* nothing more to do */ }
      return { kind: 'refused', why: 'bad-hash' }
    }
    staged = manifest.version
    const id = bundle.id
    d.onReady({
      apply: (canApply) => {
        if (canApply && !canApply()) return false // an unsaved bill is never lost to a reload
        void d.port.set(id).catch(() => { /* the page stays as it is */ })
        return true
      }
    }, { version: manifest.version, notes: manifest.notes })
    return { kind: 'staged', version: manifest.version }
  }

  return {
    async check() {
      if (running) return { kind: 'busy' }
      running = true
      d.onStatus?.({ state: 'checking' })
      let result: CheckResult
      try { result = await run() } catch { result = { kind: 'refused', why: 'invalid' } } finally { running = false }
      d.onStatus?.({ ...statusPatch(result), checkedAt: (d.now ? d.now() : new Date()).toISOString() })
      return result
    },
    start() {
      if (timers.length > 0) return
      const after = d.setTimer ?? ((fn, ms) => setTimeout(fn, ms))
      const every = d.setRepeat ?? ((fn, ms) => setInterval(fn, ms))
      offFailed = d.port.onFailed((b) => { store.set(FAILED_KEY, b.version); d.onRollback?.(ROLLBACK_NOTE) })
      timers = [after(() => { void this.check() }, FIRST_CHECK_MS), every(() => { void this.check() }, REPEAT_CHECK_MS)]
    },
    stop() {
      const clear = d.clearTimer ?? ((t) => { clearTimeout(t as number); clearInterval(t as number) })
      for (const t of timers) clear(t)
      timers = []
      offFailed?.(); offFailed = null
    }
  }
}

/** Tells the plugin the new bundle started. Called ONLY after the database opened and the first screen rendered; if it never runs the plugin rolls back. Never throws. */
export async function markAppReady(port: Pick<UpdaterPort, 'notifyAppReady'>): Promise<boolean> {
  try { await port.notifyAppReady(); return true } catch { return false }
}

/** The real wiring for the app (App.tsx). Loads the plugin and the native ports lazily. */
export async function startAppUpdater(o: { onReady: WebUpdaterDeps['onReady']; onNeedNative?: WebUpdaterDeps['onNeedNative']; onRollback?: WebUpdaterDeps['onRollback']; schemaVersion: () => Promise<number | null> }): Promise<WebUpdater> {
  const [{ createCapgoUpdater }, { loadNativePorts }] = await Promise.all([import('./updaterPlugin'), import('./ports')])
  const ports = await loadNativePorts()
  const port = createCapgoUpdater()
  // Phase 316 (M27-11): when the manifest says a newer APK is needed, hand it to the automatic download (it downloads and checks the file; the person taps Install).
  let apk: import('./apkUpdate').ApkUpdater | null = null
  let why: 'start' | 'timer' | 'resume' | 'button' = 'start'
  const { onNeedNative, ...rest } = o
  const u = createWebUpdater({
    port, appInfo: () => ports.appInfo(), onStatus: setUpdateStatus, ...rest,
    onNeedNative: (url, version, manifest) => { onNeedNative?.(url, version, manifest); const w = why; why = 'timer'; void apk?.check(w, manifest) }
  })
  // Phase 311: the status line starts with the versions (before the first check, 45 s after start). A failure here only leaves them unknown.
  try {
    const [info, cur] = await Promise.all([ports.appInfo(), port.current()])
    setUpdateStatus({ webVersion: compareVersions(cur.version, '0.0.0') !== null ? cur.version : info.version, appFileVersion: info.version, nativeLevel: info.versionCode })
  } catch { setUpdateStatus({}) }
  try { apk = await (await import('./apkUpdateStart')).startApkUpdates({ installedVersionCode: async () => (await ports.appInfo()).versionCode }) } catch { apk = null }
  setUpdateActions({
    check: () => { why = 'button'; void u.check() },
    openApk: (url) => { void openApkFile(url) },
    ...(apk ? { installApk: () => { void apk!.tapInstall() }, getApkPrefs: () => apk!.prefs(), setApkPrefs: (p) => { void apk!.setPrefs(p) } } : {})
  })
  u.start()
  // Resume and network change: re-check (at most once per 30 s), re-verify a kept file, continue after the "Install unknown apps" screen.
  let lastResume = 0
  const onVisible = (): void => {
    if (typeof document === 'undefined' || document.visibilityState !== 'visible') return
    void apk?.onResume()
    const t = Date.now()
    if (t - lastResume >= 30 * 1000) { lastResume = t; why = 'resume'; void u.check() }
  }
  const onOnline = (): void => { void apk?.onNetwork() }
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisible)
  if (typeof window !== 'undefined') window.addEventListener('online', onOnline)
  const stopBase = u.stop.bind(u)
  u.stop = (): void => {
    stopBase(); apk?.stop()
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisible)
    if (typeof window !== 'undefined') window.removeEventListener('online', onOnline)
  }
  currentUpdater = u
  return u
}

let currentUpdater: WebUpdater | null = null
/** The "Check for updates" button calls this. Null when the app updater is not running (browser). */
export function requestUpdateCheck(): Promise<CheckResult> | null { return currentUpdater ? currentUpdater.check() : null }

export async function markAppReadyReal(): Promise<boolean> {
  const { createCapgoUpdater } = await import('./updaterPlugin')
  return markAppReady(createCapgoUpdater())
}

/** "A new app file is needed": opens the manifest's APK address in the system browser (no in-app installer, no extra permission [A]). Never throws; https only. */
export async function openApkFile(url: string, loadPorts: () => Promise<Pick<import('./ports').NativePorts, 'openUrl'>> = async () => (await import('./ports')).loadNativePorts()): Promise<boolean> {
  if (!url.startsWith('https://')) return false
  try { await (await loadPorts()).openUrl(url); return true } catch { return false }
}

/** Automatic APK download: the EXECUTOR (Phase 316, Milestone 27; contract `API_CONTRACTS.md` M27-11 / M27-12).
 *  Runs the pure machine in `shared/appUpdate` and carries out its effects through the injected ports (`ApkInstallerPort`, `NotificationsPort`).
 *  Imports NO Capacitor package: the real ports come from `loadApkInstaller()` / `loadNotifications()` (dynamic, native only). Never a silent install:
 *  the file is downloaded and checked here, then the person taps a notification or the Install button and Android's own installer screen opens.
 *  NOT verified on a real phone: download, resume, SHA check, the install screen, the notification. */
import { APK_WORDS, readyWords, reduce, restoreState, type ApkManifest, type DlContext, type DlEffect, type DlEvent, type DlState } from '../../shared/appUpdate'
import type { ApkInstallerPort } from './apkInstaller'
import { CHANNEL_UPDATE, notificationIdOf, type NotificationsPort } from './notifications'

export const STATE_KEY = 'quot3.apkdl.v1'
export const PREFS_KEY = 'quot3.apkdl.prefs.v1'
export const EXPLAINED_KEY = 'quot3.apkdl.explained.v1'
export const NOTIFY_KIND = 'apk-ready'

export interface ApkPrefs { autoDownload: boolean; useMobileData: boolean }
export const DEFAULT_PREFS: ApkPrefs = { autoDownload: true, useMobileData: false }

export interface KeyStore { get(k: string): string | null; set(k: string, v: string): void }

export function localKeyStore(): KeyStore {
  return {
    get: (k) => { try { return localStorage.getItem(k) } catch { return null } },
    set: (k, v) => { try { localStorage.setItem(k, v) } catch { /* private mode: the state is best effort */ } }
  }
}

/** [A] The two switches live in `localStorage` (not in `settingsRepo`: that would need a typed key and a migration). Anything unreadable = the defaults. */
export function readPrefs(store: KeyStore): ApkPrefs {
  try {
    const o = JSON.parse(store.get(PREFS_KEY) ?? 'null') as Partial<ApkPrefs> | null
    return { autoDownload: typeof o?.autoDownload === 'boolean' ? o.autoDownload : DEFAULT_PREFS.autoDownload, useMobileData: typeof o?.useMobileData === 'boolean' ? o.useMobileData : DEFAULT_PREFS.useMobileData }
  } catch { return DEFAULT_PREFS }
}

export interface ApkUpdateDeps {
  readonly installer: ApkInstallerPort
  /** Optional: no notification port (or a refusing one) just means no notification; the status line and the button still show. */
  readonly notifications?: () => Promise<NotificationsPort>
  /** Fetches the manifest again (timed retry, network change). `null` = nothing usable. */
  readonly fetchManifest: () => Promise<ApkManifest | null>
  readonly installedVersionCode: () => Promise<number>
  /** The status words (`''` clears). */
  readonly setStatusLine: (words: string) => void
  /** Called with the words the first time Install needs the "Install unknown apps" permission. */
  readonly explain?: (words: string) => void
  readonly store?: KeyStore
  readonly now?: () => number
  readonly setTimer?: (fn: () => void, ms: number) => unknown
  readonly clearTimer?: (t: unknown) => void
  readonly onState?: (s: DlState) => void
}

export interface ApkUpdater {
  getState(): DlState
  /** A check (start / timer / resume / button). `manifest` = one the web updater just fetched (saves a second download of it). */
  check(why: 'start' | 'timer' | 'resume' | 'button', manifest?: ApkManifest | null): Promise<void>
  /** The Install button or a tap on the notification. */
  tapInstall(): Promise<void>
  /** Run once after load: drops a finished install, re-verifies a kept file, wires the notification tap and the progress listener. */
  start(): Promise<void>
  /** The app came back to the front: re-check the permission after the settings screen, re-verify a kept file. */
  onResume(): Promise<void>
  /** The network changed: waiting states try again. */
  onNetwork(): Promise<void>
  prefs(): ApkPrefs
  setPrefs(p: Partial<ApkPrefs>): Promise<void>
  stop(): void
}

export function createApkUpdater(d: ApkUpdateDeps): ApkUpdater {
  const store = d.store ?? localKeyStore()
  const now = d.now ?? (() => Date.now())
  let state: DlState = restoreState(store.get(STATE_KEY))
  let prefs = readPrefs(store)
  let queue: Promise<void> = Promise.resolve()
  let pending: ApkManifest | null | undefined
  let tickTimer: unknown = null
  let awaitingPermission = false
  let offProgress: (() => void) | null = null
  let offTap: (() => void) | null = null
  let stopped = false

  async function context(): Promise<DlContext> {
    let st: Awaited<ReturnType<ApkInstallerPort['status']>> | null = null
    try { st = await d.installer.status() } catch { st = null }
    let code = 0
    try { code = await d.installedVersionCode() } catch { code = 0 }
    return {
      now: now(), installedVersionCode: code,
      online: st ? st.online : false, metered: st ? st.metered : true, freeBytes: st ? st.freeBytes : 0,
      autoDownload: prefs.autoDownload, useMobileData: prefs.useMobileData,
      canInstall: st ? st.canInstall : false, installExplained: store.get(EXPLAINED_KEY) === '1'
    }
  }

  function dispatch(ev: DlEvent): Promise<void> {
    queue = queue.then(async () => {
      if (stopped) return
      const ctx = await context()
      const out = reduce(state, ev, ctx)
      state = out.state
      d.onState?.(state)
      for (const e of out.effects) await run(e, ctx)
    }).catch(() => { /* an effect failing never breaks the app; the next check starts clean */ })
    return queue
  }

  /** Effects that wait on the network or the disk run in the background and report back with an event. */
  async function run(e: DlEffect, ctx: DlContext): Promise<void> {
    switch (e.e) {
      case 'persist': store.set(STATE_KEY, JSON.stringify(state)); return
      case 'setStatusLine': d.setStatusLine(e.words); return
      case 'scheduleTick': {
        if (tickTimer !== null) (d.clearTimer ?? ((t) => clearTimeout(t as number)))(tickTimer)
        tickTimer = (d.setTimer ?? ((fn, ms) => setTimeout(fn, ms)))(() => { void dispatch({ t: 'tick' }) }, Math.max(0, e.at - ctx.now))
        return
      }
      case 'fetchManifest': {
        const given = pending; pending = undefined
        void (given !== undefined ? Promise.resolve(given) : d.fetchManifest().catch(() => null)).then((m) => dispatch({ t: 'manifest', manifest: m }))
        return
      }
      case 'deleteFiles': await d.installer.deleteFiles(e.keep ? { keep: e.keep } : {}).catch(() => undefined); return
      case 'cancelDownload': await d.installer.cancel().catch(() => undefined); return
      case 'startDownload':
        void d.installer.download({ url: e.url, fileName: e.fileName, sha256: e.sha256, size: e.size, onlyUnmetered: e.onlyUnmetered, resume: e.resume })
          .then(() => dispatch({ t: 'downloaded' }), (err: unknown) => dispatch({ t: 'download-error', code: codeOf(err) }))
        return
      case 'verifyFile':
        void d.installer.verify({ fileName: e.fileName, sha256: e.sha256, size: e.size, versionCode: e.versionCode })
          .then((r) => dispatch({ t: 'verified', ok: r.ok, why: r.ok ? undefined : r.why === 'sha' || r.why === 'size' ? r.why : 'missing' }), () => dispatch({ t: 'verified', ok: false, why: 'missing' }))
        return
      case 'notifyReady': await notifyReady(e.version); return
      case 'openInstaller': {
        // Re-verified at the tap (rule 8): a file that no longer matches is never handed to Android.
        const s = state
        if (s.s === 'ready') {
          const r = await d.installer.verify({ fileName: s.fileName, sha256: s.sha256, size: s.size, versionCode: s.versionCode }).catch(() => ({ ok: false as const, why: 'missing' as const }))
          if (!r.ok) { void dispatch({ t: 'verified', ok: false, why: r.why === 'sha' || r.why === 'size' ? r.why : 'missing' }); return }
        }
        await d.installer.install({ fileName: e.fileName }).catch(() => undefined)
        return
      }
      case 'explainInstallPermission': store.set(EXPLAINED_KEY, '1'); d.explain?.(APK_WORDS.permission); return
      case 'openInstallSettings': awaitingPermission = true; await d.installer.openInstallSettings().catch(() => undefined); return
    }
  }

  async function notifyReady(version: string): Promise<void> {
    if (!d.notifications) return
    try {
      const n = await d.notifications()
      if ((await n.permission()) !== 'granted') return // [A] never prompts here; the status line and the Install button still show
      await n.ensureChannels()
      await n.show({ id: notificationIdOf(`apk-${version}`), channelId: CHANNEL_UPDATE, title: 'Quot3 update', body: `Quot3 ${version} is ready - tap to install`, extra: { kind: NOTIFY_KIND, version } })
    } catch { /* no notification: the status line still says it */ }
  }

  function reverifyKeptFile(): Promise<void> {
    return state.s === 'ready'
      ? d.installer.verify({ fileName: state.fileName, sha256: state.sha256, size: state.size, versionCode: state.versionCode })
        .then((r) => dispatch({ t: 'verified', ok: r.ok, why: r.ok ? undefined : r.why === 'sha' || r.why === 'size' ? r.why : 'missing' }), () => dispatch({ t: 'verified', ok: false, why: 'missing' }))
      : Promise.resolve()
  }

  return {
    getState: () => state,
    check(why, manifest) {
      if (manifest !== undefined) pending = manifest
      return dispatch({ t: 'check', why })
    },
    tapInstall: () => dispatch({ t: 'install-tapped' }),
    async start() {
      d.setStatusLine(statusFor(state))
      await dispatch({ t: 'installed-detected' })
      await reverifyKeptFile()
      try { offProgress = await d.installer.onProgress((p) => { void dispatch({ t: 'progress', bytes: p.bytes, total: p.total }) }) } catch { offProgress = null }
      if (d.notifications) {
        try { offTap = await (await d.notifications()).onTap((extra) => { if (extra.kind === NOTIFY_KIND) void dispatch({ t: 'install-tapped' }) }) } catch { offTap = null }
      }
    },
    async onResume() {
      await dispatch({ t: 'installed-detected' })
      if (awaitingPermission) {
        awaitingPermission = false
        const r = await d.installer.canRequestInstall().catch(() => ({ allowed: false }))
        if (r.allowed && state.s === 'ready') await dispatch({ t: 'install-tapped' })
        return
      }
      await reverifyKeptFile()
    },
    onNetwork: () => dispatch({ t: 'tick' }),
    prefs: () => prefs,
    async setPrefs(p) {
      prefs = { ...prefs, ...p }
      store.set(PREFS_KEY, JSON.stringify(prefs))
      await dispatch({ t: 'settings', autoDownload: prefs.autoDownload, useMobileData: prefs.useMobileData })
    },
    stop() {
      stopped = true
      if (tickTimer !== null) (d.clearTimer ?? ((t) => clearTimeout(t as number)))(tickTimer)
      offProgress?.(); offTap?.()
    }
  }
}

function codeOf(err: unknown): string {
  const c = (err as { code?: unknown } | null)?.code
  return typeof c === 'string' ? c : 'UNKNOWN'
}

function statusFor(s: DlState): string {
  return s.s === 'ready' ? readyWords(s.version) : ''
}


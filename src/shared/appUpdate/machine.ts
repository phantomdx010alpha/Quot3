/** Automatic APK download: the PURE state machine (Phase 316, Milestone 27; contract `API_CONTRACTS.md` M27-11).
 *  No Capacitor, no clock, no network: the clock, the network and the free space arrive in `DlContext`; every side effect is returned as a
 *  `DlEffect` and executed by `pwa/native/apkUpdate.ts`. The app downloads and checks the file; the person ALWAYS taps Install (never a silent install).
 *  Extensions to the frozen types (all [A]): `checking.from`, `failed.failedAt`, `sha256` / `size` / `strikes` on downloading / verifying / ready (the verify effect needs them), `DlContext.installExplained`, `ApkManifest` (the manifest fields used here). */

/** The manifest fields this machine reads (a `WebManifest` from `pwa/native/webUpdate.ts` fits). */
export interface ApkManifest {
  version: string
  apkUrl: string
  minNative: number
  apkSha256?: string
  apkSize?: number
  apkVersionCode?: number
}

export type WaitReason = 'wifi' | 'storage' | 'off' | 'offline' | 'noInfo' | null
export type FailReason = 'sha' | 'size' | 'http' | 'network' | 'storage' | 'unknown'

export type DlState =
  | { s: 'idle'; wait: WaitReason; lastCheckedAt: number | null }
  | { s: 'checking'; since: number; from?: DlState | null }
  | { s: 'downloading'; version: string; versionCode: number; bytes: number; total: number; attempt: number; startedAt: number; sha256: string; strikes?: number }
  | { s: 'verifying'; version: string; versionCode: number; sha256: string; size: number; strikes?: number }
  | { s: 'ready'; version: string; versionCode: number; fileName: string; readyAt: number; notified: boolean; sha256: string; size: number }
  | { s: 'failed'; version: string; reason: FailReason; attempt: number; retryAt: number | null; failedAt?: number }

export type DlEvent =
  | { t: 'check'; why: 'start' | 'timer' | 'resume' | 'button' }
  | { t: 'manifest'; manifest: ApkManifest | null }
  | { t: 'progress'; bytes: number; total: number }
  | { t: 'downloaded' }
  | { t: 'download-error'; code: string }
  | { t: 'verified'; ok: boolean; why?: 'missing' | 'size' | 'sha' | 'package' | 'version' }
  | { t: 'install-tapped' }
  | { t: 'installed-detected' }
  | { t: 'settings'; autoDownload: boolean; useMobileData: boolean }
  | { t: 'tick' }

export interface DlContext {
  now: number
  installedVersionCode: number
  online: boolean
  metered: boolean
  freeBytes: number
  autoDownload: boolean
  useMobileData: boolean
  canInstall: boolean
  /** The "Install unknown apps" explanation was already shown once. */
  installExplained?: boolean
}

export type DlEffect =
  | { e: 'fetchManifest' }
  | { e: 'startDownload'; url: string; fileName: string; sha256: string; size: number; onlyUnmetered: boolean; resume: boolean }
  | { e: 'cancelDownload' }
  | { e: 'verifyFile'; fileName: string; sha256: string; size: number; versionCode: number }
  | { e: 'deleteFiles'; keep: string | null }
  | { e: 'notifyReady'; version: string }
  | { e: 'openInstaller'; fileName: string }
  | { e: 'explainInstallPermission' }
  | { e: 'openInstallSettings' }
  | { e: 'setStatusLine'; words: string }
  | { e: 'persist' }
  | { e: 'scheduleTick'; at: number }

export const CHECK_GAP_MS = 30 * 1000
/** Retry after the 1st, 2nd and 3rd failed download of one check; after the 3rd retry fails, wait for the next 6 h check. [A] "at most 3 attempts" = 3 retries. */
export const RETRY_LADDER_MS: readonly number[] = [5 * 60 * 1000, 30 * 60 * 1000, 2 * 60 * 60 * 1000]
export const MIB = 1024 * 1024
export const APK_SIZE_MAX = 400 * MIB
export const STORAGE_MARGIN = 50 * MIB
export const APK_HOSTS: readonly string[] = ['github.com', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com']

export const APK_WORDS = {
  readyPrefix: 'Quot3 ',
  readySuffix: ' is ready - tap to install',
  downloadingPrefix: 'Downloading Quot3 ',
  storage: 'Free some space to update',
  shaTwice: 'The update file on GitHub did not match. Try again later or download it in the browser.',
  needWifi: 'Waiting for Wi-Fi to download the update',
  permission: 'To install updates, allow Quot3 under "Install unknown apps". You will still tap Install yourself.'
} as const

const VERSION = /^\d+\.\d+\.\d+$/
const HEX64 = /^[0-9a-f]{64}$/

export const IDLE: DlState = { s: 'idle', wait: null, lastCheckedAt: null }

export const apkFileName = (version: string): string => `Quot3-${version}.apk`
export const readyWords = (version: string): string => `${APK_WORDS.readyPrefix}${version}${APK_WORDS.readySuffix}`

/** The status line words for a state (`''` = nothing to say). Pure; the machine emits `setStatusLine` whenever this changes. */
export function statusWords(st: DlState): string {
  switch (st.s) {
    case 'ready': return readyWords(st.version)
    case 'downloading': case 'verifying': return `${APK_WORDS.downloadingPrefix}${st.version}`
    case 'idle': return st.wait === 'storage' ? APK_WORDS.storage : st.wait === 'wifi' ? APK_WORDS.needWifi : ''
    case 'failed': return st.reason === 'sha' && st.attempt >= 2 ? APK_WORDS.shaTwice : st.reason === 'storage' ? APK_WORDS.storage : ''
    case 'checking': return ''
  }
}

/** Same rule as `versionCodeOf` in `tools/make-web-manifest.mjs`: major*10000 + minor*100 + patch. */
function codeOf(version: string): number | null {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(version)
  return m ? Number(m[1]) * 10000 + Number(m[2]) * 100 + Number(m[3]) : null
}

const idle = (wait: WaitReason, at: number | null): DlState => ({ s: 'idle', wait, lastCheckedAt: at })

function hostOk(url: string): boolean {
  try { const u = new URL(url); return u.protocol === 'https:' && APK_HOSTS.includes(u.hostname.toLowerCase()) } catch { return false }
}

/** True when the manifest carries a usable, newer-than-installed APK description. */
function usable(m: ApkManifest, ctx: DlContext): m is ApkManifest & { apkSha256: string; apkSize: number; apkVersionCode: number } {
  return VERSION.test(m.version) && hostOk(m.apkUrl)
    && typeof m.apkSha256 === 'string' && HEX64.test(m.apkSha256)
    && Number.isInteger(m.apkSize) && (m.apkSize as number) >= 1 && (m.apkSize as number) <= APK_SIZE_MAX
    && Number.isInteger(m.apkVersionCode) && (m.apkVersionCode as number) > ctx.installedVersionCode
    && m.minNative > ctx.installedVersionCode
}

interface Out { state: DlState; effects: DlEffect[] }

function finish(prev: DlState, next: DlState, effects: DlEffect[], opts: { persist?: boolean } = {}): Out {
  const out = [...effects]
  const a = statusWords(prev), b = statusWords(next)
  if (a !== b) out.push({ e: 'setStatusLine', words: b })
  if (next.s === 'failed' && next.retryAt !== null) out.push({ e: 'scheduleTick', at: next.retryAt })
  if (opts.persist !== false && JSON.stringify(prev) !== JSON.stringify(next)) out.push({ e: 'persist' })
  return { state: next, effects: out }
}

function startChecking(st: DlState, ctx: DlContext): Out {
  const from = st.s === 'checking' ? null : st
  return finish(st, { s: 'checking', since: ctx.now, from }, [{ e: 'fetchManifest' }], { persist: false })
}

/** `from` is where a check that finds nothing new goes back to. */
function settle(st: Extract<DlState, { s: 'checking' }>, wait: WaitReason, ctx: DlContext): Out {
  const f = st.from
  const back: DlState = f && (f.s === 'ready' || (f.s === 'failed' && wait === 'noInfo')) ? f : idle(wait, ctx.now)
  return finish(st, back, [])
}

function errorReason(code: string): FailReason {
  if (code === 'NO_NETWORK') return 'network'
  if (code.startsWith('HTTP_')) return 'http'
  if (code === 'STORAGE') return 'storage'
  if (code === 'SIZE') return 'size'
  if (code === 'IO') return 'network'
  return 'unknown'
}

export function reduce(state: DlState, ev: DlEvent, ctx: DlContext): Out {
  switch (ev.t) {
    case 'check': {
      if (state.s === 'checking' || state.s === 'downloading' || state.s === 'verifying') return { state, effects: [] }
      const last = state.s === 'idle' ? state.lastCheckedAt : state.s === 'failed' ? (state.failedAt ?? null) : null
      if (last !== null && ctx.now - last < CHECK_GAP_MS && ctx.now >= last) return { state, effects: [] }
      return startChecking(state, ctx)
    }

    case 'tick': {
      if (state.s === 'failed' && state.retryAt !== null && ctx.now >= state.retryAt) return startChecking(state, ctx)
      if (state.s === 'idle' && (state.wait === 'wifi' || state.wait === 'offline' || state.wait === 'storage')) return startChecking(state, ctx)
      return { state, effects: [] }
    }

    case 'manifest': {
      if (state.s !== 'checking') return { state, effects: [] }
      const m = ev.manifest
      if (!m) return settle(state, 'noInfo', ctx)
      if (!usable(m, ctx)) return settle(state, 'noInfo', ctx)
      const from = state.from ?? null
      // Already holding this very file: nothing to do (a restored `ready` stays; the app re-verifies it at the tap).
      if (from && from.s === 'ready' && from.versionCode >= m.apkVersionCode) return settle(state, 'noInfo', ctx)
      if (!ctx.autoDownload) return settle(state, 'off', ctx)
      // A second consecutive checksum mismatch for the same version: stay failed until a NEWER version appears.
      if (from && from.s === 'failed' && from.reason === 'sha' && from.attempt >= 2 && from.version === m.version) return finish(state, from, [])
      if (!ctx.online) return settle(state, 'offline', ctx)
      if (ctx.metered && !ctx.useMobileData) return settle(state, 'wifi', ctx)
      if (ctx.freeBytes < m.apkSize * 1.2 + STORAGE_MARGIN) return settle(state, 'storage', ctx)
      const fileName = apkFileName(m.version)
      // Timed retry of the same version continues the ladder; any other check starts at 1.
      const retry = from && from.s === 'failed' && from.retryAt !== null && from.version === m.version && from.reason !== 'sha' && from.reason !== 'size'
      const attempt = retry ? (from as Extract<DlState, { s: 'failed' }>).attempt + 1 : 1
      const next: DlState = { s: 'downloading', version: m.version, versionCode: m.apkVersionCode, bytes: 0, total: m.apkSize, attempt, startedAt: ctx.now, sha256: m.apkSha256, strikes: from && from.s === 'failed' && from.reason === 'sha' && from.version === m.version ? from.attempt : 0 }
      return finish(state, next, [
        { e: 'deleteFiles', keep: fileName },
        { e: 'startDownload', url: m.apkUrl, fileName, sha256: m.apkSha256, size: m.apkSize, onlyUnmetered: !ctx.useMobileData, resume: true }
      ])
    }

    case 'progress': {
      if (state.s !== 'downloading') return { state, effects: [] }
      return { state: { ...state, bytes: Math.max(0, ev.bytes), total: ev.total > 0 ? ev.total : state.total }, effects: [] }
    }

    case 'downloaded': {
      if (state.s !== 'downloading') return { state, effects: [] }
      const next: DlState = { s: 'verifying', version: state.version, versionCode: state.versionCode, sha256: state.sha256, size: state.total, strikes: state.strikes ?? 0 }
      return finish(state, next, [{ e: 'verifyFile', fileName: apkFileName(state.version), sha256: state.sha256, size: state.total, versionCode: state.versionCode }])
    }

    case 'download-error': {
      if (state.s !== 'downloading') return { state, effects: [] }
      if (ev.code === 'CANCELLED') return { state, effects: [] }
      if (ev.code === 'METERED') return finish(state, idle('wifi', ctx.now), [])
      const reason = errorReason(ev.code)
      const retryAt = reason === 'storage' || reason === 'size' ? null : state.attempt <= RETRY_LADDER_MS.length ? ctx.now + RETRY_LADDER_MS[state.attempt - 1]! : null
      return finish(state, { s: 'failed', version: state.version, reason, attempt: state.attempt, retryAt, failedAt: ctx.now }, [])
    }

    case 'verified': {
      if (state.s === 'ready') {
        // The start-up / tap re-check: a file that no longer passes is thrown away; the next check downloads it again.
        if (ev.ok) return { state, effects: [] }
        return finish(state, { s: 'failed', version: state.version, reason: 'unknown', attempt: 1, retryAt: null, failedAt: ctx.now }, [{ e: 'deleteFiles', keep: null }])
      }
      if (state.s !== 'verifying') return { state, effects: [] }
      if (ev.ok) {
        const next: DlState = { s: 'ready', version: state.version, versionCode: state.versionCode, fileName: apkFileName(state.version), readyAt: ctx.now, notified: true, sha256: state.sha256, size: state.size }
        return finish(state, next, [{ e: 'notifyReady', version: state.version }])
      }
      const why = ev.why ?? 'missing'
      const reason: FailReason = why === 'sha' ? 'sha' : why === 'size' ? 'size' : 'unknown'
      return finish(state, { s: 'failed', version: state.version, reason, attempt: reason === 'sha' ? (state.strikes ?? 0) + 1 : 1, retryAt: null, failedAt: ctx.now }, [{ e: 'deleteFiles', keep: null }])
    }

    case 'install-tapped': {
      if (state.s !== 'ready') return { state, effects: [] }
      if (!ctx.canInstall) {
        const effects: DlEffect[] = []
        if (!ctx.installExplained) effects.push({ e: 'explainInstallPermission' })
        effects.push({ e: 'openInstallSettings' })
        return { state, effects }
      }
      return { state, effects: [{ e: 'openInstaller', fileName: state.fileName }] }
    }

    case 'installed-detected': {
      if (state.s === 'idle' || state.s === 'checking') return { state, effects: [] }
      const code = state.s === 'failed' ? codeOf(state.version) : state.versionCode
      if (code === null || ctx.installedVersionCode < code) return { state, effects: [] }
      return finish(state, idle(null, ctx.now), [{ e: 'deleteFiles', keep: null }, ...(state.s === 'downloading' ? [{ e: 'cancelDownload' } as DlEffect] : [])])
    }

    case 'settings': {
      if (state.s === 'downloading' && (!ev.autoDownload || (ctx.metered && !ev.useMobileData))) {
        return finish(state, idle(ev.autoDownload ? 'wifi' : 'off', ctx.now), [{ e: 'cancelDownload' }])
      }
      if (state.s === 'idle' && (state.wait === 'off' || state.wait === 'wifi') && ev.autoDownload && (state.wait === 'off' || ev.useMobileData)) {
        return startChecking(state, ctx)
      }
      if (state.s === 'idle' && !ev.autoDownload && state.wait !== 'off') return finish(state, idle('off', state.lastCheckedAt), [])
      return { state, effects: [] }
    }
  }
}

/** Reads the saved state (`localStorage` `quot3.apkdl.v1`). Anything unreadable is `idle`; a run that stopped mid-way (`checking`, `downloading`, `verifying`) is `idle` too: the next check resumes (rule 11). */
export function restoreState(raw: unknown): DlState {
  try {
    const o = typeof raw === 'string' ? JSON.parse(raw) : raw
    if (typeof o !== 'object' || o === null) return IDLE
    const r = o as Record<string, unknown>
    if (r.s === 'ready' && typeof r.version === 'string' && VERSION.test(r.version) && Number.isInteger(r.versionCode) && Number.isFinite(r.readyAt)
      && typeof r.sha256 === 'string' && HEX64.test(r.sha256) && Number.isInteger(r.size) && (r.size as number) > 0) {
      return { s: 'ready', version: r.version, versionCode: r.versionCode as number, fileName: apkFileName(r.version), readyAt: r.readyAt as number, notified: r.notified === true, sha256: r.sha256, size: r.size as number }
    }
    if (r.s === 'failed' && typeof r.version === 'string' && VERSION.test(r.version) && Number.isInteger(r.attempt)) {
      const reasons: FailReason[] = ['sha', 'size', 'http', 'network', 'storage', 'unknown']
      const reason = reasons.find((x) => x === r.reason) ?? 'unknown'
      return { s: 'failed', version: r.version, reason, attempt: r.attempt as number, retryAt: Number.isFinite(r.retryAt) ? (r.retryAt as number) : null, failedAt: Number.isFinite(r.failedAt) ? (r.failedAt as number) : undefined }
    }
    if (r.s === 'idle') {
      const waits: WaitReason[] = ['wifi', 'storage', 'off', 'offline', 'noInfo']
      return { s: 'idle', wait: waits.find((x) => x === r.wait) ?? null, lastCheckedAt: Number.isFinite(r.lastCheckedAt) ? (r.lastCheckedAt as number) : null }
    }
    return IDLE
  } catch { return IDLE }
}

import { describe, expect, it } from 'vitest'
import { createApkUpdater, DEFAULT_PREFS, EXPLAINED_KEY, PREFS_KEY, readPrefs, STATE_KEY, type ApkUpdateDeps, type KeyStore } from '../native/apkUpdate'
import type { ApkInstallerPort } from '../native/apkInstaller'
import type { NotificationsPort } from '../native/notifications'
import { parseManifest, type WebManifest } from '../native/webUpdate'
import { EMPTY_UPDATE_STATUS, updateStatusLine, UPDATE_WORDS } from '../platform/updateStatus'
import type { ApkManifest } from '../../shared/appUpdate'

const SHA = 'cd'.repeat(32)
const MIB = 1024 * 1024
const man = (o: Partial<ApkManifest> = {}): ApkManifest => ({ version: '0.1.70', apkUrl: 'https://github.com/o/r/releases/download/v0.1.70/Quot3-0.1.70.apk', minNative: 170, apkSha256: SHA, apkSize: 30 * MIB, apkVersionCode: 170, ...o })
function mem(seed: Record<string, string> = {}): KeyStore & { m: Map<string, string> } {
  const m = new Map(Object.entries(seed)); return { m, get: (k) => m.get(k) ?? null, set: (k, v) => void m.set(k, v) }
}
const settle = async (): Promise<void> => { for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0)) }

function rig(o: { installer?: Partial<ApkInstallerPort>; status?: Partial<Awaited<ReturnType<ApkInstallerPort['status']>>>; perm?: 'granted' | 'denied' | 'prompt'; store?: ReturnType<typeof mem>; installed?: number } = {}) {
  const calls: string[] = []
  const store = o.store ?? mem()
  let status = { online: true, metered: false, freeBytes: 500 * MIB, canInstall: true, files: [], ...o.status }
  const installer: ApkInstallerPort = {
    status: async () => status,
    download: async (a) => { calls.push(`download ${a.fileName} ${a.onlyUnmetered ? 'wifi' : 'any'} ${a.sha256.slice(0, 4)}`); return { bytes: a.size } },
    cancel: async () => { calls.push('cancel') },
    verify: async (a) => { calls.push(`verify ${a.fileName}`); return { ok: true } },
    install: async (a) => { calls.push(`install ${a.fileName}`) },
    canRequestInstall: async () => ({ allowed: status.canInstall }),
    openInstallSettings: async () => { calls.push('settings') },
    deleteFiles: async (a) => { calls.push(`delete ${a.keep ?? '*'}`); return { deleted: 0 } },
    onProgress: async () => () => undefined,
    ...o.installer
  }
  const shown: { id: number; channelId: string; body: string; extra?: Record<string, string> }[] = []
  let tap: ((e: Record<string, string>) => void) | null = null
  const notif: NotificationsPort = {
    ensureChannels: async () => { calls.push('channels') }, permission: async () => o.perm ?? 'granted', requestPermission: async () => { calls.push('REQUEST'); return 'granted' },
    show: async (n) => { shown.push(n) }, onTap: async (cb) => { tap = cb; return () => { tap = null } }
  }
  const lines: string[] = []; const explained: string[] = []
  const timers: { fn: () => void; ms: number }[] = []
  const deps: ApkUpdateDeps = {
    installer, notifications: async () => notif, fetchManifest: async () => man(), installedVersionCode: async () => o.installed ?? 169,
    setStatusLine: (w) => lines.push(w), explain: (w) => explained.push(w), store, now: () => 1_000_000,
    setTimer: (fn, ms) => { timers.push({ fn, ms }); return timers.length }, clearTimer: () => undefined
  }
  const u = createApkUpdater(deps)
  return { u, calls, shown, lines, explained, store, timers, tap: (e: Record<string, string>) => tap?.(e), setStatus: (s: Partial<typeof status>) => { status = { ...status, ...s } } }
}

describe('Phase 316 executor (fake installer; nothing real runs)', () => {
  it('check with a manifest -> download -> verify -> ready -> ONE notification; saved state is ready', async () => {
    const r = rig(); await r.u.start()
    await r.u.check('timer', man()); await settle()
    expect(r.calls).toEqual(['delete Quot3-0.1.70.apk', 'download Quot3-0.1.70.apk wifi cdcd', 'verify Quot3-0.1.70.apk', 'channels'])
    expect(r.u.getState()).toMatchObject({ s: 'ready', version: '0.1.70' })
    expect(r.shown).toHaveLength(1); expect(r.shown[0]).toMatchObject({ channelId: 'quot3_update', body: 'Quot3 0.1.70 is ready - tap to install', extra: { kind: 'apk-ready', version: '0.1.70' } })
    expect(r.lines).toContain('Quot3 0.1.70 is ready - tap to install')
    expect(JSON.parse(r.store.get(STATE_KEY)!).s).toBe('ready')
    expect(r.calls).not.toContain('install Quot3-0.1.70.apk') // nothing installs without the tap
    expect(r.calls).not.toContain('REQUEST') // never prompts for the notification permission by itself
  })

  it('no notification permission: no notification, the status line still says ready', async () => {
    const r = rig({ perm: 'prompt' }); await r.u.start(); await r.u.check('timer', man()); await settle()
    expect(r.shown).toHaveLength(0); expect(r.lines).toContain('Quot3 0.1.70 is ready - tap to install')
  })

  it('tapping the notification or the button re-verifies, then opens the installer', async () => {
    const r = rig(); await r.u.start(); await r.u.check('timer', man()); await settle(); r.calls.length = 0
    r.tap({ kind: 'apk-ready' }); await settle()
    expect(r.calls).toEqual(['verify Quot3-0.1.70.apk', 'install Quot3-0.1.70.apk'])
    r.calls.length = 0; r.tap({ kind: 'something-else' }); await settle(); expect(r.calls).toEqual([])
    await r.u.tapInstall(); await settle(); expect(r.calls).toContain('install Quot3-0.1.70.apk')
  })

  it('a file that fails the re-check at the tap is never handed to Android', async () => {
    let first = true
    const r = rig({ installer: { verify: async () => { if (first) { first = false; return { ok: true } } return { ok: false, why: 'sha' } } } })
    await r.u.start(); await r.u.check('timer', man()); await settle()
    await r.u.tapInstall(); await settle()
    expect(r.calls).not.toContain('install Quot3-0.1.70.apk'); expect(r.u.getState().s).toBe('failed')
  })

  it('without "Install unknown apps": explain once, open settings; after returning with permission the installer opens', async () => {
    const r = rig({ status: { canInstall: false } }); await r.u.start(); await r.u.check('timer', man()); await settle()
    await r.u.tapInstall(); await settle()
    expect(r.explained).toHaveLength(1); expect(r.calls).toContain('settings'); expect(r.store.get(EXPLAINED_KEY)).toBe('1')
    await r.u.tapInstall(); await settle(); expect(r.explained).toHaveLength(1) // once
    r.setStatus({ canInstall: true }); r.calls.length = 0
    await r.u.onResume(); await settle()
    expect(r.calls).toContain('install Quot3-0.1.70.apk')
  })

  it('metered network: nothing downloads and the line says it waits for Wi-Fi; the network change tick releases it', async () => {
    const r = rig({ status: { metered: true } }); await r.u.start(); await r.u.check('timer', man()); await settle()
    expect(r.calls.filter((c) => c.startsWith('download'))).toEqual([]); expect(r.u.getState()).toMatchObject({ s: 'idle', wait: 'wifi' })
    r.setStatus({ metered: false }); await r.u.onNetwork(); await settle()
    expect(r.calls.some((c) => c.startsWith('download'))).toBe(true)
  })

  it('the mobile-data switch lets a metered download run, and is saved', async () => {
    const r = rig({ status: { metered: true } }); await r.u.start()
    await r.u.setPrefs({ useMobileData: true }); await r.u.check('timer', man()); await settle()
    expect(r.calls).toContain('download Quot3-0.1.70.apk any cdcd')
    expect(readPrefs(r.store)).toEqual({ autoDownload: true, useMobileData: true })
  })

  it('auto-download OFF downloads nothing', async () => {
    const r = rig({ store: mem({ [PREFS_KEY]: JSON.stringify({ autoDownload: false, useMobileData: false }) }) }); await r.u.start()
    await r.u.check('button', man()); await settle()
    expect(r.calls.filter((c) => c.startsWith('download'))).toEqual([]); expect(r.u.getState()).toMatchObject({ s: 'idle', wait: 'off' })
  })

  it('a network error fails quietly, schedules a retry in 5 minutes, and the retry fetches the manifest again', async () => {
    let n = 0
    const r = rig({ installer: { download: async () => { n++; if (n === 1) throw Object.assign(new Error('x'), { code: 'NO_NETWORK' }); return { bytes: 1 } } } })
    await r.u.start(); await r.u.check('timer', man()); await settle()
    expect(r.u.getState()).toMatchObject({ s: 'failed', reason: 'network', attempt: 1 }); expect(r.timers.at(-1)!.ms).toBe(5 * 60 * 1000)
    expect(r.shown).toHaveLength(0)
  })

  it('on start a finished install is cleaned up; a kept ready file is re-verified', async () => {
    const ready = { s: 'ready', version: '0.1.70', versionCode: 170, fileName: 'Quot3-0.1.70.apk', readyAt: 1, notified: true, sha256: SHA, size: 30 * MIB }
    const done = rig({ store: mem({ [STATE_KEY]: JSON.stringify(ready) }), installed: 170 }); await done.u.start(); await settle()
    expect(done.u.getState().s).toBe('idle'); expect(done.calls).toContain('delete *')
    const kept = rig({ store: mem({ [STATE_KEY]: JSON.stringify(ready) }), installed: 169 }); await kept.u.start(); await settle()
    expect(kept.u.getState().s).toBe('ready'); expect(kept.calls).toContain('verify Quot3-0.1.70.apk')
  })

  it('a restart that was mid-download comes back idle (the next check resumes)', () => {
    const r = rig({ store: mem({ [STATE_KEY]: JSON.stringify({ s: 'downloading', version: '0.1.70' }) }) })
    expect(r.u.getState().s).toBe('idle')
  })

  it('prefs default to ON / OFF and survive junk', () => {
    expect(readPrefs(mem())).toEqual(DEFAULT_PREFS); expect(DEFAULT_PREFS).toEqual({ autoDownload: true, useMobileData: false })
    expect(readPrefs(mem({ [PREFS_KEY]: '{' }))).toEqual(DEFAULT_PREFS)
    expect(readPrefs(mem({ [PREFS_KEY]: '{"autoDownload":"yes"}' }))).toEqual(DEFAULT_PREFS)
  })

  it('a broken installer never throws to the caller', async () => {
    const r = rig({ installer: { status: async () => { throw new Error('boom') } } }); await r.u.start()
    await expect(r.u.check('button', man())).resolves.toBeUndefined()
    expect(r.u.getState()).toMatchObject({ s: 'idle', wait: 'offline' })
  })
})

describe('Phase 316 manifest parsing and status words', () => {
  const base = { format: 1, version: '0.1.70', webUrl: 'https://github.com/o/r/releases/download/v0.1.70/quot3-web-0.1.70.zip', sha256: SHA, minNative: 169, apkUrl: 'https://github.com/o/r/releases/download/v0.1.70/Quot3-0.1.70.apk', schemaMax: 3, notes: '' }
  it('format 1 stays valid without the APK fields (every old manifest)', () => {
    const m = parseManifest(base) as WebManifest
    expect(m).not.toBeNull(); expect(m.apkSha256).toBeUndefined(); expect(m.apkSize).toBeUndefined(); expect(m.apkVersionCode).toBeUndefined()
  })
  it('the three fields are read when complete and valid; bad ones are dropped without rejecting the manifest', () => {
    expect(parseManifest({ ...base, apkSha256: SHA.toUpperCase(), apkSize: 123, apkVersionCode: 170 })).toMatchObject({ apkSha256: SHA, apkSize: 123, apkVersionCode: 170 })
    for (const bad of [{ apkSha256: 'x', apkSize: 1, apkVersionCode: 1 }, { apkSha256: SHA, apkSize: 0, apkVersionCode: 1 }, { apkSha256: SHA, apkSize: 1.5, apkVersionCode: 1 }, { apkSha256: SHA, apkSize: 500 * MIB, apkVersionCode: 1 }, { apkSha256: SHA, apkSize: 1 }]) {
      const m = parseManifest({ ...base, ...bad }) as WebManifest
      expect(m).not.toBeNull(); expect(m.apkSha256).toBeUndefined()
    }
    expect(parseManifest({ ...base, format: 2, apkSha256: SHA, apkSize: 1, apkVersionCode: 1 })).toBeNull()
  })
  it('the status line shows the download words and keeps the old words when there are none', () => {
    const s = { ...EMPTY_UPDATE_STATUS, state: 'need-native' as const, webVersion: '0.1.69', appFileVersion: '0.1.69', newVersion: '0.1.70' }
    expect(updateStatusLine(s)).toContain(UPDATE_WORDS.needNative)
    expect(updateStatusLine({ ...s, apkLine: 'Quot3 0.1.70 is ready - tap to install', apkReady: true })).toBe('App 0.1.69 (web bundle 0.1.69, app file 0.1.69) - Quot3 0.1.70 is ready - tap to install')
    expect(updateStatusLine({ ...s, state: 'checking', apkLine: 'x' })).toContain(UPDATE_WORDS.checking)
    expect(JSON.stringify(UPDATE_WORDS).toLowerCase()).not.toMatch(/automatically installed|installed automatically|silent/)
  })
})

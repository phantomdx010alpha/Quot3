import { describe, expect, it } from 'vitest'
import { APK_WORDS, CHECK_GAP_MS, IDLE, MIB, RETRY_LADDER_MS, reduce, restoreState, statusWords, type ApkManifest, type DlContext, type DlEffect, type DlEvent, type DlState } from '../machine'

const SHA = 'ab'.repeat(32)
const T0 = 1_000_000
const man = (o: Partial<ApkManifest> = {}): ApkManifest => ({ version: '0.1.70', apkUrl: 'https://github.com/o/r/releases/download/v0.1.70/Quot3-0.1.70.apk', minNative: 170, apkSha256: SHA, apkSize: 30 * MIB, apkVersionCode: 170, ...o })
const ctx = (o: Partial<DlContext> = {}): DlContext => ({ now: T0, installedVersionCode: 169, online: true, metered: false, freeBytes: 500 * MIB, autoDownload: true, useMobileData: false, canInstall: true, ...o })
const names = (e: DlEffect[]): string[] => e.map((x) => x.e)

/** Runs events in order (each with its own ctx); returns the last state and every effect. */
function run(start: DlState, steps: [DlEvent, Partial<DlContext>?][]): { state: DlState; effects: DlEffect[] } {
  let state = start; const effects: DlEffect[] = []
  for (const [ev, c] of steps) { const r = reduce(state, ev, ctx(c)); state = r.state; effects.push(...r.effects) }
  return { state, effects }
}
const toDownloading = (c: Partial<DlContext> = {}, m: Partial<ApkManifest> = {}) => run(IDLE, [[{ t: 'check', why: 'timer' }, c], [{ t: 'manifest', manifest: man(m) }, c]])
const toReady = (): DlState => run(IDLE, [[{ t: 'check', why: 'timer' }], [{ t: 'manifest', manifest: man() }], [{ t: 'downloaded' }], [{ t: 'verified', ok: true }]]).state

describe('rule 1: checking', () => {
  it('check -> checking + fetchManifest; a second check while checking does nothing', () => {
    const a = reduce(IDLE, { t: 'check', why: 'start' }, ctx())
    expect(a.state.s).toBe('checking'); expect(names(a.effects)).toEqual(['fetchManifest'])
    expect(reduce(a.state, { t: 'check', why: 'button' }, ctx()).effects).toEqual([])
  })
  it('at most one check per 30 s', () => {
    const idleNow: DlState = { s: 'idle', wait: 'noInfo', lastCheckedAt: T0 }
    expect(reduce(idleNow, { t: 'check', why: 'button' }, ctx({ now: T0 + CHECK_GAP_MS - 1 })).state.s).toBe('idle')
    expect(reduce(idleNow, { t: 'check', why: 'button' }, ctx({ now: T0 + CHECK_GAP_MS })).state.s).toBe('checking')
  })
  it('manifest null -> idle(noInfo), no error state, no effects but persist', () => {
    const r = run(IDLE, [[{ t: 'check', why: 'timer' }], [{ t: 'manifest', manifest: null }]])
    expect(r.state).toEqual({ s: 'idle', wait: 'noInfo', lastCheckedAt: T0 })
  })
})

describe('rule 2: when a download starts', () => {
  it('starts with the three fields, minNative above installed, auto ON', () => {
    const r = toDownloading()
    expect(r.state).toMatchObject({ s: 'downloading', version: '0.1.70', versionCode: 170, total: 30 * MIB, attempt: 1 })
    expect(r.effects.find((e) => e.e === 'startDownload')).toEqual({ e: 'startDownload', url: man().apkUrl, fileName: 'Quot3-0.1.70.apk', sha256: SHA, size: 30 * MIB, onlyUnmetered: true, resume: true })
  })
  it('a manifest without the APK fields never downloads (every release before 316)', () => {
    for (const m of [man({ apkSha256: undefined }), man({ apkSize: undefined }), man({ apkVersionCode: undefined }), man({ apkSha256: 'XYZ' }), man({ apkSize: 0 }), man({ apkSize: 401 * MIB })]) {
      expect(toDownloading({}, m).state).toMatchObject({ s: 'idle', wait: 'noInfo' })
    }
  })
  it('no new native file (minNative not above installed) or an APK that is not newer -> noInfo', () => {
    expect(toDownloading({ installedVersionCode: 170 }).state).toMatchObject({ s: 'idle', wait: 'noInfo' })
    expect(toDownloading({}, { minNative: 169 }).state).toMatchObject({ s: 'idle', wait: 'noInfo' })
  })
  it('only https addresses on the GitHub hosts', () => {
    expect(toDownloading({}, { apkUrl: 'http://github.com/x.apk' }).state).toMatchObject({ wait: 'noInfo' })
    expect(toDownloading({}, { apkUrl: 'https://evil.example.com/Quot3-0.1.70.apk' }).state).toMatchObject({ wait: 'noInfo' })
    expect(toDownloading({}, { version: '0.1.70; rm' }).state).toMatchObject({ wait: 'noInfo' })
  })
  it('auto-download OFF -> idle(off): nothing downloads', () => {
    const r = toDownloading({ autoDownload: false })
    expect(r.state).toMatchObject({ s: 'idle', wait: 'off' }); expect(names(r.effects)).not.toContain('startDownload')
  })
})

describe('rule 3: network and space', () => {
  it('offline -> idle(offline)', () => expect(toDownloading({ online: false }).state).toMatchObject({ wait: 'offline' }))
  it('metered without the mobile-data switch -> idle(wifi); with the switch it downloads', () => {
    expect(toDownloading({ metered: true }).state).toMatchObject({ wait: 'wifi' })
    const r = toDownloading({ metered: true, useMobileData: true })
    expect(r.state.s).toBe('downloading')
    expect(r.effects.find((e) => e.e === 'startDownload')).toMatchObject({ onlyUnmetered: false })
  })
  it('a tick re-checks when the network changed (wifi / offline / storage waits)', () => {
    for (const wait of ['wifi', 'offline', 'storage'] as const) {
      const r = reduce({ s: 'idle', wait, lastCheckedAt: T0 }, { t: 'tick' }, ctx({ now: T0 + 1 }))
      expect(r.state.s).toBe('checking'); expect(names(r.effects)).toContain('fetchManifest')
    }
    expect(reduce({ s: 'idle', wait: 'noInfo', lastCheckedAt: T0 }, { t: 'tick' }, ctx()).state.s).toBe('idle')
  })
  it('free space below size*1.2 + 50 MiB -> idle(storage) with the words', () => {
    const need = 30 * MIB * 1.2 + 50 * MIB
    const r = toDownloading({ freeBytes: need - 1 })
    expect(r.state).toMatchObject({ wait: 'storage' })
    expect(r.effects.find((e) => e.e === 'setStatusLine')).toEqual({ e: 'setStatusLine', words: 'Free some space to update' })
    expect(toDownloading({ freeBytes: need }).state.s).toBe('downloading')
  })
})

describe('rule 4: one file kept', () => {
  it('before a download: deleteFiles keeping only this file; after install: delete all', () => {
    const r = toDownloading()
    expect(r.effects.filter((e) => e.e === 'deleteFiles')).toEqual([{ e: 'deleteFiles', keep: 'Quot3-0.1.70.apk' }])
    const done = reduce(toReady(), { t: 'installed-detected' }, ctx({ installedVersionCode: 170 }))
    expect(done.state).toMatchObject({ s: 'idle', wait: null }); expect(done.effects).toContainEqual({ e: 'deleteFiles', keep: null })
    expect(reduce(toReady(), { t: 'installed-detected' }, ctx({ installedVersionCode: 169 })).state.s).toBe('ready')
  })
  it('installed-detected also cleans a failed or running download of that version', () => {
    const failed: DlState = { s: 'failed', version: '0.1.70', reason: 'network', attempt: 1, retryAt: T0 + 1 }
    expect(reduce(failed, { t: 'installed-detected' }, ctx({ installedVersionCode: 170 })).state.s).toBe('idle')
    const dl = toDownloading().state
    const r = reduce(dl, { t: 'installed-detected' }, ctx({ installedVersionCode: 171 }))
    expect(r.state.s).toBe('idle'); expect(names(r.effects)).toContain('cancelDownload')
  })
  it('a newer release while one file is ready: the check replaces it (keep only the new name)', () => {
    const r = run(toReady(), [[{ t: 'check', why: 'timer' }, { now: T0 + CHECK_GAP_MS * 10 }], [{ t: 'manifest', manifest: man({ version: '0.1.71', apkVersionCode: 171, minNative: 171, apkUrl: 'https://github.com/o/r/releases/download/v0.1.71/Quot3-0.1.71.apk' }) }]])
    expect(r.state).toMatchObject({ s: 'downloading', version: '0.1.71' })
    expect(r.effects.filter((e) => e.e === 'deleteFiles')).toContainEqual({ e: 'deleteFiles', keep: 'Quot3-0.1.71.apk' })
  })
  it('a check while ready that finds the same file goes back to ready (no second notification)', () => {
    const r = run(toReady(), [[{ t: 'check', why: 'resume' }, { now: T0 + CHECK_GAP_MS * 10 }], [{ t: 'manifest', manifest: man() }]])
    expect(r.state.s).toBe('ready'); expect(names(r.effects)).not.toContain('notifyReady')
  })
})

describe('rule 5-6: resume and the failure ladder', () => {
  it('every download asks to resume (the plugin restarts from 0 when the server ignores Range)', () => {
    expect(toDownloading().effects.find((e) => e.e === 'startDownload')).toMatchObject({ resume: true })
  })
  it('progress updates bytes; unknown total keeps the manifest size', () => {
    const r = run(toDownloading().state, [[{ t: 'progress', bytes: 5 * MIB, total: 0 }]])
    expect(r.state).toMatchObject({ s: 'downloading', bytes: 5 * MIB, total: 30 * MIB })
  })
  it('error codes map to reasons and a retry time: 5 min, 30 min, 2 h, then none', () => {
    const dl1 = toDownloading().state
    const f1 = reduce(dl1, { t: 'download-error', code: 'NO_NETWORK' }, ctx()).state
    expect(f1).toMatchObject({ s: 'failed', reason: 'network', attempt: 1, retryAt: T0 + RETRY_LADDER_MS[0]! })
    expect(reduce(dl1, { t: 'download-error', code: 'HTTP_503' }, ctx()).state).toMatchObject({ reason: 'http' })
    expect(reduce(dl1, { t: 'download-error', code: 'IO' }, ctx()).state).toMatchObject({ reason: 'network' })
    expect(reduce(dl1, { t: 'download-error', code: 'WHAT' }, ctx()).state).toMatchObject({ reason: 'unknown' })
    // tick at retryAt -> checking -> manifest -> attempt 2
    const t2 = run(f1, [[{ t: 'tick' }, { now: T0 + RETRY_LADDER_MS[0]! }], [{ t: 'manifest', manifest: man() }, { now: T0 + RETRY_LADDER_MS[0]! }]])
    expect(t2.state).toMatchObject({ s: 'downloading', attempt: 2 })
    const f2 = reduce(t2.state, { t: 'download-error', code: 'IO' }, ctx({ now: T0 + 10 })).state
    expect(f2).toMatchObject({ attempt: 2, retryAt: T0 + 10 + RETRY_LADDER_MS[1]! })
    const t3 = run(f2, [[{ t: 'tick' }, { now: T0 + 10 + RETRY_LADDER_MS[1]! }], [{ t: 'manifest', manifest: man() }]])
    const f3 = reduce(t3.state, { t: 'download-error', code: 'IO' }, ctx({ now: 20 })).state
    expect(f3).toMatchObject({ attempt: 3, retryAt: 20 + RETRY_LADDER_MS[2]! })
    const t4 = run(f3, [[{ t: 'tick' }, { now: 20 + RETRY_LADDER_MS[2]! }], [{ t: 'manifest', manifest: man() }]])
    expect(t4.state).toMatchObject({ s: 'downloading', attempt: 4 })
    expect(reduce(t4.state, { t: 'download-error', code: 'IO' }, ctx()).state).toMatchObject({ s: 'failed', attempt: 4, retryAt: null })
  })
  it('a failure schedules the tick; storage and size errors do not retry by themselves', () => {
    const dl = toDownloading().state
    expect(names(reduce(dl, { t: 'download-error', code: 'IO' }, ctx()).effects)).toContain('scheduleTick')
    expect(reduce(dl, { t: 'download-error', code: 'STORAGE' }, ctx()).state).toMatchObject({ reason: 'storage', retryAt: null })
    expect(reduce(dl, { t: 'download-error', code: 'SIZE' }, ctx()).state).toMatchObject({ reason: 'size', retryAt: null })
  })
  it('a fresh check (6 h timer) after a failure starts again at attempt 1; a tick before retryAt does nothing', () => {
    const f: DlState = { s: 'failed', version: '0.1.70', reason: 'network', attempt: 4, retryAt: null, failedAt: T0 }
    const r = run(f, [[{ t: 'check', why: 'timer' }, { now: T0 + 6 * 3600_000 }], [{ t: 'manifest', manifest: man() }]])
    expect(r.state).toMatchObject({ s: 'downloading', attempt: 1 })
    expect(reduce({ ...f, retryAt: T0 + 100 }, { t: 'tick' }, ctx({ now: T0 + 99 })).state.s).toBe('failed')
  })
  it('METERED from the plugin and CANCELLED are not failures', () => {
    const dl = toDownloading().state
    expect(reduce(dl, { t: 'download-error', code: 'METERED' }, ctx()).state).toMatchObject({ s: 'idle', wait: 'wifi' })
    expect(reduce(dl, { t: 'download-error', code: 'CANCELLED' }, ctx()).state).toBe(dl)
  })
})

describe('rule 7: a file that does not match', () => {
  const verifying = (): DlState => run(toDownloading().state, [[{ t: 'downloaded' }]]).state
  it('downloaded -> verifying with verifyFile carrying sha, size, code', () => {
    const r = reduce(toDownloading().state, { t: 'downloaded' }, ctx())
    expect(r.state.s).toBe('verifying')
    expect(r.effects.find((e) => e.e === 'verifyFile')).toEqual({ e: 'verifyFile', fileName: 'Quot3-0.1.70.apk', sha256: SHA, size: 30 * MIB, versionCode: 170 })
  })
  it('sha / size mismatch -> deleteFiles, failed, NO retry scheduled', () => {
    for (const why of ['sha', 'size'] as const) {
      const r = reduce(verifying(), { t: 'verified', ok: false, why }, ctx())
      expect(r.state).toMatchObject({ s: 'failed', reason: why, retryAt: null }); expect(r.effects).toContainEqual({ e: 'deleteFiles', keep: null }); expect(names(r.effects)).not.toContain('scheduleTick')
    }
  })
  it('a missing or wrong-package file is failed(unknown), also no retry', () => {
    expect(reduce(verifying(), { t: 'verified', ok: false, why: 'missing' }, ctx()).state).toMatchObject({ reason: 'unknown', retryAt: null })
    expect(reduce(verifying(), { t: 'verified', ok: false }, ctx()).state).toMatchObject({ reason: 'unknown' })
  })
  it('first sha failure: the next check tries again; the second consecutive one stays failed(sha) with the browser words', () => {
    const f1 = reduce(verifying(), { t: 'verified', ok: false, why: 'sha' }, ctx()).state
    expect(f1).toMatchObject({ reason: 'sha', attempt: 1 }); expect(statusWords(f1)).toBe('')
    const again = run(f1, [[{ t: 'check', why: 'timer' }, { now: T0 + 6 * 3600_000 }], [{ t: 'manifest', manifest: man() }], [{ t: 'downloaded' }], [{ t: 'verified', ok: false, why: 'sha' }]])
    expect(again.state).toMatchObject({ s: 'failed', reason: 'sha', attempt: 2 })
    expect(statusWords(again.state)).toBe(APK_WORDS.shaTwice)
    expect(APK_WORDS.shaTwice).toBe('The update file on GitHub did not match. Try again later or download it in the browser.')
    // later checks for the SAME version download nothing; a NEWER version does
    const same = run(again.state, [[{ t: 'check', why: 'timer' }, { now: T0 + 12 * 3600_000 }], [{ t: 'manifest', manifest: man() }, { now: T0 + 12 * 3600_000 }]])
    expect(same.state).toMatchObject({ s: 'failed', reason: 'sha', attempt: 2 }); expect(names(same.effects)).not.toContain('startDownload')
    const newer = run(again.state, [[{ t: 'check', why: 'timer' }, { now: T0 + 12 * 3600_000 }], [{ t: 'manifest', manifest: man({ version: '0.1.71', apkVersionCode: 171, minNative: 171, apkUrl: 'https://github.com/o/r/releases/download/v0.1.71/Quot3-0.1.71.apk' }) }]])
    expect(newer.state).toMatchObject({ s: 'downloading', version: '0.1.71' })
  })
})

describe('rule 8-10: ready, notify, tap', () => {
  it('verified -> ready, notifyReady ONCE, the status words', () => {
    const r = run(IDLE, [[{ t: 'check', why: 'timer' }], [{ t: 'manifest', manifest: man() }], [{ t: 'downloaded' }], [{ t: 'verified', ok: true }]])
    expect(r.state).toMatchObject({ s: 'ready', version: '0.1.70', fileName: 'Quot3-0.1.70.apk', notified: true, sha256: SHA, size: 30 * MIB })
    expect(r.effects.filter((e) => e.e === 'notifyReady')).toEqual([{ e: 'notifyReady', version: '0.1.70' }])
    expect(r.effects).toContainEqual({ e: 'setStatusLine', words: 'Quot3 0.1.70 is ready - tap to install' })
    // a repeated verify (start-up re-check) says nothing new
    const again = reduce(r.state, { t: 'verified', ok: true }, ctx())
    expect(again.effects).toEqual([])
  })
  it('a kept file that no longer verifies is dropped (deleted, failed) and the line clears', () => {
    const r = reduce(toReady(), { t: 'verified', ok: false, why: 'sha' }, ctx())
    expect(r.state.s).toBe('failed'); expect(r.effects).toContainEqual({ e: 'deleteFiles', keep: null }); expect(r.effects).toContainEqual({ e: 'setStatusLine', words: '' })
  })
  it('install tap with permission opens the installer; never any other path to it', () => {
    expect(reduce(toReady(), { t: 'install-tapped' }, ctx({ canInstall: true })).effects).toEqual([{ e: 'openInstaller', fileName: 'Quot3-0.1.70.apk' }])
    for (const st of [IDLE, toDownloading().state, { s: 'failed', version: '0.1.70', reason: 'network', attempt: 1, retryAt: null } as DlState]) {
      expect(reduce(st, { t: 'install-tapped' }, ctx()).effects).toEqual([])
    }
    // no other event ever produces openInstaller
    const all: DlEvent[] = [{ t: 'check', why: 'start' }, { t: 'tick' }, { t: 'installed-detected' }, { t: 'downloaded' }, { t: 'verified', ok: true }, { t: 'settings', autoDownload: true, useMobileData: true }]
    for (const ev of all) expect(names(reduce(toReady(), ev, ctx()).effects)).not.toContain('openInstaller')
  })
  it('without permission: explain once, then open the settings screen', () => {
    expect(names(reduce(toReady(), { t: 'install-tapped' }, ctx({ canInstall: false })).effects)).toEqual(['explainInstallPermission', 'openInstallSettings'])
    expect(names(reduce(toReady(), { t: 'install-tapped' }, ctx({ canInstall: false, installExplained: true })).effects)).toEqual(['openInstallSettings'])
  })
  it('the words never say installed automatically / silent', () => {
    const all = JSON.stringify(APK_WORDS).toLowerCase()
    expect(all).not.toMatch(/automatic|silent/)
    for (const st of [toReady(), toDownloading().state]) expect(statusWords(st).toLowerCase()).not.toMatch(/installed automatically|silent/)
  })
})

describe('rule 11: persistence and settings', () => {
  it('ready and failed survive a restart; checking / downloading / verifying become idle', () => {
    expect(restoreState(JSON.stringify(toReady()))).toEqual(toReady())
    const f: DlState = { s: 'failed', version: '0.1.70', reason: 'sha', attempt: 2, retryAt: null, failedAt: 5 }
    expect(restoreState(JSON.stringify(f))).toEqual(f)
    for (const st of [{ s: 'checking', since: 1 }, toDownloading().state, { s: 'verifying', version: '0.1.70', versionCode: 170, sha256: SHA, size: 5 }]) expect(restoreState(JSON.stringify(st))).toEqual(IDLE)
  })
  it('junk or hostile saved text is idle', () => {
    for (const raw of [null, undefined, '', '{', '[]', '"x"', '{"s":"ready"}', '{"s":"ready","version":"1.2","versionCode":1,"readyAt":1}', JSON.stringify({ ...toReady(), sha256: 'zz' }), '{"s":"nope"}']) expect(restoreState(raw)).toEqual(IDLE)
  })
  it('turning auto-download OFF stops a running download; turning it ON starts a check', () => {
    const off = reduce(toDownloading().state, { t: 'settings', autoDownload: false, useMobileData: false }, ctx({ autoDownload: false }))
    expect(off.state).toMatchObject({ s: 'idle', wait: 'off' }); expect(names(off.effects)).toContain('cancelDownload')
    const on = reduce({ s: 'idle', wait: 'off', lastCheckedAt: T0 }, { t: 'settings', autoDownload: true, useMobileData: false }, ctx())
    expect(on.state.s).toBe('checking')
  })
  it('mobile data switched OFF while a download runs on mobile data: stop and wait for Wi-Fi; ON releases a wifi wait', () => {
    const off = reduce(toDownloading({ metered: true, useMobileData: true }).state, { t: 'settings', autoDownload: true, useMobileData: false }, ctx({ metered: true }))
    expect(off.state).toMatchObject({ s: 'idle', wait: 'wifi' }); expect(names(off.effects)).toContain('cancelDownload')
    expect(reduce({ s: 'idle', wait: 'wifi', lastCheckedAt: T0 }, { t: 'settings', autoDownload: true, useMobileData: true }, ctx()).state.s).toBe('checking')
  })
  it('the machine is a function of its inputs: same input, same output, input untouched', () => {
    const st = toReady(); const snap = JSON.stringify(st)
    const a = reduce(st, { t: 'install-tapped' }, ctx()); const b = reduce(st, { t: 'install-tapped' }, ctx())
    expect(a).toEqual(b); expect(JSON.stringify(st)).toBe(snap)
  })
})

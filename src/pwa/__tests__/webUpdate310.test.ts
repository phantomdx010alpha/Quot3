import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { compareVersions, createWebUpdater, decideWebUpdate, DEFAULT_APP_FEED, fetchManifest, FIRST_CHECK_MS, markAppReady, parseManifest, REPEAT_CHECK_MS, ROLLBACK_NOTE, type UpdaterPort, type WebManifest } from '../native/webUpdate'
import { updateBannerModel, type UpdateHandle } from '../platform/swUpdate'

const SHA = 'ab'.repeat(32)
const manifest = (o: Partial<WebManifest> = {}): WebManifest => ({ format: 1, version: '0.1.67', webUrl: 'https://github.com/o/r/releases/download/v0.1.67/quot3-web-0.1.67.zip', sha256: SHA, minNative: 166, apkUrl: 'https://github.com/o/r/releases/download/v0.1.67/Quot3-0.1.67.apk', schemaMax: 2, notes: 'n', ...o })
const feed = (m: unknown, ok = true): typeof fetch => (async () => ({ ok, status: ok ? 200 : 404, text: async () => (typeof m === 'string' ? m : JSON.stringify(m)) })) as unknown as typeof fetch
const INSTALLED = { version: '0.1.66', versionCode: 166, schemaVersion: 2 }

function fakePort(over: Partial<Omit<UpdaterPort, 'current'>> & { checksum?: string; current?: string } = {}) {
  const calls: string[] = []
  let failHandler: ((b: { version: string }) => void) | null = null
  const port: UpdaterPort = {
    current: async () => ({ version: over.current ?? 'builtin', native: '0.1.66' }),
    download: over.download ?? (async (o) => { calls.push(`download ${o.version} ${o.checksum.slice(0, 4)}`); return { id: 'b1', version: o.version, checksum: over.checksum ?? SHA } }),
    set: async (id) => { calls.push(`set ${id}`) },
    remove: async (id) => { calls.push(`remove ${id}`) },
    notifyAppReady: over.notifyAppReady ?? (async () => { calls.push('ready') }),
    onFailed: (h) => { failHandler = h; return () => { failHandler = null } }
  }
  return { port, calls, fail: (v: string) => failHandler?.({ version: v }) }
}
function mem() { const m = new Map<string, string>(); return { get: (k: string) => m.get(k) ?? null, set: (k: string, v: string) => void m.set(k, v) } }
function updater(m: unknown, p = fakePort(), extra: Record<string, unknown> = {}) {
  const ready: { h: UpdateHandle; version: string }[] = []
  const natives: string[] = []
  const u = createWebUpdater({ port: p.port, fetchFn: feed(m), appInfo: async () => ({ version: '0.1.66', versionCode: 166 }), schemaVersion: async () => 2, store: mem(),
    onReady: (h, i) => ready.push({ h, version: i.version }), onNeedNative: (url) => natives.push(url), ...extra })
  return { u, ready, natives, p }
}

describe('manifest and decision (pure)', () => {
  it('compares versions numerically, not as text', () => {
    expect(compareVersions('0.1.67', '0.1.66')).toBe(1)
    expect(compareVersions('0.1.66', '0.1.66')).toBe(0)
    expect(compareVersions('0.1.9', '0.1.10')).toBe(-1)
    expect(compareVersions('builtin', '0.1.1')).toBeNull()
  })
  it('accepts only the frozen shape; https only; hash lower-cased', () => {
    expect(parseManifest(manifest({ sha256: SHA.toUpperCase() }))?.sha256).toBe(SHA)
    expect(parseManifest({ ...manifest(), format: 2 })).toBeNull()
    expect(parseManifest({ ...manifest(), webUrl: 'http://x/y.zip' })).toBeNull()
    expect(parseManifest({ ...manifest(), sha256: 'abc' })).toBeNull()
    expect(parseManifest({ ...manifest(), minNative: 'x' })).toBeNull()
    expect(parseManifest({ ...manifest(), version: 'latest' })).toBeNull()
    expect(parseManifest(null)).toBeNull()
    expect(parseManifest('text')).toBeNull()
  })
  it('newer downloads; equal and older do not; minNative / schema / skipped version / bad manifest', () => {
    expect(decideWebUpdate(manifest(), INSTALLED).kind).toBe('download')
    expect(decideWebUpdate(manifest({ version: '0.1.66' }), INSTALLED).kind).toBe('up-to-date')
    expect(decideWebUpdate(manifest({ version: '0.1.65' }), INSTALLED).kind).toBe('up-to-date')
    expect(decideWebUpdate(manifest({ minNative: 167 }), INSTALLED)).toEqual({ kind: 'need-native', apkUrl: manifest().apkUrl, version: '0.1.67' })
    expect(decideWebUpdate(manifest({ schemaMax: 1 }), INSTALLED).kind).toBe('schema-refused')
    expect(decideWebUpdate(manifest({ schemaMax: 1 }), { ...INSTALLED, schemaVersion: null }).kind).toBe('download')
    expect(decideWebUpdate(manifest(), INSTALLED, '0.1.67').kind).toBe('up-to-date')
    expect(decideWebUpdate(manifest({ version: '0.1.68' }), INSTALLED, '0.1.67').kind).toBe('download')
    expect(decideWebUpdate(null, INSTALLED).kind).toBe('invalid')
  })
  it('the address is the release feed', () => { expect(DEFAULT_APP_FEED).toBe('https://github.com/phantomdx010alpha/Quot3/releases/latest/download/quot3-web.json') })
})

describe('fetchManifest is quiet', () => {
  it('returns the manifest, or null for 404, bad JSON, wrong shape, offline, timeout', async () => {
    expect((await fetchManifest('u', feed(manifest())))?.version).toBe('0.1.67')
    expect(await fetchManifest('u', feed({}, false))).toBeNull()
    expect(await fetchManifest('u', feed('not json'))).toBeNull()
    expect(await fetchManifest('u', feed({ hello: 1 }))).toBeNull()
    expect(await fetchManifest('u', (async () => { throw new TypeError('offline') }) as unknown as typeof fetch)).toBeNull()
    const hang = ((_u: string, o: { signal: AbortSignal }) => new Promise((_r, rej) => o.signal.addEventListener('abort', () => rej(new Error('aborted'))))) as unknown as typeof fetch
    expect(await fetchManifest('u', hang, 10)).toBeNull()
  })
})

describe('the updater', () => {
  it('newer manifest: downloads with the checksum, verifies, stages, shows the SAME banner text', async () => {
    const t = updater(manifest())
    expect(await t.u.check()).toEqual({ kind: 'staged', version: '0.1.67' })
    expect(t.p.calls).toEqual(['download 0.1.67 abab'])
    expect(t.ready).toHaveLength(1)
    expect(updateBannerModel({ hasUnsavedWork: false }).text).toBe('New version available.')
    expect(t.p.calls).not.toContain('set b1') // nothing is applied by itself
  })
  it('equal and older versions download nothing; the plugin version wins over the APK version', async () => {
    expect((await updater(manifest({ version: '0.1.66' })).u.check()).kind).toBe('up-to-date')
    expect((await updater(manifest({ version: '0.1.65' })).u.check()).kind).toBe('up-to-date')
    const t = updater(manifest(), fakePort({ current: '0.1.67' }))
    expect((await t.u.check()).kind).toBe('up-to-date')
    expect(t.p.calls).toEqual([])
  })
  it('a wrong or missing hash deletes the bundle and shows nothing', async () => {
    for (const checksum of ['cd'.repeat(32), '']) {
      const t = updater(manifest(), fakePort({ checksum }))
      expect(await t.u.check()).toEqual({ kind: 'refused', why: 'bad-hash' })
      expect(t.p.calls).toContain('remove b1')
      expect(t.ready).toHaveLength(0)
    }
    const upper = updater(manifest(), fakePort({ checksum: SHA.toUpperCase() }))
    expect((await upper.u.check()).kind).toBe('staged')
  })
  it('offline, 404, malformed manifest and a failed download are quiet refusals', async () => {
    for (const m of [{}, 'junk']) expect(await updater(m).u.check()).toEqual({ kind: 'refused', why: 'no-manifest' })
    const t = updater(manifest(), fakePort({ download: async () => { throw new Error('network') } }))
    expect(await t.u.check()).toEqual({ kind: 'refused', why: 'download-failed' })
    expect(t.ready).toHaveLength(0)
  })
  it('minNative too high hands over to Phase 311 (no download)', async () => {
    const t = updater(manifest({ minNative: 170 }))
    expect((await t.u.check()).kind).toBe('need-native')
    expect(t.natives).toEqual([manifest().apkUrl])
    expect(t.p.calls).toEqual([])
  })
  it('a database newer than the bundle can read is refused (never downgrade)', async () => {
    const t = updater(manifest({ schemaMax: 1 }))
    expect(await t.u.check()).toEqual({ kind: 'refused', why: 'schema' })
    expect(t.p.calls).toEqual([])
  })
  it('apply is refused with an unsaved bill and allowed after the save', async () => {
    const t = updater(manifest()); await t.u.check()
    const h = t.ready[0]!.h
    let unsaved = true
    expect(h.apply(() => !unsaved)).toBe(false)
    expect(t.p.calls).not.toContain('set b1')
    unsaved = false
    expect(h.apply(() => !unsaved)).toBe(true)
    await Promise.resolve()
    expect(t.p.calls).toContain('set b1')
  })
  it('a check never overlaps another, and the same version is not downloaded twice', async () => {
    let release!: () => void
    const gate = new Promise<void>((r) => { release = r })
    const download = vi.fn(async (o: { version: string }) => { await gate; return { id: 'b1', version: o.version, checksum: SHA } })
    const t = updater(manifest(), fakePort({ download }))
    const first = t.u.check()
    await new Promise((r) => setTimeout(r, 5))
    expect(await t.u.check()).toEqual({ kind: 'busy' })
    release()
    expect((await first).kind).toBe('staged')
    expect((await t.u.check()).kind).toBe('staged')
    expect(download).toHaveBeenCalledTimes(1)
    expect(t.ready).toHaveLength(1)
  })
  it('a bundle that failed to start is not tried again; a higher one is; the note is shown', async () => {
    const store = mem(); const notes: string[] = []
    const p = fakePort()
    const t = updater(manifest(), p, { store, onRollback: (n: string) => notes.push(n) })
    t.u.start()
    p.fail('0.1.67')
    expect(notes).toEqual([ROLLBACK_NOTE])
    expect(ROLLBACK_NOTE).toBe('The update did not start; the previous version was restored.')
    expect((await t.u.check()).kind).toBe('up-to-date')
    const t2 = updater(manifest({ version: '0.1.68' }), fakePort(), { store })
    expect((await t2.u.check()).kind).toBe('staged')
    t.u.stop()
  })
  it('checks 45 s after start and every 6 h; stop clears both', () => {
    const set: { ms: number; kind: string }[] = []; const cleared: unknown[] = []
    const t = updater(manifest(), fakePort(), { setTimer: (_f: () => void, ms: number) => { set.push({ ms, kind: 'once' }); return 1 }, setRepeat: (_f: () => void, ms: number) => { set.push({ ms, kind: 'repeat' }); return 2 }, clearTimer: (x: unknown) => cleared.push(x) })
    t.u.start(); t.u.start()
    expect(set).toEqual([{ ms: FIRST_CHECK_MS, kind: 'once' }, { ms: REPEAT_CHECK_MS, kind: 'repeat' }])
    expect(FIRST_CHECK_MS).toBe(45000); expect(REPEAT_CHECK_MS).toBe(21600000)
    t.u.stop()
    expect(cleared).toEqual([1, 2])
  })
  it('notifyAppReady never throws', async () => {
    expect(await markAppReady({ notifyAppReady: async () => {} })).toBe(true)
    expect(await markAppReady({ notifyAppReady: async () => { throw new Error('x') } })).toBe(false)
  })
})

describe('wiring and boundaries (source scans)', () => {
  const read = (p: string) => readFileSync(p, 'utf8')
  it('webUpdate.ts imports no Capacitor package; the plugin file is the only importer; both are reached lazily', () => {
    expect(read('src/pwa/native/webUpdate.ts')).not.toMatch(/from\s+['"]@(capacitor|capgo)/)
    expect(read('src/pwa/native/updaterPlugin.ts')).toMatch(/from '@capgo\/capacitor-updater'/)
    const app = read('src/pwa/App.tsx')
    expect(app).not.toMatch(/from '\.\/native\/(webUpdate|updaterPlugin)'/)
    expect(app).toContain("import('./native/webUpdate')")
    expect(app).toContain('isNativeApp()')
  })
  it('manual mode only: no cloud method is called', () => {
    const src = read('src/pwa/native/updaterPlugin.ts')
    for (const m of ['.next(', 'getLatest', 'setChannel', 'setUpdateUrl', 'setStatsUrl', 'autoUpdate: true']) expect(src).not.toContain(m)
    expect(read('capacitor.config.ts')).toContain('autoUpdate: false')
  })
})

// @vitest-environment jsdom
import { createElement } from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { createWebUpdater, openApkFile, statusPatch, type UpdaterPort, type WebManifest } from '../native/webUpdate'
import { EMPTY_UPDATE_STATUS, UPDATE_WORDS, getUpdateStatus, resetUpdateStatusForTests, setUpdateActions, setUpdateStatus, updateRows, updateStatusLine, type UpdateStatus } from '../platform/updateStatus'
import { buildProfile, diagnosticsText, type ProfileInput } from '../ui/profileModel'
import { AboutPage } from '../ui/AboutPage'

// Phase 311 (M26): the update status words, the "new app file" prompt, redaction. Fakes only; no phone, no GitHub, no network.
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const SHA = 'ab'.repeat(32)
const manifest = (o: Partial<WebManifest> = {}): WebManifest => ({ format: 1, version: '0.1.67', webUrl: 'https://github.com/o/r/releases/download/v0.1.67/quot3-web-0.1.67.zip', sha256: SHA, minNative: 166, apkUrl: 'https://github.com/o/r/releases/download/v0.1.67/Quot3-0.1.67.apk', schemaMax: 2, notes: 'n', ...o })
const feed = (m: unknown, ok = true): typeof fetch => (async () => ({ ok, status: ok ? 200 : 404, text: async () => JSON.stringify(m) })) as unknown as typeof fetch
const offlineFetch = (async () => { throw new Error('offline') }) as unknown as typeof fetch
const port: UpdaterPort = {
  current: async () => ({ version: 'builtin', native: '0.1.66' }),
  download: async (o) => ({ id: 'b1', version: o.version, checksum: SHA }),
  set: async () => undefined, remove: async () => undefined, notifyAppReady: async () => undefined, onFailed: () => () => undefined
}
const AT = new Date(2026, 11, 2, 14, 5, 0)
function run(fetchFn: typeof fetch, versionCode = 166) {
  const seen: Partial<UpdateStatus>[] = []
  const u = createWebUpdater({ port, fetchFn, appInfo: async () => ({ version: '0.1.66', versionCode }), schemaVersion: async () => 2, store: { get: () => null, set: () => undefined },
    onReady: () => undefined, now: () => AT, onStatus: (p) => { seen.push(p); setUpdateStatus(p) } })
  return { u, seen }
}

afterEach(() => resetUpdateStatusForTests())

describe('status words (pure)', () => {
  const base: UpdateStatus = { ...EMPTY_UPDATE_STATUS, webVersion: '0.1.67', appFileVersion: '0.1.66', nativeLevel: 166 }
  it('up to date', () => {
    expect(updateStatusLine({ ...base, state: 'up-to-date', checkedAt: AT.toISOString() })).toBe('App 0.1.67 (web bundle 0.1.67, app file 0.1.66) - last checked 14:05, up to date')
  })
  it('offline, downloaded, new app file, not checked yet', () => {
    expect(updateStatusLine({ ...base, state: 'offline' })).toBe('App 0.1.67 (web bundle 0.1.67, app file 0.1.66) - Could not check: offline')
    expect(updateStatusLine({ ...base, state: 'downloaded', newVersion: '0.1.68' })).toContain('New version downloaded, reload when ready')
    expect(updateStatusLine({ ...base, state: 'need-native', newVersion: '0.1.68' })).toContain('A new app file is needed')
    expect(updateStatusLine({ ...base, state: 'idle' })).toContain('not checked yet')
  })
})

describe('the two update kinds through the updater', () => {
  it('web bundle found: downloaded words; the app file stays 0.1.66', async () => {
    const { u } = run(feed(manifest()))
    expect((await u.check()).kind).toBe('staged')
    const s = getUpdateStatus()
    expect(s.state).toBe('downloaded')
    expect(updateStatusLine(s)).toBe('App 0.1.66 (web bundle 0.1.66, app file 0.1.66) - New version downloaded, reload when ready')
  })
  it('minNative above the app: "A new app file is needed" with the https apk address', async () => {
    const { u } = run(feed(manifest({ minNative: 167 })))
    expect((await u.check()).kind).toBe('need-native')
    const s = getUpdateStatus()
    expect(s.state).toBe('need-native')
    expect(s.apkUrl).toBe(manifest().apkUrl)
    expect(updateStatusLine(s)).toContain(UPDATE_WORDS.needNative)
  })
  it('up to date records the time; offline says so and never throws', async () => {
    const a = run(feed(manifest({ version: '0.1.66' })))
    await a.u.check()
    expect(updateStatusLine(getUpdateStatus())).toContain('last checked 14:05, up to date')
    const b = run(offlineFetch)
    expect((await b.u.check()).kind).toBe('refused')
    expect(getUpdateStatus().state).toBe('offline')
    expect(updateStatusLine(getUpdateStatus())).toContain('Could not check: offline')
  })
  it('a busy second check does not change the status', () => {
    expect(statusPatch({ kind: 'busy' })).toEqual({})
  })
})

describe('the new app file button', () => {
  it('opens the https address through the browser port; refuses anything else; never throws', async () => {
    const opened: string[] = []
    const ok = await openApkFile('https://github.com/o/r/a.apk', async () => ({ openUrl: async (u: string) => { opened.push(u) } }))
    expect(ok).toBe(true); expect(opened).toEqual(['https://github.com/o/r/a.apk'])
    expect(await openApkFile('http://x/a.apk', async () => ({ openUrl: async (u: string) => { opened.push(u) } }))).toBe(false)
    expect(await openApkFile('javascript:alert(1)', async () => ({ openUrl: async () => undefined }))).toBe(false)
    expect(await openApkFile('https://x/a.apk', async () => { throw new Error('no ports') })).toBe(false)
    expect(opened).toHaveLength(1)
  })
})

describe('profile and diagnostics', () => {
  const input = (over: Partial<ProfileInput> = {}): ProfileInput => ({
    version: '0.1.67', meta: { branchName: 'B', poPrefix: 'P', linked: false, lastExportAt: null },
    seat: { seatNo: 1, flags: { createBills: true, editBills: true, deleteBills: true, seePriceList: true, seePayments: true, seeReports: true } as never, source: 'default' as never, checkedAt: null },
    priceFlags: null, counts: null, storage: null, selfCheck: null, engine: null, company: null, companyDefaultVersion: null, payments: null, writable: true, ...over
  })
  it('the app adds kind, versions, native level and last check; the text stays redacted', () => {
    const st: UpdateStatus = { ...EMPTY_UPDATE_STATUS, state: 'up-to-date', checkedAt: AT.toISOString(), webVersion: '0.1.67', appFileVersion: '0.1.66', nativeLevel: 166 }
    const txt = diagnosticsText(buildProfile(input({ native: true, update: st })))
    expect(txt).toContain('Kind: App')
    expect(txt).toContain('Update status: App 0.1.67 (web bundle 0.1.67, app file 0.1.66) - last checked 14:05, up to date')
    expect(txt).toContain('Native level: 166')
    expect(txt).toContain('Last update check: 14:05')
    // an address that carries a secret-looking token must still be scrubbed by the existing redaction
    const leaked = diagnosticsText(buildProfile(input({ native: true, update: { ...st, state: 'need-native', apkUrl: 'https://x/a.apk?token=sk_live_ABCDEF1234567890ABCDEF' } })))
    expect(leaked).not.toContain('sk_live_ABCDEF1234567890ABCDEF')
  })
  it('the PWA: kind PWA in the diagnostics only; no update rows', () => {
    const v = buildProfile(input())
    expect(v.kind).toBe('PWA')
    expect(diagnosticsText(v)).toContain('Kind: PWA')
    expect(diagnosticsText(v)).not.toContain('Update status')
    expect(updateRows(EMPTY_UPDATE_STATUS, false)).toEqual([])
    expect(v.groups.find((g) => g.id === 'who')!.rows.map((r) => r.label)).toEqual(['Seat', 'Company', 'Branch', 'PO prefix', 'Device', 'App version'])
  })
})

describe('About page', () => {
  let root: Root | null = null
  afterEach(() => { act(() => root?.unmount()); root = null; document.body.innerHTML = '' })
  const mount = (): HTMLElement => {
    const host = document.createElement('div'); document.body.appendChild(host)
    root = createRoot(host)
    act(() => root!.render(createElement(AboutPage, { version: '0.1.67', rows: [] })))
    return host
  }
  it('PWA: no update block at all', () => {
    expect(mount().querySelector('[data-testid="update-status"]')).toBeNull()
  })
  it('app: status line, Check button and (when needed) the new app file button', () => {
    const calls: string[] = []
    setUpdateStatus({ webVersion: '0.1.66', appFileVersion: '0.1.66', nativeLevel: 166 })
    setUpdateActions({ check: () => calls.push('check'), openApk: (u) => calls.push(`apk ${u}`) })
    const host = mount()
    expect(host.querySelector('[data-testid="update-status-line"]')!.textContent).toContain('not checked yet')
    const buttons = (): HTMLButtonElement[] => [...host.querySelectorAll<HTMLButtonElement>('[data-testid="update-status"] button')]
    expect(buttons().map((b) => b.textContent)).toEqual(['Check for updates'])
    act(() => buttons()[0]!.click())
    act(() => setUpdateStatus({ state: 'need-native', newVersion: '0.1.68', apkUrl: 'https://github.com/o/r/a.apk' }))
    expect(host.querySelector('[data-testid="update-status-line"]')!.textContent).toContain('A new app file is needed')
    expect(buttons().map((b) => b.textContent)).toEqual(['Check for updates', 'Download the new app file'])
    act(() => buttons()[1]!.click())
    expect(calls).toEqual(['check', 'apk https://github.com/o/r/a.apk'])
  })
})

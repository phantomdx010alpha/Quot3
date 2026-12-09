// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import config from '../../../capacitor.config'
import { APP_CSP, appIndexHtml, isNativeOnlyChunk, pwaPrecacheFiles } from '../../../vite.pwa.rules'
import { setNativeProbe } from '../native/platform'
import { bytesToBase64, loadNativePorts, setNativePortsForTests, type NativePorts } from '../native/ports'
import { copyText } from '../platform/copyText'
import { detectCapabilities, readBrowserEnv } from '../platform/flags'
import { browserBackEnv, installBackGuard, nativeBackEnv } from '../platform/backButton'
import { browserInstallEnv } from '../platform/installPrompt'
import { registerServiceWorker } from '../platform/swUpdate'
import { browserShareEnv, shareFile } from '../share/shareSheet'
import { browserDownload } from '../ui/SettingsStorage'

const root = resolve(__dirname, '../../..')
const read = (p: string): string => readFileSync(resolve(root, p), 'utf8')

function fakePorts(over: Partial<NativePorts> = {}): NativePorts & { calls: string[]; backHandlers: (() => boolean)[] } {
  const calls: string[] = []
  const backHandlers: (() => boolean)[] = []
  return {
    calls, backHandlers,
    share: async (o) => { calls.push(`share:${o.files?.map((f) => f.name).join(',')}:${o.files?.[0]?.base64}`); return 'shared' },
    saveFile: async (o) => { calls.push(`save:${o.name}:${o.base64}`); return { where: `Documents/${o.name}` } },
    copyText: async (t) => { calls.push(`copy:${t}`) },
    onBack: (h) => { backHandlers.push(h); return () => { calls.push('off') } },
    openUrl: async (u) => { calls.push(`open:${u}`) },
    appInfo: async () => ({ version: '0.1.65', versionCode: 165 }),
    exitApp: async () => { calls.push('exit') },
    ...over
  }
}

afterEach(() => { setNativeProbe(undefined); setNativePortsForTests(undefined); vi.restoreAllMocks() })

describe('Phase 308: ports in the browser', () => {
  it('never load Capacitor outside the app', async () => {
    await expect(loadNativePorts()).rejects.toThrow(/only available in the Android app/)
    expect(read('src/pwa/native/ports.ts')).not.toMatch(/from '@capacitor|import\('@capacitor/)
    expect(read('src/pwa/native/ports.ts')).toMatch(/import\('\.\/capacitorPorts'\)/)
  })
  it('browser seams keep their old behaviour', async () => {
    const clip = vi.fn(async () => undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: clip }, configurable: true })
    await copyText('hello')
    expect(clip).toHaveBeenCalledWith('hello')
    expect(browserInstallEnv()).not.toBeNull()
    expect(browserShareEnv().nav).toBe(navigator)
    const env = browserBackEnv(); const pop = vi.fn(); const off = env.onPop(pop)
    window.dispatchEvent(new PopStateEvent('popstate')); expect(pop).toHaveBeenCalledTimes(1); off()
  })
})

describe('Phase 308: app mode with injected fake ports', () => {
  it('the service worker is not registered', async () => {
    const register = vi.fn(async () => ({}))
    Object.defineProperty(navigator, 'serviceWorker', { value: { register, addEventListener: () => undefined, controller: null }, configurable: true })
    setNativeProbe(() => true)
    expect(await registerServiceWorker(() => undefined)).toBeNull()
    expect(register).not.toHaveBeenCalled()
    setNativeProbe(undefined)
    await registerServiceWorker(() => undefined)
    expect(register).toHaveBeenCalledTimes(1) // the browser still registers
  })
  it('no install prompt and no service-worker flag', () => {
    Object.defineProperty(navigator, 'serviceWorker', { value: {}, configurable: true })
    expect(detectCapabilities(readBrowserEnv(true)).serviceWorker).toBe(true)
    setNativeProbe(() => true)
    expect(browserInstallEnv()).toBeNull()
    const caps = detectCapabilities(readBrowserEnv(true))
    expect(caps.serviceWorker).toBe(false)
    expect(caps.installable).toBe(false)
  })
  it('share goes to the native sheet; cancel is a cancel; save falls back to the Documents folder', async () => {
    const ports = fakePorts(); setNativePortsForTests(ports); setNativeProbe(() => true)
    const env = browserShareEnv()
    const r = await shareFile(env, new Uint8Array([1, 2, 3]), 'Quotation-A.png', 'image/png', 'Quotation A').catch((e) => e)
    expect(r).toMatchObject({ outcome: 'shared', fileName: 'Quotation-A.png' })
    expect(ports.calls[0]).toBe(`share:Quotation-A.png:${bytesToBase64(new Uint8Array([1, 2, 3]))}`)
    setNativePortsForTests(fakePorts({ share: async () => 'cancelled' }))
    expect(await shareFile(browserShareEnv(), new Uint8Array([9]), 'b.pdf', 'application/pdf', 't')).toMatchObject({ outcome: 'cancelled' })
    const p2 = fakePorts(); setNativePortsForTests(p2)
    browserShareEnv().download(new File([new Uint8Array([7])], 'c.pdf', { type: 'application/pdf' }))
    await vi.waitFor(() => expect(p2.calls[0]).toBe(`save:c.pdf:${bytesToBase64(new Uint8Array([7]))}`))
  })
  it('Settings download and copy text use the ports', async () => {
    const ports = fakePorts(); setNativePortsForTests(ports); setNativeProbe(() => true)
    browserDownload(new Blob(['x'], { type: 'application/json' }), 'backup.json')
    await vi.waitFor(() => expect(ports.calls).toContain(`save:backup.json:${btoa('x')}`))
    await copyText('abc')
    expect(ports.calls).toContain('copy:abc')
  })
  it('the Back key: handled presses stay in the app, an unhandled one exits', async () => {
    const ports = fakePorts()
    const handled = vi.fn(() => true)
    const off = installBackGuard(nativeBackEnv(Promise.resolve(ports)), { handleBack: handled })
    await vi.waitFor(() => expect(ports.backHandlers).toHaveLength(1))
    expect(ports.backHandlers[0]!()).toBe(true); expect(handled).toHaveBeenCalledTimes(1); expect(ports.calls).not.toContain('exit')
    handled.mockReturnValue(false)
    ports.backHandlers[0]!()
    await vi.waitFor(() => expect(ports.calls).toContain('exit'))
    off(); expect(ports.calls).toContain('off')
  })
})

describe('Phase 308: build rules', () => {
  it('the CSP allows only self, supabase, the three release hosts, data and blob images', () => {
    const d = Object.fromEntries(APP_CSP.split(';').map((x) => x.trim().split(/\s+/)).map(([k, ...v]) => [k, v]))
    expect(d['default-src']).toEqual(["'self'"]); expect(d['script-src']).toEqual(["'self'"])
    expect(d['img-src']).toEqual(["'self'", 'data:', 'blob:'])
    expect(d['connect-src']).toEqual(["'self'", 'https://*.supabase.co', 'wss://*.supabase.co', 'https://github.com', 'https://objects.githubusercontent.com', 'https://release-assets.githubusercontent.com'])
    expect(d['object-src']).toEqual(["'none'"])
    expect(APP_CSP).not.toMatch(/unsafe-eval|worker-src|manifest-src|\*\s|http:/)
  })
  it('the app index.html has the CSP meta and no manifest link; the PWA one keeps its link', () => {
    const src = read('src/pwa/index.html')
    const html = appIndexHtml(src)
    expect(html).toContain('http-equiv="Content-Security-Policy"'); expect(html).not.toMatch(/manifest/i)
    expect(src).toMatch(/rel="manifest"/)
  })
  it('the precache list drops native-only chunks and never the entry chunk', () => {
    const b = {
      'index.html': { type: 'asset' },
      'assets/index-a.js': { type: 'chunk', isEntry: true, moduleIds: ['/r/src/pwa/main.tsx', '/r/src/pwa/native/platform.ts', '/r/src/pwa/native/ports.ts'] },
      'assets/capacitorPorts-b.js': { type: 'chunk', isEntry: false, moduleIds: ['/r/src/pwa/native/capacitorPorts.ts'] },
      'assets/web-c.js': { type: 'chunk', isEntry: false, moduleIds: ['/r/node_modules/@capacitor/share/dist/esm/web.js'] },
      'assets/openSqlDb-d.js': { type: 'chunk', isEntry: false, moduleIds: ['/r/src/pwa/data/sqlite/openSqlDb.ts', '/r/src/pwa/data/sqlite/schema.ts'] },
      'assets/mixed-e.js': { type: 'chunk', isEntry: false, moduleIds: ['/r/src/pwa/native/x.ts', '/r/src/pwa/ui/Thing.tsx'] }
    } as never
    expect(pwaPrecacheFiles(b)).toEqual(['/index.html', '/assets/index-a.js', '/assets/mixed-e.js'])
    expect(isNativeOnlyChunk({ isEntry: true, moduleIds: ['/r/src/pwa/native/ports.ts'] })).toBe(false)
  })
  it('the vite config wires the app mode and package.json has build:app', () => {
    const v = read('vite.pwa.config.ts')
    expect(v).toContain("mode === 'app'"); expect(v).toContain('dist-app'); expect(v).toContain('__QUOT3_TARGET__')
    expect(JSON.parse(read('package.json')).scripts['build:app']).toBe('vite build --config vite.pwa.config.ts --mode app')
  })
})

describe('Phase 308: Capacitor identity and the Android project', () => {
  it('the frozen identity: no server.url, https://localhost, bundled files, updater in manual mode with empty cloud addresses', () => {
    expect(config).toMatchObject({ appId: 'app.quot3.phone', appName: 'Quot3', webDir: 'dist-app', server: { androidScheme: 'https', hostname: 'localhost' } })
    expect((config.server as Record<string, unknown>).url).toBeUndefined()
    expect(config.plugins?.CapacitorUpdater).toMatchObject({ autoUpdate: false, statsUrl: '', channelUrl: '', updateUrl: '', allowModifyUrl: false, httpsOnly: true })
  })
  it('gradle reads versions from package.json and signing only from environment variables, with no secret in the file', () => {
    const g = read('android/app/build.gradle')
    expect(g).toContain('../../package.json'); expect(g).toContain('vMajor * 10000 + vMinor * 100 + vPatch')
    for (const n of ['ANDROID_KEYSTORE_PATH', 'ANDROID_KEYSTORE_PASSWORD', 'ANDROID_KEY_ALIAS', 'ANDROID_KEY_PASSWORD']) expect(g).toContain(`System.getenv('${n}')`)
    expect(g).not.toMatch(/(storePassword|keyPassword)\s+['"]/)
    expect(g).toContain('versionName pkgVersion')
  })
  it('the manifest: no cloud backup, portrait; permissions as frozen by Phases 308 and 315', () => {
    const m = read('android/app/src/main/AndroidManifest.xml')
    expect(m).toContain('android:allowBackup="false"'); expect(m).toContain('android:screenOrientation="portrait"')
    expect(m.match(/uses-permission android:name="([^"]+)"/g)).toEqual([
      'uses-permission android:name="android.permission.INTERNET"',
      'uses-permission android:name="android.permission.POST_NOTIFICATIONS"',
      'uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES"',
      'uses-permission android:name="android.permission.ACCESS_NETWORK_STATE"',
      'uses-permission android:name="android.permission.SCHEDULE_EXACT_ALARM"' // Phase 315: present only with tools:node="remove"
    ])
  })
  it('the ignore rules keep build output and keystores out of git', () => {
    const g = read('.gitignore')
    for (const x of ['dist-app/', 'android/.gradle/', 'android/local.properties', '*.jks', '*.keystore']) expect(g).toContain(x)
  })
})

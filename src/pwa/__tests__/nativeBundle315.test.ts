import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { setNativeProbe } from '../native/platform'
import { APK_ALLOWED_HOSTS, APK_FILE_NAME, isAllowedApkUrl, loadApkInstaller, setApkInstallerForTests, type ApkInstallerPort } from '../native/apkInstaller'
import { loadNotifications, notificationIdOf, setNotificationsForTests, type NotificationsPort } from '../native/notifications'
import { loadPush, pushBuilt, setPushForTests, type PushPort } from '../native/push'

const root = resolve(__dirname, '../../..')
const read = (p: string): string => readFileSync(resolve(root, p), 'utf8')

afterEach(() => {
  setNativeProbe(undefined)
  setApkInstallerForTests(undefined)
  setNotificationsForTests(undefined)
  setPushForTests(undefined)
})

describe('Phase 315: shims in the browser', () => {
  it('refuse to load any plugin outside the app', async () => {
    await expect(loadApkInstaller()).rejects.toThrow(/only available in the Android app/)
    await expect(loadNotifications()).rejects.toThrow(/only available in the Android app/)
    await expect(loadPush()).rejects.toThrow(/only available in the Android app/)
  })
  it('push needs a build with Firebase: native but unbuilt still refuses', async () => {
    setNativeProbe(() => true)
    expect(pushBuilt()).toBe(false)
    await expect(loadPush()).rejects.toThrow(/no push configuration/)
  })
  it('an injected port is returned as is (tests and Phase 316 / 325 / 326 use this)', async () => {
    const a = { status: async () => ({ online: true, metered: false, freeBytes: 1, canInstall: true, files: [] }) } as unknown as ApkInstallerPort
    const n = { ensureChannels: async () => {} } as unknown as NotificationsPort
    const p = { unregister: async () => {} } as unknown as PushPort
    setApkInstallerForTests(a); setNotificationsForTests(n); setPushForTests(p)
    expect(await loadApkInstaller()).toBe(a)
    expect(await loadNotifications()).toBe(n)
    expect(await loadPush()).toBe(p)
  })
})

describe('Phase 315: the download address and file name rules', () => {
  it('accepts only https on the three GitHub hosts', () => {
    expect(isAllowedApkUrl('https://github.com/o/r/releases/download/v0.1.69/Quot3-0.1.69.apk')).toBe(true)
    expect(isAllowedApkUrl('https://objects.githubusercontent.com/x')).toBe(true)
    expect(isAllowedApkUrl('https://release-assets.githubusercontent.com/x')).toBe(true)
    for (const bad of ['http://github.com/a', 'https://evil.example/a', 'https://github.com.evil.example/a', 'https://api.github.com/a', 'ftp://github.com/a', 'not a url', '']) expect(isAllowedApkUrl(bad), bad).toBe(false)
  })
  it('the file name pattern is strict', () => {
    expect(APK_FILE_NAME.test('Quot3-0.1.69.apk')).toBe(true)
    for (const bad of ['Quot3-0.1.69.apk.part', '../Quot3-0.1.69.apk', 'Quot3-0.1.apk', 'quot3-0.1.69.apk', 'Quot3-0.1.69.apk\n.sh']) expect(APK_FILE_NAME.test(bad), bad).toBe(false)
  })
  it('the Java side uses the same hosts, name pattern and package', () => {
    const j = read('android/app/src/main/java/app/quot3/phone/ApkInstallerPlugin.java')
    const hosts = [...(/ALLOWED_HOSTS = Arrays\.asList\(([^)]*)\)/s.exec(j)?.[1] ?? '').matchAll(/"([^"]+)"/g)].map((m) => m[1])
    expect(hosts).toEqual([...APK_ALLOWED_HOSTS])
    expect(j).toContain('"^Quot3-\\\\d+\\\\.\\\\d+\\\\.\\\\d+\\\\.apk$"')
    expect(j).toContain('"app.quot3.phone"')
    expect(j).toContain('setInstanceFollowRedirects(false)')
    expect(j).toContain('@CapacitorPlugin(name = "ApkInstaller")')
    for (const m of ['status', 'download', 'cancel', 'verify', 'install', 'canRequestInstall', 'openInstallSettings', 'deleteFiles']) expect(j).toContain(`public void ${m}(`)
  })
})

describe('Phase 315: notification ids', () => {
  it('are stable, positive 31-bit integers', () => {
    const a = notificationIdOf('fintray-abc')
    expect(a).toBe(notificationIdOf('fintray-abc'))
    expect(a).not.toBe(notificationIdOf('fintray-abd'))
    for (const t of ['', 'x', 'a'.repeat(500)]) { const n = notificationIdOf(t); expect(Number.isInteger(n) && n >= 0 && n <= 0x7fffffff).toBe(true) }
  })
})

describe('Phase 315: the shared layers never import Capacitor; only the *Plugin files do', () => {
  it('port files are Capacitor-free, plugin files are the only ones that import it', () => {
    for (const f of ['apkInstaller', 'notifications', 'push']) expect(read(`src/pwa/native/${f}.ts`), f).not.toMatch(/from '@capacitor\//)
    expect(read('src/pwa/native/apkInstallerPlugin.ts')).toContain("from '@capacitor/core'")
    expect(read('src/pwa/native/notificationsPlugin.ts')).toContain("from '@capacitor/local-notifications'")
    expect(read('src/pwa/native/pushPlugin.ts')).toContain("from '@capacitor/push-notifications'")
  })
  it('nothing outside src/pwa/native imports the plugin files', () => {
    for (const f of ['src/pwa/main.tsx']) { const t = read(f); expect(t).not.toMatch(/apkInstallerPlugin|notificationsPlugin|pushPlugin/) }
  })
})

describe('Phase 315: the Android project and the repo files', () => {
  it('pins the two plugins exactly (no caret) and the lock agrees', () => {
    const pkg = JSON.parse(read('package.json')) as { dependencies: Record<string, string> }
    expect(pkg.dependencies['@capacitor/push-notifications']).toBe('8.1.3')
    expect(pkg.dependencies['@capacitor/local-notifications']).toBe('8.3.1')
    const lock = JSON.parse(read('package-lock.json')) as { packages: Record<string, { version: string }> }
    expect(lock.packages['node_modules/@capacitor/push-notifications']?.version).toBe('8.1.3')
    expect(lock.packages['node_modules/@capacitor/local-notifications']?.version).toBe('8.3.1')
  })
  it('manifest: permissions, FCM defaults, exact alarms removed, one shared FileProvider with the apk folder', () => {
    const m = read('android/app/src/main/AndroidManifest.xml')
    for (const p of ['POST_NOTIFICATIONS', 'REQUEST_INSTALL_PACKAGES', 'ACCESS_NETWORK_STATE']) expect(m).toContain(`android.permission.${p}`)
    expect(m).toMatch(/SCHEDULE_EXACT_ALARM" tools:node="remove"/)
    expect(m).toContain('xmlns:tools="http://schemas.android.com/tools"')
    expect(m).toContain('com.google.firebase.messaging.default_notification_channel_id')
    expect(m).toContain('android:value="fintray"')
    expect(m).toContain('@drawable/ic_stat_quot3')
    expect(m.match(/androidx\.core\.content\.FileProvider/g)).toHaveLength(1) // a second FileProvider would break the manifest merge
    expect(read('android/app/src/main/res/xml/file_paths.xml')).toContain('<files-path name="apk" path="apk/" />')
    expect(read('android/app/src/main/res/drawable/ic_stat_quot3.xml')).toContain('<vector')
  })
  it('MainActivity registers the own plugin before super.onCreate; both plugins are in the generated Gradle files', () => {
    const a = read('android/app/src/main/java/app/quot3/phone/MainActivity.java')
    expect(a.indexOf('registerPlugin(ApkInstallerPlugin.class)')).toBeGreaterThan(0)
    expect(a.indexOf('registerPlugin(ApkInstallerPlugin.class)')).toBeLessThan(a.indexOf('super.onCreate(savedInstanceState)'))
    const s = read('android/capacitor.settings.gradle'); const b = read('android/app/capacitor.build.gradle')
    for (const n of ['capacitor-push-notifications', 'capacitor-local-notifications']) { expect(s).toContain(`include ':${n}'`); expect(b).toContain(`implementation project(':${n}')`) }
    expect(read('android/app/build.gradle')).toContain("apply plugin: 'com.google.gms.google-services'") // only inside the google-services.json check
  })
  it('capacitor identity unchanged; plugin blocks added', async () => {
    const config = (await import('../../../capacitor.config')).default
    expect(config).toMatchObject({ appId: 'app.quot3.phone', server: { androidScheme: 'https', hostname: 'localhost' } })
    expect(config.plugins?.PushNotifications).toEqual({ presentationOptions: [] })
    expect(config.plugins?.LocalNotifications).toEqual({ smallIcon: 'ic_stat_quot3' })
  })
  it('secrets stay out of git and CI writes the Firebase file only from the secret', () => {
    const g = read('.gitignore')
    expect(g).toMatch(/^android\/app\/google-services\.json$/m); expect(g).toMatch(/^\*service-account\*\.json$/m)
    const wf = read('.github/workflows/release.yml').replace(/\r\n/g, '\n')
    expect(wf).toContain('GOOGLE_SERVICES_JSON: ${{ secrets.GOOGLE_SERVICES_JSON }}')
    expect(wf.indexOf('google-services.json from the secret')).toBeLessThan(wf.indexOf('npm run build:app'))
    expect(wf).toContain('QUOT3_PUSH=1')
    expect(wf).toContain('rm -f android/app/google-services.json')
  })
  it('nativeSince follows the version (no bump in this phase; the owner raises both for RELEASE C)', () => {
    const pkg = JSON.parse(read('package.json')) as { version: string }
    const [ma, mi, pa] = pkg.version.split('.').map(Number) as [number, number, number]
    const native = JSON.parse(read('app-native.json')) as { nativeSince: number }
    expect(native.nativeSince).toBeLessThanOrEqual(ma * 10000 + mi * 100 + pa)
    expect(native.nativeSince).toBeGreaterThanOrEqual(168)
  })
  it('the app build defines the push flag from QUOT3_PUSH only in app mode', () => {
    expect(read('vite.pwa.config.ts')).toContain("__QUOT3_PUSH__: JSON.stringify(app && process.env.QUOT3_PUSH === '1')")
    expect(read('src/pwa/env.d.ts')).toContain('declare const __QUOT3_PUSH__: boolean')
  })
})

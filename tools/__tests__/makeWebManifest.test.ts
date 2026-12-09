import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { buildManifest, checkNativeSince, isNativePath, main, manifestText, nativeDependencyChanged, readSchemaMax, sha256Hex, versionCodeOf } from '../make-web-manifest.mjs'

const SHA = 'a'.repeat(64)
const dirs: string[] = []
afterEach(() => { while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true }) })
function project(over: { version?: string; nativeSince?: number; db?: string } = {}) {
  const d = mkdtempSync(join(tmpdir(), 'q3man-')); dirs.push(d)
  mkdirSync(join(d, 'src/pwa/data'), { recursive: true })
  writeFileSync(join(d, 'package.json'), JSON.stringify({ version: over.version ?? '0.1.66' }))
  writeFileSync(join(d, 'app-native.json'), JSON.stringify({ nativeSince: over.nativeSince ?? 166 }))
  writeFileSync(join(d, 'src/pwa/data/db.ts'), over.db ?? 'export const DB_VERSION = 2\n')
  return d
}

describe('make-web-manifest tool (synthetic files, no network)', () => {
  it('versionCode = major*10000 + minor*100 + patch', () => {
    expect(versionCodeOf('0.1.66')).toBe(166)
    expect(versionCodeOf('0.1.67')).toBe(167)
    expect(versionCodeOf('0.2.0')).toBe(200)
    expect(versionCodeOf('1.0.0')).toBe(10000)
    expect(() => versionCodeOf('0.1')).toThrow()
    expect(() => versionCodeOf('0.1.100')).toThrow()
    expect(() => versionCodeOf('v0.1.66')).toThrow()
  })

  it('builds the manifest in the frozen shape and order', () => {
    const m = buildManifest({ version: '0.1.66', repo: 'o/r', sha256: SHA, minNative: 166, schemaMax: 2, notes: ' two\n lines ' })
    expect(Object.keys(m)).toEqual(['format', 'version', 'webUrl', 'sha256', 'minNative', 'apkUrl', 'schemaMax', 'notes'])
    expect(m).toEqual({ format: 1, version: '0.1.66', webUrl: 'https://github.com/o/r/releases/download/v0.1.66/quot3-web-0.1.66.zip', sha256: SHA, minNative: 166,
      apkUrl: 'https://github.com/o/r/releases/download/v0.1.66/Quot3-0.1.66.apk', schemaMax: 2, notes: 'two lines' })
    const text = manifestText(m)
    expect(text.trimEnd().includes('\n')).toBe(false)
    expect(JSON.parse(text)).toEqual(m)
  })

  it('refuses bad input', () => {
    const ok = { version: '0.1.66', sha256: SHA, minNative: 166, schemaMax: 2 }
    expect(() => buildManifest({ ...ok, sha256: 'ABC' })).toThrow('sha256')
    expect(() => buildManifest({ ...ok, sha256: 'A'.repeat(64) })).toThrow('sha256')
    expect(() => buildManifest({ ...ok, minNative: 167 })).toThrow('minNative')
    expect(() => buildManifest({ ...ok, minNative: 0 })).toThrow('minNative')
    expect(() => buildManifest({ ...ok, schemaMax: 0 })).toThrow('schemaMax')
    expect(() => buildManifest({ ...ok, repo: 'no-slash' })).toThrow('owner/name')
    expect(() => buildManifest({ ...ok, notes: 'x'.repeat(501) })).toThrow('500')
  })

  it('native guard: native files must move nativeSince to the release versionCode', () => {
    expect(isNativePath('android/app/build.gradle')).toBe(true)
    expect(isNativePath('capacitor.config.ts')).toBe(true)
    expect(isNativePath('src/pwa/ui/App.tsx')).toBe(false)
    expect(isNativePath('docs/ANDROID_SIGNING.md')).toBe(false)
    expect(checkNativeSince({ changedFiles: ['src/a.ts'], nativeSince: 166, versionCode: 167 })).toEqual([])
    expect(checkNativeSince({ changedFiles: ['android/app/build.gradle'], nativeSince: 166, versionCode: 167 }).join(' ')).toContain('set it to 167')
    expect(checkNativeSince({ changedFiles: ['android/app/build.gradle'], nativeSince: 167, versionCode: 167 })).toEqual([])
    expect(checkNativeSince({ changedFiles: [], nativeSince: 166, versionCode: 167, depsChanged: true }).join(' ')).toContain('native dependency')
    expect(checkNativeSince({ changedFiles: [], nativeSince: 170, versionCode: 167 }).join(' ')).toContain('higher')
    expect(checkNativeSince({ changedFiles: [], nativeSince: 0, versionCode: 167 }).join(' ')).toContain('whole number')
  })

  it('reads native dependency changes from a package.json diff', () => {
    expect(nativeDependencyChanged('+    "@capacitor/share": "8.0.1",')).toBe(true)
    expect(nativeDependencyChanged('-    "@capgo/capacitor-updater": "8.1.0"')).toBe(true)
    expect(nativeDependencyChanged('+    "@aparajita/capacitor-secure-storage": "8.0.1"')).toBe(true)
    expect(nativeDependencyChanged('+    "version": "0.1.67",\n-    "version": "0.1.66",\n+    "react": "19.0.0"')).toBe(false)
    expect(nativeDependencyChanged('+++ b/package.json\n--- a/package.json')).toBe(false)
  })

  it('schemaMax comes from DB_VERSION', () => {
    expect(readSchemaMax('x\nexport const DB_VERSION = 2\n')).toBe(2)
    expect(() => readSchemaMax('nothing')).toThrow('DB_VERSION')
  })

  it('CLI writes quot3-web.json with the real SHA-256 of the zip and minNative from app-native.json', () => {
    const d = project({ nativeSince: 166 })
    const zip = join(d, 'quot3-web-0.1.66.zip'); const bytes = Buffer.from('fake zip bytes')
    writeFileSync(zip, bytes)
    const out: string[] = []
    expect(main(['--zip', 'quot3-web-0.1.66.zip', '--out', 'quot3-web.json', '--repo', 'o/r'], d, (s) => out.push(s))).toBe(0)
    const m = JSON.parse(readFileSync(join(d, 'quot3-web.json'), 'utf8'))
    expect(m.sha256).toBe(sha256Hex(bytes))
    expect(m.minNative).toBe(166); expect(m.schemaMax).toBe(2); expect(m.version).toBe('0.1.66')
    expect(out.join('\n')).not.toContain(bytes.toString())
  })

  it('Phase 316: apk fields are optional, all-or-none, and the code is versionCodeOf(version)', () => {
    const ok = { version: '0.1.70', repo: 'o/r', sha256: SHA, minNative: 169, schemaMax: 3 }
    expect(Object.keys(buildManifest(ok))).not.toContain('apkSha256')
    const m = buildManifest({ ...ok, apk: { sha256: 'b'.repeat(64), size: 31457280 } })
    expect(m.format).toBe(1)
    expect(Object.keys(m).slice(-3)).toEqual(['apkSha256', 'apkSize', 'apkVersionCode'])
    expect(m.apkVersionCode).toBe(170); expect(m.apkSize).toBe(31457280)
    expect(() => buildManifest({ ...ok, apk: { sha256: 'B'.repeat(64), size: 5 } })).toThrow('apk.sha256')
    expect(() => buildManifest({ ...ok, apk: { sha256: 'b'.repeat(64), size: 0 } })).toThrow('apk.size')
    expect(() => buildManifest({ ...ok, apk: { sha256: 'b'.repeat(64), size: 401 * 1024 * 1024 } })).toThrow('apk.size')
    expect(() => buildManifest({ ...ok, apk: { sha256: 'b'.repeat(64) } as unknown as { sha256: string; size: number } })).toThrow('apk.size')
  })

  it('Phase 316: CLI --apk hashes the real file; a wrongly named apk is refused', () => {
    const d = project({ version: '0.1.70', nativeSince: 169 })
    writeFileSync(join(d, 'quot3-web-0.1.70.zip'), 'zip'); const apk = Buffer.from('fake apk bytes')
    writeFileSync(join(d, 'Quot3-0.1.70.apk'), apk); writeFileSync(join(d, 'other.apk'), 'x')
    const out: string[] = []
    expect(main(['--zip', 'quot3-web-0.1.70.zip', '--out', 'm.json', '--repo', 'o/r', '--apk', 'Quot3-0.1.70.apk'], d, (s) => out.push(s))).toBe(0)
    const m = JSON.parse(readFileSync(join(d, 'm.json'), 'utf8'))
    expect(m.apkSha256).toBe(sha256Hex(apk)); expect(m.apkSize).toBe(apk.length); expect(m.apkVersionCode).toBe(170)
    expect(main(['--zip', 'quot3-web-0.1.70.zip', '--out', 'm2.json', '--apk', 'other.apk'], d, (s) => out.push(s))).toBe(1)
  })

  it('CLI refuses a wrongly named zip', () => {
    const d = project(); writeFileSync(join(d, 'web.zip'), 'x')
    const out: string[] = []
    expect(main(['--zip', 'web.zip'], d, (s) => out.push(s))).toBe(1)
    expect(out.join(' ')).toContain('quot3-web-0.1.66.zip')
  })

  it('CLI native check: exit 0 when fine, 1 when native files changed and nativeSince is old', () => {
    const d = project({ version: '0.1.67', nativeSince: 166 })
    writeFileSync(join(d, 'changed.txt'), 'src/pwa/x.ts\nREADME.md\n')
    expect(main(['--check-native', 'changed.txt'], d, () => {})).toBe(0)
    writeFileSync(join(d, 'changed.txt'), 'src/pwa/x.ts\nandroid/app/build.gradle\n')
    const out: string[] = []
    expect(main(['--check-native', 'changed.txt'], d, (s) => out.push(s))).toBe(1)
    expect(out.join(' ')).toContain('nativeSince')
    writeFileSync(join(d, 'app-native.json'), JSON.stringify({ nativeSince: 167 }))
    expect(main(['--check-native', 'changed.txt'], d, () => {})).toBe(0)
    writeFileSync(join(d, 'changed.txt'), '')
    writeFileSync(join(d, 'deps.diff'), '+    "@capacitor/app": "8.0.0",\n')
    writeFileSync(join(d, 'app-native.json'), JSON.stringify({ nativeSince: 166 }))
    expect(main(['--check-native', 'changed.txt', '--deps-diff', 'deps.diff'], d, () => {})).toBe(1)
  })

  it('the repo files agree: app-native.json, package.json version, db.ts', () => {
    const native = JSON.parse(readFileSync('app-native.json', 'utf8'))
    const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
    expect(native.nativeSince).toBeLessThanOrEqual(versionCodeOf(pkg.version))
    expect(readSchemaMax(readFileSync('src/pwa/data/db.ts', 'utf8'))).toBeGreaterThanOrEqual(1)
  })
})

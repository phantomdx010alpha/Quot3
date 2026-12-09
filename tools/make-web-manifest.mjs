// Phase 309 (M26-8): writes `quot3-web.json` (the app's update manifest) and guards `app-native.json`. Pure Node, NO dependencies.
// CI (android job):  node tools/make-web-manifest.mjs --zip quot3-web-X.Y.Z.zip --out quot3-web.json [--notes "text"]
//                    node tools/make-web-manifest.mjs --check-native <file listing changed paths, one per line>
// Phase 316 (M27-10): `--apk Quot3-X.Y.Z.apk` adds the OPTIONAL `apkSha256` / `apkSize` / `apkVersionCode` (format stays 1).
// Never prints or reads a secret. The manifest is ONE line of JSON and is uploaded to the release LAST.
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { basename, resolve } from 'node:path'

export const MANIFEST_FORMAT = 1
export const DEFAULT_REPO = 'phantomdx010alpha/Quot3'
export const NOTES_MAX = 500
export const APK_SIZE_MAX = 400 * 1024 * 1024

/** `major*10000 + minor*100 + patch` (0.1.66 -> 166, 0.2.0 -> 200). Throws on anything that is not X.Y.Z with minor / patch below 100. */
export function versionCodeOf(version) {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(String(version).trim())
  if (!m) throw new Error(`version "${version}" is not X.Y.Z`)
  const [major, minor, patch] = [Number(m[1]), Number(m[2]), Number(m[3])]
  if (minor > 99 || patch > 99) throw new Error(`version "${version}": minor and patch must be below 100`)
  return major * 10000 + minor * 100 + patch
}

export function sha256Hex(bytes) { return createHash('sha256').update(bytes).digest('hex') }

/** Paths that make an APK different from the one before (M26-8 `minNative` rule). */
export function isNativePath(path) {
  const p = String(path).replace(/\\/g, '/').replace(/^\.\//, '')
  return p.startsWith('android/') || p === 'capacitor.config.ts'
}

/** True when a changed `package.json` line adds, removes or changes a native dependency. `diffText` is `git diff -U0 package.json`. */
export function nativeDependencyChanged(diffText) {
  return String(diffText).split('\n').some((l) => /^[+-]\s*"(@capacitor\/|@capacitor-community\/|@capgo\/|@aparajita\/)/.test(l))
}

/** The CI guard: a release that changed native files must have `nativeSince` equal to its own versionCode. Returns a list of problems. */
export function checkNativeSince({ changedFiles, nativeSince, versionCode, depsChanged = false }) {
  const problems = []
  if (!Number.isInteger(nativeSince) || nativeSince < 1) problems.push('app-native.json: nativeSince must be a whole number')
  else if (nativeSince > versionCode) problems.push(`app-native.json: nativeSince ${nativeSince} is higher than this release's versionCode ${versionCode}`)
  const native = changedFiles.filter(isNativePath)
  if ((native.length > 0 || depsChanged) && nativeSince < versionCode) {
    const what = native.length > 0 ? `native files changed (${native.slice(0, 3).join(', ')}${native.length > 3 ? ', ...' : ''})` : 'a native dependency changed in package.json'
    problems.push(`${what} but nativeSince is ${nativeSince}; set it to ${versionCode} in app-native.json`)
  }
  return problems
}

/** Builds the manifest object. Field order is the contract order. */
export function buildManifest({ version, repo = DEFAULT_REPO, sha256, minNative, schemaMax, notes = '', apk }) {
  if (!/^[0-9a-f]{64}$/.test(sha256)) throw new Error('sha256 must be 64 lower-case hex characters')
  const code = versionCodeOf(version)
  if (!Number.isInteger(minNative) || minNative < 1 || minNative > code) throw new Error(`minNative ${minNative} must be a whole number from 1 to ${code}`)
  if (!Number.isInteger(schemaMax) || schemaMax < 1) throw new Error('schemaMax must be a whole number of at least 1')
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error(`repo "${repo}" is not owner/name`)
  const text = String(notes).replace(/\s+/g, ' ').trim()
  if (text.length > NOTES_MAX) throw new Error(`notes are ${text.length} characters; the limit is ${NOTES_MAX}`)
  const base = `https://github.com/${repo}/releases/download/v${version}`
  const m = { format: MANIFEST_FORMAT, version, webUrl: `${base}/quot3-web-${version}.zip`, sha256, minNative, apkUrl: `${base}/Quot3-${version}.apk`, schemaMax, notes: text }
  if (apk === undefined) return m
  // Phase 316 (M27-10): all three APK fields or none; a half set is refused. The code is always `versionCodeOf(version)`.
  if (typeof apk !== 'object' || apk === null || !/^[0-9a-f]{64}$/.test(apk.sha256 ?? '')) throw new Error('apk.sha256 must be 64 lower-case hex characters')
  if (!Number.isInteger(apk.size) || apk.size < 1 || apk.size > APK_SIZE_MAX) throw new Error(`apk.size must be a whole number from 1 to ${APK_SIZE_MAX}`)
  return { ...m, apkSha256: apk.sha256, apkSize: apk.size, apkVersionCode: code }
}

/** One line of JSON plus a newline. */
export function manifestText(manifest) { return JSON.stringify(manifest) + '\n' }

/** `DB_VERSION` from `src/pwa/data/db.ts` = the highest SQLite schema version this bundle writes (`SQL_SCHEMA_VERSION` equals it). */
export function readSchemaMax(dbTsText) {
  const m = /export const DB_VERSION\s*=\s*(\d+)/.exec(dbTsText)
  if (!m) throw new Error('DB_VERSION not found in src/pwa/data/db.ts')
  return Number(m[1])
}

function arg(argv, name) { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined }

export function main(argv, cwd = process.cwd(), log = console.log) {
  const pkg = JSON.parse(readFileSync(resolve(cwd, 'package.json'), 'utf8'))
  const native = JSON.parse(readFileSync(resolve(cwd, 'app-native.json'), 'utf8'))
  const code = versionCodeOf(pkg.version)
  const check = arg(argv, '--check-native')
  if (check) {
    const changed = readFileSync(resolve(cwd, check), 'utf8').split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
    const dep = arg(argv, '--deps-diff')
    const problems = checkNativeSince({ changedFiles: changed, nativeSince: native.nativeSince, versionCode: code, depsChanged: dep ? nativeDependencyChanged(readFileSync(resolve(cwd, dep), 'utf8')) : false })
    for (const p of problems) log(`ERROR ${p}`)
    if (problems.length === 0) log(`native check ok: nativeSince ${native.nativeSince}, versionCode ${code}`)
    return problems.length === 0 ? 0 : 1
  }
  const zip = arg(argv, '--zip')
  const out = arg(argv, '--out') ?? 'quot3-web.json'
  if (!zip) { log('usage: make-web-manifest.mjs --zip <file> [--out quot3-web.json] [--repo owner/name] [--notes text] [--apk Quot3-X.Y.Z.apk] | --check-native <list>'); return 2 }
  if (basename(zip) !== `quot3-web-${pkg.version}.zip`) { log(`ERROR the zip must be named quot3-web-${pkg.version}.zip`); return 1 }
  const repo = arg(argv, '--repo') ?? process.env.GITHUB_REPOSITORY ?? DEFAULT_REPO
  const schemaMax = readSchemaMax(readFileSync(resolve(cwd, 'src/pwa/data/db.ts'), 'utf8'))
  const apkPath = arg(argv, '--apk')
  let apk
  if (apkPath) {
    if (basename(apkPath) !== `Quot3-${pkg.version}.apk`) { log(`ERROR the apk must be named Quot3-${pkg.version}.apk`); return 1 }
    const bytes = readFileSync(resolve(cwd, apkPath))
    apk = { sha256: sha256Hex(bytes), size: bytes.length }
  }
  const manifest = buildManifest({ version: pkg.version, repo, sha256: sha256Hex(readFileSync(resolve(cwd, zip))), minNative: native.nativeSince, schemaMax, notes: arg(argv, '--notes') ?? '', apk })
  writeFileSync(resolve(cwd, out), manifestText(manifest))
  log(`wrote ${out}: version ${manifest.version}, minNative ${manifest.minNative}, schemaMax ${manifest.schemaMax}, sha256 ${manifest.sha256.slice(0, 12)}...${apk ? `, apk ${apk.size} bytes` : ', no apk fields'}`)
  return 0
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname)) {
  try { process.exitCode = main(process.argv.slice(2)) } catch (e) { console.log(`ERROR ${e instanceof Error ? e.message : e}`); process.exitCode = 1 }
}

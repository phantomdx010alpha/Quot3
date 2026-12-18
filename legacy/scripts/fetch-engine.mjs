// Fetches the SQLite engine binary for the legacy edition (M28-F9, Phase 333). Runs in CI on Node 22 AFTER `npm ci --ignore-scripts`
// (no install script ever runs). Downloads the official better-sqlite3 9.6.0 prebuilt for Electron 22 (ABI electron-v110, win32 x64),
// refuses it unless its SHA-512 equals the value pinned below, and unpacks it into legacy/node_modules/better-sqlite3/build/Release.
// Pure helpers are exported for the unit test; the download only runs when this file is started directly.
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export const ENGINE_VERSION = '9.6.0'
export const ELECTRON_ABI = 'electron-v110' // Electron 22.x
export const ENGINE_FILE = `better-sqlite3-v${ENGINE_VERSION}-${ELECTRON_ABI}-win32-x64.tar.gz`
export const ENGINE_URL = `https://github.com/WiseLibs/better-sqlite3/releases/download/v${ENGINE_VERSION}/${ENGINE_FILE}`
// SHA-512 of the tarball, computed 2026-12-18 from the release asset (1,170,188 bytes; holds build/Release/better_sqlite3.node, a PE32+ x64 DLL).
export const ENGINE_SHA512 = 'e62852a5cbb88c2ca769afa1d42e2ae754a51460e7af886380c917ee28239a2453af9d2836854cc60cc7fd5198b7db8902221c1f8b35c0dbb2bf47e502739fa8'

export function sha512Hex(bytes) {
  return createHash('sha512').update(bytes).digest('hex')
}

/** True only when `bytes` hash to exactly the pinned value. */
export function matchesPin(bytes, pin = ENGINE_SHA512) {
  return sha512Hex(bytes) === pin
}

export function engineDir(legacyRoot) {
  return join(legacyRoot, 'node_modules', 'better-sqlite3')
}

export async function fetchEngine(legacyRoot, { fetchImpl = fetch, extract = extractTarGz, log = console.log } = {}) {
  const dir = engineDir(legacyRoot)
  if (!existsSync(join(dir, 'package.json'))) throw new Error(`better-sqlite3 is not installed in ${dir}; run "npm ci --ignore-scripts" in legacy first`)
  log(`Downloading ${ENGINE_FILE}`)
  const res = await fetchImpl(ENGINE_URL, { redirect: 'follow' })
  if (!res.ok) throw new Error(`Engine download failed: HTTP ${res.status}`)
  const bytes = Buffer.from(await res.arrayBuffer())
  if (!matchesPin(bytes)) throw new Error('Engine download refused: its SHA-512 does not match the pinned value')
  const tmp = mkdtempSync(join(tmpdir(), 'quot3-engine-'))
  try {
    const file = join(tmp, ENGINE_FILE)
    writeFileSync(file, bytes)
    mkdirSync(dir, { recursive: true })
    extract(file, dir)
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
  const node = join(dir, 'build', 'Release', 'better_sqlite3.node')
  if (!existsSync(node)) throw new Error('Engine unpacked but build/Release/better_sqlite3.node is missing')
  log(`Engine ready: ${node}`)
  return node
}

function extractTarGz(file, into) {
  // GNU tar (Git for Windows, first on PATH on the runner) reads "C:\..." as host "C" and fails with "resolve failed".
  // So run tar INSIDE the archive's folder and pass only the bare file name: works with GNU tar and bsdtar alike.
  execFileSync('tar', ['-xzf', basename(file), '-C', into], { stdio: 'inherit', cwd: dirname(file) })
}

const direct = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href
if (direct) {
  const legacyRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
  fetchEngine(legacyRoot).catch((err) => { console.error(String(err && err.message ? err.message : err)); process.exit(1) })
}

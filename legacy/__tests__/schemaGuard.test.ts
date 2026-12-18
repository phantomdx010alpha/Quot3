import { describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync, readFileSync, statSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import Database from 'better-sqlite3'
import { SWAP_MAP } from '../shims/swapMap'
import { applyMigrations, checkDatabaseFile, getUserVersion, isSchemaTooNew, loadMigrations, SchemaTooNewError, SCHEMA_TOO_NEW_MESSAGE } from '../shims/migrate'
import * as orig from '../../src/main/db/migrate'
import { installSchemaGuardHandler, GUARD_TITLE } from '../shims/schemaGuardUi'
import { ENGINE_SHA512, ENGINE_URL, fetchEngine, matchesPin, sha512Hex } from '../scripts/fetch-engine.mjs'

const root = resolve(__dirname, '..', '..')
const MIG = join(root, 'src/main/db/migrations')
const tmp = (): string => mkdtempSync(join(tmpdir(), 'quot3-guard-'))

describe('schema guard (migrate shim)', () => {
  it('is swapped in for db/migrate and exports at least the original names', () => {
    expect(SWAP_MAP['src/main/db/migrate']).toBe('legacy/shims/migrate.ts')
    for (const k of Object.keys(orig)) expect(Object.keys({ applyMigrations, getUserVersion, loadMigrations })).toContain(k)
  })
  it('loads the same migrations as the original, in the same order', () => {
    expect(loadMigrations(MIG)).toEqual(orig.loadMigrations(MIG))
  })
  it('migrates a new database exactly like the original (same user_version and tables)', () => {
    const a = new Database(':memory:'); const b = new Database(':memory:')
    const ma = loadMigrations(MIG)
    expect(applyMigrations(a, ma)).toBe(orig.applyMigrations(b, orig.loadMigrations(MIG)))
    const names = (d: Database.Database): string[] => (d.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all() as { name: string }[]).map((r) => r.name)
    expect(names(a)).toEqual(names(b))
    expect(getUserVersion(a)).toBe(ma.length)
    a.close(); b.close()
  })
  it('refuses a database that is ahead: typed error, plain message, no write', () => {
    const d = new Database(':memory:')
    const ms = loadMigrations(MIG)
    d.pragma(`user_version = ${ms.length + 1}`)
    expect(() => getUserVersion(d)).toThrow(SchemaTooNewError)
    try { applyMigrations(d, ms) } catch (e) { expect(isSchemaTooNew(e)).toBe(true); expect((e as Error).message).toBe(SCHEMA_TOO_NEW_MESSAGE) }
    expect(d.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table'").get()).toEqual({ n: 0 })
    expect(d.pragma('user_version', { simple: true })).toBe(ms.length + 1)
    d.close()
  })
  it('file pre-check never changes the file, passes equal / lower, fails ahead, accepts a missing file', () => {
    const dir = tmp()
    try {
      const known = orig.loadMigrations(MIG).length
      const f = join(dir, 'quot3.db')
      expect(checkDatabaseFile(f, MIG)).toMatchObject({ ok: true, exists: false })
      expect(existsSync(f)).toBe(false)
      const d = new Database(f); d.pragma(`user_version = ${known + 3}`); d.close()
      const before = readFileSync(f); const mt = statSync(f).mtimeMs
      expect(checkDatabaseFile(f, MIG)).toMatchObject({ ok: false, userVersion: known + 3, known })
      expect(readFileSync(f).equals(before)).toBe(true)
      expect(statSync(f).mtimeMs).toBe(mt)
      const g = join(dir, 'ok.db'); const e = new Database(g); e.pragma(`user_version = ${known}`); e.close()
      expect(checkDatabaseFile(g, MIG).ok).toBe(true)
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })
})

describe('schema guard (what the user sees)', () => {
  it('shows the plain message once and quits on the refusal; re-throws anything else', () => {
    let handler: ((r: unknown) => void) | undefined
    const calls: string[] = []
    installSchemaGuardHandler({ on: (_e, fn) => { handler = fn } }, { showErrorBox: (t, c) => calls.push(`${t}|${c}`), exit: (n) => calls.push(`exit${n}`) })
    handler!(new SchemaTooNewError(99, 12))
    expect(calls).toEqual([`${GUARD_TITLE}|${SCHEMA_TOO_NEW_MESSAGE}`, 'exit1'])
    const other = new Error('boom')
    expect(() => handler!(other)).toThrow(other)
    expect(calls).toHaveLength(2)
  })
})

describe('engine fetch script', () => {
  it('pins Electron 22 (electron-v110), win32 x64, 9.6.0 and a 128-hex SHA-512', () => {
    expect(ENGINE_URL).toContain('/v9.6.0/better-sqlite3-v9.6.0-electron-v110-win32-x64.tar.gz')
    expect(ENGINE_SHA512).toMatch(/^[0-9a-f]{128}$/)
    expect(matchesPin(Buffer.from('x'))).toBe(false)
    expect(sha512Hex(Buffer.from('abc'))).toMatch(/^ddaf35a1/)
  })
  it('refuses a download whose hash differs and never unpacks it', async () => {
    const dir = tmp()
    try {
      mkdirSync(join(dir, 'node_modules', 'better-sqlite3'), { recursive: true })
      writeFileSync(join(dir, 'node_modules', 'better-sqlite3', 'package.json'), '{}')
      let extracted = false
      const fetchImpl = (async () => ({ ok: true, status: 200, arrayBuffer: async () => new TextEncoder().encode('not the engine').buffer })) as unknown as typeof fetch
      await expect(fetchEngine(dir, { fetchImpl, extract: () => { extracted = true }, log: () => {} })).rejects.toThrow(/SHA-512/)
      expect(extracted).toBe(false)
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })
  it('reports an HTTP failure and a missing install plainly', async () => {
    const dir = tmp()
    try {
      await expect(fetchEngine(dir, { log: () => {} })).rejects.toThrow(/not installed/)
      mkdirSync(join(dir, 'node_modules', 'better-sqlite3'), { recursive: true })
      writeFileSync(join(dir, 'node_modules', 'better-sqlite3', 'package.json'), '{}')
      const f404 = (async () => ({ ok: false, status: 404 })) as unknown as typeof fetch
      await expect(fetchEngine(dir, { fetchImpl: f404, log: () => {} })).rejects.toThrow(/HTTP 404/)
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })
})

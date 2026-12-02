import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb'
import { afterEach, describe, expect, it } from 'vitest'
import { PhoneDbError, openPhoneDb } from '../data/db'
import { ROWS_PER_BATCH, createCapacitorExec, openCapacitorExec, mapPluginError } from '../data/sqlite/capacitorExec'
import { ensureSqlSchema, readUserVersion, SQL_SCHEMA_VERSION } from '../data/sqlite/schema'
import { createSqlStore } from '../data/sqlite/sqlStore'
import { isNativeApp, setNativeProbe } from '../native/platform'
import { createFakePlugin } from './fakeSqlitePlugin'

;(globalThis as { IDBKeyRange?: unknown }).IDBKeyRange = IDBKeyRange
afterEach(() => {
  setNativeProbe(undefined)
  delete (globalThis as { Capacitor?: unknown }).Capacitor
})

const gate = { assertWritable: () => undefined }
async function open(plugin = createFakePlugin()) {
  const exec = await openCapacitorExec({ name: 't', manager: plugin.manager })
  await ensureSqlSchema(exec)
  return { plugin, exec, store: createSqlStore(exec, gate) }
}

describe('Phase 306: the adapter drives the plugin the way the store needs', () => {
  it('opens UNENCRYPTED, creates the schema and sets user_version', async () => {
    const { plugin, exec } = await open()
    expect(plugin.calls.some((c) => c.method === 'createConnection:false:no-encryption')).toBe(true)
    expect(await readUserVersion(exec)).toBe(SQL_SCHEMA_VERSION)
  })

  it('every statement runs with transaction = false (the store owns begin / commit / rollback)', async () => {
    const { plugin, store } = await open()
    await store.put('drafts', { id: 'a' })
    await store.putMany('drafts', [{ id: 'b' }, { id: 'c' }])
    await store.delete('drafts', 'a')
    await store.clear('meta')
    const flagged = plugin.calls.filter((c) => ['run', 'execute', 'executeSet'].includes(c.method))
    expect(flagged.length).toBeGreaterThan(4)
    expect(flagged.every((c) => c.transaction === false)).toBe(true)
  })

  it('a transaction is one begin and one commit; a plain read is neither', async () => {
    const { plugin, store } = await open()
    plugin.calls.length = 0
    await store.put('drafts', { id: 'a' })
    expect(plugin.calls.map((c) => c.method)).toEqual(['begin', 'run', 'commit'])
    plugin.calls.length = 0
    await store.get('drafts', 'a')
    expect(plugin.calls.map((c) => c.method)).toEqual(['query'])
  })

  it('a throwing transaction rolls everything back (and is rethrown unchanged)', async () => {
    const { plugin, store } = await open()
    const boom = new Error('boom')
    await expect(
      store.transaction(['drafts', 'meta'], 'readwrite', async (tx) => {
        await tx.put('drafts', { id: 'x' })
        await tx.putMany('meta', [{ key: 'k', value: 1 }])
        throw boom
      })
    ).rejects.toBe(boom)
    expect(await store.count('drafts')).toBe(0)
    expect(await store.count('meta')).toBe(0)
    expect(plugin.calls.map((c) => c.method)).toContain('rollback')
  })

  it('putMany of 5,000 rows = ceil(5000 / ROWS_PER_BATCH) executeSet calls inside ONE begin / commit (counted, not timed)', async () => {
    const { plugin, store } = await open()
    plugin.calls.length = 0
    await store.putMany('drafts', Array.from({ length: 5000 }, (_, i) => ({ id: `d${i}` })))
    const sets = plugin.calls.filter((c) => c.method === 'executeSet')
    expect(sets.length).toBe(Math.ceil(5000 / ROWS_PER_BATCH))
    expect(sets.reduce((n, c) => n + (c.rows ?? 0), 0)).toBe(5000)
    expect(plugin.calls.filter((c) => c.method === 'begin').length).toBe(1)
    expect(plugin.calls.filter((c) => c.method === 'commit').length).toBe(1)
    expect(plugin.calls.filter((c) => c.method === 'run').length).toBe(0) // no per-row call
    expect(await store.count('drafts')).toBe(5000)
  })

  it('a chunk that fails after earlier chunks went through leaves nothing (the batch stays all-or-nothing)', async () => {
    const { plugin, store } = await open()
    plugin.failNext('executeSet', new Error('disk full'), /INSERT/, 2) // chunks 1 and 2 pass, chunk 3 fails
    await expect(store.putMany('drafts', Array.from({ length: ROWS_PER_BATCH * 3 }, (_, i) => ({ id: `d${i}` })))).rejects.toMatchObject({ code: 'unavailable' })
    expect(plugin.calls.filter((c) => c.method === 'executeSet').length).toBe(3)
    expect(await store.count('drafts')).toBe(0)
  })

  it('transactions queue: five overlapping increments never interleave, no "already in transaction"', async () => {
    const { store } = await open()
    await store.put('meta', { key: 'n', value: 0 })
    await Promise.all(
      [1, 2, 3, 4, 5].map(() =>
        store.transaction(['meta'], 'readwrite', async (tx) => {
          const cur = await tx.get<{ value: number }>('meta', 'n')
          await tx.put('meta', { key: 'n', value: (cur?.value ?? 0) + 1 })
        })
      )
    )
    expect(await store.get('meta', 'n')).toEqual({ key: 'n', value: 5 })
  })
})

describe('Phase 306: error mapping', () => {
  it('a plugin failure becomes PhoneDbError("unavailable") and keeps the reason', async () => {
    const { plugin, store } = await open()
    plugin.failNext('run', new Error('SQLITE_FULL: database or disk is full'))
    const e = await store.put('drafts', { id: 'a' }).catch((x: unknown) => x)
    expect(e).toBeInstanceOf(PhoneDbError)
    expect((e as PhoneDbError).code).toBe('unavailable')
    expect((e as PhoneDbError).message).toMatch(/SQLITE_FULL/)
    expect(await store.count('drafts')).toBe(0) // the transaction was rolled back
  })
  it('a plain string or object from the plugin is described, a PhoneDbError passes through unchanged', () => {
    expect(mapPluginError('Query failed').message).toMatch(/Query failed/)
    expect(mapPluginError({ code: 7 }).code).toBe('unavailable')
    const mine = new PhoneDbError('read-only', 'x')
    expect(mapPluginError(mine)).toBe(mine)
  })
  it('a connection that cannot be opened is "unavailable", not a crash', async () => {
    await expect(openCapacitorExec({ name: 't', manager: createFakePlugin({ failOpen: new Error('no space left') }).manager })).rejects.toMatchObject({ code: 'unavailable' })
  })
  it('after a WebView reload the existing native connection is re-used, not created twice', async () => {
    const plugin = createFakePlugin()
    await openCapacitorExec({ name: 't', manager: plugin.manager })
    await openCapacitorExec({ name: 't', manager: plugin.manager })
    expect(plugin.calls.filter((c) => c.method.startsWith('createConnection')).length).toBe(1)
  })
})

describe('Phase 306: start-up selection in openPhoneDb', () => {
  it('browser (no native probe): IndexedDB, exactly as before', async () => {
    expect(isNativeApp()).toBe(false)
    const db = await openPhoneDb({ factory: new IDBFactory() })
    await db.store.put('drafts', { id: 'a' })
    expect(await db.store.get('drafts', 'a')).toEqual({ id: 'a' })
  })
  it('an explicit IndexedDB factory means IndexedDB even in the app', async () => {
    setNativeProbe(() => true)
    const plugin = createFakePlugin()
    const db = await openPhoneDb({ factory: new IDBFactory(), manager: plugin.manager })
    await db.store.put('drafts', { id: 'a' })
    expect(plugin.calls).toEqual([])
  })
  it('app (native probe true): SQLite through the plugin, same PhoneDb', async () => {
    setNativeProbe(() => true)
    const plugin = createFakePlugin()
    const writer = { held: true }
    const db = await openPhoneDb({ manager: plugin.manager, writer })
    await db.store.put('drafts', { id: 'a', n: 1 })
    expect(await db.store.get('drafts', 'a')).toEqual({ id: 'a', n: 1 })
    expect(plugin.db('quot3-phone')?.pragma('user_version', { simple: true })).toBe(SQL_SCHEMA_VERSION)
    writer.held = false
    await expect(db.store.put('drafts', { id: 'b' })).rejects.toMatchObject({ code: 'read-only' })
    db.close()
  })
  it('the app opens the SAME database name as the PWA (quot3-phone)', async () => {
    setNativeProbe(() => true)
    const plugin = createFakePlugin()
    await openPhoneDb({ manager: plugin.manager })
    expect(plugin.manager.opened).toEqual(['quot3-phone'])
  })
  it('a database newer than the app: "newer-version" (Update the app) and the connection is closed', async () => {
    setNativeProbe(() => true)
    const plugin = createFakePlugin({ userVersion: 99 })
    const e = await openPhoneDb({ manager: plugin.manager }).catch((x: unknown) => x)
    expect(e).toMatchObject({ code: 'newer-version' })
    expect((e as Error).message).toMatch(/Update the app/)
    expect(plugin.manager.closed).toEqual(['quot3-phone'])
  })
  it('a test can hand over a ready connection (exec) and gets SQLite without any native probe', async () => {
    const { exec } = await open()
    const db = await openPhoneDb({ exec })
    await db.store.put('drafts', { id: 'z' })
    expect(await db.store.count('drafts')).toBe(1)
  })
})

describe('Phase 306: isNativeApp()', () => {
  it('false by default; reads globalThis.Capacitor lazily; a probe wins', () => {
    expect(isNativeApp()).toBe(false)
    ;(globalThis as { Capacitor?: unknown }).Capacitor = { isNativePlatform: () => true }
    expect(isNativeApp()).toBe(true)
    ;(globalThis as { Capacitor?: unknown }).Capacitor = { isNativePlatform: () => false }
    expect(isNativeApp()).toBe(false)
    ;(globalThis as { Capacitor?: unknown }).Capacitor = { isNativePlatform: () => { throw new Error('x') } }
    expect(isNativeApp()).toBe(false)
    setNativeProbe(() => true)
    expect(isNativeApp()).toBe(true)
  })
})

describe('Phase 306: the browser bundle cannot reach Capacitor', () => {
  const PWA = join(__dirname, '..')
  const walk = (dir: string, out: string[] = []): string[] => {
    for (const n of readdirSync(dir)) {
      const p = join(dir, n)
      if (statSync(p).isDirectory()) { if (n !== '__tests__') walk(p, out) } else if (/\.tsx?$/.test(n)) out.push(p)
    }
    return out
  }
  const code = (f: string): string => readFileSync(f, 'utf8').split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n')

  it('no non-test file has a STATIC import of a Capacitor package; the one dynamic import is in capacitorExec.ts', () => {
    const stat: string[] = []
    const dyn: string[] = []
    for (const f of walk(PWA)) {
      const rel = relative(PWA, f).replace(/\\/g, '/')
      const src = code(f)
      if (/(?:^|\n)\s*(?:import|export)\b[^;'"]*?from\s*['"]@(?:capacitor|capacitor-community|capgo|aparajita)\//.test(src) || /(?:^|\n)\s*import\s*['"]@(?:capacitor|capacitor-community)\//.test(src)) stat.push(rel)
      if (/import\(\s*['"]@(?:capacitor|capacitor-community|capgo|aparajita)\//.test(src)) dyn.push(rel)
    }
    // Phase 310: files under `native/` are the native layer (M26-10 rule 2); they are reached only through dynamic import() from outside (webUpdate310 / nativeShims308 scan that).
    expect(stat.filter((f) => !f.startsWith('native/'))).toEqual([])
    expect(dyn.filter((f) => !f.startsWith('native/'))).toEqual(['data/sqlite/capacitorExec.ts'])
  })
  it('db.ts reaches the SQL side only through dynamic import(); platform.ts imports nothing', () => {
    const db = code(join(PWA, 'data/db.ts'))
    expect(db).not.toMatch(/from\s*['"]\.\/sqlite\//)
    expect(db).toMatch(/import\(\s*['"]\.\/sqlite\/openSqlDb['"]\s*\)/)
    expect(code(join(PWA, 'native/platform.ts'))).not.toMatch(/\bimport\b[^\n]*from/)
    expect(code(join(PWA, 'data/sqlite/openSqlDb.ts'))).toMatch(/import\(\s*['"]\.\/capacitorExec['"]\s*\)/)
    expect(code(join(PWA, 'data/sqlite/openSqlDb.ts'))).not.toMatch(/from\s*['"]\.\/capacitorExec['"]/)
  })
})

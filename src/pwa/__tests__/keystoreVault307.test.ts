// @vitest-environment jsdom
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { openPhoneDb, type PhoneDb } from '../data/db'
import { createNodeExec } from '../data/sqlite/nodeExec'
import { sqlDbSize } from '../data/sqlite/openSqlDb'
import { getSetting, resetSetting, setSetting } from '../data/settingsRepo'
import type { KeystorePort } from '../native/keystore'
import { setNativeProbe } from '../native/platform'
import { APP_STORAGE_WORDS, persistBanner, protectionState } from '../platform/protectionState'
import { readStorageHealthFor } from '../platform/storage'
import { createSessionVault, VAULT_BLOB_SETTING, VAULT_KEY_SETTING, VaultError, type VaultData } from '../sync/session'
import { appKeyProvider, browserKeyProvider, KEYSTORE_KEY_NAME } from '../sync/vaultKeys'
import { ProtectionLines } from '../ui/ProtectionLines'
import { SettingsStorage } from '../ui/SettingsStorage'
import { buildProfile, type ProfileInput } from '../ui/profileModel'
import { ALL_SEAT_RIGHTS } from '../../shared/seatRights'

;(globalThis as { IDBKeyRange?: unknown }).IDBKeyRange = IDBKeyRange
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const DATA: VaultData = { supabaseUrl: 'https://example-project.supabase.co', anonKey: 'invented-anon', license: 'Q3-ABCD-EFGH-JKLM', email: 'seat1@example.test', session: null }
const subtle = globalThis.crypto.subtle

/** A stub with the plugin port's three methods, backed by a Map. `calls` records the names used. */
function fakeKeystore(): KeystorePort & { map: Map<string, string>; fail: boolean } {
  const map = new Map<string, string>()
  const o = {
    map, fail: false,
    async get(n: string) { if (o.fail) throw new Error('keystore down'); return map.get(n) ?? null },
    async set(n: string, v: string) { if (o.fail) throw new Error('keystore down'); map.set(n, v) },
    async remove(n: string) { map.delete(n) }
  }
  return o
}
const idb = (): Promise<PhoneDb> => openPhoneDb({ factory: new IDBFactory(), writer: { held: true } })
const appVault = (db: PhoneDb, ks: KeystorePort) => createSessionVault(db, globalThis.crypto, appKeyProvider(ks, subtle))
const browserVault = (db: PhoneDb) => createSessionVault(db, globalThis.crypto, browserKeyProvider(db, subtle))

describe('Phase 307: Keystore-backed vault (fake plugin)', () => {
  it('round trip: a 32-byte key lives in the keystore, the blob in settings, no CryptoKey in settings, and a new start reads it back', async () => {
    const db = await idb(); const ks = fakeKeystore()
    await appVault(db, ks).save(DATA)
    expect(atob(ks.map.get(KEYSTORE_KEY_NAME)!).length).toBe(32)
    expect(await getSetting<unknown>(db, VAULT_KEY_SETTING, null)).toBeNull()
    const blob = await getSetting<{ p?: string; ct: string } | null>(db, VAULT_BLOB_SETTING, null)
    expect(blob?.p).toBe('app')
    expect(JSON.stringify(blob)).not.toContain('example-project')
    expect(await appVault(db, ks).load()).toEqual(DATA) // a fresh provider = a new app start: the key is imported again
  })

  it('the imported key is non-extractable', async () => {
    const ks = fakeKeystore()
    const k = (await appKeyProvider(ks, subtle).get(true))!
    expect(k.extractable).toBe(false)
    await expect(subtle.exportKey('raw', k)).rejects.toThrow()
  })

  it('a damaged blob asks for a new sign-in (null) and is dropped', async () => {
    const db = await idb(); const ks = fakeKeystore()
    await appVault(db, ks).save(DATA)
    const blob = (await getSetting<{ v: 1; iv: string; ct: string; p: 'app' } | null>(db, VAULT_BLOB_SETTING, null))!
    await setSetting(db, VAULT_BLOB_SETTING, { ...blob, ct: btoa('damaged-bytes-damaged-bytes') })
    expect(await appVault(db, ks).load()).toBeNull()
    expect(await getSetting(db, VAULT_BLOB_SETTING, null)).toBeNull()
  })

  it('a lost keystore key also means sign in again, not a crash', async () => {
    const db = await idb(); const ks = fakeKeystore()
    await appVault(db, ks).save(DATA)
    ks.map.clear()
    expect(await appVault(db, ks).load()).toBeNull()
  })

  it('a keystore that cannot be used is reported as unavailable', async () => {
    const db = await idb(); const ks = fakeKeystore()
    await appVault(db, ks).save(DATA)
    ks.fail = true
    await expect(appVault(db, ks).load()).rejects.toMatchObject({ name: 'VaultError', code: 'unavailable' })
    await expect(appVault(db, ks).save(DATA)).rejects.toBeInstanceOf(VaultError)
  })

  it('forget removes the blob and the keystore key', async () => {
    const db = await idb(); const ks = fakeKeystore(); const v = appVault(db, ks)
    await v.save(DATA)
    await v.forget()
    expect(ks.map.size).toBe(0)
    expect(await getSetting(db, VAULT_BLOB_SETTING, null)).toBeNull()
    expect(await v.load()).toBeNull()
  })

  it('a vault written by the browser provider is NOT readable by the app provider, and the other way round', async () => {
    const db = await idb(); const ks = fakeKeystore()
    await browserVault(db).save(DATA)
    expect(await appVault(db, ks).load()).toBeNull() // sign in again
    expect(await getSetting(db, VAULT_BLOB_SETTING, null)).toBeNull()
    await appVault(db, ks).save(DATA)
    expect(await browserVault(db).load()).toBeNull()
  })

  it('the browser provider is unchanged: no marker in the blob, key in settings', async () => {
    const db = await idb()
    await browserVault(db).save(DATA)
    expect((await getSetting<{ p?: string } | null>(db, VAULT_BLOB_SETTING, null))?.p).toBeUndefined()
    expect(await getSetting<unknown>(db, VAULT_KEY_SETTING, null)).toBeTruthy()
    expect(await browserVault(db).load()).toEqual(DATA)
  })

  it('the default provider follows isNativeApp()', async () => {
    const db = await idb()
    try {
      await createSessionVault(db).save(DATA) // browser by default
      expect((await getSetting<{ p?: string } | null>(db, VAULT_BLOB_SETTING, null))?.p).toBeUndefined()
      await resetSetting(db, VAULT_BLOB_SETTING)
    } finally { setNativeProbe(undefined) }
  })

  it('the settings port still rejects a CryptoKey (SQL store)', async () => {
    const exec = createNodeExec()
    const { openSqlPhoneDb } = await import('../data/sqlite/openSqlDb')
    const db = await openSqlPhoneDb({ exec, writer: { held: true } })
    const key = await subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt'])
    await expect(setSetting(db, VAULT_KEY_SETTING, key)).rejects.toThrow(/not JSON-safe/)
    await appVault(db, fakeKeystore()).save(DATA) // the app vault writes only JSON-safe data
    expect(await sqlDbSize(exec)).toBeGreaterThan(0)
    expect(await db.sizeBytes?.()).toBeGreaterThan(0)
    db.close()
  })
})

describe('Phase 307: protection and storage words in app mode', () => {
  const state = protectionState({ health: { persistApiAvailable: true, persisted: false, usageBytes: 1, quotaBytes: 2 }, installed: false, pending: 2, markerLocal: false, markerDb: false })
  let root: Root | null = null
  afterEach(() => { if (root) act(() => root!.unmount()); root = null; document.body.innerHTML = ''; setNativeProbe(undefined) })
  async function show(el: ReturnType<typeof createElement>): Promise<string> {
    const host = document.createElement('div'); document.body.appendChild(host)
    root = createRoot(host)
    await act(async () => { root!.render(el) })
    return host.textContent ?? ''
  }

  it('the browser banner is gone in the app; the unsynced-bills line stays', async () => {
    expect(persistBanner(state, { persistApi: true, canInstall: true })).not.toBeNull()
    expect(persistBanner(state, { persistApi: true, canInstall: true, native: true })).toBeNull()
    const text = await show(createElement(ProtectionLines, { state, linked: true, persistApi: true, canInstall: true, canSync: true, native: true, onAction: () => undefined }))
    expect(text).not.toMatch(/browser|Keep my data|Install/i)
    expect(text).toContain('2 bills are only on this phone yet. Sync now.')
  })

  it('without the flag, ProtectionLines asks isNativeApp()', async () => {
    setNativeProbe(() => true)
    const text = await show(createElement(ProtectionLines, { state, linked: true, persistApi: true, canInstall: true, canSync: true, onAction: () => undefined }))
    expect(text).not.toContain('Keep my data')
    expect(text).toContain('only on this phone')
  })

  it('health in app mode is the database size, never a browser quota', async () => {
    expect(await readStorageHealthFor({}, { sizeBytes: async () => 4096 }, true)).toEqual({ persistApiAvailable: false, persisted: null, usageBytes: 4096, quotaBytes: null })
    expect(await readStorageHealthFor({}, null, true)).toMatchObject({ usageBytes: null })
    const env = { storage: { estimate: async () => ({ usage: 5, quota: 9 }) } }
    expect(await readStorageHealthFor(env, { sizeBytes: async () => 1 }, false)).toMatchObject({ usageBytes: 5, quotaBytes: 9 })
  })

  it('Settings > Storage shows the app words and the database size, no browser lines', async () => {
    setNativeProbe(() => true)
    const exec = createNodeExec()
    const { openSqlPhoneDb } = await import('../data/sqlite/openSqlDb')
    const db = await openSqlPhoneDb({ exec, writer: { held: true } })
    const text = await show(createElement(SettingsStorage, { db, version: 't', storageEnv: {} }))
    expect(text).toContain(APP_STORAGE_WORDS)
    expect(text).toContain('Database size')
    expect(text).not.toMatch(/Kept by the browser|Ask the browser to keep my data/)
    expect(text).not.toMatch(/secure|cannot be lost|encrypted/i)
    db.close()
  })

  it('Settings > Storage in a browser keeps today\'s words', async () => {
    const db = await idb()
    const text = await show(createElement(SettingsStorage, { db, version: 't', storageEnv: { storage: { persisted: async () => false, persist: async () => false } } }))
    expect(text).toContain('Kept by the browser')
    expect(text).toContain('Ask the browser to keep my data')
    expect(text).not.toContain('Database size')
  })

  it('Profile data group: app rows replace the browser rows; browser rows unchanged', () => {
    const base: ProfileInput = {
      version: '0', meta: { branchName: null, poPrefix: null, linked: false, lastExportAt: null },
      seat: { seatNo: null, flags: ALL_SEAT_RIGHTS, source: 'not_linked', checkedAt: null }, priceFlags: null, counts: null,
      storage: { persistApiAvailable: false, persisted: null, usageBytes: 2048, quotaBytes: null }, selfCheck: null, engine: null, company: null, companyDefaultVersion: null, payments: null, writable: true
    }
    const labels = (p: ProfileInput): Record<string, string> => Object.fromEntries(buildProfile(p).groups.find((g) => g.id === 'data')!.rows.map((r) => [r.label, r.value]))
    const app = labels({ ...base, native: true })
    expect(app['Database size']).toBe('2.0 KB')
    expect(app['Where your data is kept']).toBe('Inside this app')
    expect(app).not.toHaveProperty('Storage used')
    expect(app).not.toHaveProperty('Protected from clean-up')
    expect(labels(base)).toHaveProperty('Storage used')
  })
})

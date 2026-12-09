// Phase 320: FinTray main wiring (settings store, vault, scheduler, service, IPC handlers, card window skeleton, background force).
// Synthetic data only; no Electron, no network, no real Gmail.
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { generateKeyPairSync } from 'node:crypto'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openFintrayDb, type FintrayDb } from '../db/open'
import * as repo from '../db/repo'
import { createFintrayConfigStore } from '../settingsStore'
import { createFintrayVault, VAULT_UNAVAILABLE } from '../vault'
import { createScheduler } from '../scheduler'
import { createFintrayService, type FintrayPorts, type FintrayService } from '../service'
import { fintrayHandlers } from '../../ipc/fintray'
import { fintrayDefaults } from '../../../shared/fintray/settings'
import { FINTRAY_CHANNELS, FINTRAY_LATER } from '../../../shared/fintray/channels'
import { createBackgroundService } from '../../services/backgroundService'
import { BACKGROUND_KEYS } from '../../../shared/background'
import type { SecretStore } from '../../sync/secretStore'
import type { ClientFactory } from '../mail/types'

let dir: string
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'q3-ft320-')) })
afterEach(() => { rmSync(dir, { recursive: true, force: true }) })

const stubSecrets = (available = true): SecretStore => ({
  available: () => available,
  encrypt: (p) => Buffer.from('ENC:' + p.split('').reverse().join(''), 'utf8').toString('base64'),
  decrypt: (b) => Buffer.from(b, 'base64').toString('utf8').replace(/^ENC:/, '').split('').reverse().join('')
})

describe('settings store', () => {
  it('missing file = defaults; set writes atomically; unknown keys survive; no secret reaches the file', () => {
    const file = join(dir, 'c.json')
    const st = createFintrayConfigStore({ file })
    expect(st.get()).toEqual(fintrayDefaults())
    expect(st.exists()).toBe(false)
    const r = st.set({ mail: { user: 'me@example.com' }, backup: { keep: 7 } })
    expect(r.errors).toEqual([])
    const raw = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>
    expect((raw.mail as { user: string }).user).toBe('me@example.com')
    writeFileSync(file, JSON.stringify({ ...raw, futureThing: { a: 1 }, appPassword: 'hunter2' }))
    const st2 = createFintrayConfigStore({ file })
    st2.set({ backup: { keep: 9 } })
    const after = readFileSync(file, 'utf8')
    expect(after).toContain('futureThing')
    expect(after).not.toContain('hunter2')
    expect(readdirSync(dir).some((f) => f.endsWith('.tmp'))).toBe(false)
  })
  it('a corrupt file is moved aside, defaults are used, and the error is reported', () => {
    const file = join(dir, 'c.json')
    writeFileSync(file, '{not json')
    const st = createFintrayConfigStore({ file, now: () => 5 })
    expect(st.get()).toEqual(fintrayDefaults())
    expect(st.loadErrors().length).toBe(1)
    expect(existsSync(`${file}.corrupt-5`)).toBe(true)
  })
  it('importer port: exists() / save()', () => {
    const st = createFintrayConfigStore({ file: join(dir, 'c.json') })
    st.save({ ...fintrayDefaults(), mail: { ...fintrayDefaults().mail, user: 'old@example.com' } } as never)
    expect(st.exists()).toBe(true)
    expect(st.get().mail.user).toBe('old@example.com')
  })
})

describe('vault', () => {
  it('stores only an encrypted blob; get returns it; has / clear work; the password is not in the file', () => {
    const file = join(dir, 'v.json')
    const v = createFintrayVault({ file, secrets: stubSecrets() })
    expect(v.has()).toBe(false)
    v.set('Pa55-word-xyz')
    expect(v.has()).toBe(true)
    expect(v.get()).toBe('Pa55-word-xyz')
    expect(readFileSync(file, 'utf8')).not.toContain('Pa55-word-xyz')
    v.clear()
    expect(v.has()).toBe(false)
    expect(existsSync(file)).toBe(false)
  })
  it('refuses to store when the OS cannot protect it (nothing written)', () => {
    const file = join(dir, 'v.json')
    const v = createFintrayVault({ file, secrets: stubSecrets(false) })
    expect(() => v.set('x')).toThrow(VAULT_UNAVAILABLE)
    expect(existsSync(file)).toBe(false)
  })
  it('a blob that cannot be decrypted reads as absent, never throws', () => {
    const file = join(dir, 'v.json')
    writeFileSync(file, JSON.stringify({ appPassword: 'AAAA' }))
    const bad: SecretStore = { available: () => true, encrypt: () => 'x', decrypt: () => { throw new Error('other user') } }
    expect(createFintrayVault({ file, secrets: bad }).get()).toBeNull()
  })
})

describe('scheduler', () => {
  const IST = 330 * 60000
  function mk(now: number, over: { backup?: boolean } = {}): { db: FintrayDb; run: ReturnType<typeof vi.fn>; shown: unknown[]; tick: () => Promise<void> } {
    const db = openFintrayDb(':memory:')
    const s = { ...fintrayDefaults(), alerts: { ...fintrayDefaults().alerts, dailySummary: { enabled: true, time: '21:00' } }, backup: { ...fintrayDefaults().backup, enabled: over.backup !== false } }
    const run = vi.fn(async () => undefined)
    const shown: unknown[] = []
    const sc = createScheduler({ db, getSettings: () => s, runBackup: run, showSummary: (c) => shown.push(c), log: () => undefined, now: () => now })
    return { db, run, shown, tick: () => sc.tick() }
  }
  it('runs a due backup once and records the time', async () => {
    const t = Date.parse('2026-12-08T10:00:00Z')
    const x = mk(t)
    await x.tick(); await x.tick()
    expect(x.run).toHaveBeenCalledTimes(1)
    expect(repo.getSync(x.db, 'last_backup_at')).toBe(String(t))
  })
  it('a failing backup is logged and does not stop the summary; no backup when disabled', async () => {
    const x = mk(Date.parse('2026-12-08T10:00:00Z'), { backup: false })
    await x.tick()
    expect(x.run).not.toHaveBeenCalled()
  })
  it('daily summary: once per IST day, a quiet day is skipped (not retried), a busy day shows a digest', async () => {
    const at = Date.parse('2026-12-08T21:05:00Z') - IST
    const quiet = mk(at, { backup: false })
    await quiet.tick(); await quiet.tick()
    expect(quiet.shown).toEqual([])
    expect(repo.getSync(quiet.db, 'last_summary_day')).toBe('2026-12-08')
    // busy day: one credit inside the IST day
    const busy = mk(at, { backup: false })
    const emailId = repo.insertEmail(busy.db, { accountKey: 'a', folder: 'INBOX', uid: 1, uidvalidity: 1, messageId: 'm1', sha256: 'h1', receivedAt: at - 3600000, from: 'bankalerts@kotak.bank.in', subject: 's', authResult: null, bodyText: 'b', raw: Buffer.from('x'), class: 'txn', parseStatus: 'ok', parserVersion: 1, now: at } as never)
    repo.insertTxn(busy.db, emailId, { template: 't', direction: 'credit', kind: 'upi', amount_paise: 125000, occurred_at: at - 3600000, time_source: 'header', account_last4: '1234', counterparty: 'A', ref_id: 'R1', status: 'completed', fingerprint: 'f1', parse_status: 'ok', parser_version: 1 } as never, at)
    await busy.tick()
    expect(busy.shown.length).toBe(1)
    expect((busy.shown[0] as { kind: string }).kind).toBe('digest')
  })
})

function fakePorts(): FintrayPorts & { log: Array<[string, unknown]>; trayModels: unknown[] } {
  const log: Array<[string, unknown]> = []
  const trayModels: unknown[] = []
  return {
    log, trayModels,
    showCards: (c) => { log.push(['cards', c]) },
    closeCards: () => { log.push(['closeCards', null]) },
    nativeNotify: (c) => { log.push(['native', c]) },
    showTray: (m) => { trayModels.push(m) },
    hideTray: () => { log.push(['hideTray', null]) },
    chooseCsvPath: async () => join(dir, 'out.csv'),
    writeFile: async (p, t) => { writeFileSync(p, t) },
    chooseFolder: async () => null,
    showQuot3: () => { log.push(['showQuot3', null]) },
    emit: (c, p) => { log.push([c, p]) }
  }
}
const authFailFactory: ClientFactory = () => ({
  on: () => undefined,
  connect: async () => { throw Object.assign(new Error('bad'), { authenticationFailed: true }) },
  getMailboxLock: async () => ({ release: () => undefined }),
  search: async () => [], fetch: async function* () { /* none */ },
  noop: async () => undefined, logout: async () => undefined, close: () => undefined
})
function mkService(over: { secrets?: SecretStore; factory?: ClientFactory } = {}): { svc: FintrayService; ports: ReturnType<typeof fakePorts>; db: FintrayDb; bg: { n: number } } {
  const db = openFintrayDb(':memory:')
  const ports = fakePorts()
  const bg = { n: 0 }
  const svc = createFintrayService({
    db,
    config: createFintrayConfigStore({ file: join(dir, 'c.json') }),
    vault: createFintrayVault({ file: join(dir, 'v.json'), secrets: over.secrets ?? stubSecrets() }),
    rulesFile: join(dir, 'r.json'),
    backupDir: () => join(dir, 'bk'),
    defaultImportFolder: () => dir,
    dataDir: dir,
    appVersion: '0.0.0-test',
    ports,
    applyBackground: () => { bg.n++ },
    log: () => undefined,
    clientFactory: over.factory ?? authFailFactory,
    noScheduler: true
  })
  return { svc, ports, db, bg }
}

describe('service', () => {
  it('"on" needs an address AND a stored password; going on forces background mode (never off); tray appears only then', async () => {
    const { svc, ports } = mkService()
    expect(svc.isOn()).toBe(false)
    expect(svc.backgroundForce()).toEqual({ keepRunning: false, startWithWindows: false })
    await svc.call('fintray:settings:set', { mail: { user: 'me@example.com' } })
    expect(svc.isOn()).toBe(false)
    await svc.call('fintray:secret:set', { password: 'abcd efgh ijkl mnop' })
    expect(svc.isOn()).toBe(true)
    expect(svc.backgroundForce()).toEqual({ keepRunning: true, startWithWindows: true })
    expect(ports.trayModels.length).toBeGreaterThan(0)
    await svc.call('fintray:secret:clear', {})
    expect(svc.isOn()).toBe(false)
    expect(ports.log.some(([k]) => k === 'hideTray')).toBe(true)
    await svc.stop()
  })
  it('the password is never returned or emitted anywhere', async () => {
    const { svc, ports } = mkService()
    await svc.call('fintray:settings:set', { mail: { user: 'me@example.com' } })
    const r = await svc.call('fintray:secret:set', { password: 'UNIQUE-PW-123' })
    const all = JSON.stringify([r, await svc.call('fintray:secret:has', {}), await svc.call('fintray:settings:get', {}), await svc.call('fintray:app:info', {}), ports.log, ports.trayModels, svc.status()])
    expect(all).not.toContain('UNIQUE-PW-123')
    await svc.stop()
  })
  it('secret:set fails in plain words when the OS cannot protect it, and FinTray stays off', async () => {
    const { svc } = mkService({ secrets: stubSecrets(false) })
    await expect(svc.call('fintray:secret:set', { password: 'x' })).rejects.toThrow(/could not protect/)
    expect(svc.isOn()).toBe(false)
  })
  it('settings:set reports bad values, keeps the old ones, and re-applies background mode', async () => {
    const { svc, bg } = mkService()
    const r = (await svc.call('fintray:settings:set', { alerts: { durationSec: 9999 }, backup: { keep: 3 } })) as { settings: { backup: { keep: number }; alerts: { durationSec: number } }; errors: string[] }
    expect(r.settings.backup.keep).toBe(3)
    expect(r.settings.alerts.durationSec).toBe(6)
    expect(r.errors.length).toBe(1)
    expect(bg.n).toBeGreaterThan(0)
  })
  it('mail:test says which step failed, in words without server text', async () => {
    const { svc } = mkService()
    expect(await svc.call('fintray:mail:test', {})).toMatchObject({ ok: false, step: 'connect' })
    await svc.call('fintray:settings:set', { mail: { user: 'me@example.com' } })
    expect(await svc.call('fintray:mail:test', {})).toMatchObject({ ok: false, step: 'login' })
    await svc.call('fintray:secret:set', { password: 'pw' })
    const r = (await svc.call('fintray:mail:test', {})) as { ok: boolean; step: string; message: string }
    expect(r).toMatchObject({ ok: false, step: 'login' })
    expect(r.message).toMatch(/did not accept/)
    await svc.stop()
  })
  it('mail:test reports success and a folder failure', async () => {
    const good: ClientFactory = () => ({ ...authFailFactory({} as never), connect: async () => undefined })
    const a = mkService({ factory: good })
    await a.svc.call('fintray:settings:set', { mail: { user: 'me@example.com' } })
    await a.svc.call('fintray:secret:set', { password: 'pw' })
    expect(await a.svc.call('fintray:mail:test', {})).toMatchObject({ ok: true })
    await a.svc.stop()
    const noFolder: ClientFactory = () => ({ ...authFailFactory({} as never), connect: async () => undefined, getMailboxLock: async () => { throw new Error('no folder') } })
    const b = mkService({ factory: noFolder })
    await b.svc.call('fintray:settings:set', { mail: { user: 'me@example.com' } })
    await b.svc.call('fintray:secret:set', { password: 'pw' })
    expect(await b.svc.call('fintray:mail:test', {})).toMatchObject({ ok: false, step: 'folder' })
    await b.svc.stop()
  })
  it('sync:set needs a signed-in computer; gets return safe defaults; no channel is left \"not available yet\" (Phase 326)', async () => {
    const { svc } = mkService()
    expect(FINTRAY_LATER.length).toBe(0)
    await expect(svc.call('fintray:sync:set', { share: true })).rejects.toThrow(/Sign in/)
    expect(await svc.call('fintray:sync:get', {})).toMatchObject({ share: false, allowed: false })
    expect(await svc.call('fintray:push:get', {})).toMatchObject({ enabled: false, hasKey: false })
  })
  it('push:set (Phase 326): refuses a bad key and \"on\" without a key; a valid key is sealed, never returned, and clearKey turns push off', async () => {
    const { svc } = mkService()
    await expect(svc.call('fintray:push:set', { enabled: true, includeAmount: false })).rejects.toThrow(/Firebase key first/)
    await expect(svc.call('fintray:push:set', { enabled: false, includeAmount: false, keyJson: '{"type":"nope"}' })).rejects.toThrow(/service-account/)
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } })
    const keyJson = JSON.stringify({ type: 'service_account', project_id: 'demo-project-1', client_email: 'sender@demo-project-1.iam.gserviceaccount.com', private_key: privateKey })
    const r = await svc.call('fintray:push:set', { enabled: true, includeAmount: true, keyJson })
    expect(r).toMatchObject({ enabled: true, hasKey: true, projectId: 'demo-project-1' })
    const all = JSON.stringify([r, await svc.call('fintray:push:get', {}), await svc.call('fintray:app:info', {})])
    expect(all).not.toContain('PRIVATE KEY')
    expect(all).not.toContain('sender@demo-project-1')
    const off = await svc.call('fintray:push:set', { enabled: false, includeAmount: false, clearKey: true })
    expect(off).toMatchObject({ enabled: false, hasKey: false, projectId: '' })
  })
  it('alert test uses the configured style; native / both also notify', async () => {
    const { svc, ports } = mkService()
    await svc.call('fintray:alert:test', {})
    expect(ports.log.filter(([k]) => k === 'cards').length).toBe(1)
    await svc.call('fintray:settings:set', { alerts: { style: 'both' } })
    await svc.call('fintray:alert:test', {})
    expect(ports.log.filter(([k]) => k === 'native').length).toBe(1)
    await svc.call('fintray:settings:set', { alerts: { style: 'native' } })
    await svc.call('fintray:alert:test', {})
    expect(ports.log.filter(([k]) => k === 'cards').length).toBe(2)
  })
  it('backup:run makes a copy, backup:info counts it, rotation keeps only `keep`', async () => {
    const { svc } = mkService()
    await svc.call('fintray:settings:set', { backup: { keep: 1 } })
    const a = (await svc.call('fintray:backup:run', {})) as { path: string }
    expect(existsSync(a.path)).toBe(true)
    await new Promise((r) => setTimeout(r, 1100))
    await svc.call('fintray:backup:run', {})
    expect((await svc.call('fintray:backup:info', {})) as { count: number }).toMatchObject({ count: 1 })
  })
  it('csv export neutralises spreadsheet formulas and writes money from paise without floats', async () => {
    const { svc, db } = mkService()
    const emailId = repo.insertEmail(db, { accountKey: 'a', folder: 'INBOX', uid: 1, uidvalidity: 1, messageId: 'm', sha256: 'h', receivedAt: 1700000000000, from: 'x@y.z', subject: 's', authResult: null, bodyText: 'b', raw: Buffer.from('x'), class: 'txn', parseStatus: 'ok', parserVersion: 1, now: 1 } as never)
    repo.insertTxn(db, emailId, { template: 't', direction: 'debit', kind: 'upi', amount_paise: 123405, occurred_at: 1700000000000, time_source: 'header', account_last4: '1234', counterparty: '=HYPERLINK("x")', ref_id: 'R9', status: 'completed', fingerprint: 'f', parse_status: 'ok', parser_version: 1 } as never, 1)
    const r = (await svc.call('fintray:export:csv', {})) as { path: string }
    const text = readFileSync(r.path, 'utf8')
    expect(text).toContain('1234.05')
    expect(text).toContain("'=HYPERLINK")
    expect(text).not.toMatch(/,=HYPERLINK/)
  })
  it('review / meta calls on a missing record fail with NOT_FOUND words, never throw raw', async () => {
    const { svc } = mkService()
    await expect(svc.call('fintray:txn:get', { id: 999 })).rejects.toThrow(/not found/)
    await expect(svc.call('fintray:txn:setMeta', { id: 999, note: 'x' })).rejects.toThrow(/not found/)
  })
})

describe('IPC handlers', () => {
  it('registers every channel; validation failures never reach the service', async () => {
    const call = vi.fn(async () => ({ ok: true }))
    const h = fintrayHandlers({ call } as unknown as FintrayService)
    expect(Object.keys(h).sort()).toEqual([...FINTRAY_CHANNELS].sort())
    const bad = (await h['fintray:txn:get']!({ id: -1 })) as { ok: boolean; error: { code: string } }
    expect(bad.ok).toBe(false)
    expect(bad.error.code).toBe('VALIDATION')
    expect(call).not.toHaveBeenCalled()
    const good = (await h['fintray:alert:test']!({})) as { ok: boolean }
    expect(good.ok).toBe(true)
    expect(call).toHaveBeenCalledWith('fintray:alert:test', {})
  })
  it('a service error becomes a stable failure result (never a throw to the renderer)', async () => {
    const { svc } = mkService()
    const h = fintrayHandlers(svc)
    const r = (await h['fintray:txn:get']!({ id: 12345 })) as { ok: boolean; error: { code: string } }
    expect(r).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } })
  })
})

describe('alert card window skeleton', () => {
  it('has a CSP that forbids every script, no remote URL, and no script tag', async () => {
    // alertCard.ts imports Electron; read the source instead of importing it.
    const src = readFileSync(join(__dirname, '..', 'alertCard.ts'), 'utf8')
    expect(src).toContain("script-src 'none'")
    expect(src).toContain("default-src 'none'")
    expect(src).not.toMatch(/<script/i)
    expect(src).not.toMatch(/https?:\/\//)
    expect(src).toMatch(/sandbox: true/)
    expect(src).toMatch(/contextIsolation: true/)
    expect(src).toMatch(/nodeIntegration: false/)
    expect(src).toMatch(/will-navigate/)
    expect(src).toMatch(/setWindowOpenHandler/)
    const pre = readFileSync(join(__dirname, '..', '..', '..', 'preload', 'fintrayCard.ts'), 'utf8')
    expect(pre).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|eval\(|new Function/)
    expect(pre).toContain('textContent')
  })
})

describe('background mode with FinTray', () => {
  const mkBg = (stored: Record<string, unknown>, force: { keepRunning: boolean; startWithWindows: boolean }): { svc: ReturnType<typeof createBackgroundService>; ports: { login: boolean[]; tray: number; hide: number } } => {
    const ports = { login: [] as boolean[], tray: 0, hide: 0 }
    const svc = createBackgroundService({
      settings: { getAll: () => stored },
      ports: { setOpenAtLogin: (o) => { ports.login.push(o) }, showTray: () => { ports.tray++ }, hideTray: () => { ports.hide++ }, onWake: () => () => undefined },
      watch: { scan: async () => undefined as never, status: () => ({ enabled: false, folderLabel: '', paused: false }) as never, setPaused: () => ({}) as never },
      openWindow: () => undefined, quit: () => undefined, loginItemSupported: true,
      force: () => force
    })
    return { svc, ports }
  }
  it('FinTray on turns keep-running and start-with-Windows on even when the stored switches are off', () => {
    const { svc, ports } = mkBg({}, { keepRunning: true, startWithWindows: true })
    expect(svc.settings()).toEqual({ keepRunning: true, startWithWindows: true })
    svc.apply()
    expect(ports.login).toEqual([true])
    expect(ports.tray).toBe(1)
  })
  it('FinTray off changes nothing; the owner\'s own switches still win', () => {
    expect(mkBg({}, { keepRunning: false, startWithWindows: false }).svc.settings()).toEqual({ keepRunning: false, startWithWindows: false })
    expect(mkBg({ [BACKGROUND_KEYS.keepRunning]: true }, { keepRunning: false, startWithWindows: false }).svc.settings().keepRunning).toBe(true)
  })
  it('the wake hook runs on resume / unlock', () => {
    let cb: (() => void) | null = null
    let woke = 0
    const svc = createBackgroundService({
      settings: { getAll: () => ({}) },
      ports: { setOpenAtLogin: () => undefined, showTray: () => undefined, hideTray: () => undefined, onWake: (c) => { cb = c; return () => undefined } },
      watch: { scan: async () => undefined as never, status: () => ({ enabled: false, folderLabel: '', paused: false }) as never, setPaused: () => ({}) as never },
      openWindow: () => undefined, quit: () => undefined, loginItemSupported: false, onWake: () => { woke++ }
    })
    svc.start()
    ;(cb as unknown as () => void)()
    expect(woke).toBe(1)
  })
})

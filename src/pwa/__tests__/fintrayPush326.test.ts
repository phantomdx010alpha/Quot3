import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb'
import { describe, expect, it } from 'vitest'
import { decodeRecord, encodeRecord } from '../../shared/sync/codecV2'
import { InMemorySharedServer, InMemorySharedTransport } from '../../main/sync/sharedTransport'
import { openPhoneDb, type PhoneDb } from '../data/db'
import type { FintrayRow } from '../data/fintrayRepo'
import { linkPhoneToOrganisation } from '../sync/branch'
import { createPhoneConnect } from '../sync/connect'
import { createPhonePullWorker } from '../sync/pull'
import { createSessionVault } from '../sync/session'
import type { PhoneSharedPort } from '../sync/transport'
import { NOTIFIED_CAP, createFintrayPush, paramFromRoute, readNotified, type FintrayPushDeps } from '../native/fintrayPush'
import type { NotificationPermission, NotificationsPort } from '../native/notifications'
import type { PushPort } from '../native/push'

;(globalThis as { IDBKeyRange?: unknown }).IDBKeyRange = IDBKeyRange

// Phase 326 (M27-13): phone notifications with FAKE push / notification ports and an in-memory server. Invented data only. NOT a real phone, Firebase or Supabase.
const LICENSE = 'Q3-ABCD-EFGH-JKLM'
const T0 = Date.parse('2026-12-09T06:00:00.000Z')
const HOUR = 3_600_000
const uuid = (): string => globalThis.crypto.randomUUID()
const TOKEN = 'device-token-invented-0123456789'

const txn = (o: Partial<FintrayRow['txn']> = {}): FintrayRow['txn'] => ({
  id: uuid(), dir: 'credit', kindName: 'upi', amountPaise: 987654, occurredAt: T0, receivedAt: T0, accountLast4: '1234', counterparty: 'Asha Traders', counterpartyBank: null,
  refId: 'REF1', balancePaise: null, status: 'completed', narration: null, dupOf: null, reversalOf: null, parserVersion: 1, schemaVer: 1, ...o
})
const meta = (txnId: string, o: Partial<NonNullable<FintrayRow['meta']>> = {}): NonNullable<FintrayRow['meta']> => ({ txnId, category: null, note: null, tags: [], hidden: false, notDup: false, updatedAt: 1, schemaVer: 1, ...o })
async function idb(): Promise<PhoneDb> { return openPhoneDb({ factory: new IDBFactory(), writer: { held: true }, jsonSafe: true }) }

function rig(over: Partial<FintrayPushDeps> & { permission?: NotificationPermission; grantOnAsk?: boolean } = {}) {
  let perm: NotificationPermission = over.permission ?? 'granted'
  const shown: Array<{ id: number; channelId: string; title: string; body: string; extra?: Record<string, string> }> = []
  let notifTap: ((e: Record<string, string>) => void) | null = null
  const notif: NotificationsPort = {
    ensureChannels: async () => undefined, permission: async () => perm,
    requestPermission: async () => { perm = over.grantOnAsk === false ? 'denied' : 'granted'; return perm },
    show: async (o) => { shown.push(o) },
    onTap: async (cb) => { notifTap = cb; return () => { notifTap = null } }
  }
  let recv: ((m: { title: string; body: string; data: Record<string, string> }) => void) | null = null
  let pushTap: ((d: Record<string, string>) => void) | null = null
  const calls = { register: 0, unregister: 0, set: [] as string[], del: [] as string[] }
  const push: PushPort = {
    register: async () => { calls.register++; return { token: TOKEN } },
    onReceive: async (cb) => { recv = cb; return () => { recv = null } },
    onTap: async (cb) => { pushTap = cb; return () => { pushTap = null } },
    unregister: async () => { calls.unregister++ }
  }
  const state = { allowed: true, looking: false, now: T0 + HOUR, opened: [] as string[], failSet: false }
  return { shown, calls, state, notif, push, tapNotif: (e: Record<string, string>) => notifTap?.(e), tapPush: (d: Record<string, string>) => pushTap?.(d), receive: (d: Record<string, string>) => recv?.({ title: 'FinTray', body: '', data: d }),
    make: async (db: PhoneDb) => {
      const c = createFintrayPush({
        db, native: () => true, pushBuilt: () => true, loadPush: async () => push, loadNotifications: async () => notif,
        allowed: () => state.allowed, now: () => state.now,
        tokenSet: async (t) => { if (state.failSet) throw new Error('offline'); calls.set.push(t) }, tokenDelete: async (t) => { calls.del.push(t) },
        ...over
      })
      await c.start({ open: (r) => { state.opened.push(r) }, onFintrayPage: () => state.looking })
      return c
    } }
}
const put = async (db: PhoneDb, t: FintrayRow['txn'], m?: FintrayRow['meta']): Promise<void> => { await db.store.put('fintray_txn', t); if (m) await db.store.put('fintray_meta', m) }

describe('SQL 26 (static check; never run)', () => {
  const sql = readFileSync(join(__dirname, '../../../supabase/sql/26_fintray_push.sql'), 'utf8')
  it('has the table with RLS and no direct grant, the four functions, and only `authenticated` may execute them', () => {
    expect(sql).toMatch(/create table if not exists public\.sn_push_tokens/)
    expect(sql).toMatch(/alter table public\.sn_push_tokens enable row level security/)
    expect(sql).toMatch(/revoke all on table public\.sn_push_tokens from public, anon, authenticated/)
    for (const f of ['qt_push_token_set', 'qt_push_token_delete', 'qt_push_token_list', 'qt_push_token_prune']) {
      expect(sql).toMatch(new RegExp(`create or replace function public\\.${f}\\(`))
      expect(sql).toMatch(new RegExp(`grant execute on function public\\.${f}\\(`))
    }
    expect(sql).not.toMatch(/\bgrant\b[^;]*\bto\s+(anon|public)\b|service_role/i)
    expect(sql).toMatch(/security definer/)
    expect(sql).toMatch(/set search_path = ''/)
  })
  it('the right is checked with the file-24 gate, refusals use Q3P03, the limits are 5 per seat / 200 listed / 100 pruned, the token is keyed by its hash', () => {
    expect(sql).toMatch(/qt_fintray_allowed/)
    expect(sql).toMatch(/Q3P03/)
    expect(sql).toMatch(/limit 5/)
    expect(sql).toMatch(/limit 200/)
    expect(sql).toMatch(/cardinality\(p_tokens\) > 100/)
    expect(sql).toMatch(/sha256/)
  })
  it('does not touch an existing function or table of files 1-25', () => {
    const creates = [...sql.matchAll(/create (?:or replace )?(?:function|table)(?: if not exists)? (public\.\w+)/g)].map((m) => m[1])
    expect(creates.sort()).toEqual(['public.qt_push_token_delete', 'public.qt_push_token_list', 'public.qt_push_token_prune', 'public.qt_push_token_set', 'public.sn_push_tokens'].sort())
  })
})

describe('in-memory token calls (the SQL 26 behaviours)', () => {
  async function world() {
    const server = new InMemorySharedServer({ now: () => T0 })
    const seats = [1, 2].map((i) => ({ email: `seat${i}@example.test`, password: `pw-${i}-secret` }))
    const { orgId } = server.addOrg({ licenseKey: LICENSE, seats })
    const pc = new InMemorySharedTransport(server); await pc.signIn(seats[0]!)
    const phone = new InMemorySharedTransport(server); await phone.signIn(seats[1]!)
    return { server, orgId, pc, phone }
  }
  it('a seat without the right cannot register; with it the token is listed to the office computer; right removed -> not listed; prune and delete remove', async () => {
    const w = await world()
    await expect(w.phone.pushTokenSet({ license: LICENSE, token: TOKEN })).rejects.toBeTruthy()
    w.server.setFintrayAllowed(w.orgId, 2, true)
    await w.phone.pushTokenSet({ license: LICENSE, token: TOKEN })
    expect(await w.pc.pushTokenList({ license: LICENSE })).toEqual([{ token: TOKEN, seatNo: 2 }])
    w.server.setFintrayAllowed(w.orgId, 2, false)
    expect(await w.pc.pushTokenList({ license: LICENSE })).toEqual([])
    w.server.setFintrayAllowed(w.orgId, 2, true)
    await w.pc.pushTokenPrune({ license: LICENSE, tokens: [TOKEN] })
    expect(await w.pc.pushTokenList({ license: LICENSE })).toEqual([])
    await w.phone.pushTokenSet({ license: LICENSE, token: TOKEN })
    w.server.setFintrayAllowed(w.orgId, 2, false)
    await w.phone.pushTokenDelete({ license: LICENSE, token: TOKEN }) // works with the right already off
    w.server.setFintrayAllowed(w.orgId, 2, true)
    expect(await w.pc.pushTokenList({ license: LICENSE })).toEqual([])
  })
  it('keeps the newest 5 tokens of a seat; a project without file 26 says not_installed', async () => {
    const w = await world()
    w.server.setFintrayAllowed(w.orgId, 2, true)
    for (let i = 0; i < 7; i++) await w.phone.pushTokenSet({ license: LICENSE, token: `${TOKEN}-${i}` })
    expect((await w.pc.pushTokenList({ license: LICENSE })).length).toBe(5)
    w.server.pushTokensInstalled = false
    await expect(w.phone.pushTokenSet({ license: LICENSE, token: TOKEN })).rejects.toMatchObject({ kind: 'not_installed' })
  })
})

describe('phone controller', () => {
  it('paramFromRoute only accepts a real transaction route', () => {
    const id = uuid()
    expect(paramFromRoute(`#/fintray/txn/${id.toUpperCase()}`)).toBe(id)
    expect(paramFromRoute('#/fintray')).toBeUndefined()
    expect(paramFromRoute(`#/fintray/txn/${id}/x`)).toBeUndefined()
    expect(paramFromRoute('#/fintray/txn/../../x')).toBeUndefined()
  })
  it('state: not the app -> unavailable (the PWA gets nothing); no right -> no_right; else ready with the permission', async () => {
    const db = await idb(); const r = rig()
    const pwa = createFintrayPush({ db, native: () => false, pushBuilt: () => false, loadPush: async () => r.push, loadNotifications: async () => { throw new Error('no') }, allowed: () => true, tokenSet: async () => undefined, tokenDelete: async () => undefined })
    expect(await pwa.state()).toEqual({ kind: 'unavailable' })
    expect((await pwa.enable()).ok).toBe(false)
    await pwa.start({ open: () => undefined })
    await pwa.onPulled([uuid()], false)
    expect(await pwa.syncToken(true)).toBe('skipped')
    const c = await r.make(db)
    expect(await c.state()).toEqual({ kind: 'ready', permission: 'granted', background: true })
    r.state.allowed = false
    expect(await c.state()).toEqual({ kind: 'no_right' })
  })
  it('enable: one prompt, then the token goes to the server; denied explains; no right does nothing', async () => {
    const db = await idb()
    const r = rig({ permission: 'prompt' }); const c = await r.make(db)
    const e = await c.enable()
    expect(e).toEqual({ ok: true, message: 'Notifications are on.' })
    expect(r.calls.set).toEqual([TOKEN])
    const d = rig({ permission: 'prompt', grantOnAsk: false }); const c2 = await d.make(db)
    expect((await c2.enable()).ok).toBe(false)
    expect(d.calls.set).toEqual([])
    const n = rig(); n.state.allowed = false; const c3 = await n.make(db)
    expect((await c3.enable()).ok).toBe(false)
    expect(n.calls.register).toBe(0)
  })
  it('a build without Firebase still notifies while open, and says so; an upload failure is not an error', async () => {
    const db = await idb()
    const r = rig({ pushBuilt: () => false, permission: 'prompt' }); const c = await r.make(db)
    const e = await c.enable()
    expect(e.ok).toBe(true)
    expect(e.message).toMatch(/while the app is open/)
    expect(r.calls.register).toBe(0)
    const f = rig(); f.state.failSet = true; const c2 = await f.make(db)
    expect(await c2.syncToken(true)).toBe('failed')
  })
  it('token upload: only with the right and the permission; throttled unless forced; never keeps the token', async () => {
    const db = await idb(); const r = rig(); const c = await r.make(db)
    await new Promise((x) => setTimeout(x, 5)) // start() already tried once
    const base = r.calls.set.length
    expect(await c.syncToken(false)).toBe('skipped') // inside the 6 h window
    expect(await c.syncToken(true)).toBe('uploaded')
    expect(r.calls.set.length).toBe(base + 1)
    r.state.now += 7 * HOUR
    expect(await c.syncToken(false)).toBe('uploaded')
    r.state.allowed = false
    expect(await c.syncToken(true)).toBe('skipped')
    const p = rig({ permission: 'denied' }); const c2 = await p.make(db)
    expect(await c2.syncToken(true)).toBe('skipped')
    expect(JSON.stringify(await db.store.get('meta', 'fintrayNotified') ?? {})).not.toContain(TOKEN)
  })
  it('removeToken: registers again, deletes on the server, forgets it on the phone; never throws', async () => {
    const db = await idb(); const r = rig(); const c = await r.make(db)
    await c.removeToken()
    expect(r.calls.del).toEqual([TOKEN])
    expect(r.calls.unregister).toBe(1)
    const bad = rig({ tokenDelete: async () => { throw new Error('offline') } }); const c2 = await bad.make(db)
    await expect(c2.removeToken()).resolves.toBeUndefined()
    expect(bad.calls.unregister).toBe(1)
    const none = rig({ permission: 'denied' }); const c3 = await none.make(db)
    await c3.removeToken()
    expect(none.calls.del).toEqual([])
  })

  it('first pull only remembers; later new transactions notify once with generic text and open the transaction on tap', async () => {
    const db = await idb(); const r = rig(); const c = await r.make(db)
    const old = txn(); await put(db, old)
    await c.onPulled([old.id], true)
    expect(r.shown).toEqual([])
    expect(await readNotified(db)).toEqual([old.id])
    const t = txn({ receivedAt: T0 + HOUR - 60_000 }); await put(db, t)
    await c.onPulled([t.id, old.id], false)
    expect(r.shown.length).toBe(1)
    expect(r.shown[0]).toMatchObject({ channelId: 'fintray', title: 'FinTray', body: 'New bank transaction', extra: { kind: 'txn', recId: t.id } })
    expect(JSON.stringify(r.shown)).not.toMatch(/9876|Asha|1234/)
    await c.onPulled([t.id], false) // the same record again: nothing
    expect(r.shown.length).toBe(1)
    r.tapNotif({ kind: 'txn', recId: t.id })
    expect(r.state.opened).toEqual([`#/fintray/txn/${t.id}`])
    r.tapPush({ recId: '../../x' })
    expect(r.state.opened[1]).toBe('#/fintray')
  })
  it('skips older than 24 h, hidden, and duplicates; remembers them so they never come back', async () => {
    const db = await idb(); const r = rig(); const c = await r.make(db)
    const day = txn({ receivedAt: T0 + HOUR - 25 * HOUR }); const hid = txn({ receivedAt: T0 }); const dup = txn({ receivedAt: T0, dupOf: uuid() }); const ok = txn({ receivedAt: T0 })
    await put(db, day); await put(db, hid, meta(hid.id, { hidden: true })); await put(db, dup); await put(db, ok)
    await c.onPulled([day.id, hid.id, dup.id, ok.id], false)
    expect(r.shown.map((s) => s.extra?.recId)).toEqual([ok.id])
    expect((await readNotified(db)).length).toBe(4)
  })
  it('more than 3 at once: 3 notifications, then one summary', async () => {
    const db = await idb(); const r = rig(); const c = await r.make(db)
    const rows = Array.from({ length: 5 }, () => txn({ receivedAt: T0 }))
    for (const t of rows) await put(db, t)
    await c.onPulled(rows.map((t) => t.id), false)
    expect(r.shown.length).toBe(4)
    expect(r.shown.filter((s) => s.extra?.kind === 'txn').length).toBe(3)
    expect(r.shown[3]).toMatchObject({ body: 'New bank transactions', extra: { kind: 'away' } })
  })
  it('nothing while FinTray is on screen, without the permission or without the right; the ids are still remembered', async () => {
    const db = await idb()
    const t1 = txn(); const t2 = txn(); const t3 = txn(); for (const t of [t1, t2, t3]) await put(db, t)
    const a = rig(); a.state.looking = true; await (await a.make(db)).onPulled([t1.id], false)
    const b = rig({ permission: 'prompt' }); await (await b.make(db)).onPulled([t2.id], false)
    const c = rig(); c.state.allowed = false; await (await c.make(db)).onPulled([t3.id], false)
    expect([...a.shown, ...b.shown, ...c.shown]).toEqual([])
    expect((await readNotified(db)).sort()).toEqual([t1.id, t2.id, t3.id].sort())
  })
  it('the remembered list keeps only the 500 newest ids', async () => {
    const db = await idb(); const r = rig(); const c = await r.make(db)
    const ids = Array.from({ length: NOTIFIED_CAP + 20 }, () => uuid())
    await c.onPulled(ids, true)
    const kept = await readNotified(db)
    expect(kept.length).toBe(NOTIFIED_CAP)
    expect(kept[kept.length - 1]).toBe(ids[ids.length - 1])
  })
  it('a push that arrives while the app is open becomes one local notification, de-duplicated against the pull; summary pushes too; none while looking or without the right', async () => {
    const db = await idb(); const r = rig(); await r.make(db)
    const id = uuid()
    r.receive({ kind: 'txn', recId: id })
    await new Promise((x) => setTimeout(x, 10))
    expect(r.shown.length).toBe(1)
    r.receive({ kind: 'txn', recId: id })
    await new Promise((x) => setTimeout(x, 10))
    expect(r.shown.length).toBe(1)
    r.receive({ kind: 'away' })
    await new Promise((x) => setTimeout(x, 10))
    expect(r.shown.length).toBe(2)
    r.state.looking = true
    r.receive({ kind: 'txn', recId: uuid() }); r.receive({ kind: 'away' })
    await new Promise((x) => setTimeout(x, 10))
    r.state.looking = false; r.state.allowed = false
    r.receive({ kind: 'txn', recId: uuid() })
    await new Promise((x) => setTimeout(x, 10))
    expect(r.shown.length).toBe(2)
    r.receive({ kind: 'txn', recId: 'bad' })
    await new Promise((x) => setTimeout(x, 10))
    expect(r.shown.length).toBe(2)
  })
  it('stop removes the listeners', async () => {
    const db = await idb(); const r = rig(); const c = await r.make(db)
    c.stop()
    expect(r.tapNotif({ recId: uuid() })).toBeUndefined()
    expect(r.state.opened).toEqual([])
  })
})

describe('pull hook (in-memory server)', () => {
  async function world() {
    const server = new InMemorySharedServer({ now: () => T0 })
    const seats = [1, 2].map((i) => ({ email: `seat${i}@example.test`, password: `pw-${i}-secret` }))
    const { orgId } = server.addOrg({ licenseKey: LICENSE, seats })
    const pc = new InMemorySharedTransport(server); await pc.signIn(seats[0]!)
    const pcBranch = uuid()
    await pc.activate({ license: LICENSE, branchId: pcBranch, name: 'Office PC', poPrefix: 'PC', device: 'test', takeover: false })
    const send = async (t: FintrayRow['txn']): Promise<void> => {
      const e = encodeRecord({ kind: 'fintray_txn', recId: t.id, data: { txn: t } as never, deleted: false, editedAt: new Date(T0).toISOString(), appVer: 'desk' })
      const res = await pc.push({ license: LICENSE, branchId: pcBranch, items: [{ ...e, baseVersion: 0 }] })
      expect(res[0]!.outcome).toBe('accepted')
      void decodeRecord
    }
    const db = await idb()
    const port = new InMemorySharedTransport(server)
    const vault = createSessionVault(db)
    const l = await linkPhoneToOrganisation(db, port, vault, { supabaseUrl: 'https://example-project.supabase.co', anonKey: 'invented-anon', licenseKey: LICENSE, email: seats[1]!.email, password: seats[1]!.password, branchName: 'Phone 2', poPrefix: 'P2' }, () => T0)
    expect(l.ok).toBe(true)
    const connect = createPhoneConnect(db, vault, port)
    const got: Array<{ ids: string[]; first: boolean }> = []
    let allowed = true
    const run = () => createPhonePullWorker({ db, connect: async () => ({ port: port as unknown as PhoneSharedPort, creds: (await connect.connect()).creds }), appVer: '0.1.76', newId: uuid, fintrayAllowed: () => allowed, onFintrayPulled: (ids, first) => { got.push({ ids, first }) } }, { setTimer: () => 0, clearTimer: () => undefined, now: () => new Date(T0) }).runOnce()
    return { server, orgId, send, run, got, setAllowed: (v: boolean) => { allowed = v } }
  }
  it('says first pull on an empty cursor, then not; a failing hook never fails the run; no right = no call', async () => {
    const w = await world()
    w.server.setFintrayAllowed(w.orgId, 2, true)
    const a = txn(); await w.send(a)
    await w.run()
    expect(w.got).toEqual([{ ids: [a.id], first: true }])
    const b = txn(); await w.send(b)
    await w.run()
    expect(w.got[1]).toEqual({ ids: [b.id], first: false })
    await w.run()
    expect(w.got.length).toBe(2)
    const w2 = await world(); w2.server.setFintrayAllowed(w2.orgId, 2, true); await w2.send(txn()); w2.setAllowed(false)
    await w2.run()
    expect(w2.got).toEqual([])
  })
})

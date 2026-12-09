import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb'
import { describe, expect, it } from 'vitest'
import { encodeRecord } from '../../shared/sync/codecV2'
import { InMemorySharedServer, InMemorySharedTransport } from '../../main/sync/sharedTransport'
import { DB_NAME, DB_VERSION, PhoneDbError, STORE_DEFS_V3, openPhoneDb, runUpgrades, type PhoneDb } from '../data/db'
import { createSqlStore, type SqlExec, type SqlValue } from '../data/sqlite/sqlStore'
import { SQL_SCHEMA_VERSION, SQL_UPGRADE_STEPS, ensureSqlSchema, readUserVersion } from '../data/sqlite/schema'
import { applyFintrayTx, deleteAllFintray, facetsOf, filterFintray, getFintrayRow, listFintray, readFintraySeq, totalsOf, type FintrayRow } from '../data/fintrayRepo'
import { linkPhoneToOrganisation } from '../sync/branch'
import { createPhoneConnect } from '../sync/connect'
import { createPhonePullWorker } from '../sync/pull'
import { createSessionVault } from '../sync/session'
import type { PhoneSharedPort } from '../sync/transport'
import { decodeRecord } from '../../shared/sync/codecV2'
import { detailLines, historyFilterFor, historyQuery, rowView, stepFilter, syncBanner, todayQuery, totalsWords } from '../ui/fintray/fintrayModel'

;(globalThis as { IDBKeyRange?: unknown }).IDBKeyRange = IDBKeyRange

// Phase 325 (M27-14): phone FinTray store, applier, pull and page model. Invented data only; no real server, phone or bank.
const LICENSE = 'Q3-ABCD-EFGH-JKLM'
const T0 = Date.parse('2026-12-09T06:00:00.000Z')
const uuid = (): string => globalThis.crypto.randomUUID()

const txn = (o: Partial<FintrayRow['txn']> = {}): FintrayRow['txn'] => ({
  id: uuid(), dir: 'credit', kindName: 'upi', amountPaise: 120000, occurredAt: T0, receivedAt: T0, accountLast4: '1234', counterparty: 'Asha Traders', counterpartyBank: null,
  refId: 'REF1', balancePaise: null, status: 'completed', narration: null, dupOf: null, reversalOf: null, parserVersion: 1, schemaVer: 1, ...o
})
const meta = (txnId: string, o: Partial<NonNullable<FintrayRow['meta']>> = {}): NonNullable<FintrayRow['meta']> => ({ txnId, category: null, note: null, tags: [], hidden: false, notDup: false, updatedAt: 1, schemaVer: 1, ...o })
const rec = (kind: 'fintray_txn' | 'fintray_meta', recId: string, data: unknown) => {
  const e = encodeRecord({ kind, recId, data: data as Record<string, unknown>, deleted: false, editedAt: new Date(T0).toISOString(), appVer: 'desk' })
  const d = decodeRecord({ ...e, version: 1, serverSeq: 1 })
  if (d.outcome !== 'apply') throw new Error('bad fixture')
  return d.record
}

async function idb(): Promise<PhoneDb> { return openPhoneDb({ factory: new IDBFactory(), writer: { held: true }, jsonSafe: true }) }

// sql.js (pure JS) as a SqlExec: better-sqlite3's native binary is not available in the sandbox.
async function sqlJsExec(): Promise<SqlExec> {
  const init = (await import('sql.js/dist/sql-asm.js' as string)).default as (c?: unknown) => Promise<{ Database: new () => any }>
  const SQL = await init()
  const db = new SQL.Database()
  return {
    run: async (sql, p = []) => { db.run(sql, p as SqlValue[]) },
    runMany: async (sql, rows) => { for (const r of rows) db.run(sql, r as SqlValue[]) },
    query: async <T,>(sql: string, p: readonly SqlValue[] = []) => {
      const st = db.prepare(sql); st.bind(p as SqlValue[]); const out: T[] = []
      while (st.step()) out.push(st.getAsObject() as T)
      st.free(); return out
    },
    begin: async () => { db.run('BEGIN') }, commit: async () => { db.run('COMMIT') }, rollback: async () => { db.run('ROLLBACK') }
  }
}

describe('Phase 325 store version 3 (both drivers)', () => {
  it('versions are 3 and the new step only adds the two FinTray tables', () => {
    expect(DB_VERSION).toBe(3)
    expect(SQL_SCHEMA_VERSION).toBe(3)
    expect(Object.keys(STORE_DEFS_V3)).toEqual(['fintray_txn', 'fintray_meta'])
    const s3 = SQL_UPGRADE_STEPS.find((s) => s.version === 3)!
    expect(s3.statements.every((x) => /fintray_/.test(x) && x.startsWith('CREATE'))).toBe(true)
  })
  it('IndexedDB: a v2 database upgrades to v3 and keeps its rows', async () => {
    const factory = new IDBFactory()
    await new Promise<void>((res, rej) => {
      const r = factory.open(DB_NAME, 2)
      r.onupgradeneeded = (ev) => runUpgrades(r.result, r.transaction as IDBTransaction, ev.oldVersion, 2)
      r.onsuccess = () => { const tx = r.result.transaction('meta', 'readwrite'); tx.objectStore('meta').put({ key: 'keep', value: 7 }); tx.oncomplete = () => { r.result.close(); res() } }
      r.onerror = () => rej(r.error)
    })
    const db = await openPhoneDb({ factory, writer: { held: true }, jsonSafe: true })
    expect(await db.store.get('meta', 'keep')).toEqual({ key: 'keep', value: 7 })
    const t = txn()
    await db.store.put('fintray_txn', t)
    expect(await db.store.query('fintray_txn', 'occurredAt', { lower: T0 - 1, upper: T0 + 1 })).toEqual([t])
  })
  it('SQLite: a v2 database upgrades to v3 and keeps its rows', async () => {
    const exec = await sqlJsExec()
    await ensureSqlSchema(exec, 2)
    expect(await readUserVersion(exec)).toBe(2)
    const gate = { assertWritable: () => undefined }
    await createSqlStore(exec, gate).put('meta', { key: 'keep', value: 7 })
    await ensureSqlSchema(exec)
    expect(await readUserVersion(exec)).toBe(3)
    const store = createSqlStore(exec, gate)
    expect(await store.get('meta', 'keep')).toEqual({ key: 'keep', value: 7 })
    const t = txn()
    await store.put('fintray_txn', t)
    expect(await store.query('fintray_txn', 'occurredAt', { lower: T0 - 1, upper: T0 + 1 })).toEqual([t])
    expect(await store.get('fintray_meta', 'none')).toBeUndefined()
  })
  it('a database newer than the app still refuses', async () => {
    const exec = await sqlJsExec()
    await exec.run('PRAGMA user_version = 99')
    await expect(ensureSqlSchema(exec)).rejects.toBeInstanceOf(PhoneDbError)
  })
})

describe('Phase 325 repo', () => {
  it('apply is idempotent; an older meta never replaces a newer one', async () => {
    const db = await idb()
    const t = txn()
    const apply = (r: ReturnType<typeof rec>) => db.store.transaction(['fintray_txn', 'fintray_meta'], 'readwrite', (tx) => applyFintrayTx(tx, r))
    expect(await apply(rec('fintray_txn', t.id, { txn: t }))).toBe('inserted')
    expect(await apply(rec('fintray_txn', t.id, { txn: t }))).toBe('ignored')
    expect(await apply(rec('fintray_meta', t.id, { meta: meta(t.id, { note: 'new', updatedAt: 5 }) }))).toBe('inserted')
    expect(await apply(rec('fintray_meta', t.id, { meta: meta(t.id, { note: 'old', updatedAt: 2 }) }))).toBe('ignored')
    expect((await getFintrayRow(db, t.id))?.meta?.note).toBe('new')
  })
  it('lists newest first by range, searches, hides, totals in paise, facets', async () => {
    const db = await idb()
    const a = txn({ occurredAt: T0, counterparty: 'Asha Traders' })
    const b = txn({ occurredAt: T0 - 3_600_000, dir: 'debit', amountPaise: 35000, counterparty: 'Ravi Stores', accountLast4: '9999' })
    const c = txn({ occurredAt: T0 - 86_400_000 * 3, counterparty: 'Old Co' })
    await db.store.putMany('fintray_txn', [a, b, c])
    await db.store.put('fintray_meta', meta(b.id, { hidden: true, category: 'Rent', note: 'march' }))
    const all = await listFintray(db, { includeHidden: true })
    expect(all.map((r) => r.txn.id)).toEqual([a.id, b.id, c.id])
    const vis = await listFintray(db)
    expect(vis.map((r) => r.txn.id)).toEqual([a.id, c.id])
    expect((await listFintray(db, { fromMs: T0 - 1000, toMs: T0 + 1000 })).map((r) => r.txn.id)).toEqual([a.id])
    expect(filterFintray(all, { q: 'ravi march', includeHidden: true })).toHaveLength(1)
    expect(filterFintray(all, { q: 'zzz', includeHidden: true })).toHaveLength(0)
    expect(totalsOf(all)).toEqual({ inPaise: 240000, outPaise: 0, count: 2 }) // hidden b excluded
    expect(facetsOf(all)).toEqual({ accounts: ['1234', '9999'], categories: ['Rent'] })
  })
  it('deleteAllFintray removes rows, bookkeeping and the cursor; nothing else', async () => {
    const db = await idb()
    const t = txn()
    await db.store.put('fintray_txn', t)
    await db.store.put('meta', { key: 'fintraySeq', value: 9 })
    await db.store.put('meta', { key: 'keep', value: 1 })
    await db.store.put('sync_record_state', { kind: 'fintray_txn', rec_id: t.id, base_version: 1 })
    await db.store.put('sync_record_state', { kind: 'bill', rec_id: 'b1', base_version: 1 })
    await deleteAllFintray(db)
    expect(await db.store.count('fintray_txn')).toBe(0)
    expect(await readFintraySeq(db)).toBe(0)
    expect(await db.store.count('sync_record_state')).toBe(1)
    expect(await db.store.get('meta', 'keep')).toBeTruthy()
  })
})

describe('Phase 325 pull (in-memory server)', () => {
  async function world() {
    const server = new InMemorySharedServer({ now: () => T0 })
    const seats = [1, 2].map((i) => ({ email: `seat${i}@example.test`, password: `pw-${i}-secret` }))
    const { orgId } = server.addOrg({ licenseKey: LICENSE, seats })
    // seat 1 plays the office computer
    const pc = new InMemorySharedTransport(server)
    await pc.signIn(seats[0]!)
    const pcBranch = uuid()
    await pc.activate({ license: LICENSE, branchId: pcBranch, name: 'Office PC', poPrefix: 'PC', device: 'test', takeover: false })
    const t = txn()
    const items = [rec('fintray_txn', t.id, { txn: t }), rec('fintray_meta', t.id, { meta: meta(t.id, { note: 'hello', updatedAt: 3 }) })].map((d) => {
      const e = encodeRecord({ kind: d.kind, recId: d.recId, data: d.data, deleted: false, editedAt: new Date(T0).toISOString(), appVer: 'desk' })
      return { ...e, baseVersion: 0 }
    })
    const res = await pc.push({ license: LICENSE, branchId: pcBranch, items })
    expect(res.every((r) => r.outcome === 'accepted')).toBe(true)
    // seat 2 is the phone
    const db = await idb()
    const port = new InMemorySharedTransport(server)
    const vault = createSessionVault(db)
    const r = await linkPhoneToOrganisation(db, port, vault, { supabaseUrl: 'https://example-project.supabase.co', anonKey: 'invented-anon', licenseKey: LICENSE, email: seats[1]!.email, password: seats[1]!.password, branchName: 'Phone 2', poPrefix: 'P2' }, () => T0)
    expect(r.ok).toBe(true)
    const connect = createPhoneConnect(db, vault, port)
    let fintrayCalls = 0
    const wrapped = new Proxy(port, { get: (o, k) => (k === 'fintrayPull' ? (a: never) => { fintrayCalls++; return o.fintrayPull(a) } : (o as never)[k]) }) as unknown as PhoneSharedPort
    let allowed = true
    const pull = () => createPhonePullWorker({ db, connect: async () => ({ port: wrapped, creds: (await connect.connect()).creds }), appVer: '0.1.76', newId: uuid, fintrayAllowed: () => allowed }, { setTimer: () => 0, clearTimer: () => undefined, now: () => new Date(T0) }).runOnce()
    return { server, orgId, db, pull, t, calls: () => fintrayCalls, setAllowed: (v: boolean) => { allowed = v } }
  }

  it('a phone without the right never asks and holds nothing', async () => {
    const w = await world(); w.setAllowed(false)
    const r = await w.pull()
    expect(r.block).toBe('idle')
    expect(w.calls()).toBe(0)
    expect(await w.db.store.count('fintray_txn')).toBe(0)
  })
  it('server refusal is not a failed run', async () => {
    const w = await world()
    const r = await w.pull()
    expect(w.calls()).toBeGreaterThan(0)
    expect(r.block).toBe('idle')
    expect(await w.db.store.count('fintray_txn')).toBe(0)
  })
  it('with the right: applies both kinds, moves the cursor, second run applies nothing; right removed then restored pulls again from 0', async () => {
    const w = await world()
    w.server.setFintrayAllowed(w.orgId, 2, true)
    await w.pull()
    const row = await getFintrayRow(w.db, w.t.id)
    expect(row?.txn.amountPaise).toBe(120000)
    expect(row?.meta?.note).toBe('hello')
    const seq = await readFintraySeq(w.db)
    expect(seq).toBeGreaterThan(0)
    const again = await w.pull()
    expect(again.applied).toBe(0)
    await deleteAllFintray(w.db)
    expect(await readFintraySeq(w.db)).toBe(0)
    await w.pull()
    expect(await readFintraySeq(w.db)).toBe(seq)
    expect((await getFintrayRow(w.db, w.t.id))?.meta?.note).toBe('hello')
  })
})

describe('Phase 325 page model', () => {
  const now = T0
  it('row text, detail lines and totals words use paise and plain words', () => {
    const t = txn({ counterparty: null, dir: 'debit', amountPaise: 123456 })
    const v = rowView({ txn: t, meta: meta(t.id, { tags: ['rent'], category: 'Bills' }) }, now)
    expect(v.amount).toBe('-\u20B91,234.56')
    expect(v.title).toBe('Money paid')
    expect(v.detail).toContain('UPI')
    expect(v.detail).toContain('#rent')
    const labels = detailLines({ txn: t, meta: null }).map((l) => l.label)
    expect(labels).toEqual(expect.arrayContaining(['Direction', 'Amount', 'Status', 'Reference']))
    expect(totalsWords({ inPaise: 100, outPaise: 250, count: 1 })).toBe('Received \u20B91.00 \u00B7 Sent \u20B92.50 \u00B7 1 transaction')
  })
  it('today / day / month / range queries are IST day bounds; bad dates give null', () => {
    const f = historyFilterFor(now)
    const q = todayQuery(now)
    expect(q.toMs! - q.fromMs!).toBe(86_400_000)
    expect(historyQuery(f)).toEqual({ includeHidden: false, fromMs: q.fromMs, toMs: q.toMs })
    const m = historyQuery({ ...f, mode: 'month', day: '2026-12-15' })!
    expect(m.toMs! - m.fromMs!).toBe(31 * 86_400_000)
    expect(historyQuery({ ...f, mode: 'range', from: '2026-12-02', to: '2026-12-01' })).toBeNull()
    expect(historyQuery({ ...f, day: 'nope' })).toBeNull()
    expect(historyQuery({ ...f, mode: 'all', q: 'x' })).toEqual({ includeHidden: false, q: 'x' })
    expect(stepFilter({ ...f, mode: 'month', day: '2026-12-15' }, 1).day.slice(0, 7)).toBe('2027-01')
    expect(stepFilter({ ...f, day: '2026-12-09' }, -1).day).toBe('2026-12-08')
  })
  it('banner: old sync warns, fresh sync is silent', () => {
    expect(syncBanner(new Date(now - 60_000).toISOString(), now, 3)).toBeNull()
    expect(syncBanner(new Date(now - 3 * 86_400_000).toISOString(), now, 3)?.tone).toBe('warn')
    expect(syncBanner(null, now, 0)?.tone).toBe('info')
  })
})

describe('Phase 325 PWA has no notification code outside native', () => {
  it('no Notification / PushManager in src/pwa except pwa/native and tests', () => {
    const root = join(__dirname, '..')
    const hits: string[] = []
    const walk = (d: string): void => {
      for (const n of readdirSync(d)) {
        const p = join(d, n)
        if (statSync(p).isDirectory()) { if (n !== 'native' && n !== '__tests__') walk(p); continue }
        if (/\.(ts|tsx)$/.test(n) && /\bNotification\b|PushManager|pushManager/.test(readFileSync(p, 'utf8'))) hits.push(p)
      }
    }
    walk(root)
    expect(hits).toEqual([])
  })
})

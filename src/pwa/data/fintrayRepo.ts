/**
 * Phase 325 (M27-14) - the phone's FinTray store: READ ONLY data that arrived from the office computer through `qt_fintray_pull`.
 * Two stores (`fintray_txn`, `fintray_meta`, DB_VERSION 3, both drivers) and the one file that touches them: apply a pulled record, list by day / month / range,
 * search, totals in integer paise, and delete everything when the `seeFintray` right turns off. Nothing here edits a transaction; there is no write path
 * except `applyFintrayTx` (called by the pull loop) and `deleteAllFintray` (the right was removed).
 * No bank account number, IFSC, message id or e-mail address is ever in these rows (the record does not carry them). Never logged.
 * Selector rule (Phase 92): every list is built once per load and returned as one stable array; nothing creates a new object per render.
 */
import type { DecodedRecord } from '../../shared/sync/codecV2'
import type { FintrayMetaBody, FintrayTxnBody } from '../../shared/fintray/syncRecords'
import type { PhoneDb } from './db'
import type { StoreTx } from './store'
import { getRaw, listPullFails, removePullFail, setRaw } from '../sync/syncMeta'

export const FINTRAY_STORES = ['fintray_txn', 'fintray_meta'] as const
/** `meta` store keys (M27-14). `fintrayNotified` is written by Phase 326, not here. */
export const FINTRAY_META = { seq: 'fintraySeq', notified: 'fintrayNotified', allowed: 'fintrayAllowed', lastPullAt: 'fintrayLastPullAt' } as const
export const FINTRAY_KIND_NAMES = ['fintray_txn', 'fintray_meta'] as const

export type FintrayTxn = FintrayTxnBody
export type FintrayMeta = FintrayMetaBody
export interface FintrayRow { readonly txn: FintrayTxn; readonly meta: FintrayMeta | null }

export type FintrayApplyOutcome = 'inserted' | 'updated' | 'ignored'

const sameJson = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)

/** Applies ONE decoded `fintray_txn` / `fintray_meta` record inside the caller's transaction. Idempotent: equal content is never written again. */
export async function applyFintrayTx(tx: StoreTx, rec: DecodedRecord): Promise<FintrayApplyOutcome> {
  if (rec.kind === 'fintray_txn') {
    const txn = (rec.data as { txn?: FintrayTxn }).txn
    if (!txn || txn.id !== rec.recId) throw new Error('FinTray record is not valid')
    const cur = await tx.get<FintrayTxn>('fintray_txn', txn.id)
    if (cur && sameJson(cur, txn)) return 'ignored'
    await tx.put('fintray_txn', txn)
    return cur ? 'updated' : 'inserted'
  }
  if (rec.kind === 'fintray_meta') {
    const meta = (rec.data as { meta?: FintrayMeta }).meta
    if (!meta || meta.txnId !== rec.recId) throw new Error('FinTray record is not valid')
    const cur = await tx.get<FintrayMeta>('fintray_meta', meta.txnId)
    if (cur && sameJson(cur, meta)) return 'ignored'
    if (cur && cur.updatedAt > meta.updatedAt) return 'ignored' // an older copy of something already seen
    await tx.put('fintray_meta', meta)
    return cur ? 'updated' : 'inserted'
  }
  throw new Error('Not a FinTray record')
}

// ---- cursor (`meta` store) -------------------------------------------------------------------------------------------------

export async function readFintraySeq(db: PhoneDb): Promise<number> {
  const n = await getRaw<number>(db, FINTRAY_META.seq, 0)
  return Number.isInteger(n) && n > 0 ? n : 0
}
export const writeFintraySeq = (db: PhoneDb, seq: number): Promise<void> => setRaw(db, FINTRAY_META.seq, Math.max(0, Math.trunc(seq)))
export async function readFintrayLastPullAt(db: PhoneDb): Promise<string | null> {
  const v = await getRaw<string | null>(db, FINTRAY_META.lastPullAt, null)
  return typeof v === 'string' && v !== '' ? v : null
}
export const writeFintrayLastPullAt = (db: PhoneDb, iso: string): Promise<void> => setRaw(db, FINTRAY_META.lastPullAt, iso)

// ---- queries ---------------------------------------------------------------------------------------------------------------

export interface FintrayQuery {
  /** Inclusive lower bound, epoch ms. */
  fromMs?: number
  /** EXCLUSIVE upper bound, epoch ms (next day 00:00 IST for a day / range). */
  toMs?: number
  q?: string
  direction?: 'credit' | 'debit' | ''
  accountLast4?: string
  category?: string
  includeHidden?: boolean
  limit?: number
}

const lower = (s: string | null | undefined): string => (s ?? '').toLowerCase()

/** The text a search looks in: counterparty, bank, narration, reference, note, category, tags. Pure. */
export function searchText(r: FintrayRow): string {
  const m = r.meta
  return [r.txn.counterparty, r.txn.counterpartyBank, r.txn.narration, r.txn.refId, m?.note, m?.category, ...(m?.tags ?? [])].map(lower).join(' ')
}

/** Pure filter + sort (newest first). `rows` already carry their meta. */
export function filterFintray(rows: readonly FintrayRow[], q: FintrayQuery): FintrayRow[] {
  const needle = lower(q.q).trim()
  const words = needle === '' ? [] : needle.split(/\s+/)
  const out = rows.filter((r) => {
    if (q.fromMs !== undefined && r.txn.occurredAt < q.fromMs) return false
    if (q.toMs !== undefined && r.txn.occurredAt >= q.toMs) return false
    if (!q.includeHidden && r.meta?.hidden === true) return false
    if (q.direction && r.txn.dir !== q.direction) return false
    if (q.accountLast4 && r.txn.accountLast4 !== q.accountLast4) return false
    if (q.category && (r.meta?.category ?? '') !== q.category) return false
    if (words.length > 0) {
      const hay = searchText(r)
      for (const w of words) if (!hay.includes(w)) return false
    }
    return true
  })
  out.sort((a, b) => b.txn.occurredAt - a.txn.occurredAt || (a.txn.id < b.txn.id ? 1 : -1))
  return q.limit !== undefined && q.limit > 0 ? out.slice(0, q.limit) : out
}

async function metaById(db: PhoneDb): Promise<Map<string, FintrayMeta>> {
  const all = await db.store.getAll<FintrayMeta>('fintray_meta')
  return new Map(all.map((m) => [m.txnId, m]))
}

/** Transactions (newest first) with their meta. The date range uses the `occurredAt` index; the rest is filtered in memory (a phone holds a few thousand rows at most [A]). */
export async function listFintray(db: PhoneDb, q: FintrayQuery = {}): Promise<FintrayRow[]> {
  const range: { lower?: number; upper?: number } = {}
  if (q.fromMs !== undefined) range.lower = q.fromMs
  if (q.toMs !== undefined) range.upper = q.toMs
  const txns = await db.store.query<FintrayTxn>('fintray_txn', 'occurredAt', range, { direction: 'prev' })
  const metas = await metaById(db)
  return filterFintray(txns.map((t) => ({ txn: t, meta: metas.get(t.id) ?? null })), q)
}

export async function getFintrayRow(db: PhoneDb, id: string): Promise<FintrayRow | null> {
  const txn = await db.store.get<FintrayTxn>('fintray_txn', id)
  if (!txn) return null
  return { txn, meta: (await db.store.get<FintrayMeta>('fintray_meta', id)) ?? null }
}

export const countFintray = (db: PhoneDb): Promise<number> => db.store.count('fintray_txn')

export interface FintrayTotals { inPaise: number; outPaise: number; count: number }
/** Money received / sent in integer paise. Hidden, returned and possible-duplicate rows are left out (same rule as the desktop `dayTotals`). */
export function totalsOf(rows: readonly FintrayRow[]): FintrayTotals {
  let inPaise = 0, outPaise = 0, count = 0
  for (const r of rows) {
    if (r.meta?.hidden === true || r.txn.dupOf !== null || r.txn.status === 'returned' || !Number.isInteger(r.txn.amountPaise)) continue
    count++
    if (r.txn.dir === 'credit') inPaise += r.txn.amountPaise
    else outPaise += r.txn.amountPaise
  }
  return { inPaise, outPaise, count }
}

/** Distinct values for the History filters (accounts and categories), sorted. */
export function facetsOf(rows: readonly FintrayRow[]): { accounts: string[]; categories: string[] } {
  const a = new Set<string>(), c = new Set<string>()
  for (const r of rows) {
    if (r.txn.accountLast4) a.add(r.txn.accountLast4)
    if (r.meta?.category) c.add(r.meta.category)
  }
  return { accounts: [...a].sort(), categories: [...c].sort() }
}

// ---- the right was removed -------------------------------------------------------------------------------------------------

/**
 * Deletes every FinTray row on this phone and forgets how far it had pulled (M27-7): `fintray_*` rows, `fintraySeq` = 0, the sync bookkeeping of the two kinds
 * (record state, set-aside copies, retry list) so a later grant pulls everything again from 0. `fintrayNotified` is left alone (Phase 326 owns it).
 * Idempotent; a read-only tab (another tab holds the writer lock) throws and the next rights refresh tries again.
 */
export async function deleteAllFintray(db: PhoneDb): Promise<void> {
  await db.store.transaction([...FINTRAY_STORES, 'sync_record_state', 'sync_aside', 'meta'], 'readwrite', async (tx) => {
    await tx.clear('fintray_txn')
    await tx.clear('fintray_meta')
    for (const kind of FINTRAY_KIND_NAMES) {
      for (const k of await tx.getAllKeys('sync_record_state')) if (Array.isArray(k) && k[0] === kind) await tx.delete('sync_record_state', k)
      for (const k of await tx.getAllKeys('sync_aside')) if (Array.isArray(k) && k[0] === kind) await tx.delete('sync_aside', k)
    }
    await tx.put('meta', { key: FINTRAY_META.seq, value: 0 })
    await tx.put('meta', { key: FINTRAY_META.lastPullAt, value: null })
  })
  for (const f of await listPullFails(db)) if ((FINTRAY_KIND_NAMES as readonly string[]).includes(f.kind)) await removePullFail(db, f.kind, f.recId)
}

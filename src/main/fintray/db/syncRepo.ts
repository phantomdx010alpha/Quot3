// Phase 323: all SQL of the sync side of `fintray.db` (`fintray_sync`, stubs for received transactions). Never DELETE, never INSERT OR REPLACE.
import type { FintrayDb } from './open'

export interface SyncTxnRow {
  id: number; direction: 'credit' | 'debit'; kind: string; amount_paise: number; occurred_at: number; account_last4: string | null; counterparty: string | null
  counterparty_bank: string | null; ref_id: string | null; balance_paise: number | null; status: 'requested' | 'completed' | 'returned'; narration: string | null
  parser_version: number; created_at: number; received_at: number; sha256: string; account_key: string; dup_rec: string | null; reversal_rec: string | null
  rec_id: string | null; txn_hash: string | null; meta_hash: string | null; server_seq: number | null
}
export interface SyncMetaRow { category: string | null; note: string | null; tags: string[]; hidden: boolean; notDup: boolean; updatedAt: number }
export const STUB_SHA_PREFIX = 'sync:'

const SEL = `SELECT t.id, t.direction, t.kind, t.amount_paise, t.occurred_at, t.account_last4, t.counterparty, t.counterparty_bank, t.ref_id, t.balance_paise,
    t.status, t.narration, t.parser_version, t.created_at, e.received_at, e.sha256, e.account_key,
    d.rec_id AS dup_rec, r.rec_id AS reversal_rec, s.rec_id, s.txn_hash, s.meta_hash, s.server_seq
  FROM transactions t JOIN raw_emails e ON e.id = t.email_id
  LEFT JOIN fintray_sync s ON s.txn_id = t.id
  LEFT JOIN fintray_sync d ON d.txn_id = t.dup_of
  LEFT JOIN fintray_sync r ON r.txn_id = t.reversal_of`

export const listSyncTxns = (db: FintrayDb): SyncTxnRow[] => db.prepare(`${SEL} ORDER BY t.id`).all() as SyncTxnRow[]
export const listUnlinked = (db: FintrayDb): SyncTxnRow[] => db.prepare(`${SEL} WHERE s.rec_id IS NULL ORDER BY t.id`).all() as SyncTxnRow[]
export const byRecId = (db: FintrayDb, recId: string): SyncTxnRow | null => (db.prepare(`${SEL} WHERE s.rec_id = ?`).get(recId) as SyncTxnRow | undefined) ?? null
export const byTxnId = (db: FintrayDb, id: number): SyncTxnRow | null => (db.prepare(`${SEL} WHERE t.id = ?`).get(id) as SyncTxnRow | undefined) ?? null

/** Gives a transaction its record id. False when the transaction or the record id is already linked (a local duplicate stays unlinked). */
export const link = (db: FintrayDb, txnId: number, recId: string): boolean =>
  db.prepare('INSERT INTO fintray_sync(txn_id, rec_id) VALUES(?, ?) ON CONFLICT DO NOTHING').run(txnId, recId).changes > 0

export function setHash(db: FintrayDb, recId: string, which: 'txn' | 'meta', hash: string | null): void {
  db.prepare(`UPDATE fintray_sync SET ${which === 'txn' ? 'txn_hash' : 'meta_hash'} = ? WHERE rec_id = ?`).run(hash, recId)
}
export function markPushed(db: FintrayDb, recId: string, serverSeq: number, at: number): void {
  db.prepare('UPDATE fintray_sync SET server_seq = ?, pushed_at = ? WHERE rec_id = ?').run(serverSeq, at, recId)
}
export function markApplied(db: FintrayDb, recId: string, serverSeq: number, at: number): void {
  db.prepare('UPDATE fintray_sync SET server_seq = ?, applied_at = ? WHERE rec_id = ?').run(serverSeq, at, recId)
}
/** Forget what was queued for records the server has never held, so they are queued again. */
export const resetUnsent = (db: FintrayDb): void => { db.prepare('UPDATE fintray_sync SET txn_hash = NULL, meta_hash = NULL WHERE server_seq IS NULL').run() }
/** Another organisation: nothing here has been sent to it. */
export const resetAllSent = (db: FintrayDb): void => { db.prepare('UPDATE fintray_sync SET txn_hash = NULL, meta_hash = NULL, server_seq = NULL, pushed_at = NULL, applied_at = NULL').run() }
export const relink = (db: FintrayDb, txnId: number, recId: string): void => { db.prepare('UPDATE OR IGNORE fintray_sync SET rec_id = ? WHERE txn_id = ?').run(recId, txnId) }

export function counts(db: FintrayDb): { total: number; onlyHere: number } {
  const r = db.prepare('SELECT count(*) AS total, count(*) - count(s.server_seq) AS onlyHere FROM transactions t LEFT JOIN fintray_sync s ON s.txn_id = t.id').get() as { total: number; onlyHere: number }
  return { total: r.total, onlyHere: r.onlyHere }
}

export function getMeta(db: FintrayDb, txnId: number): SyncMetaRow | null {
  const r = db.prepare('SELECT category, note, tags, hidden, not_dup, updated_at FROM user_meta WHERE txn_id = ?').get(txnId) as
    { category: string | null; note: string | null; tags: string; hidden: number; not_dup: number; updated_at: number } | undefined
  if (!r) return null
  let tags: string[] = []
  try { const v: unknown = JSON.parse(r.tags); if (Array.isArray(v)) tags = v.filter((x): x is string => typeof x === 'string') } catch { /* corrupt list = empty */ }
  return { category: r.category, note: r.note, tags, hidden: r.hidden === 1, notDup: r.not_dup === 1, updatedAt: r.updated_at }
}

/** A received transaction that no mail on this computer carries (yet). */
export const isUnconfirmedStub = (db: FintrayDb, txnId: number): boolean =>
  !!db.prepare(`SELECT 1 FROM transactions t JOIN raw_emails e ON e.id = t.email_id WHERE t.id = ? AND e.sha256 LIKE 'sync:%'
    AND NOT EXISTS (SELECT 1 FROM txn_links l WHERE l.txn_id = t.id)`).get(txnId)

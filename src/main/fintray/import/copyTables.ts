// Phase 318: the table-by-table copy (SQL lives here and in the repo, layering rule 3). Never INSERT OR REPLACE;
// every insert is INSERT / ON CONFLICT DO NOTHING, so a re-run adds nothing. Ids are REMAPPED: old email / transaction ids
// are looked up in the live database by identity (sha256, email id, ref id) and never reused blindly.
import type { FintrayDb } from '../db/open'
import * as repo from '../db/repo'

type Db = FintrayDb
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>

export const TABLES = ['raw_emails', 'transactions', 'txn_links', 'user_meta', 'ignored_subjects', 'alerts_shown', 'review_state', 'sync_state'] as const
export type TableName = (typeof TABLES)[number]
/** review_state is optional (older FinTray builds may not have it). */
export const REQUIRED_TABLES: readonly string[] = TABLES.filter((t) => t !== 'review_state')
/** Only these cursor keys continue the old mailbox position; errors / backup times are never copied. */
const CURSOR_KEY = /^(uidvalidity|last_uid|backfill_[a-z0-9_]+)$/

export interface CopyOptions {
  dryRun: boolean
  batch: number
  now: () => number
  /** True when the old Gmail address is the one Quot3 uses (or Quot3 has none yet): the cursor may continue. */
  cursorOk: boolean
  onProgress?: (p: { table: TableName; done: number; total: number }) => void
}
export interface CopyResult {
  tables: Array<{ table: TableName; found: number; added: number; skipped: number }>
  cursor: 'copied' | 'kept' | 'different-mailbox' | 'none'
}

export function countTables(db: Db): Record<TableName, number> {
  const out = {} as Record<TableName, number>
  for (const t of TABLES) out[t] = (db.prepare(`SELECT count(*) c FROM ${t}`).get() as { c: number }).c
  return out
}

const hasTable = (db: Db, t: string): boolean => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(t)

export function copyAll(src: Db, dest: Db, o: CopyOptions): CopyResult {
  const emailMap = new Map<number, number>()
  const txnMap = new Map<number, number>()
  const fresh: Array<{ src: number; dest: number; dupOf: number | null; revOf: number | null }> = []
  const touched = new Set<number>()
  const tables: CopyResult['tables'] = []
  let cursor: CopyResult['cursor'] = 'none'

  if (o.dryRun) dest.exec('BEGIN IMMEDIATE')
  /** One transaction per batch (dry run: the single outer transaction, rolled back at the end). */
  const tx = (fn: () => void): void => {
    if (o.dryRun) { fn(); return }
    dest.exec('BEGIN IMMEDIATE')
    try { fn(); dest.exec('COMMIT') } catch (e) { try { dest.exec('ROLLBACK') } catch { /* no tx */ } throw e }
  }
  /** Reads the source in rowid pages of `o.batch` rows. */
  const pages = (table: TableName, each: (r: Row) => boolean): { found: number; added: number } => {
    if (!hasTable(src, table)) return { found: 0, added: 0 }
    const total = (src.prepare(`SELECT count(*) c FROM ${table}`).get() as { c: number }).c
    const sel = src.prepare(`SELECT rowid AS _rid, * FROM ${table} WHERE rowid > ? ORDER BY rowid LIMIT ?`)
    let last = 0
    let done = 0
    let added = 0
    for (;;) {
      const rows = sel.all(last, o.batch) as Row[]
      if (!rows.length) break
      tx(() => { for (const r of rows) if (each(r)) added++ })
      last = rows[rows.length - 1]!._rid
      done += rows.length
      o.onProgress?.({ table, done, total })
    }
    return { found: total, added }
  }
  const record = (table: TableName, p: { found: number; added: number }): void => { tables.push({ table, found: p.found, added: p.added, skipped: p.found - p.added }) }

  try {
    // ---- raw_emails (identity = sha256, or message_id) ----
    record('raw_emails', pages('raw_emails', (r) => {
      const hit = repo.findEmail(dest, r.sha256, r.message_id ?? null)
      if (hit) { emailMap.set(r.id, hit.id); return false }
      const id = repo.insertEmail(dest, {
        accountKey: r.account_key, folder: r.folder, uid: r.uid ?? null, uidvalidity: r.uidvalidity ?? null, messageId: r.message_id ?? null,
        sha256: r.sha256, receivedAt: r.received_at, from: r.from_addr, subject: r.subject, authResult: r.auth_result ?? null, bodyText: r.body_text,
        raw: r.raw ?? null, class: r.class, parseStatus: r.parse_status, parserVersion: r.parser_version, now: r.created_at
      })
      emailMap.set(r.id, id)
      return true
    }))

    // ---- transactions (identity = the e-mail it came from, then (ref_id, direction)) ----
    record('transactions', pages('transactions', (r) => {
      const emailId = emailMap.get(r.email_id)
      if (emailId === undefined) return false
      const same = repo.findTxnByEmail(dest, emailId) ?? (r.ref_id ? repo.findByRef(dest, r.ref_id, r.direction) : null)
      if (same) { txnMap.set(r.id, same.id); return false }
      const id = repo.insertTxn(dest, emailId, r, r.created_at)
      txnMap.set(r.id, id)
      fresh.push({ src: r.id, dest: id, dupOf: r.dup_of ?? null, revOf: r.reversal_of ?? null })
      touched.add(id)
      return true
    }))
    // dup_of / reversal_of point at other transactions, so they are set once every id is mapped.
    for (let i = 0; i < fresh.length; i += o.batch) {
      const slice = fresh.slice(i, i + o.batch)
      tx(() => {
        for (const f of slice) {
          const patch: { dup_of?: number | null; reversal_of?: number | null } = {}
          if (f.dupOf !== null && txnMap.has(f.dupOf)) patch.dup_of = txnMap.get(f.dupOf)!
          if (f.revOf !== null && txnMap.has(f.revOf)) patch.reversal_of = txnMap.get(f.revOf)!
          repo.setFlags(dest, f.dest, patch)
        }
      })
    }

    // ---- txn_links ----
    const insLink = dest.prepare('INSERT INTO txn_links(txn_id,email_id,role,note,created_at) VALUES(?,?,?,?,?) ON CONFLICT(txn_id,email_id) DO NOTHING')
    record('txn_links', pages('txn_links', (r) => {
      const t = txnMap.get(r.txn_id)
      const e = emailMap.get(r.email_id)
      return t !== undefined && e !== undefined && insLink.run(t, e, r.role, r.note ?? null, r.created_at).changes > 0
    }))

    // ---- user_meta (the owner's edits; a live edit is never overwritten) ----
    const insMeta = dest.prepare('INSERT INTO user_meta(txn_id,category,note,tags,hidden,not_dup,updated_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(txn_id) DO NOTHING')
    record('user_meta', pages('user_meta', (r) => {
      const t = txnMap.get(r.txn_id)
      if (t === undefined || insMeta.run(t, r.category ?? null, r.note ?? null, r.tags ?? '[]', r.hidden ?? 0, r.not_dup ?? 0, r.updated_at).changes === 0) return false
      touched.add(t)
      return true
    }))

    // ---- ignored_subjects ----
    const insIgn = dest.prepare('INSERT INTO ignored_subjects(subject,count,first_seen,last_seen) VALUES(?,?,?,?) ON CONFLICT(subject) DO NOTHING')
    record('ignored_subjects', pages('ignored_subjects', (r) => insIgn.run(r.subject, r.count, r.first_seen, r.last_seen).changes > 0))

    // ---- alerts_shown (imported history never pops an alert again) ----
    const insAl = dest.prepare('INSERT INTO alerts_shown(txn_id,shown_at) VALUES(?,?) ON CONFLICT(txn_id) DO NOTHING')
    record('alerts_shown', pages('alerts_shown', (r) => { const t = txnMap.get(r.txn_id); return t !== undefined && insAl.run(t, r.shown_at).changes > 0 }))

    // ---- review_state ----
    const insRv = dest.prepare('INSERT INTO review_state(email_id,state,updated_at) VALUES(?,?,?) ON CONFLICT(email_id) DO NOTHING')
    record('review_state', pages('review_state', (r) => { const e = emailMap.get(r.email_id); return e !== undefined && insRv.run(e, r.state, r.updated_at).changes > 0 }))

    // ---- sync_state: the mailbox cursor, ONLY when it is the same Gmail address, and never over an existing cursor ----
    const keep = !!repo.getSync(dest, 'uidvalidity') || !!repo.getSync(dest, 'last_uid')
    const sawCursor = hasTable(src, 'sync_state') && (src.prepare('SELECT key FROM sync_state').all() as Row[]).some((r) => CURSOR_KEY.test(r.key))
    const copied = pages('sync_state', (r) => {
      if (!o.cursorOk || keep || !CURSOR_KEY.test(r.key)) return false
      return dest.prepare('INSERT INTO sync_state(key,value) VALUES(?,?) ON CONFLICT(key) DO NOTHING').run(r.key, String(r.value)).changes > 0
    })
    record('sync_state', copied)
    cursor = !sawCursor ? 'none' : !o.cursorOk ? 'different-mailbox' : keep ? 'kept' : copied.added > 0 ? 'copied' : 'none'

    // ---- search index (app-maintained, rowid = transaction id) ----
    const ids = [...touched]
    for (let i = 0; i < ids.length; i += o.batch) tx(() => { for (const id of ids.slice(i, i + o.batch)) repo.refreshFts(dest, id) })
  } finally {
    if (o.dryRun) { try { dest.exec('ROLLBACK') } catch { /* no tx */ } }
  }
  return { tables, cursor }
}

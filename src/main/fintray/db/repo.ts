// All SQL for the app lives here and in migrations (PROJECT_STRUCTURE layering rule 3).
// Never INSERT OR REPLACE (it deletes+inserts); only INSERT / ON CONFLICT / UPDATE.
import type Database from 'better-sqlite3'
import { applyAlias, applyCategory, defaults } from '../../../shared/fintray/rules'
import type { FintrayRules, TxnRow, TxnWrite } from '../../../shared/fintray/types'
import type { BalanceRow } from '../../../shared/fintray/insights/balance'
import type { PriorRow } from '../../../shared/fintray/insights/anomaly'

type Db = Database.Database
// SQL rows come back from better-sqlite3 untyped; each exported function declares its own result type.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const prep = (db: Db, sql: string): Database.Statement<unknown[], any> => db.prepare(sql)
type Id = number
type Rules = FintrayRules
export type TxnCols = Partial<TxnWrite> & Record<string, unknown>

export interface TxnFilter {
  from?: number; to?: number; direction?: 'credit' | 'debit'; kind?: string; account?: string; party?: string
  partyNames?: string[]; partyUnknown?: boolean; includeHidden?: boolean; includeDup?: boolean; q?: string
  category?: string; limit?: number; offset?: number
}
export interface TxnView extends TxnRow {
  counterparty_display: string | null; category_auto: string | null; category: string | null; category_user: string | null
  hidden: number; not_dup: number; note: string | null; tags: string[]
}
export interface TxnDetail extends TxnView {
  emails: Array<{ role: string; note: string | null; email_id: number; subject: string; received_at: number; body_text: string }>
}
export interface SummaryBucket { inPaise: number; outPaise: number; count: number }
export interface Summary {
  inPaise: number; outPaise: number; count: number
  byCategory: Record<string, SummaryBucket>; byParty: Record<string, SummaryBucket>; byDay: Record<string, SummaryBucket>; byMonth: Record<string, SummaryBucket>
}
export interface InsertEmail {
  accountKey: string; folder: string; uid: number | null; uidvalidity: number | null; messageId: string | null; sha256: string
  receivedAt: number; from: string; subject: string; authResult: string | null; bodyText: string; raw: Uint8Array | null
  class: 'txn' | 'event' | 'unknown'; parseStatus: 'ok' | 'partial' | 'failed'; parserVersion: number; now: number
}
export interface ReviewItem {
  emailId: number; subject: string; receivedAt: number; class: string; parseStatus: string; bodyText: string; txnId: number | null; state: string
}
export interface Party { name: string; inPaise: number; outPaise: number; count: number; lastAt: number; names: string[]; unknown: boolean }


export const TXN_COLS = ['template', 'direction', 'kind', 'amount_paise', 'occurred_at', 'time_source', 'account_last4', 'counterparty',
  'counterparty_acct', 'counterparty_bank', 'counterparty_ifsc', 'ref_id', 'orig_ref_id', 'balance_paise', 'combined_paise',
  'narration', 'status', 'fingerprint', 'parse_status', 'parser_version'];

export function begin(db: Db): void { db.exec('BEGIN IMMEDIATE'); }
export function commit(db: Db): void { db.exec('COMMIT'); }
export function rollback(db: Db): void { try { db.exec('ROLLBACK'); } catch (e) { /* no tx */ } }

// ---- raw emails ----
export function findEmail(db: Db, sha256: string, messageId: string | null): { id: Id } | null {
  return prep(db, 'SELECT id FROM raw_emails WHERE sha256=? OR (message_id IS NOT NULL AND message_id=?)').get(sha256, messageId || null) || null;
}
export function insertEmail(db: Db, e: InsertEmail): Id {
  const r = prep(db, `INSERT INTO raw_emails(account_key,folder,uid,uidvalidity,message_id,sha256,received_at,from_addr,subject,auth_result,
      body_text,raw,class,parse_status,parser_version,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(e.accountKey, e.folder, e.uid, e.uidvalidity, e.messageId, e.sha256, e.receivedAt, e.from, e.subject, e.authResult,
      e.bodyText, e.raw, e.class, e.parseStatus, e.parserVersion, e.now);
  return Number(r.lastInsertRowid);
}
export function updateEmailParse(db: Db, id: Id, cls: string, parseStatus: string, version: number): void {
  prep(db, 'UPDATE raw_emails SET class=?, parse_status=?, parser_version=? WHERE id=?').run(cls, parseStatus, version, id);
}
export function listEmailsForReparse(db: Db): Array<{ id: Id; subject: string; body_text: string; received_at: number }> {
  return prep(db, "SELECT id, subject, body_text, received_at FROM raw_emails WHERE sha256 NOT LIKE 'sync:%' ORDER BY id").all();
}
export function orphanEvents(db: Db, fromMs: number, toMs: number): Array<{ id: Id; body_text: string; received_at: number }> {
  return prep(db, `SELECT id, body_text, received_at FROM raw_emails WHERE class='event' AND received_at BETWEEN ? AND ?
      AND id NOT IN (SELECT email_id FROM txn_links)`).all(fromMs, toMs);
}

// ---- ignored subjects ----
export function countIgnored(db: Db, subject: string, now: number): void {
  prep(db, `INSERT INTO ignored_subjects(subject,count,first_seen,last_seen) VALUES(?,1,?,?)
    ON CONFLICT(subject) DO UPDATE SET count=count+1, last_seen=excluded.last_seen`).run(subject, now, now);
}
export function listIgnored(db: Db): Array<{ subject: string; count: number; lastSeen: number }> { return prep(db, 'SELECT subject,count,last_seen AS lastSeen FROM ignored_subjects ORDER BY count DESC').all(); }

// ---- transactions ----
export function getTxnRow(db: Db, id: Id): TxnRow | null { return prep(db, 'SELECT * FROM transactions WHERE id=?').get(id) || null; }
export function findByRef(db: Db, refId: string, direction: string): TxnRow | null {
  return prep(db, 'SELECT * FROM transactions WHERE ref_id=? AND direction=?').get(refId, direction) || null;
}
export function findRecentSameFingerprint(db: Db, fp: string, occurredAt: number, windowMs: number): TxnRow | null {
  return prep(db, `SELECT * FROM transactions WHERE fingerprint=? AND ref_id IS NULL AND ABS(occurred_at-?)<=? ORDER BY id LIMIT 1`)
    .get(fp, occurredAt, windowMs) || null;
}
export function findTxnByEmail(db: Db, emailId: Id): TxnRow | null { return prep(db, 'SELECT * FROM transactions WHERE email_id=?').get(emailId) || null; }
export function isLinkedEmail(db: Db, emailId: Id): boolean { return !!prep(db, 'SELECT 1 FROM txn_links WHERE email_id=?').get(emailId); }
export function insertTxn(db: Db, emailId: Id, t: TxnCols, now: number): Id {
  const vals = TXN_COLS.map((c) => t[c] === undefined ? null : t[c]);
  const r = prep(db, `INSERT INTO transactions(email_id,${TXN_COLS.join(',')},created_at) VALUES(?,${TXN_COLS.map(() => '?').join(',')},?)`)
    .run(emailId, ...vals, now);
  return Number(r.lastInsertRowid);
}
export function addLink(db: Db, txnId: Id, emailId: Id, role: 'origin' | 'confirmation' | 'event', note: string | null, now: number): boolean {
  const r = prep(db, 'INSERT INTO txn_links(txn_id,email_id,role,note,created_at) VALUES(?,?,?,?,?) ON CONFLICT(txn_id,email_id) DO NOTHING')
    .run(txnId, emailId, role, note || null, now);
  return r.changes > 0;
}
// Fill only NULL columns of an existing row; time from body beats header; requested -> completed.
export function fillNulls(db: Db, existing: TxnRow, t: TxnCols): boolean {
  const set = []; const vals = [];
  for (const c of ['account_last4', 'counterparty', 'counterparty_acct', 'counterparty_bank', 'counterparty_ifsc', 'orig_ref_id',
    'balance_paise', 'combined_paise', 'narration']) {
    if ((existing as Row)[c] == null && t[c] != null) { set.push(c + '=?'); vals.push(t[c]); }
  }
  if (existing.time_source === 'header' && t.time_source === 'body') { set.push('occurred_at=?', 'time_source=?'); vals.push(t.occurred_at, 'body'); }
  if (existing.status === 'requested' && t.status === 'completed') { set.push('status=?'); vals.push('completed'); }
  if (!set.length) return false;
  prep(db, `UPDATE transactions SET ${set.join(',')} WHERE id=?`).run(...vals, existing.id);
  return true;
}
export function setFlags(db: Db, id: Id, patch: { dup_of?: number | null; reversal_of?: number | null; fingerprint?: string }): void {
  const set = []; const vals = [];
  for (const c of ['dup_of', 'reversal_of', 'fingerprint'] as const) if (c in patch) { set.push(c + '=?'); vals.push(patch[c]); }
  if (set.length) prep(db, `UPDATE transactions SET ${set.join(',')} WHERE id=?`).run(...vals, id);
}
// parse-derived columns only (reparse). Throws on unique-ref collision (caller handles).
export function updateParseColumns(db: Db, id: Id, t: TxnCols): void {
  const cols = TXN_COLS.filter((c) => c !== 'status' || true);
  prep(db, `UPDATE transactions SET ${cols.map((c) => c + '=?').join(',')} WHERE id=?`)
    .run(...cols.map((c) => t[c] === undefined ? null : t[c]), id);
}
export function candidatesForDup(db: Db, amountPaise: number, direction: string, fromMs: number, toMs: number, refBearing: boolean): Array<{ id: Id; account_last4: string | null; counterparty: string | null; occurred_at: number; ref_id: string | null; dup_of: number | null }> {
  return prep(db, `SELECT id, account_last4, counterparty, occurred_at, ref_id, dup_of FROM transactions
    WHERE amount_paise=? AND direction=? AND occurred_at BETWEEN ? AND ? AND ref_id IS ${refBearing ? 'NOT' : ''} NULL`)
    .all(amountPaise, direction, fromMs, toMs);
}
export function findChequeCredit(db: Db, acct: string | null, amountPaise: number, fromMs: number, toMs: number): { id: Id } | null {
  return prep(db, `SELECT id FROM transactions WHERE template='balance_alert' AND kind='CHEQUE' AND direction='credit'
    AND amount_paise=? AND IFNULL(account_last4,'')=IFNULL(?,'') AND occurred_at BETWEEN ? AND ? ORDER BY occurred_at DESC LIMIT 1`)
    .get(amountPaise, acct, fromMs, toMs) || null;
}
export function findChequeTxnNear(db: Db, acct: string | null, fromMs: number, toMs: number): { id: Id } | null {
  return prep(db, `SELECT id FROM transactions WHERE template='balance_alert' AND kind='CHEQUE' AND IFNULL(account_last4,'')=IFNULL(?,'')
    AND occurred_at BETWEEN ? AND ? ORDER BY CASE direction WHEN 'debit' THEN 0 ELSE 1 END, ABS(occurred_at-?) LIMIT 1`)
    .get(acct, fromMs, toMs, (fromMs + toMs) / 2) || null;
}

// ---- FTS (app-maintained; rowid = transactions.id) ----
export function refreshFts(db: Db, id: Id): void {
  const r = prep(db, `SELECT t.counterparty, t.narration, t.ref_id, m.note, m.tags FROM transactions t
    LEFT JOIN user_meta m ON m.txn_id=t.id WHERE t.id=?`).get(id);
  if (!r) return;
  prep(db, 'DELETE FROM txn_fts WHERE rowid=?').run(id);
  prep(db, 'INSERT INTO txn_fts(rowid,counterparty,narration,note,tags,ref_id) VALUES(?,?,?,?,?,?)')
    .run(id, r.counterparty || '', r.narration || '', r.note || '', r.tags || '', r.ref_id || '');
}

// ---- reads for the UI (rules applied at read time) ----
export function rowToTxn(r: Row, rules: Rules): TxnView {
  const t: Row = { ...r };
  t.counterparty_display = applyAlias(rules, r.counterparty);
  t.category_auto = applyCategory(rules, r as Row & { direction: 'credit' | 'debit' });
  t.category = r.m_category != null ? r.m_category : t.category_auto;
  t.category_user = r.m_category != null ? r.m_category : null; t.hidden = r.m_hidden || 0; t.not_dup = r.m_not_dup || 0; t.note = r.m_note || null; t.tags = r.m_tags ? JSON.parse(r.m_tags) : [];
  for (const k of Object.keys(t)) if (k.startsWith('m_')) delete t[k];
  return t as TxnView;
}
const SEL = `SELECT t.*, m.category m_category, m.note m_note, m.tags m_tags, m.hidden m_hidden, m.not_dup m_not_dup
  FROM transactions t LEFT JOIN user_meta m ON m.txn_id=t.id`;
export function listTxns(db: Db, filter?: TxnFilter, rules?: Rules): { rows: TxnView[]; total: number } {
  filter = filter || {}; rules = rules || defaults();
  const w = []; const p = [];
  if (filter.from != null) { w.push('t.occurred_at>=?'); p.push(filter.from); }
  if (filter.to != null) { w.push('t.occurred_at<?'); p.push(filter.to); }
  if (filter.direction) { w.push('t.direction=?'); p.push(filter.direction); }
  if (filter.kind) { w.push('t.kind=?'); p.push(filter.kind); }
  if (filter.account) { w.push('t.account_last4=?'); p.push(filter.account); }
  if (filter.party) { w.push('t.counterparty=?'); p.push(filter.party); }
  if ((Array.isArray(filter.partyNames) && filter.partyNames.length) || filter.partyUnknown) { // alias group = several raw names, optionally the blank one
    const names = Array.isArray(filter.partyNames) ? filter.partyNames : [];
    const parts = []; if (names.length) { parts.push('t.counterparty IN (' + names.map(() => '?').join(',') + ')'); p.push(...names); }
    if (filter.partyUnknown) parts.push('t.counterparty IS NULL');
    w.push('(' + parts.join(' OR ') + ')');
  }
  if (!filter.includeHidden) w.push('IFNULL(m.hidden,0)=0');
  if (!filter.includeDup) w.push('(t.dup_of IS NULL OR IFNULL(m.not_dup,0)=1)');
  if (filter.q) { // FTS5 prefix match on every word; falls back to LIKE when FTS cannot parse or finds nothing
    const words = String(filter.q).trim().split(/\s+/).filter(Boolean);
    const like = '%' + String(filter.q).trim().replace(/[\\%_]/g, '\\$&') + '%';
    const likeSql = `(t.counterparty LIKE ? ESCAPE '\\' OR t.narration LIKE ? ESCAPE '\\' OR t.ref_id LIKE ? ESCAPE '\\' OR m.note LIKE ? ESCAPE '\\' OR m.tags LIKE ? ESCAPE '\\')`;
    let used = false;
    try {
      const match = words.map((x) => '"' + x.replace(/"/g, '""') + '"*').join(' ');
      const ids = prep(db, 'SELECT rowid FROM txn_fts WHERE txn_fts MATCH ?').all(match);
      if (ids.length) { w.push('t.id IN (SELECT rowid FROM txn_fts WHERE txn_fts MATCH ?)'); p.push(match); used = true; }
    } catch (e) { /* bad FTS syntax: use LIKE */ }
    if (!used) { w.push(likeSql); p.push(like, like, like, like, like); }
  }
  const where = w.length ? ' WHERE ' + w.join(' AND ') : '';
  const total = prep(db, `SELECT count(*) c FROM transactions t LEFT JOIN user_meta m ON m.txn_id=t.id${where}`).get(...p).c;
  const lim = filter.limit || 100, off = filter.offset || 0;
  if (filter.category) { // category is resolved at read time (rules + user_meta), so filter first, then page
    const all = prep(db, `${SEL}${where} ORDER BY t.occurred_at DESC, t.id DESC`).all(...p).map((r) => rowToTxn(r, rules)).filter((r) => r.category === filter.category);
    return { rows: all.slice(off, off + lim), total: all.length };
  }
  const rows = prep(db, `${SEL}${where} ORDER BY t.occurred_at DESC, t.id DESC LIMIT ? OFFSET ?`).all(...p, lim, off).map((r) => rowToTxn(r, rules));
  return { rows, total };
}
export function getTxn(db: Db, id: Id, rules?: Rules): TxnDetail | null {
  const r = prep(db, `${SEL} WHERE t.id=?`).get(id);
  if (!r) return null;
  const t = rowToTxn(r, rules || defaults()) as TxnDetail;
  t.emails = prep(db, `SELECT l.role, l.note, e.id email_id, e.subject, e.received_at, e.body_text FROM txn_links l
    JOIN raw_emails e ON e.id=l.email_id WHERE l.txn_id=? ORDER BY e.received_at`).all(id);
  return t;
}
// owner's edits: upsert user_meta (never touched by reparse)
export function setMeta(db: Db, id: Id, patch: { category?: string | null; note?: string | null; tags?: string[]; hidden?: boolean; notDup?: boolean }, now?: number): void {
  const cur = prep(db, 'SELECT * FROM user_meta WHERE txn_id=?').get(id) || { category: null, note: null, tags: '[]', hidden: 0, not_dup: 0 };
  const n = { category: 'category' in patch ? patch.category : cur.category, note: 'note' in patch ? patch.note : cur.note,
    tags: 'tags' in patch ? JSON.stringify(patch.tags || []) : cur.tags,
    hidden: 'hidden' in patch ? (patch.hidden ? 1 : 0) : cur.hidden, not_dup: 'notDup' in patch ? (patch.notDup ? 1 : 0) : cur.not_dup };
  prep(db, `INSERT INTO user_meta(txn_id,category,note,tags,hidden,not_dup,updated_at) VALUES(?,?,?,?,?,?,?)
    ON CONFLICT(txn_id) DO UPDATE SET category=excluded.category, note=excluded.note, tags=excluded.tags,
    hidden=excluded.hidden, not_dup=excluded.not_dup, updated_at=excluded.updated_at`)
    .run(id, n.category, n.note, n.tags, n.hidden, n.not_dup, now || Date.now());
  refreshFts(db, id);
}

// ---- Phase 4 reads ----
const istDay = (ms: number): string => new Date(ms + 330 * 60000).toISOString().slice(0, 10);
// summary: excludes hidden and auto-flagged duplicates (unless the owner said "not a duplicate"); reversals stay (both legs shown, net is true).
// opts.excludeDuplicates (config totals.excludeDuplicates, default false): when false, echo-flagged rows (dup_of) count in totals; hidden rows never do.
export function summary(db: Db, f?: TxnFilter, rules?: Rules, opts?: { excludeDuplicates?: boolean }): Summary {
  f = f || {}; rules = rules || defaults();
  const { rows } = listTxns(db, { from: f.from, to: f.to, account: f.account, direction: f.direction, kind: f.kind, partyNames: f.partyNames, partyUnknown: f.partyUnknown, q: f.q, limit: 1000000, includeDup: !(opts && opts.excludeDuplicates) }, rules);
  const out = { inPaise: 0, outPaise: 0, count: 0, byCategory: {}, byParty: {}, byDay: {}, byMonth: {} };
  for (const r of rows) {
    if (f.category && r.category !== f.category) continue;
    const credit = r.direction === 'credit';
    out.count++; if (credit) out.inPaise += r.amount_paise; else out.outPaise += r.amount_paise;
    const cat = r.category || 'Uncategorized', party = r.counterparty_display || '(unknown)', day = istDay(r.occurred_at), mon = day.slice(0, 7);
    const bump = (o: Record<string, SummaryBucket>, k: string): void => { const e = o[k] || (o[k] = { inPaise: 0, outPaise: 0, count: 0 }); e.count++; e[credit ? 'inPaise' : 'outPaise'] += r.amount_paise; };
    bump(out.byCategory, cat); bump(out.byParty, party); bump(out.byDay, day); bump(out.byMonth, mon);
  }
  return out;
}
// latest known balance per account (from the newest mail that carried one)
export function latestBalances(db: Db): Array<{ account: string; balancePaise: number; at: number }> {
  return prep(db, `SELECT account_last4 account, balance_paise balancePaise, occurred_at at FROM transactions t WHERE balance_paise IS NOT NULL AND status!='requested' AND account_last4 IS NOT NULL
    AND id=(SELECT id FROM transactions x WHERE x.account_last4=t.account_last4 AND x.balance_paise IS NOT NULL AND x.status!='requested' ORDER BY x.occurred_at DESC, x.id DESC LIMIT 1) ORDER BY account_last4`).all();
}
export function countTxns(db: Db): number { return prep(db, 'SELECT count(*) n FROM transactions').get().n; }
export function listAccounts(db: Db): string[] { return prep(db, 'SELECT DISTINCT account_last4 a FROM transactions WHERE account_last4 IS NOT NULL ORDER BY 1').all().map((r) => r.a); }
export function listKinds(db: Db): string[] { return prep(db, 'SELECT DISTINCT kind k FROM transactions ORDER BY 1').all().map((r) => r.k); }
// parties grouped by alias-normalised name (blank counterparty -> "(unknown)")
export function listParties(db: Db, f?: TxnFilter, rules?: Rules, opts?: { excludeDuplicates?: boolean }): Party[] {
  f = f || {}; rules = rules || defaults();
  const w = []; const p = [];
  if (f.from != null) { w.push('t.occurred_at>=?'); p.push(f.from); }
  if (f.to != null) { w.push('t.occurred_at<?'); p.push(f.to); }
  w.push('IFNULL(m.hidden,0)=0'); if (opts && opts.excludeDuplicates) w.push('(t.dup_of IS NULL OR IFNULL(m.not_dup,0)=1)');
  const rows = prep(db, `SELECT t.counterparty, t.direction, t.amount_paise, t.occurred_at FROM transactions t LEFT JOIN user_meta m ON m.txn_id=t.id WHERE ${w.join(' AND ')}`).all(...p);
  const g = new Map();
  for (const r of rows) {
    const name = applyAlias(rules, r.counterparty) || '(unknown)';
    const e = g.get(name) || { name, inPaise: 0, outPaise: 0, count: 0, lastAt: 0, names: new Set() };
    e.count++; e[r.direction === 'credit' ? 'inPaise' : 'outPaise'] += r.amount_paise; e.lastAt = Math.max(e.lastAt, r.occurred_at); e.names.add(r.counterparty);
    g.set(name, e);
  }
  return [...g.values()].map((e) => ({ ...e, names: [...e.names].filter((x) => x != null), unknown: e.names.has(null) }))
    .sort((a, b) => (b.inPaise + b.outPaise) - (a.inPaise + a.outPaise) || a.name.localeCompare(b.name));
}
// Needs-review queue: unknown / non-ok mails and partial transactions' mails, minus those marked reviewed.
export function reviewQueue(db: Db, opts?: { includeReviewed?: boolean }): ReviewItem[] {
  const incl = opts && opts.includeReviewed;
  return prep(db, `SELECT e.id emailId, e.subject, e.received_at receivedAt, e.class, e.parse_status parseStatus, e.body_text bodyText,
      (SELECT id FROM transactions t WHERE t.email_id=e.id) txnId, IFNULL(r.state,'open') state
    FROM raw_emails e LEFT JOIN review_state r ON r.email_id=e.id
    WHERE (e.class='unknown' OR e.parse_status!='ok' OR e.id IN (SELECT email_id FROM transactions WHERE parse_status='partial'))
      ${incl ? '' : "AND IFNULL(r.state,'open')!='reviewed'"} ORDER BY e.received_at DESC, e.id DESC`).all();
}
export function setReviewState(db: Db, emailId: Id, state: string, now?: number): void {
  if (!prep(db, 'SELECT 1 FROM raw_emails WHERE id=?').get(emailId)) throw Object.assign(new Error('no such email'), { code: 'NOT_FOUND' });
  prep(db, `INSERT INTO review_state(email_id,state,updated_at) VALUES(?,?,?) ON CONFLICT(email_id) DO UPDATE SET state=excluded.state, updated_at=excluded.updated_at`)
    .run(emailId, state === 'reviewed' ? 'reviewed' : 'open', now || Date.now());
}
export function getEmailRow(db: Db, id: Id): { id: Id; subject: string; body_text: string; received_at: number } | null { return prep(db, 'SELECT id, subject, body_text, received_at FROM raw_emails WHERE id=?').get(id) || null; }

// ---- Phase 5 reads ----
const BAL_COLS = 'id, account_last4, direction, amount_paise, occurred_at, balance_paise, dup_of, status';
// every row needed by the continuity check (all accounts); optionally only the newest `limit` rows of one account (alert time)
export function balanceRows(db: Db, account?: string | null, limit?: number): BalanceRow[] {
  if (account && limit) return prep(db, `SELECT ${BAL_COLS} FROM transactions WHERE account_last4=? ORDER BY occurred_at DESC, id DESC LIMIT ?`).all(account, limit).reverse();
  return prep(db, `SELECT ${BAL_COLS} FROM transactions WHERE account_last4 IS NOT NULL ORDER BY account_last4, occurred_at, id`).all();
}
// earlier non-duplicate rows with a counterparty (input of the anomaly hints); the txn itself is excluded
export function priorForHints(db: Db, txn: { id: Id; occurred_at: number }): PriorRow[] {
  return prep(db, `SELECT counterparty, direction, amount_paise, occurred_at FROM transactions
    WHERE counterparty IS NOT NULL AND dup_of IS NULL AND id!=? AND (occurred_at<? OR (occurred_at=? AND id<?))`).all(txn.id, txn.occurred_at, txn.occurred_at, txn.id);
}
// visible rows of a time range for the daily summary (hidden never; dup rows only if excludeDuplicates is off)
export function rowsBetween(db: Db, from: number, to: number, opts?: { excludeDuplicates?: boolean }): Array<{ direction: 'credit' | 'debit'; amount_paise: number }> {
  return prep(db, `SELECT t.direction, t.amount_paise FROM transactions t LEFT JOIN user_meta m ON m.txn_id=t.id
    WHERE t.occurred_at>=? AND t.occurred_at<? AND IFNULL(m.hidden,0)=0 ${opts && opts.excludeDuplicates ? 'AND (t.dup_of IS NULL OR IFNULL(m.not_dup,0)=1)' : ''}`).all(from, to);
}

export function latestTxnRow(db: Db): TxnRow | null { return prep(db, 'SELECT * FROM transactions ORDER BY occurred_at DESC, id DESC LIMIT 1').get() || null; }
export function markAlertShown(db: Db, txnId: Id, now?: number): void { prep(db, 'INSERT OR IGNORE INTO alerts_shown(txn_id,shown_at) VALUES(?,?)').run(txnId, now || Date.now()); }
export function wasAlertShown(db: Db, txnId: Id): boolean { return !!prep(db, 'SELECT 1 FROM alerts_shown WHERE txn_id=?').get(txnId); }
export function getSync(db: Db, key: string): string | null { const r = prep(db, 'SELECT value FROM sync_state WHERE key=?').get(key); return r ? r.value : null; }
export function setSync(db: Db, key: string, value: unknown): void { prep(db, 'INSERT INTO sync_state(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, String(value)); }

// ---- Phase 319: "While you were away" runs (M27-2 `0003_away`, M27-5). Rows are never deleted. ----
export interface AwayRunInput { fromAt: number | null; toAt: number | null; creditCount: number; creditPaise: number; debitCount: number; debitPaise: number; txnIds: number[]; kind?: 'away' | 'first_scan'; sinceDate?: string | null }
export interface AwayRun { id: Id; fromAt: number | null; toAt: number | null; creditCount: number; creditPaise: number; debitCount: number; debitPaise: number; txnIds: number[]; kind: 'away' | 'first_scan'; sinceDate: string | null; createdAt: number; shownAt: number | null; dismissedAt: number | null }
export const AWAY_MAX_IDS = 500
function awayRow(r: Row): AwayRun {
  let ids: number[] = []
  try { const v = JSON.parse(r.txn_ids); if (Array.isArray(v)) ids = v.filter((x: unknown) => Number.isInteger(x)) } catch { /* corrupt list = empty */ }
  return { id: r.id, fromAt: r.from_at, toAt: r.to_at, creditCount: r.credit_count, creditPaise: r.credit_paise, debitCount: r.debit_count, debitPaise: r.debit_paise,
    txnIds: ids, kind: r.kind, sinceDate: r.since_date, createdAt: r.created_at, shownAt: r.shown_at, dismissedAt: r.dismissed_at }
}
export function insertAwayRun(db: Db, a: AwayRunInput, now: number): Id {
  const r = prep(db, 'INSERT INTO away_runs(from_at,to_at,credit_count,credit_paise,debit_count,debit_paise,txn_ids,kind,since_date,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)')
    .run(a.fromAt, a.toAt, a.creditCount, a.creditPaise, a.debitCount, a.debitPaise, JSON.stringify(a.txnIds.slice(0, AWAY_MAX_IDS)), a.kind || 'away', a.sinceDate ?? null, now)
  return Number(r.lastInsertRowid)
}
export function markAwayShown(db: Db, id: Id, now: number): void { prep(db, 'UPDATE away_runs SET shown_at=? WHERE id=? AND shown_at IS NULL').run(now, id) }
export function dismissAway(db: Db, id: Id, now: number): void { prep(db, 'UPDATE away_runs SET dismissed_at=? WHERE id=? AND dismissed_at IS NULL').run(now, id) }
export function getAwayRun(db: Db, id: Id): AwayRun | null { const r = prep(db, 'SELECT * FROM away_runs WHERE id=?').get(id); return r ? awayRow(r) : null }
/** Runs the owner has not dismissed (the Today banner), newest first. */
export function listAwayRuns(db: Db, opts?: { includeDismissed?: boolean; limit?: number }): AwayRun[] {
  const where = opts?.includeDismissed ? '' : 'WHERE dismissed_at IS NULL'
  return (prep(db, `SELECT * FROM away_runs ${where} ORDER BY id DESC LIMIT ?`).all(opts?.limit ?? 50) as Row[]).map(awayRow)
}

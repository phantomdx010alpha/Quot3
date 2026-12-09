import { createHash } from 'node:crypto'
import type { FintrayDb } from './open'
import { isUnconfirmedStub } from './syncRepo'
import * as repo from './repo'
import { parseEmail, PARSER_VERSION } from '../../../shared/fintray/parsers'
import { parseKotak } from '../../../shared/fintray/parsers/kotak'
import { normalizeText } from '../../../shared/fintray/text'
import { istDate } from '../../../shared/fintray/dates'
import { defaults } from '../../../shared/fintray/rules'
import { DAY_MS as DAY, SAME_ALERT_MS, fingerprint, namesOverlap, senderOk, toRow } from '../../../shared/fintray/ingest'
import type { FintrayRules, ParsedTxn, ChequeEvent, TxnRow } from '../../../shared/fintray/types'

type Db = FintrayDb
const sha = (algo: 'sha256', x: string | Uint8Array): string => createHash(algo).update(x).digest('hex')

/** A mail handed to ingest (the mail engine, Phase 319, builds it; tests build it by hand). */
export interface IngestEmail {
  from?: string | null
  subject?: string | null
  text?: string | null
  /** Date header, epoch ms */
  date: number
  raw?: Uint8Array | null
  messageId?: string | null
  accountKey?: string | null
  folder?: string | null
  uid?: number | null
  uidvalidity?: number | null
  authResult?: string | null
}
export interface IngestCtx { rules?: FintrayRules; now?: number; senders?: string[] }
export interface IngestResult {
  outcome: 'stored' | 'ignored' | 'duplicate_email'
  emailId: number | null
  txnId: number | null
  isNewTxn: boolean
  linkedToExisting: boolean
  template: string | null
  parseStatus: string | null
  reversalOf: number | null
  dupOf: number | null
  txn: TxnRow | null
}

function emptyResult(outcome: IngestResult['outcome'], extra?: Partial<IngestResult>): IngestResult {
  return { outcome, emailId: null, txnId: null, isNewTxn: false, linkedToExisting: false, template: null, parseStatus: null,
    reversalOf: null, dupOf: null, txn: null, ...(extra || {}) };
}
// echo-duplicate badge (flag only): no-ref alert mirroring a ref-bearing txn (KT §5.4)
function flagDuplicates(db: Db, id: number, t: ReturnType<typeof withFp>): number | null {
  const hasRef = t.ref_id != null;
  const rows = repo.candidatesForDup(db, t.amount_paise, t.direction, t.occurred_at - 2 * DAY, t.occurred_at + 2 * DAY, !hasRef);
  let dupOf: number | null = null;
  for (const c of rows) {
    if (c.id === id || istDate(c.occurred_at) !== istDate(t.occurred_at)) continue;
    if (c.account_last4 && t.account_last4 && c.account_last4 !== t.account_last4) continue;
    if (!namesOverlap(c.counterparty, t.counterparty)) continue;
    if (hasRef) { if (c.dup_of == null) repo.setFlags(db, c.id, { dup_of: id }); } else { dupOf = c.id; break; }
  }
  if (dupOf) repo.setFlags(db, id, { dup_of: dupOf });
  return dupOf;
}
// cheque bounce (credit then same-amount debit within 7 days) and NEFT return -> reversal_of
function linkReversal(db: Db, id: number, t: ReturnType<typeof withFp>): number | null {
  let rev: number | null = null;
  if (t.orig_ref_id) { const o = repo.findByRef(db, t.orig_ref_id, 'debit'); if (o) rev = o.id; }
  if (!rev && t.template === 'balance_alert' && t.kind === 'CHEQUE' && t.direction === 'debit') {
    const c = repo.findChequeCredit(db, t.account_last4, t.amount_paise, t.occurred_at - 7 * DAY, t.occurred_at);
    if (c) rev = c.id;
  }
  if (rev) repo.setFlags(db, id, { reversal_of: rev });
  return rev;
}
// cheque_returned event: attach as a note to the matching cheque txn (account + date; not amount)
function attachEvent(db: Db, emailId: number, ev: ChequeEvent, whenMs: number, now: number): number | null {
  const m = repo.findChequeTxnNear(db, ev.accountLast4, whenMs - 2 * DAY, whenMs + 2 * DAY);
  if (!m) return null;
  repo.addLink(db, m.id, emailId, 'event', ev.note, now);
  return m.id;
}
function adoptOrphanEvents(db: Db, id: number, t: ReturnType<typeof withFp>, now: number): void {
  if (t.template !== 'balance_alert' || t.kind !== 'CHEQUE') return;
  for (const e of repo.orphanEvents(db, t.occurred_at - 2 * DAY, t.occurred_at + 2 * DAY)) {
    const k = parseKotak(normalizeText(e.body_text));
    if (k && k.type === 'event' && k.event.accountLast4 === t.account_last4) repo.addLink(db, id, e.id, 'event', k.event.note, now);
  }
}

// store a parsed txn for an email: link to an existing one or insert. -> {txnId,isNew,linked}
export function withFp(p: ParsedTxn) {
  const r = toRow(p)
  return { ...r, fingerprint: fingerprint(r) }
}

export function storeTxn(db: Db, emailId: number, p: ParsedTxn, now: number): { txnId: number; isNew: boolean; linked: boolean; reversalOf: number | null; dupOf: number | null } {
  const t = withFp(p);
  let existing: TxnRow | null = null;
  if (t.ref_id) existing = repo.findByRef(db, t.ref_id, t.direction);
  else existing = repo.findRecentSameFingerprint(db, t.fingerprint, t.occurred_at, SAME_ALERT_MS);
  if (existing) {
    // Phase 323: a payment received from another device is still NEW to this computer when its own first mail arrives (card as usual).
    const firstOwnMail = isUnconfirmedStub(db, existing.id);
    repo.addLink(db, existing.id, emailId, 'confirmation', null, now);
    repo.fillNulls(db, existing, t);
    repo.refreshFts(db, existing.id);
    return { txnId: existing.id, isNew: firstOwnMail, linked: true, reversalOf: existing.reversal_of, dupOf: existing.dup_of };
  }
  const id = repo.insertTxn(db, emailId, t, now);
  repo.addLink(db, id, emailId, 'origin', null, now);
  const reversalOf = linkReversal(db, id, t);
  const dupOf = flagDuplicates(db, id, t);
  adoptOrphanEvents(db, id, t, now);
  repo.refreshFts(db, id);
  return { txnId: id, isNew: true, linked: false, reversalOf, dupOf };
}

export function ingestEmail(db: Db, email: IngestEmail, ctx?: IngestCtx): IngestResult {
  ctx = ctx || {};
  const rules = ctx.rules || defaults();
  const now = ctx.now || Date.now();
  if (!senderOk(email.from, ctx.senders)) return emptyResult('ignored', { template: 'wrong_sender' }); // not stored, not counted
  const outcome = parseEmail(email, { rules });
  const subject = String(email.subject || '').replace(/\s+/g, ' ').trim();
  if (outcome.class === 'ignore') {
    repo.countIgnored(db, subject, now); // the subject only; never body, never raw
    return emptyResult('ignored', { template: outcome.reason });
  }
  const bodyText = normalizeText(email.text);
  const hash = sha('sha256', email.raw || bodyText);
  repo.begin(db);
  try {
    const dup = repo.findEmail(db, hash, email.messageId || null);
    if (dup) { repo.commit(db); return emptyResult('duplicate_email', { emailId: dup.id }); }
    const emailId = repo.insertEmail(db, { accountKey: String(email.accountKey || '').toLowerCase(), folder: email.folder || 'INBOX',
      uid: email.uid == null ? null : email.uid, uidvalidity: email.uidvalidity == null ? null : email.uidvalidity,
      messageId: email.messageId || null, sha256: hash, receivedAt: email.date, from: String(email.from || ''), subject,
      authResult: email.authResult || null, bodyText, raw: email.raw || null, class: outcome.class,
      parseStatus: outcome.parseStatus, parserVersion: PARSER_VERSION, now });
    const res = emptyResult('stored', { emailId, template: outcome.reason, parseStatus: outcome.parseStatus });
    if (outcome.class === 'txn') {
      const s = storeTxn(db, emailId, outcome.parsed as ParsedTxn, now);
      Object.assign(res, { txnId: s.txnId, isNewTxn: s.isNew, linkedToExisting: s.linked, reversalOf: s.reversalOf, dupOf: s.dupOf });
      res.txn = repo.getTxnRow(db, s.txnId);
    } else if (outcome.class === 'event') {
      attachEvent(db, emailId, outcome.event as ChequeEvent, email.date, now);
    }
    repo.commit(db);
    return res;
  } catch (e) { repo.rollback(db); throw e; }
}


// reparseAll(db,{rules}): recompute parse columns from raw_emails. Never touches user_meta or deletes rows.
import type { FintrayDb } from './open'
import * as repo from './repo'
import { parseEmail, PARSER_VERSION } from '../../../shared/fintray/parsers'
import { defaults } from '../../../shared/fintray/rules'
import type { FintrayRules } from '../../../shared/fintray/types'
import { storeTxn, withFp } from './ingest'

export interface ReparseStats { emails: number; updated: number; newTxns: number; collisions: number; parserVersion: number }
export interface ReparseOneResult { class: string; parseStatus: string; reason: string; txnId: number | null; newTxn: boolean; collision: boolean }

export function reparseAll(db: FintrayDb, opts?: { rules?: FintrayRules; now?: number }): ReparseStats {
  const rules = (opts && opts.rules) || defaults();
  const now = (opts && opts.now) || Date.now();
  const stats: ReparseStats = { emails: 0, updated: 0, newTxns: 0, collisions: 0, parserVersion: PARSER_VERSION };
  repo.begin(db);
  try {
    for (const e of repo.listEmailsForReparse(db)) {
      stats.emails++;
      const o = parseEmail({ subject: e.subject, text: e.body_text, date: e.received_at }, { rules });
      const cls = o.class === 'ignore' ? 'unknown' : o.class; // stored mail is never dropped
      repo.updateEmailParse(db, e.id, cls, o.class === 'ignore' ? 'failed' : o.parseStatus, PARSER_VERSION);
      if (o.class !== 'txn') continue;
      const own = repo.findTxnByEmail(db, e.id);
      if (own) {
        const t = withFp(o.parsed as NonNullable<typeof o.parsed>);
        try { repo.updateParseColumns(db, own.id, t); repo.refreshFts(db, own.id); stats.updated++; } catch (err) { stats.collisions++; }
      } else if (!repo.isLinkedEmail(db, e.id)) {
        storeTxn(db, e.id, o.parsed as NonNullable<typeof o.parsed>, now); stats.newTxns++;
      }
    }
    repo.commit(db);
  } catch (err) { repo.rollback(db); throw err; }
  return stats;
}

// Re-parse ONE stored email (Needs-review "Re-parse"). Same rules as reparseAll: never deletes, never touches user_meta.
export function reparseEmail(db: FintrayDb, emailId: number, opts?: { rules?: FintrayRules; now?: number }): ReparseOneResult {
  const rules = (opts && opts.rules) || defaults();
  const now = (opts && opts.now) || Date.now();
  const e = repo.getEmailRow(db, emailId);
  if (!e) throw Object.assign(new Error('no such email'), { code: 'NOT_FOUND' });
  const o = parseEmail({ subject: e.subject, text: e.body_text, date: e.received_at }, { rules });
  const cls = o.class === 'ignore' ? 'unknown' : o.class;
  let txnId: number | null = null, newTxn = false, collision = false;
  repo.begin(db);
  try {
    repo.updateEmailParse(db, e.id, cls, o.class === 'ignore' ? 'failed' : o.parseStatus, PARSER_VERSION);
    if (o.class === 'txn') {
      const own = repo.findTxnByEmail(db, e.id);
      if (own) {
        const t = withFp(o.parsed as NonNullable<typeof o.parsed>);
        try { repo.updateParseColumns(db, own.id, t); repo.refreshFts(db, own.id); txnId = own.id; } catch (err) { collision = true; }
      } else if (!repo.isLinkedEmail(db, e.id)) { txnId = storeTxn(db, e.id, o.parsed as NonNullable<typeof o.parsed>, now).txnId; newTxn = true; }
    }
    repo.commit(db);
  } catch (err) { repo.rollback(db); throw err; }
  return { class: cls, parseStatus: o.parseStatus, reason: o.reason, txnId, newTxn, collision };
}

// Pure alert decisions + card text (API_CONTRACTS §10). No Electron, no DB. Filters apply to the popup only; everything is stored regardless.
import { formatRupees } from './money'
import { applyAlias } from './rules'
import type { FintrayRules, TxnRow } from './types'
const IST = 330 * 60000;

export interface AlertCfg { credits: boolean; debits: boolean; minRupees: number; highlightRupees: number; maxAgeHours: number; digestAbove?: number }
export interface DecideCtx { now: number; receivedAt?: number | null; isBackfill?: boolean; paused?: boolean; isNewTxn?: boolean }
export type AlertTxn = Pick<TxnRow, 'direction' | 'amount_paise' | 'occurred_at' | 'dup_of'>
export interface CardTxn { direction: 'credit' | 'debit'; amount_paise: number; counterparty?: string | null; kind?: string | null; account_last4?: string | null; balance_paise?: number | null; occurred_at?: number | null }
export interface CardText { kind: 'credit' | 'debit' | 'digest' | 'away'; title: string; detail: string; highlight: boolean; warn?: string }

// decide(alertsCfg, txn(row), {now, receivedAt, isBackfill, paused, isNewTxn}) -> {show, reason, highlight}
export function decide(cfg: AlertCfg, txn: AlertTxn | null | undefined, ctx: DecideCtx): { show: boolean; reason: string; highlight: boolean } {
  const no = (reason: string) => ({ show: false, reason, highlight: false });
  if (!txn) return no('no_txn');
  if (ctx.isNewTxn === false) return no('not_new');       // a confirmation of an already-known txn
  if (ctx.isBackfill) return no('backfill');
  if (ctx.paused) return no('paused');
  if (txn.dup_of != null) return no('echo_duplicate');
  const age = ctx.now - (ctx.receivedAt != null ? ctx.receivedAt : txn.occurred_at);
  if (cfg.maxAgeHours > 0 && age > cfg.maxAgeHours * 3600000) return no('too_old');
  if (txn.direction === 'credit' && !cfg.credits) return no('credits_off');
  if (txn.direction === 'debit' && !cfg.debits) return no('debits_off');
  if (txn.amount_paise < Math.round(cfg.minRupees * 100)) return no('below_minimum');
  return { show: true, reason: 'ok', highlight: cfg.highlightRupees > 0 && txn.amount_paise >= Math.round(cfg.highlightRupees * 100) };
}

// batch(items[{txn,highlight}], digestAbove) -> {singles:[...], digest:null|{count,inPaise,outPaise}}
export function batch<T extends { txn: { direction: string; amount_paise: number } }>(items: T[], digestAbove: number): { singles: T[]; digest: { count: number; inPaise: number; outPaise: number } | null } {
  if (items.length <= digestAbove) return { singles: items, digest: null };
  let inP = 0, outP = 0;
  for (const it of items) { if (it.txn.direction === 'credit') inP += it.txn.amount_paise; else outP += it.txn.amount_paise; }
  return { singles: [], digest: { count: items.length, inPaise: inP, outPaise: outP } };
}

export function istClock(ms: number): string {
  const d = new Date(ms + IST); let h = d.getUTCHours(); const m = String(d.getUTCMinutes()).padStart(2, '0');
  const ap = h >= 12 ? 'PM' : 'AM'; h = h % 12 || 12; return `${h}:${m} ${ap}`;
}
// cardText(txn, {rules, accounts, highlight, warn}) -> {kind, title, detail, highlight}; never prints null/undefined
export function cardText(txn: CardTxn, o?: { rules?: Pick<FintrayRules, 'aliases'>; accounts?: Array<{ last4: string; nickname?: string }>; highlight?: boolean; warn?: string | null }): CardText {
  o = o || {};
  const credit = txn.direction === 'credit';
  const parts: string[] = [];
  const who = txn.counterparty ? (o.rules ? applyAlias(o.rules, txn.counterparty) : txn.counterparty) : null;
  if (who) parts.push(who);
  if (txn.kind && txn.kind !== 'OTHER') parts.push(txn.kind);
  if (txn.account_last4) {
    const acc = (o.accounts || []).find((a) => a.last4 === txn.account_last4);
    parts.push('A/c …' + txn.account_last4 + (acc && acc.nickname ? ' (' + acc.nickname + ')' : ''));
  }
  if (typeof txn.balance_paise === 'number' && Number.isInteger(txn.balance_paise)) parts.push('Bal ' + formatRupees(txn.balance_paise, { compact: true }));
  if (typeof txn.occurred_at === 'number' && Number.isInteger(txn.occurred_at)) parts.push(istClock(txn.occurred_at));
  const out: CardText = { kind: credit ? 'credit' : 'debit', title: (credit ? 'Received ' : 'Sent ') + formatRupees(txn.amount_paise, { compact: true }),
    detail: parts.join(' · '), highlight: !!o.highlight };
  if (o.warn) out.warn = o.warn;   // optional amber third line (Phase 5)
  return out;
}
export function digestText(d: { count: number; inPaise: number; outPaise: number }): CardText {
  const parts: string[] = [];
  if (d.inPaise) parts.push('in ' + formatRupees(d.inPaise, { compact: true }));
  if (d.outPaise) parts.push('out ' + formatRupees(d.outPaise, { compact: true }));
  return { kind: 'digest', title: d.count + ' new transactions', detail: parts.join(' · '), highlight: false };
}

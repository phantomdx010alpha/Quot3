import type { Direction, RawTxn } from '../types'
// Last resort for non-ignored mail (KOTAK_TEMPLATES §3 "Unknown-but-moneyish").
const MONEY_WORDS = /credited|debited|received|paid|withdraw|deposit|transfer/i;
const CREDIT = /credited|received|deposit/i, DEBIT = /debited|paid|withdraw/i;
const AMT = /(?:Rs\.?|INR)\s*([\d,]+(?:\.\d{1,2})?)/i;
const DATE = /(\d{2}-(?:\d{2}|[A-Za-z]{3})-\d{4})/;
const ACC = /([Xx]+\d{4})/;
export function hasMoneyWords(n: string): boolean { return MONEY_WORDS.test(n); }
// -> raw object (partial) | null when no amount
export function parseGeneric(n: string): RawTxn | null {
  const a = AMT.exec(n);
  if (!a || !hasMoneyWords(n)) return null;
  const c = n.search(CREDIT), d = n.search(DEBIT);
  let direction: Direction | null = null;
  if (c >= 0 && (d < 0 || c < d)) direction = 'credit'; else if (d >= 0) direction = 'debit';
  if (!direction) return null;
  const dt = DATE.exec(n), ac = ACC.exec(n);
  return { direction, kind: 'OTHER', amt: a[1] ?? null, date: dt ? (dt[1] ?? null) : null, acct: ac ? (ac[1] ?? null) : null };
}

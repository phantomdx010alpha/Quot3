// Anomaly hints (Phase 5c). Pure. hints(txn, prior, opts) -> [string] (priority order, no duplicates).
// prior: earlier non-duplicate rows [{counterparty, direction, amount_paise, occurred_at}] (the txn itself excluded).
// opts: {norm: name->key (alias-aware), highlightPaise, windowMs (default 10 min), minPriorForMedian (5), medianFactor (3), formatRupees}
export interface PriorRow { counterparty: string | null; direction: 'credit' | 'debit'; amount_paise: number; occurred_at: number }
export interface HintOpts { norm?: (name: string) => string | null; highlightPaise?: number; windowMs?: number; minPriorForMedian?: number; medianFactor?: number; formatRupees?: (paise: number) => string }
const DEFAULT_WINDOW = 10 * 60000;
const key = (opts: HintOpts, name: string): string => String((opts.norm ? opts.norm(name) : name) || '').trim().toLowerCase();
export function median(nums: number[]): number { const a = nums.slice().sort((x, y) => x - y), m = a.length >> 1; return a.length % 2 ? (a[m] ?? 0) : ((a[m - 1] ?? 0) + (a[m] ?? 0)) / 2; }

export function hints(txn: PriorRow, prior: PriorRow[] | null | undefined, opts?: HintOpts): string[] {
  opts = opts || {}; prior = prior || [];
  const out: string[] = [], fmt = opts.formatRupees || ((p: number) => 'Rs ' + (p / 100));
  const credit = txn.direction === 'credit', prep = credit ? 'from' : 'to';
  const who = txn.counterparty ? key(opts, txn.counterparty) : '';
  const same = who ? prior.filter((p) => p.counterparty && key(opts, p.counterparty) === who) : [];
  if (who) {
    const win = opts.windowMs || DEFAULT_WINDOW;
    const twin = same.filter((p) => p.direction === txn.direction && p.amount_paise === txn.amount_paise && txn.occurred_at - p.occurred_at >= 0 && txn.occurred_at - p.occurred_at <= win)
      .sort((a, b) => b.occurred_at - a.occurred_at)[0];
    if (twin) { const m = Math.max(0, Math.round((txn.occurred_at - twin.occurred_at) / 60000)); out.push('possible double payment: same amount ' + prep + ' same party ' + m + ' min ago'); }
    if (!same.length) out.push('first payment ' + prep + ' this party');
    const dirSame = same.filter((p) => p.direction === txn.direction).map((p) => p.amount_paise);
    const minN = opts.minPriorForMedian || 5, factor = opts.medianFactor || 3;
    if (dirSame.length >= minN) {
      const med = median(dirSame);
      if (med > 0 && txn.amount_paise > factor * med) out.push('amount is ' + (Math.round(txn.amount_paise / med * 10) / 10) + 'x the usual for this party (median ' + fmt(Math.round(med)) + ')');
    }
  }
  if (!credit && (opts.highlightPaise ?? 0) > 0 && txn.amount_paise >= (opts.highlightPaise ?? 0)) out.push('large payment');
  return out;
}

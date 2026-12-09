// Balance-continuity check (Phase 5b). Pure: takes rows, returns possible-missed-alert gaps. Money is integer paise.
// Per account, rows ordered by (occurred_at, id). Rows skipped entirely: dup_of set, status 'requested'.
// Checkpoints = rows with an integer balance_paise (0 is valid). For consecutive checkpoints c1, c2:
//   expected = c1.balance + sum(credits) - sum(debits) over every kept row after c1 up to and including c2
//   gap = c2.balance - expected   (positive: money arrived that we never saw; negative: money left unseen)
// A gap is reported when |gap| > GAP_MIN_PAISE (more than Rs 1) and c2.occurred_at - c1.occurred_at > MIN_WINDOW_MS (more than 2 min).
// Rows with only combined_paise are never checkpoints (but their amounts still count as movements).
export const GAP_MIN_PAISE = 100
export const MIN_WINDOW_MS = 2 * 60000

export interface BalanceRow { id: number; account_last4: string | null; direction: 'credit' | 'debit'; amount_paise: number; occurred_at: number; balance_paise: number | null; dup_of: number | null; status: string }
export interface BalanceGap { account: string; fromId: number; toId: number; fromAt: number; toAt: number; gapPaise: number; expectedPaise: number; actualPaise: number }
const signed = (r: BalanceRow): number => (r.direction === 'credit' ? 1 : -1) * r.amount_paise;

export function findGaps(rows: BalanceRow[]): BalanceGap[] {
  const byAcct = new Map<string, BalanceRow[]>();
  for (const r of rows) {
    if (r.dup_of != null || r.status === 'requested' || !r.account_last4) continue;
    const l = byAcct.get(r.account_last4) ?? []
    if (!byAcct.has(r.account_last4)) byAcct.set(r.account_last4, l)
    l.push(r);
  }
  const gaps: BalanceGap[] = [];
  for (const [account, list] of byAcct) {
    list.sort((a, b) => a.occurred_at - b.occurred_at || a.id - b.id);
    let c1: (BalanceRow & { balance_paise: number }) | null = null, run = 0;
    for (const r of list) {
      if (c1) run += signed(r);
      if (r.balance_paise === null || !Number.isInteger(r.balance_paise)) continue;
      const cur = r as BalanceRow & { balance_paise: number }
      if (c1) {
        const expected = c1.balance_paise + run, gap = cur.balance_paise - expected;
        if (Math.abs(gap) > GAP_MIN_PAISE && r.occurred_at - c1.occurred_at > MIN_WINDOW_MS) {
          gaps.push({ account, fromId: c1.id, toId: r.id, fromAt: c1.occurred_at, toAt: r.occurred_at, gapPaise: gap, expectedPaise: expected, actualPaise: cur.balance_paise });
        }
      }
      c1 = cur; run = 0;
    }
  }
  return gaps.sort((a, b) => b.toAt - a.toAt || b.toId - a.toId);
}

// Phase 5 glue: insights for one transaction (balance gap that ends at it + anomaly hints). Read-only; nothing is stored.
import type { FintrayDb } from './open'
import * as repo from './repo'
import { applyAlias } from '../../../shared/fintray/rules'
import { formatRupees } from '../../../shared/fintray/money'
import { findGaps, type BalanceGap } from '../../../shared/fintray/insights/balance'
import { hints } from '../../../shared/fintray/insights/anomaly'
import type { FintrayRules } from '../../../shared/fintray/types'

export interface TxnInsights { gap: BalanceGap | null; hints: string[] }

export function insightsFor(db: FintrayDb, txn: { id: number; account_last4: string | null; balance_paise: number | null; direction: 'credit' | 'debit'; amount_paise: number; counterparty: string | null; occurred_at: number }, o?: { rules?: FintrayRules; highlightRupees?: number }): TxnInsights {
  o = o || {};
  let gap: BalanceGap | null = null;
  if (txn.account_last4 && txn.balance_paise !== null && Number.isInteger(txn.balance_paise)) {
    gap = findGaps(repo.balanceRows(db, txn.account_last4, 300)).find((g) => g.toId === txn.id) || null;
  }
  const hi = (o.highlightRupees ?? 0) > 0 ? Math.round((o.highlightRupees ?? 0) * 100) : 0;
  const hs = hints(txn, repo.priorForHints(db, txn), { norm: (n: string) => (o.rules ? applyAlias(o.rules, n) : n), highlightPaise: hi, formatRupees: (p) => formatRupees(p, { compact: true }) });
  return { gap, hints: hs };
}
// one amber line for the alert card (null when nothing to say)
export function warnLine(ins: TxnInsights): string | null {
  const parts: string[] = [];
  if (ins.gap) parts.push('balance gap ' + formatRupees(Math.abs(ins.gap.gapPaise), { compact: true }) + (ins.gap.gapPaise > 0 ? ' (credit not seen)' : ' (debit not seen)'));
  for (const h of ins.hints.slice(0, ins.gap ? 1 : 2)) parts.push(h);
  return parts.length ? '\u26A0 ' + parts.join(' \u00B7 ') : null;
}

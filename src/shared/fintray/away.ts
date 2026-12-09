// "While you were away" (M27-5, D6b): pure grouping + card text. No electron, no database, no node:*.
// Mails older than `alerts.maxAgeHours` are never shown as separate cards; ONE summary card says what came in.
import { formatRupees } from './money'
import type { CardText } from './alertPolicy'

export interface AwayItem { id: number; direction: 'credit' | 'debit'; amount_paise: number; receivedAt: number; isNewTxn: boolean; dup_of?: number | null }
export interface AwaySummary { creditCount: number; creditPaise: number; debitCount: number; debitPaise: number; fromAt: number | null; toAt: number | null; ids: number[] }
export interface AwayCfg { maxAgeHours: number; away?: { enabled?: boolean; minCount?: number } }
export const AWAY_TITLE = 'While you were away'

/** Totals of a set of transactions (integer paise). Echo duplicates and re-confirmations are not counted. */
export function summarizeAway(items: readonly AwayItem[]): AwaySummary {
  const s: AwaySummary = { creditCount: 0, creditPaise: 0, debitCount: 0, debitPaise: 0, fromAt: null, toAt: null, ids: [] }
  for (const it of items) {
    if (!it.isNewTxn || it.dup_of != null) continue
    if (it.direction === 'credit') { s.creditCount++; s.creditPaise += it.amount_paise } else { s.debitCount++; s.debitPaise += it.amount_paise }
    s.fromAt = s.fromAt === null ? it.receivedAt : Math.min(s.fromAt, it.receivedAt)
    s.toAt = s.toAt === null ? it.receivedAt : Math.max(s.toAt, it.receivedAt)
    s.ids.push(it.id)
  }
  return s
}
export const awayCount = (s: Pick<AwaySummary, 'creditCount' | 'debitCount'>): number => s.creditCount + s.debitCount

/** "3 received Rs 1.2L, 2 sent Rs 40k" in the app's compact rupees ("₹1,20,000"). Empty sides are left out. */
export function awayText(s: Pick<AwaySummary, 'creditCount' | 'creditPaise' | 'debitCount' | 'debitPaise'>): string {
  const parts: string[] = []
  if (s.creditCount > 0) parts.push(`${s.creditCount} received ${formatRupees(s.creditPaise, { compact: true })}`)
  if (s.debitCount > 0) parts.push(`${s.debitCount} sent ${formatRupees(s.debitPaise, { compact: true })}`)
  return parts.join(', ')
}
export function awayCard(s: AwaySummary): CardText { return { kind: 'away', title: AWAY_TITLE, detail: awayText(s), highlight: false } }
/** First-scan wizard summary: "Found 41 transactions since 2025-04-01". */
export function firstScanCard(s: AwaySummary, sinceDate: string): CardText {
  const n = awayCount(s)
  return { kind: 'away', title: `Found ${n} transaction${n === 1 ? '' : 's'} since ${sinceDate}`, detail: awayText(s), highlight: false }
}

/** Splits one flush of new transactions: `old` (older than maxAgeHours) go to the summary, `fresh` follow the normal per-mail rules. */
export function splitAway<T extends AwayItem>(items: readonly T[], cfg: AwayCfg, now: number): { fresh: T[]; old: T[]; useAway: boolean } {
  const enabled = cfg.away?.enabled !== false
  const min = Math.max(1, cfg.away?.minCount ?? 1)
  const limit = cfg.maxAgeHours * 3600000
  if (!enabled || !(cfg.maxAgeHours > 0)) return { fresh: [...items], old: [], useAway: false }
  const old: T[] = [], fresh: T[] = []
  for (const it of items) { if (it.isNewTxn && it.dup_of == null && now - it.receivedAt > limit) old.push(it); else fresh.push(it) }
  if (summarizeAway(old).ids.length < min) return { fresh: [...items], old: [], useAway: false }
  return { fresh, old, useAway: true }
}

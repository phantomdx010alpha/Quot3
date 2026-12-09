/**
 * Pure parts of ingest (no database): fingerprint, name overlap, parsed -> row mapping, sender gate.
 * The database-bound orchestration lives in `src/main/fintray/db/ingest.ts`.
 */
import { istDate } from './dates'
import { sha1Hex } from './hash'
import { PARSER_VERSION } from './parsers'
import type { ParsedTxn, TxnWrite } from './types'

export const DAY_MS = 86400000
/** The same no-ref alert re-delivered inside this window is ONE transaction (KT 5.x). */
export const SAME_ALERT_MS = 2 * 60 * 1000

export const normName = (s: string | null | undefined): string =>
  String(s || '').toUpperCase().replace(/[^A-Z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim()

type FpInput = { account_last4: string | null; occurred_at: number; amount_paise: number; direction: string; counterparty: string | null }

export function fingerprint(t: FpInput): string {
  return sha1Hex([t.account_last4 || '', istDate(t.occurred_at), t.amount_paise, t.direction, normName(t.counterparty)].join('|'))
}

export function namesOverlap(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = normName(a), y = normName(b)
  if (!x || !y) return true
  const tx = new Set(x.split(' ').filter((w) => w.length >= 3))
  return y.split(' ').some((w) => w.length >= 3 && tx.has(w))
}

/** parsed (camelCase) -> row columns (snake_case). `fingerprint` is filled by the caller. */
export function toRow(p: ParsedTxn): Omit<TxnWrite, 'fingerprint'> {
  return {
    template: p.template, direction: p.direction, kind: p.kind, amount_paise: p.amountPaise ?? 0, occurred_at: p.occurredAt,
    time_source: p.timeSource, account_last4: p.accountLast4, counterparty: p.counterparty, counterparty_acct: p.counterpartyAcct,
    counterparty_bank: p.counterpartyBank, counterparty_ifsc: p.counterpartyIfsc, ref_id: p.refId, orig_ref_id: p.origRefId,
    balance_paise: p.balancePaise, combined_paise: p.combinedPaise, narration: p.narration, status: p.status,
    parse_status: p.parseStatus, parser_version: PARSER_VERSION
  }
}

/** Only mail from a configured sender is processed (OWNER_RULES); an empty list allows all (tests only). */
export function senderOk(from: string | null | undefined, senders: string[] | null | undefined): boolean {
  if (!senders || !senders.length) return true
  const f = String(from || '').toLowerCase()
  return senders.some((s) => f.includes(String(s).toLowerCase()))
}

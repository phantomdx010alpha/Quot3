/** Shared FinTray types (pure). Money is integer paise; times are epoch ms UTC. */
export type Direction = 'credit' | 'debit'
export type TxnStatus = 'requested' | 'completed' | 'returned'

/** What a template extracts before dates / money are converted (strings as written in the mail). */
export interface RawTxn {
  direction: Direction
  kind?: string | null
  amt?: string | null
  acct?: string | null
  date?: string | null
  time?: string | null
  counterparty?: string | null
  counterpartyAcct?: string | null
  counterpartyBank?: string | null
  counterpartyIfsc?: string | null
  refId?: string | null
  origRefId?: string | null
  balance?: string | null
  combined?: string | null
  narration?: string | null
  status?: TxnStatus
}

export interface ChequeEvent {
  template: 'cheque_returned'
  note: string
  refHint: string
  amountPaise: number | null
  accountLast4: string | null
}

export type KotakResult =
  | { type: 'txn'; template: string; raw: RawTxn }
  | { type: 'event'; template: string; event: ChequeEvent }

export interface ParsedTxn {
  template: string
  direction: Direction
  kind: string
  amountPaise: number | null
  occurredAt: number
  timeSource: 'body' | 'header'
  accountLast4: string | null
  counterparty: string | null
  counterpartyAcct: string | null
  counterpartyBank: string | null
  counterpartyIfsc: string | null
  refId: string | null
  origRefId: string | null
  balancePaise: number | null
  combinedPaise: number | null
  narration: string | null
  status: TxnStatus
  parseStatus: 'ok' | 'partial'
}

export interface ParseOutcome {
  class: 'txn' | 'event' | 'unknown' | 'ignore'
  parsed: ParsedTxn | null
  event: ChequeEvent | null
  parseStatus: 'ok' | 'partial' | 'failed'
  reason: string
}

/** A mail as the parsers see it (the mail engine, Phase 319, builds this). */
export interface MailInput {
  subject?: string | null
  text?: string | null
  /** Date header, epoch ms */
  date: number
}

/** Row of the `transactions` table (snake_case, as stored). */
export interface TxnRow {
  id: number
  email_id: number
  template: string
  direction: Direction
  kind: string
  amount_paise: number
  occurred_at: number
  time_source: 'body' | 'header'
  account_last4: string | null
  counterparty: string | null
  counterparty_acct: string | null
  counterparty_bank: string | null
  counterparty_ifsc: string | null
  ref_id: string | null
  orig_ref_id: string | null
  balance_paise: number | null
  combined_paise: number | null
  narration: string | null
  status: TxnStatus
  fingerprint: string
  dup_of: number | null
  reversal_of: number | null
  parse_status: 'ok' | 'partial'
  parser_version: number
  created_at: number
}

/** Parse-derived columns of a transaction (what ingest / reparse write). */
export type TxnWrite = Omit<TxnRow, 'id' | 'email_id' | 'dup_of' | 'reversal_of' | 'created_at'>

// ---- rules.json shape ----
export interface AliasRule { match: string; name: string }
export interface CategoryRule { match: string; field?: string; category: string; direction?: Direction }
export interface CustomTemplate {
  id: string
  regex: string
  when?: string
  direction?: Direction
  kind?: string
}
export interface FintrayRules {
  version: 1
  ignoreSubjects: string[]
  categories: string[]
  aliases: AliasRule[]
  categoryRules: CategoryRule[]
  customTemplates: CustomTemplate[]
  [extra: string]: unknown
}

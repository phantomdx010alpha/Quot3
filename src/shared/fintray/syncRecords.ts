// Phase 323 (M27-6): the two FinTray record kinds of the shared notebook. Pure (no Node, Electron, DOM or database).
// NOT in any payload: the raw e-mail, its body, the counterparty account number, IFSC, message ids, UIDs, the Gmail address.
// Money is an integer number of paise. History is permanent: a FinTray record is never `deleted`.
import { z } from 'zod'
import { uuidFromText } from '../legacyImport/sha256'

export const FINTRAY_KINDS = ['fintray_txn', 'fintray_meta'] as const
export type FintrayKind = (typeof FINTRAY_KINDS)[number]
export const isFintrayKind = (k: unknown): k is FintrayKind => typeof k === 'string' && (FINTRAY_KINDS as readonly string[]).includes(k)

const text = (max: number) => z.string().max(max).nullable()
const int = z.number().int()

export const fintrayTxnData = z.object({
  txn: z.object({
    id: z.string().uuid(), dir: z.enum(['credit', 'debit']), kindName: z.string().max(12), amountPaise: int.positive(), occurredAt: int, receivedAt: int,
    accountLast4: text(8), counterparty: text(80), counterpartyBank: text(40), refId: text(40), balancePaise: int.nullable(),
    status: z.enum(['requested', 'completed', 'returned']), narration: text(300), dupOf: z.string().uuid().nullable(), reversalOf: z.string().uuid().nullable(),
    parserVersion: int, schemaVer: int.positive()
  }).loose()
})
export const fintrayMetaData = z.object({
  meta: z.object({
    txnId: z.string().uuid(), category: text(80), note: text(500), tags: z.array(z.string().max(24)).max(10),
    hidden: z.boolean(), notDup: z.boolean(), updatedAt: int, schemaVer: int.positive()
  }).loose()
})
export type FintrayTxnBody = z.infer<typeof fintrayTxnData>['txn']
export type FintrayMetaBody = z.infer<typeof fintrayMetaData>['meta']

/** `ref:` when the bank gave a reference, else the sha256 of the ORIGIN raw e-mail (the same on every PC that fetched that message). */
export const fintrayIdKey = (t: { refId: string | null; direction: string; originSha256: string }): string =>
  t.refId ? `ref:${t.refId}:${t.direction}` : `mail:${t.originSha256}`

export const fintrayRecordId = (orgId: string, accountKey: string, idKey: string): string =>
  uuidFromText(`quot3|fintray_txn|${orgId}|${accountKey.toLowerCase()}|${idKey}`)

const clip = (v: string | null | undefined, max: number): string | null => (v == null ? null : v.slice(0, max))

export function fintrayTxnBody(t: {
  recId: string; direction: 'credit' | 'debit'; kind: string; amountPaise: number; occurredAt: number; receivedAt: number; accountLast4: string | null
  counterparty: string | null; counterpartyBank: string | null; refId: string | null; balancePaise: number | null; status: 'requested' | 'completed' | 'returned'
  narration: string | null; dupOf: string | null; reversalOf: string | null; parserVersion: number
}): FintrayTxnBody {
  return {
    id: t.recId, dir: t.direction, kindName: t.kind.slice(0, 12), amountPaise: t.amountPaise, occurredAt: t.occurredAt, receivedAt: t.receivedAt,
    accountLast4: clip(t.accountLast4, 8), counterparty: clip(t.counterparty, 80), counterpartyBank: clip(t.counterpartyBank, 40), refId: clip(t.refId, 40),
    balancePaise: t.balancePaise, status: t.status, narration: clip(t.narration, 300), dupOf: t.dupOf, reversalOf: t.reversalOf,
    parserVersion: t.parserVersion, schemaVer: 1
  }
}

export function fintrayMetaBody(m: { recId: string; category: string | null; note: string | null; tags: readonly string[]; hidden: boolean; notDup: boolean; updatedAt: number }): FintrayMetaBody {
  return {
    txnId: m.recId, category: clip(m.category, 80), note: clip(m.note, 500), tags: m.tags.slice(0, 10).map((x) => x.slice(0, 24)),
    hidden: m.hidden, notDup: m.notDup, updatedAt: m.updatedAt, schemaVer: 1
  }
}

/** Outbox ids (the outbox has one id column; the prefix says which of the two records of one transaction is meant). */
const PREFIX: Record<FintrayKind, string> = { fintray_txn: 'fintray:', fintray_meta: 'fintraymeta:' }
export const fintrayOutboxId = (kind: FintrayKind, recId: string): string => `${PREFIX[kind]}${recId}`
export function parseFintrayOutboxId(id: string): { kind: FintrayKind; recId: string } | null {
  for (const kind of FINTRAY_KINDS) if (id.startsWith(PREFIX[kind])) return { kind, recId: id.slice(PREFIX[kind].length) }
  return null
}

/** Phone bills repo (Phase 176). Ports the DESKTOP RULES of `billService` / `billRepo` / `trashService` / `poCounter`, not their SQL:
 *  - the PO number is taken from the phone's own counter INSIDE the save transaction (all-or-nothing, no gaps, no repeats);
 *  - `po_number` / `po_seq` / `created_at` never change after the first save; every save is revision + 1;
 *  - a small revision history is kept (cap `REVISION_CAP_PER_BILL`, [A] unconfirmed);
 *  - the party snapshot is stored on the bill; the optional `partyId` link is passed in (Phase 177 resolves / creates parties);
 *  - soft delete and restore bump `revision` (a tombstone must supersede the live copy for sync);
 *  - the totals cache and the item row count are rewritten on every save by `serializeBill` (shared calc, decimal strings);
 *  - the round-off flag is stamped from the `calc.roundOff` setting on every save, and totals always read it through `getBillOptions`.
 *  Everything goes through ONE readwrite store transaction (Phase 301: `db.store.transaction`): only `tx` methods are awaited inside it. Stored rows keep the shared
 *  record shape (`BillRecord` / `BillRowRecord`, camelCase) plus the snake_case index fields of the Phase 175 store. */
import '../../shared/format'
import { deserializeBill, serializeBill, type BillRecord, type BillRowRecord } from '../../shared/billModel'
import { prepareBillForSave, validateBillForSave } from '../../shared/billSave'
import { ROUND_OFF_SETTING_KEY } from '../../shared/calc/billOptions'
import { resolveFormat } from '../../shared/format/registry'
import { formatPoNumber } from '../../shared/po'
import type { Bill, IsoDateTime, PartySnapshot, SyncState } from '../../shared/types'
import type { PhoneDb, StoreName } from './db'
import type { StoreReader, StoreTx } from './store'
import { getSetting } from './settingsRepo'
import { OLD_BILLS_VIEW_ONLY, isOlderThanToday } from '../../shared/seatRights'
import { assertSeatRight } from './seatRights'

/** [A] unconfirmed: a small number of revisions per bill on the phone (desktop keeps 50). */
export const REVISION_CAP_PER_BILL = 5

export type BillErrorCode = 'VALIDATION' | 'NO_BRANCH' | 'NOT_FOUND' | 'TRASHED' | 'CONFLICT_REVISION' | 'DAMAGED'
export class BillError extends Error {
  readonly code: BillErrorCode
  constructor(code: BillErrorCode, message: string) {
    super(message)
    this.name = 'BillError'
    this.code = code
  }
}

/** What the editor may send. Everything the phone owns (branch, PO, revision, timestamps, sync state) is absent on purpose. */
export interface SaveBillInput {
  bill: Pick<Bill, 'id' | 'party' | 'formatId' | 'extraCols' | 'paperOverride' | 'billDate' | 'rows'> &
    Partial<Pick<Bill, 'footerExtras' | 'tailRows' | 'hybrid' | 'roundOff'>>
  /** The customer link (Phase 177 resolves it). Ignored (null) for a format whose party is a branch name. */
  partyId?: string | null
  /** When set and different from the stored revision the save is refused (`CONFLICT_REVISION`), as on desktop. */
  expectedRevision?: number
}

export interface SaveBillResult {
  id: string
  poNumber: string
  poSeq: number
  revision: number
  partyId: string | null
  createdAt: string
  updatedAt: string
  roundOff: 0 | 1
  created: boolean
}

/** What a change hook (Phase 179 outbox) is told, synchronously, INSIDE the transaction. */
export interface BillChangeInfo {
  billId: string
  revision: number
  branchId: string
  op: 'save' | 'delete' | 'restore'
  created: boolean
}

export interface BillsOptions {
  now?: () => Date
  newId?: () => string
  /** Newest revisions kept per bill. */
  revisionCap?: number
  /** Called INSIDE the transaction and awaited (Phase 301; it may `put` into other stores of `tx`; only `tx` methods may be awaited in it). A throw aborts the whole change. */
  inTx?: (tx: StoreTx, info: BillChangeInfo) => Promise<void> | void
  /** Phase 177: finds or creates the customer for the bill's party snapshot INSIDE the save transaction (see `partiesRepo.saveBillWithParty`).
   *  Used only when the input carries no explicit `partyId` and the format has a customer (not a branch name). May `await` methods of `tx` only. */
  resolveParty?: (tx: StoreTx, party: PartySnapshot, at: IsoDateTime) => Promise<string | null>
}

/** The sync stores are in the transaction so the `inTx` hook (Phase 179 outbox / record state) commits or rolls back WITH the bill. */
const TX_STORES: StoreName[] = ['meta', 'parties', 'bills', 'bill_rows', 'bill_revisions', 'drafts', 'sync_outbox', 'sync_record_state']

/** Stored shapes: the shared record + the snake_case fields the Phase 175 indexes read. `deleted_at` null is simply not indexed. */
export type StoredBill = BillRecord & { bill_date: string; party_id: string | null; po_number: string; deleted_at: string | null }
export type StoredRow = BillRowRecord & { bill_id: string }

export const toStoredBill = (r: BillRecord): StoredBill => ({ ...r, bill_date: r.billDate, party_id: r.partyId, po_number: r.poNumber, deleted_at: r.deletedAt })
export const toStoredRow = (r: BillRowRecord): StoredRow => ({ ...r, bill_id: r.billId })

interface MetaRow { key: string; value: unknown }

export interface StoredRevision { bill_id: string; revision: number; saved_at: string; saved_by_branch: string; snapshot_json: string }

const defaultNewId = (): string => globalThis.crypto.randomUUID()

/** Runs `fn` in one readwrite store transaction. A thrown error aborts it (nothing is written) and is rethrown unchanged. */
function runTx<T>(db: PhoneDb, fn: (tx: StoreTx) => Promise<T>): Promise<T> {
  db.assertWritable()
  return db.store.transaction(TX_STORES, 'readwrite', fn)
}

/** Index range of one bill's rows / revisions (`[billId, 0]`..`[billId, MAX]`); exported for the sync files (Phase 303). */
export const billRowsOf = (billId: string) => ({ lower: [billId, 0], upper: [billId, Number.MAX_SAFE_INTEGER] }) as const

async function readBranch(tx: StoreReader): Promise<{ id: string; prefix: string; counter: number }> {
  const get = async (k: string): Promise<unknown> => (await tx.get<MetaRow>('meta', k))?.value
  const id = await get('branch_id')
  const prefix = await get('po_prefix')
  const counter = await get('po_counter')
  if (typeof id !== 'string' || id === '' || typeof prefix !== 'string' || prefix === '') {
    throw new BillError('NO_BRANCH', 'Set up this phone’s branch name and PO prefix before saving a bill.')
  }
  return { id, prefix, counter: typeof counter === 'number' && Number.isInteger(counter) && counter >= 0 ? counter : 0 }
}

async function readRows(tx: StoreReader, billId: string): Promise<StoredRow[]> {
  return tx.query<StoredRow>('bill_rows', 'bill_id_idx', billRowsOf(billId))
}

/** The PO number the next new bill would get (for the editor header). Read-only; may differ if another save lands first. */
export async function peekNextPoNumber(db: PhoneDb): Promise<string | null> {
  try {
    const b = await db.store.transaction(['meta'], 'readonly', (tx) => readBranch(tx))
    return formatPoNumber(b.prefix, b.counter + 1)
  } catch (e) {
    if (e instanceof BillError && e.code === 'NO_BRANCH') return null
    throw e
  }
}

export async function saveBill(db: PhoneDb, input: SaveBillInput, opts: BillsOptions = {}): Promise<SaveBillResult> {
  const now = opts.now ?? (() => new Date())
  const newId = opts.newId ?? defaultNewId
  const cap = Math.max(1, Math.floor(opts.revisionCap ?? REVISION_CAP_PER_BILL))
  const at: IsoDateTime = now().toISOString()
  const b = input.bill
  // The setting is read BEFORE the transaction (a settings read inside it would be harmless but needless). Default ON, only `false` turns it off.
  // Phase 183: an editor that shows the per-bill round-off switch sends the bill's own flag; callers that send none keep the setting rule.
  const roundOff: 0 | 1 = b.roundOff !== undefined ? (b.roundOff === 1 ? 1 : 0) : (await getSetting<unknown>(db, ROUND_OFF_SETTING_KEY, true)) === false ? 0 : 1

  const draft: Bill = {
    id: b.id, branchId: '', poSeq: 0, poNumber: '', partyId: null,
    party: b.party, formatId: b.formatId, extraCols: b.extraCols, paperOverride: b.paperOverride, billDate: b.billDate,
    rows: b.rows, revision: 1, createdAt: at, updatedAt: at, deletedAt: null, syncState: 'local_only', roundOff,
    ...(b.footerExtras ? { footerExtras: b.footerExtras } : {}),
    ...(b.tailRows ? { tailRows: b.tailRows } : {}),
    ...(b.hybrid ? { hybrid: b.hybrid } : {})
  }
  const prepared = prepareBillForSave(draft)
  const issue = validateBillForSave(prepared)
  if (issue) throw new BillError('VALIDATION', issue.message)
  const branchParty = resolveFormat(prepared.formatId).partyMode === 'branch'

  return runTx(db, async (tx) => {
    const head = await tx.get<StoredBill>('bills', prepared.id)
    // Phase 291 (M25-5): without `editOldBills` a bill whose stored date or new date is before today (the phone's local date) is view only.
    if (isOlderThanToday(prepared.billDate, now()) || (head && isOlderThanToday(head.billDate, now()))) assertSeatRight('editOldBills', 'change older bills', undefined, OLD_BILLS_VIEW_ONLY)
    let poSeq: number
    let poNumber: string
    let revision: number
    let createdAt: string
    let branchId: string
    let syncState: SyncState
    if (head) {
      if (head.deletedAt !== null) throw new BillError('TRASHED', 'This bill is in the trash.')
      if (input.expectedRevision !== undefined && input.expectedRevision !== head.revision) {
        throw new BillError('CONFLICT_REVISION', 'This bill was changed since you opened it.')
      }
      poSeq = head.poSeq
      poNumber = head.poNumber
      revision = head.revision + 1
      createdAt = head.createdAt
      branchId = head.branchId
      syncState = head.syncState
    } else {
      const branch = await readBranch(tx)
      poSeq = branch.counter + 1
      poNumber = formatPoNumber(branch.prefix, poSeq)
      await tx.put('meta', { key: 'po_counter', value: poSeq } satisfies MetaRow)
      revision = 1
      createdAt = at
      branchId = branch.id
      syncState = 'local_only'
    }

    // Customer: a stock transfer has none; an explicit link wins; otherwise the hook (Phase 177) finds / creates it in this same transaction.
    // It runs after the branch check above, so a refused save never leaves a customer behind.
    const partyId: string | null = branchParty ? null : input.partyId !== undefined ? input.partyId : opts.resolveParty ? await opts.resolveParty(tx, prepared.party, at) : null

    const final: Bill = { ...prepared, branchId, poSeq, poNumber, partyId, revision, createdAt, updatedAt: at, syncState }
    const { bill: record, rows } = serializeBill(final)

    // Rows: replace the whole set (a row removed in the editor must disappear).
    for (const old of await readRows(tx, record.id)) await tx.delete('bill_rows', old.id)
    if (rows.length > 0) await tx.putMany('bill_rows', rows.map(toStoredRow))
    await tx.put('bills', toStoredBill(record))

    // Revision history, count-based (a delete / restore bumps `revision` without a row, as on desktop).
    await tx.put('bill_revisions', { bill_id: record.id, revision, saved_at: at, saved_by_branch: branchId, snapshot_json: JSON.stringify({ bill: record, rows }) } satisfies StoredRevision)
    const all = await tx.getAll<StoredRevision>('bill_revisions', billRowsOf(record.id))
    all.sort((x, y) => y.revision - x.revision)
    for (const old of all.slice(cap)) await tx.delete('bill_revisions', [old.bill_id, old.revision])

    // The open-bill draft is done once the bill is saved (same transaction: no window where both are wrong).
    await tx.delete('drafts', record.id)

    await opts.inTx?.(tx, { billId: record.id, revision, branchId, op: 'save', created: !head })
    return { id: record.id, poNumber, poSeq, revision, partyId, createdAt, updatedAt: at, roundOff: final.roundOff === 1 ? 1 : 0, created: !head }
  })
}

/** A live (not deleted) bill. `NOT_FOUND` for a missing or trashed id; `DAMAGED` when the stored data fails validation. */
export async function getBill(db: PhoneDb, id: string): Promise<Bill> {
  const { head, rows } = await db.store.transaction(['bills', 'bill_rows'], 'readonly', async (tx) => {
    const h = await tx.get<StoredBill>('bills', id)
    if (!h || h.deletedAt !== null) throw new BillError('NOT_FOUND', 'Bill not found.')
    return { head: h, rows: await readRows(tx, id) }
  })
  const parsed = deserializeBill(head, rows)
  if (!parsed.ok) throw new BillError('DAMAGED', `This bill’s stored data is damaged (${parsed.error}).`)
  return parsed.data
}

/** The light list row History / Recently deleted / Dashboard use (no rows are read). */
export interface BillHead {
  id: string
  branchId: string
  poNumber: string
  poSeq: number
  billDate: string
  partyId: string | null
  partyName: string
  formatId: string
  /** Canonical decimal string from the cache, '' when unreadable. */
  grandTotal: string
  itemRowCount: number
  revision: number
  createdAt: string
  updatedAt: string
  deletedAt: string | null
}

function toHead(r: StoredBill): BillHead {
  let partyName = ''
  let grandTotal = ''
  try { partyName = String((JSON.parse(r.partySnapshotJson) as { name?: unknown }).name ?? '') } catch { /* damaged snapshot: blank */ }
  try { grandTotal = String((JSON.parse(r.totalsJson) as { grandTotal?: unknown }).grandTotal ?? '') } catch { /* damaged cache: blank */ }
  return {
    id: r.id, branchId: r.branchId, poNumber: r.poNumber, poSeq: r.poSeq, billDate: r.billDate, partyId: r.partyId, partyName, formatId: r.formatId,
    grandTotal, itemRowCount: r.itemRowCount, revision: r.revision, createdAt: r.createdAt, updatedAt: r.updatedAt, deletedAt: r.deletedAt
  }
}

/** All live bills (default) or all trashed bills, newest bill date first, then newest PO. */
export async function listBillHeads(db: PhoneDb, o: { trashed?: boolean } = {}): Promise<BillHead[]> {
  const all = await db.store.getAll<StoredBill>('bills')
  const wantTrash = o.trashed === true
  return all
    .filter((r) => (r.deletedAt !== null) === wantTrash)
    .map(toHead)
    .sort((a, c) => (a.billDate === c.billDate ? c.poSeq - a.poSeq : a.billDate < c.billDate ? 1 : -1))
}

async function flip(db: PhoneDb, ids: readonly string[], op: 'delete' | 'restore', opts: BillsOptions): Promise<{ changed: string[]; missing: string[] }> {
  const at = (opts.now ?? (() => new Date()))().toISOString()
  const unique = [...new Set(ids)]
  return runTx(db, async (tx) => {
    const changed: string[] = []
    const missing: string[] = []
    for (const id of unique) {
      const head = await tx.get<StoredBill>('bills', id)
      const live = head !== undefined && head.deletedAt === null
      if (!head || (op === 'delete' ? !live : live)) { missing.push(id); continue }
      const next: StoredBill = { ...head, deletedAt: op === 'delete' ? at : null, deleted_at: op === 'delete' ? at : null, updatedAt: at, revision: head.revision + 1 }
      await tx.put('bills', next)
      changed.push(id)
      await opts.inTx?.(tx, { billId: id, revision: next.revision, branchId: head.branchId, op, created: false })
    }
    return { changed, missing }
  })
}

/** Soft delete (move to the trash). A bill that is missing or already trashed is reported in `missing`. */
export async function deleteBills(db: PhoneDb, ids: readonly string[], opts: BillsOptions = {}): Promise<{ deleted: string[]; missing: string[] }> {
  assertSeatRight('deleteBills', 'delete bills') // Phase 291: Trash restore stays allowed
  const r = await flip(db, ids, 'delete', opts)
  return { deleted: r.changed, missing: r.missing }
}

/** Brings trashed bills back: `deleted_at` cleared, revision + 1. PO number and content are untouched. */
export async function restoreBills(db: PhoneDb, ids: readonly string[], opts: BillsOptions = {}): Promise<{ restored: string[]; missing: string[] }> {
  const r = await flip(db, ids, 'restore', opts)
  return { restored: r.changed, missing: r.missing }
}

/** Stored revisions of a bill, newest first (raw snapshots; the compare screen is not built on the phone [A]). */
export async function listRevisions(db: PhoneDb, billId: string): Promise<StoredRevision[]> {
  const all = await db.store.getAll<StoredRevision>('bill_revisions', billRowsOf(billId))
  return all.sort((a, c) => c.revision - a.revision)
}

/** True when a bill with this id exists at all (live or trashed). */
export async function billExists(db: PhoneDb, id: string): Promise<boolean> {
  return (await db.store.get<StoredBill>('bills', id)) !== undefined
}

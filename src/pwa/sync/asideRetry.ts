import { decodeRecord, rawFromAside, READER_VER } from '../../shared/sync/codecV2'
import type { PhoneDb } from '../data/db'
import { getMetaValue } from '../data/metaRepo'
import { APPLY_STORES, applyRecord, type ApplierDeps } from './applier'
import { listAside } from './aside'
import { putStateTx } from './recordState'

/**
 * Phase 179 - after an app update: every record kept aside is decoded again with this build's reader version. A record that now decodes is applied
 * (`fromAside`: the aside guard does not stop it), its `sync_record_state` is written and its aside row is deleted, ALL IN ONE transaction (a failure
 * rolls the three back together: nothing is half retried). A record that is still too new stays; a damaged envelope or a record that cannot be applied
 * stays and is counted. Never throws for a bad record.
 */
const NOT_APPLIED = new Error('not applied')
export interface RetryAsideResult { retried: number; applied: number; stillAside: number; damaged: number; failed: number }

export interface RetryAsideDeps {
  db: PhoneDb
  now: () => Date
  newId: () => string
  isOpen?: (billId: string) => boolean
  /** Offset to server time (for an unsent local change to the same record). */
  offsetMs?: number | null
  readerVer?: number
  revisionCap?: number
}

export async function retryAsideRecords(deps: RetryAsideDeps): Promise<RetryAsideResult> {
  const { db } = deps
  const r: RetryAsideResult = { retried: 0, applied: 0, stillAside: 0, damaged: 0, failed: 0 }
  const readerVer = deps.readerVer ?? READER_VER
  const localBranchId = (await getMetaValue(db, 'branch_id')) ?? ''
  const orgId = await getMetaValue(db, 'org_id')
  for (const row of await listAside(db)) {
    const raw = rawFromAside(row)
    if (!raw) { r.damaged++; continue }
    r.retried++
    const dec = decodeRecord(raw, readerVer)
    if (dec.outcome === 'aside') { r.stillAside++; continue }
    if (dec.outcome === 'invalid') { r.damaged++; continue }
    try {
      const d: ApplierDeps = { localBranchId, orgId, now: deps.now, newId: deps.newId, isOpen: deps.isOpen, revisionCap: deps.revisionCap }
      // One store transaction: the applied record, its record state and the removal of the aside row commit together (a failure rolls all three back).
      await db.store.transaction(APPLY_STORES, 'readwrite', async (tx) => {
        const out = await applyRecord(tx, dec.record, { fromBranch: null, offsetMs: deps.offsetMs ?? null, fromAside: true }, d)
        if (out === 'held' || out === 'deferred' || out === 'unsupported') throw NOT_APPLIED // rolls everything back
        if (out !== 'kept_local') {
          await putStateTx(tx, { kind: dec.record.kind, recId: dec.record.recId, baseVersion: dec.record.version, baseHash: dec.record.payloadHash, serverSeq: dec.record.serverSeq, syncedAt: deps.now().toISOString() })
        }
        await tx.delete('sync_aside', [row.kind, row.recId])
      })
      r.applied++
    } catch {
      r.failed++
    }
  }
  return r
}

import type { PhoneDb } from '../data/db'
import type { StoreTx } from '../data/store'

/**
 * Phase 179 - `sync_record_state` on IndexedDB: the last server version this phone saw for each synced record
 * (`base_version` feeds `base_version` of the next push, `base_hash` says what the content was then). Port of the desktop
 * `SyncRecordRepo` state rules, not of its SQL. Rows: `{ kind, rec_id, base_version, base_hash, server_seq, synced_at }`.
 * The `*Tx` forms run inside the caller's transaction (the store must be part of it), so a record and its state commit together.
 */
export interface RecordState {
  kind: string
  recId: string
  baseVersion: number
  baseHash: string
  serverSeq: number
  syncedAt: string | null
}

interface StoredState { kind: string; rec_id: string; base_version: number; base_hash: string; server_seq: number; synced_at: string | null }

const fromStored = (s: StoredState): RecordState => ({ kind: s.kind, recId: s.rec_id, baseVersion: s.base_version, baseHash: s.base_hash, serverSeq: s.server_seq, syncedAt: s.synced_at })
const toStored = (r: RecordState): StoredState => ({ kind: r.kind, rec_id: r.recId, base_version: r.baseVersion, base_hash: r.baseHash, server_seq: r.serverSeq, synced_at: r.syncedAt })

export async function getStateTx(tx: StoreTx, kind: string, recId: string): Promise<RecordState | undefined> {
  const s = await tx.get<StoredState>('sync_record_state', [kind, recId])
  return s ? fromStored(s) : undefined
}

/** Await it inside a store transaction; callers still on a raw IDB transaction may leave it (the request is queued at once). */
export function putStateTx(tx: StoreTx, r: RecordState): Promise<void> {
  return tx.put('sync_record_state', toStored(r))
}

/** Bulk form: ONE `putMany`. */
export async function putStatesTx(tx: StoreTx, rs: readonly RecordState[]): Promise<void> {
  if (rs.length > 0) await tx.putMany('sync_record_state', rs.map(toStored))
}

export async function getState(db: PhoneDb, kind: string, recId: string): Promise<RecordState | undefined> {
  const s = await db.store.get<StoredState>('sync_record_state', [kind, recId])
  return s ? fromStored(s) : undefined
}

/** Every remembered state of one kind. */
export async function listStates(db: PhoneDb, kind: string): Promise<RecordState[]> {
  const all = await db.store.getAll<StoredState>('sync_record_state', { lower: [kind, ''], upper: [kind, '\uffff'] })
  return all.map(fromStored)
}

export async function countStates(db: PhoneDb): Promise<number> {
  return db.store.count('sync_record_state')
}

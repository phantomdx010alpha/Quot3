// Catch-up / backfill over an already-connected IMAP client (imapflow-shaped; injectable).
// Rules: SEARCH FROM per sender (union); fetch in batches of 25; collect a batch BEFORE processing (never issue commands
// while iterating a fetch); the cursor advances only after onMessage resolved; only the configured senders are ever searched.
import type { ImapClientLike, KeyValueStore, LogFn, MessageHandler } from './types'

export const BATCH = 25
export const MAX_TRIES = 3
const getInt = async (store: KeyValueStore, k: string): Promise<number> => { const n = parseInt((await store.get(k)) ?? '', 10); return Number.isFinite(n) ? n : 0 }

export async function searchUids(client: ImapClientLike, senders: readonly string[], o: { afterUid?: number; since?: Date | null } = {}): Promise<number[]> {
  const afterUid = o.afterUid ?? 0
  const set = new Set<number>()
  for (const from of senders) {
    const q: Record<string, unknown> = { from }
    if (afterUid) q.uid = `${afterUid + 1}:*`
    if (o.since) q.since = o.since
    const found = await client.search(q, { uid: true })
    for (const u of found || []) if (u > afterUid) set.add(u)
  }
  return [...set].sort((a, b) => a - b)
}
async function advance(store: KeyValueStore, key: string, uid: number): Promise<void> { if (uid > (await getInt(store, key))) await store.set(key, String(uid)) }

export interface FetchOpts {
  senders: readonly string[]; afterUid?: number; since?: Date | null; onMessage: MessageHandler; store: KeyValueStore; uidvalidity: string
  cursorKey?: string; tries?: Map<number, number>; log?: LogFn; onProgress?: (p: { done: number; total: number }) => void
}
export interface FetchResult { total: number; processed: number; stoppedAt: number | null; quarantined: number[] }

export async function fetchNew(client: ImapClientLike, opts: FetchOpts): Promise<FetchResult> {
  const { senders, since, onMessage, store, uidvalidity } = opts
  const cursorKey = opts.cursorKey || 'last_uid'
  const tries = opts.tries || new Map<number, number>()
  const log: LogFn = opts.log || (() => {})
  const afterUid = opts.afterUid != null ? opts.afterUid : await getInt(store, cursorKey)
  const uids = await searchUids(client, senders, { afterUid, since })
  const res: FetchResult = { total: uids.length, processed: 0, stoppedAt: null, quarantined: [] }
  for (let i = 0; i < uids.length; i += BATCH) {
    const batch = uids.slice(i, i + BATCH)
    const got: Array<{ uid: number; source: Uint8Array; internalDate?: Date | string | number }> = []
    for await (const m of client.fetch(batch.join(','), { uid: true, source: true, internalDate: true }, { uid: true })) {
      if (m.source) got.push({ uid: m.uid, source: m.source, internalDate: m.internalDate })
    }
    got.sort((a, b) => a.uid - b.uid)
    for (const m of got) {
      try {
        await onMessage({ uid: m.uid, uidvalidity, source: m.source, internalDate: m.internalDate })
      } catch (e) {
        const n = (tries.get(m.uid) || 0) + 1
        tries.set(m.uid, n)
        const err = e as { code?: string; name?: string } | null
        log({ event: 'onMessage_failed', uid: m.uid, tries: n, error: (err && (err.code || err.name)) || 'Error' }) // metadata only, never the body
        if (n < MAX_TRIES) { await advance(store, cursorKey, m.uid - 1); res.stoppedAt = m.uid; return res }
        const q = JSON.parse((await store.get('quarantined_uids')) || '[]') as Array<{ uid: number; uidvalidity: string }>
        q.push({ uid: m.uid, uidvalidity: String(uidvalidity) })
        await store.set('quarantined_uids', JSON.stringify(q))
        res.quarantined.push(m.uid)
        log({ event: 'quarantined', uid: m.uid })
      }
      tries.delete(m.uid)
      res.processed++
      await advance(store, cursorKey, m.uid)
    }
    await advance(store, cursorKey, batch[batch.length - 1] ?? 0) // uids the server no longer has are skipped
    if (opts.onProgress) opts.onProgress({ done: Math.min(i + BATCH, uids.length), total: uids.length })
  }
  return res
}

// Phase 323 (M27-6): opt-in sharing of FinTray through the EXISTING engine: the same outbox and push worker, and a step after the
// shared pull that calls `qt_fintray_pull` with its own cursor. No Supabase import here. Nothing logs an amount, a name or a note.
import { encodeRecord, decodeRecord, READER_VER, type DecodedRecord, type EncodedRecord } from '../../shared/sync/codecV2'
import { correctedEditedAt } from '../../shared/sync/diff'
import { OUTBOX_KEEP_SYNCED_DAYS } from '../../shared/sync/outbox'
import { fingerprint } from '../../shared/fintray/ingest'
import {
  fintrayIdKey, fintrayMetaBody, fintrayOutboxId, fintrayRecordId, fintrayTxnBody, parseFintrayOutboxId, type FintrayKind, type FintrayMetaBody, type FintrayTxnBody
} from '../../shared/fintray/syncRecords'
import type { OutboxRepo } from '../db/outboxRepo'
import type { SyncRecordRepo } from '../db/syncRecordRepo'
import type { FintrayPushSource } from '../sync/billRecordV2'
import { SharedTransportError, type FintrayPullCalls, type PulledRecord } from '../sync/sharedTransport'
import type { FintrayDb } from './db/open'
import * as repo from './db/repo'
import * as sql from './db/syncRepo'

export const FINTRAY_SYNC_WORDS = {
  notSignedIn: 'Sign in to the shared notebook first (Settings, Sync).',
  notAllowed: 'Seat 1 has not allowed this seat to share FinTray.',
  notInstalled: 'The Supabase project is not ready for FinTray yet. Run supabase/sql/24_fintray_records.sql first.',
  failed: 'The last FinTray sync did not finish. It will be tried again.'
} as const
const MAX_PAGES = 50
const PAGE = 200

export interface FintraySyncDeps {
  db: FintrayDb
  share: () => boolean
  mailUser: () => string
  /** The organisation of the shared notebook, or null when this computer is not signed in. */
  orgId: () => string | null
  outbox: Pick<OutboxRepo, 'enqueueMany' | 'dropUnsent' | 'transaction'>
  records: Pick<SyncRecordRepo, 'getState' | 'putState'>
  kickPush: () => void
  offsetMs: () => number | null
  appVer: string
  /** Something arrived from another device: refresh the pages. Never a card or a notification. */
  onApplied: (ids: number[]) => void
  now?: () => number
  log: (event: string, data?: Record<string, unknown>) => void
}

export interface FintraySyncStatus {
  signedIn: boolean
  /** null = the server has not answered yet. */
  allowed: boolean | null
  lastPushAt: number | null
  lastPullAt: number | null
  error: string | null
  total: number
  /** Transactions the server does not hold. */
  onlyHere: number
}

export interface FintraySync extends FintrayPushSource {
  pull(ctx: { transport: unknown; creds: { license: string; branchId: string }; offsetMs: number | null }): Promise<void>
  /** Queue what changed here (only while sharing is on, signed in and the server has allowed this seat). */
  localChanged(): void
  /** The toggle changed. */
  shareChanged(): void
  status(): FintraySyncStatus
}

export function createFintraySync(d: FintraySyncDeps): FintraySync {
  const { db, records, outbox } = d
  const now = d.now ?? Date.now
  let running: Promise<void> | null = null

  const get = (k: string): string | null => repo.getSync(db, k)
  const set = (k: string, v: unknown): void => repo.setSync(db, k, v)
  const num = (k: string): number | null => Number(get(k) || 0) || null
  const allowed = (): boolean | null => (get('fintray_allowed') === '1' ? true : get('fintray_allowed') === '0' ? false : null)
  const iso = (ms: number): string => new Date(ms).toISOString()

  /** Another organisation = other record ids, and nothing has been sent or received there. */
  function useOrg(org: string): void {
    const before = get('fintray_org')
    if (before === org) return
    if (before) {
      db.transaction(() => {
        sql.resetAllSent(db)
        for (const t of sql.listSyncTxns(db)) {
          if (!t.rec_id || t.sha256.startsWith(sql.STUB_SHA_PREFIX)) continue
          sql.relink(db, t.id, recIdOf(org, t))
        }
        set('fintray_pull_seq', 0); set('fintray_allowed', '')
      })()
    }
    set('fintray_org', org)
  }
  const recIdOf = (org: string, t: sql.SyncTxnRow): string =>
    fintrayRecordId(org, t.account_key, fintrayIdKey({ refId: t.ref_id, direction: t.direction, originSha256: t.sha256 }))

  function assignIds(org: string): void {
    db.transaction(() => {
      for (const t of sql.listUnlinked(db)) if (!t.sha256.startsWith(sql.STUB_SHA_PREFIX)) sql.link(db, t.id, recIdOf(org, t))
    })()
  }

  const txnBody = (t: sql.SyncTxnRow): FintrayTxnBody => fintrayTxnBody({
    recId: t.rec_id as string, direction: t.direction, kind: t.kind, amountPaise: t.amount_paise, occurredAt: t.occurred_at, receivedAt: t.received_at,
    accountLast4: t.account_last4, counterparty: t.counterparty, counterpartyBank: t.counterparty_bank, refId: t.ref_id, balancePaise: t.balance_paise,
    status: t.status, narration: t.narration, dupOf: t.dup_rec, reversalOf: t.reversal_rec, parserVersion: t.parser_version
  })

  function encode(kind: FintrayKind, t: sql.SyncTxnRow, offsetMs: number | null, appVer: string): EncodedRecord | null {
    const recId = t.rec_id as string
    if (kind === 'fintray_txn') {
      return encodeRecord({ kind, recId, data: { txn: txnBody(t) }, deleted: false, editedAt: correctedEditedAt(t.created_at, offsetMs), appVer })
    }
    const m = sql.getMeta(db, t.id)
    if (!m) return null
    return encodeRecord({ kind, recId, data: { meta: fintrayMetaBody({ recId, ...m }) }, deleted: false, editedAt: correctedEditedAt(m.updatedAt, offsetMs), appVer })
  }

  function queue(): void {
    const org = d.orgId()
    if (!org || !d.share() || allowed() !== true) return
    useOrg(org)
    assignIds(org)
    const rows = sql.listSyncTxns(db).filter((t) => t.rec_id)
    const items: { billId: string; op: 'upsert'; revision: number }[] = []
    const marks: { recId: string; which: 'txn' | 'meta'; hash: string }[] = []
    // Every transaction goes before any note, so a note never reaches another device ahead of its transaction.
    for (const [kind, which] of [['fintray_txn', 'txn'], ['fintray_meta', 'meta']] as const) {
      for (const t of rows) {
        let enc: EncodedRecord | null
        try { enc = encode(kind, t, d.offsetMs(), d.appVer) } catch { d.log('sync_unreadable', { kind, txnId: t.id }); continue }
        if (!enc || enc.payloadHash === (which === 'txn' ? t.txn_hash : t.meta_hash)) continue
        marks.push({ recId: enc.recId, which, hash: enc.payloadHash })
        if (records.getState(kind, enc.recId)?.baseHash !== enc.payloadHash) items.push({ billId: fintrayOutboxId(kind, enc.recId), op: 'upsert', revision: 0 })
      }
    }
    if (items.length > 0) {
      const at = now()
      outbox.transaction(() => { outbox.enqueueMany(items, iso(at), iso(at - OUTBOX_KEEP_SYNCED_DAYS * 86_400_000)) })
    }
    db.transaction(() => { for (const m of marks) sql.setHash(db, m.recId, m.which, m.hash) })()
    if (items.length > 0) d.kickPush()
  }

  // ------------------------------------------------------------------------------------------------------------------ receive

  const localHash = (kind: FintrayKind, recId: string): string | null => {
    const t = sql.byRecId(db, recId)
    return t ? (encode(kind, t, null, d.appVer)?.payloadHash ?? null) : null
  }
  const seen = (r: DecodedRecord): boolean => (records.getState(r.kind, r.recId)?.baseVersion ?? 0) >= r.version
  const remember = (r: DecodedRecord): void =>
    records.putState({ kind: r.kind, recId: r.recId, baseVersion: r.version, baseHash: r.payloadHash, serverSeq: r.serverSeq, syncedAt: iso(now()) })

  const remoteCols = (b: FintrayTxnBody): repo.TxnCols => ({
    template: 'sync', direction: b.dir, kind: b.kindName, amount_paise: b.amountPaise, occurred_at: b.occurredAt, time_source: 'header',
    account_last4: b.accountLast4, counterparty: b.counterparty, counterparty_acct: null, counterparty_bank: b.counterpartyBank, counterparty_ifsc: null,
    ref_id: b.refId, orig_ref_id: null, balance_paise: b.balancePaise, combined_paise: null, narration: b.narration, status: b.status,
    fingerprint: fingerprint({ account_last4: b.accountLast4, occurred_at: b.occurredAt, amount_paise: b.amountPaise, direction: b.dir, counterparty: b.counterparty }),
    parse_status: 'ok', parser_version: b.parserVersion
  })

  /** Returns the local transaction id when something changed here. */
  function applyTxn(r: DecodedRecord): number | null {
    const b = r.data.txn as FintrayTxnBody
    const linked = sql.byRecId(db, r.recId)
    if (linked && linked.server_seq !== null && seen(r)) return null
    let id = linked?.id ?? null
    let changed = false
    let isNewLink = false
    if (linked) {
      // A copy that only came from the server follows the server; what this computer read from its own mail is kept.
      if (sql.isUnconfirmedStub(db, linked.id)) { repo.updateParseColumns(db, linked.id, remoteCols(b)); changed = true }
    } else {
      const same = b.refId ? repo.findByRef(db, b.refId, b.dir) : null
      if (same) {
        if (!sql.link(db, same.id, r.recId)) { remember(r); return null }
        id = same.id
      } else {
        const t = now()
        const emailId = repo.insertEmail(db, {
          accountKey: d.mailUser().toLowerCase(), folder: '', uid: null, uidvalidity: null, messageId: null, sha256: `${sql.STUB_SHA_PREFIX}${r.recId}`,
          receivedAt: b.receivedAt, from: '', subject: '', authResult: null, bodyText: '', raw: null, class: 'txn', parseStatus: 'ok', parserVersion: b.parserVersion, now: t
        })
        id = repo.insertTxn(db, emailId, remoteCols(b), t)
        sql.link(db, id, r.recId)
        changed = true
      }
      isNewLink = true
    }
    remember(r)
    if (isNewLink || changed) {
      sql.setHash(db, r.recId, 'txn', localHash('fintray_txn', r.recId))
      outbox.dropUnsent(fintrayOutboxId('fintray_txn', r.recId))
    }
    sql.markApplied(db, r.recId, r.serverSeq, now())
    if (id !== null) repo.refreshFts(db, id)
    return changed ? id : null
  }

  /** `orphan` = its transaction is not here yet. */
  function applyMeta(r: DecodedRecord, offsetMs: number | null): number | null | 'orphan' {
    const t = sql.byRecId(db, r.recId)
    if (!t) return 'orphan'
    if (seen(r) && t.meta_hash !== null) return null
    const m = r.data.meta as FintrayMetaBody
    const cur = sql.getMeta(db, t.id)
    const mine = cur ? localHash('fintray_meta', r.recId) : null
    const unsent = cur !== null && records.getState(r.kind, r.recId)?.baseHash !== mine && mine !== r.payloadHash
    if (unsent && cur.updatedAt + (offsetMs ?? 0) > Date.parse(r.editedAt)) {
      remember(r) // this computer's edit is later: keep it and send it on top of the server's version
      sql.setHash(db, r.recId, 'meta', null)
      return null
    }
    const changed = mine !== r.payloadHash
    if (changed) repo.setMeta(db, t.id, { category: m.category, note: m.note, tags: m.tags, hidden: m.hidden, notDup: m.notDup }, m.updatedAt)
    remember(r)
    sql.setHash(db, r.recId, 'meta', localHash('fintray_meta', r.recId))
    outbox.dropUnsent(fintrayOutboxId('fintray_meta', r.recId))
    return changed ? t.id : null
  }

  async function receive(ctx: Parameters<FintraySync['pull']>[0]): Promise<void> {
    const transport = ctx.transport as FintrayPullCalls
    const org = d.orgId()
    if (!org || !d.share() || typeof transport.fintrayPull !== 'function') return
    useOrg(org)
    // After an update that can read more, start again from the beginning (applying twice changes nothing).
    if (get('fintray_reader_ver') !== String(READER_VER)) { set('fintray_pull_seq', 0); set('fintray_reader_ver', READER_VER) }
    let after = Number(get('fintray_pull_seq') || 0)
    const items: PulledRecord[] = []
    for (let page = 0; page < MAX_PAGES; page++) {
      const res = await transport.fintrayPull({ license: ctx.creds.license, branchId: ctx.creds.branchId, afterSeq: after, limit: PAGE })
      items.push(...res.items)
      for (const i of res.items) after = Math.max(after, i.serverSeq)
      if (!res.hasMore || res.items.length === 0) break
    }
    set('fintray_allowed', '1')
    assignIds(org)
    const decoded: DecodedRecord[] = []
    for (const i of items) {
      const dec = decodeRecord(i)
      if (dec.outcome === 'apply') decoded.push(dec.record)
      else d.log('sync_skipped', { kind: i.kind, outcome: dec.outcome })
    }
    const changed = new Set<number>()
    let orphanSeq: number | null = null
    db.transaction(() => {
      const txns = decoded.filter((r) => r.kind === 'fintray_txn')
      for (const r of txns) {
        try { const id = applyTxn(r); if (id !== null) changed.add(id) } catch { d.log('sync_apply_failed', { kind: r.kind, recId: r.recId }) }
      }
      for (const r of txns) {
        const b = r.data.txn as FintrayTxnBody
        const t = sql.byRecId(db, r.recId)
        if (!t || !sql.isUnconfirmedStub(db, t.id)) continue
        const dup = b.dupOf ? sql.byRecId(db, b.dupOf) : null
        const rev = b.reversalOf ? sql.byRecId(db, b.reversalOf) : null
        repo.setFlags(db, t.id, { dup_of: dup?.id ?? null, reversal_of: rev?.id ?? null })
        sql.setHash(db, r.recId, 'txn', localHash('fintray_txn', r.recId))
      }
      for (const r of decoded.filter((x) => x.kind === 'fintray_meta')) {
        const out = applyMeta(r, ctx.offsetMs)
        if (out === 'orphan') orphanSeq = orphanSeq === null ? r.serverSeq : Math.min(orphanSeq, r.serverSeq)
        else if (out !== null) changed.add(out)
      }
      set('fintray_pull_seq', orphanSeq === null ? after : Math.max(0, orphanSeq - 1))
    })()
    set('fintray_last_pull_at', now()); set('fintray_sync_error', '')
    if (changed.size > 0) d.onApplied([...changed])
  }

  function failed(e: unknown): void {
    const kind = e instanceof SharedTransportError ? e.kind : null
    if (kind === 'fintray_not_allowed') {
      set('fintray_allowed', '0'); set('fintray_sync_error', FINTRAY_SYNC_WORDS.notAllowed)
    } else if (kind === 'not_installed') set('fintray_sync_error', FINTRAY_SYNC_WORDS.notInstalled)
    else set('fintray_sync_error', FINTRAY_SYNC_WORDS.failed)
    d.log('sync_failed', { kind: kind ?? (e instanceof Error ? e.name : 'unknown') })
  }

  // A start-up (or share on) queues again whatever never reached the server.
  sql.resetUnsent(db)

  return {
    pull(ctx) {
      running ??= receive(ctx).then(() => queue()).catch(failed).finally(() => { running = null })
      return running
    },
    localChanged() { try { queue() } catch (e) { failed(e) } },
    shareChanged() { if (d.share()) { sql.resetUnsent(db); set('fintray_sync_error', '') } },
    encode(outboxId, o) {
      const p = parseFintrayOutboxId(outboxId)
      const t = p ? sql.byRecId(db, p.recId) : null
      if (!p || !t) return null
      if (!d.share() || !d.orgId() || d.orgId() !== get('fintray_org')) {
        sql.setHash(db, p.recId, p.kind === 'fintray_txn' ? 'txn' : 'meta', null) // not sent: queue it again when sharing is back
        return null
      }
      return encode(p.kind, t, o.offsetMs, o.appVer)
    },
    sent(recId, serverSeq) { sql.markPushed(db, recId, serverSeq, now()); set('fintray_last_push_at', now()) },
    refused(kind, recId) {
      sql.setHash(db, recId, kind === 'fintray_txn' ? 'txn' : 'meta', null)
      set('fintray_allowed', '0'); set('fintray_sync_error', FINTRAY_SYNC_WORDS.notAllowed)
    },
    status() {
      const org = d.orgId()
      return {
        signedIn: org !== null, allowed: org !== null && org === get('fintray_org') ? allowed() : null,
        lastPushAt: num('fintray_last_push_at'), lastPullAt: num('fintray_last_pull_at'), error: get('fintray_sync_error') || null, ...sql.counts(db)
      }
    }
  }
}

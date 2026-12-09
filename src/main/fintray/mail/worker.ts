// worker: listener -> parseMime -> ingestEmail -> alert decision / "While you were away" -> showAlerts(payloads).
// No Electron import (testable). The sender gate lives in ingestEmail (`senders`); OTP / login / marketing mail is class
// 'unknown' there and is never stored; nothing in this file logs a subject, a body or an amount.
import type { FintrayDb } from '../db/open'
import * as repo from '../db/repo'
import { ingestEmail, type IngestEmail } from '../db/ingest'
import { insightsFor, warnLine } from '../db/insights'
import { batch, cardText, decide, digestText, type CardText } from '../../../shared/fintray/alertPolicy'
import { awayCard, awayCount, firstScanCard, splitAway, summarizeAway, type AwayItem } from '../../../shared/fintray/away'
import type { FintrayRules, TxnRow } from '../../../shared/fintray/types'
import { createListener, type Listener } from './listener'
import { imapClientFactory } from './defaultClient'
import { parseMime } from './mime'
import type { ClientFactory, Clock, EngineConfig, FetchedMail, ListenerStatus, WakeReason } from './types'
import type { FetchResult } from './fetcher'

export type AlertPayload = CardText & { txnId?: number; awayRunId?: number }
export interface WorkerDeps {
  db: FintrayDb
  getConfig: () => EngineConfig
  getRules: () => FintrayRules
  getSecret: () => Promise<string | null | undefined>
  emit: (event: string, payload: unknown) => void
  showAlerts: (payloads: AlertPayload[], alerts: EngineConfig['alerts']) => void
  /** Phase 326: transactions that passed the same alert rules (new, not backfill, not paused, not too old) and may be pushed to phones. Never throws into the worker. */
  pushNew?: (txnIds: number[]) => void
  /** Phase 326: the "While you were away" summary was made (not while paused). */
  pushAway?: () => void
  log: (event: string, data?: Record<string, unknown>) => void
  clientFactory?: ClientFactory
  clock?: Clock
  flushMs?: number
}
export interface Worker {
  start(): Promise<boolean>
  stop(): Promise<void>
  restart(): Promise<boolean>
  flush(): void
  checkNow(): Promise<void> | null
  wake(reason: WakeReason): Promise<void>
  pause(p?: boolean): boolean
  backfill(since: string, onProgress?: (p: { done: number; total: number }) => void): Promise<FetchResult>
  rescanSince(since: string, onProgress?: (p: { done: number; total: number }) => void): Promise<FetchResult>
  status(): ListenerStatus & { paused: boolean; configured: boolean }
  isConfigured(): boolean
}
interface QueueItem extends AwayItem { txn: TxnRow; receivedAt: number; isBackfill: boolean }

export function createWorker(d: WorkerDeps): Worker {
  const { db, getConfig, getRules, getSecret, emit, showAlerts, log } = d
  const factory = d.clientFactory || imapClientFactory
  let paused = false, backfilling = false, configured = false
  let queue: QueueItem[] = [], bfItems: AwayItem[] = [], flushTimer: ReturnType<typeof setTimeout> | null = null
  let listener: Listener | null = null
  const store = { get: async (k: string) => repo.getSync(db, k), set: async (k: string, v: string) => { repo.setSync(db, k, v) } }
  const fl = d.flushMs == null ? 1500 : d.flushMs
  const nowMs = (): number => (d.clock ? d.clock.now() : Date.now())

  async function handle({ uid, uidvalidity, source, internalDate }: FetchedMail): Promise<void> {
    const cfg = getConfig()
    const e = await parseMime(source)
    if (cfg.mail.requireAuthPass && e.authVerdict === 'fail') { log('auth_rejected', { uid }); return } // forged sender: not stored
    const date = e.date ?? (internalDate ? new Date(internalDate).getTime() : nowMs())
    const mail: IngestEmail = { from: e.from, subject: e.subject, text: e.text, date, raw: e.raw, messageId: e.messageId, accountKey: cfg.mail.user.toLowerCase(),
      folder: cfg.mail.folder || 'INBOX', uid, uidvalidity: Number(uidvalidity), authResult: e.authResult }
    const r = ingestEmail(db, mail, { rules: getRules(), senders: cfg.mail.senders })
    log('mail', { uid, outcome: r.outcome, template: r.template, isNew: r.isNewTxn }) // metadata only
    if (r.outcome === 'stored' && r.txn) {
      const it: QueueItem = { txn: r.txn, id: r.txn.id, direction: r.txn.direction, amount_paise: r.txn.amount_paise, dup_of: r.txn.dup_of, isNewTxn: r.isNewTxn, receivedAt: date, isBackfill: backfilling }
      if (backfilling) { if (r.isNewTxn) bfItems.push(it); return }
      queue.push(it)
      if (!flushTimer) { flushTimer = setTimeout(flush, fl); flushTimer.unref?.() }
    }
  }
  function safeWarn(txn: TxnRow, cfg: EngineConfig): string | null { // an insight failure must never block the alert itself
    try { return warnLine(insightsFor(db, txn, { rules: getRules(), highlightRupees: cfg.alerts.highlightRupees })) } catch (e) { log('insight_failed', { error: (e as Error)?.name }); return null }
  }
  function writeRun(items: AwayItem[], now: number, kind: 'away' | 'first_scan', sinceDate?: string): { id: number; summary: ReturnType<typeof summarizeAway> } {
    const summary = summarizeAway(items)
    const id = repo.insertAwayRun(db, { fromAt: summary.fromAt, toAt: summary.toAt, creditCount: summary.creditCount, creditPaise: summary.creditPaise,
      debitCount: summary.debitCount, debitPaise: summary.debitPaise, txnIds: summary.ids, kind, sinceDate: sinceDate ?? null }, now)
    return { id, summary }
  }
  function flush(): void {
    flushTimer = null
    const items = queue; queue = []
    const cfg = getConfig(), now = nowMs()
    const ids = items.filter((i) => i.isNewTxn).map((i) => i.txn.id)
    const payloads: AlertPayload[] = []
    // (1) the "While you were away" group: old mails never become separate cards, and never vanish silently
    const sp = splitAway(items, { maxAgeHours: cfg.alerts.maxAgeHours, away: cfg.alerts.away }, now)
    if (sp.useAway) {
      const { id, summary } = writeRun(sp.old, now, 'away')
      for (const o of sp.old) repo.markAlertShown(db, o.txn.id, now)           // they must not pop up one by one later
      if (!paused) { repo.markAwayShown(db, id, now); payloads.push({ ...awayCard(summary), awayRunId: id }); try { d.pushAway?.() } catch (e) { log('push_hook_failed', { error: (e as Error)?.name }) } } // paused: no card; the Today banner still lists the run
      emit('away:new', { id, count: awayCount(summary) })
    }
    // (2) everything else follows the normal per-mail rules
    const show: Array<{ txn: TxnRow; highlight: boolean }> = []
    for (const it of sp.fresh) {
      const dec = decide(cfg.alerts, it.txn, { now, receivedAt: it.receivedAt, isBackfill: it.isBackfill, paused, isNewTxn: it.isNewTxn })
      if (dec.show && !repo.wasAlertShown(db, it.txn.id)) show.push({ txn: it.txn, highlight: dec.highlight })
    }
    if (ids.length) emit('txn:new', { ids })
    if (show.length) {
      const b = batch(show, cfg.alerts.digestAbove ?? 3)
      if (b.digest) payloads.push(digestText(b.digest))
      else for (const s of b.singles) payloads.push({ ...cardText(s.txn, { rules: getRules(), accounts: cfg.accounts, highlight: s.highlight, warn: safeWarn(s.txn, cfg) }), txnId: s.txn.id })
      for (const s of show) repo.markAlertShown(db, s.txn.id, now)
      try { d.pushNew?.(show.map((s) => s.txn.id)) } catch (e) { log('push_hook_failed', { error: (e as Error)?.name }) }
    }
    if (!payloads.length) return
    try { showAlerts(payloads, cfg.alerts) } catch (e) { log('alert_failed', { error: (e as Error)?.name }) }
  }

  function build(): void {
    listener = createListener({ getConfig, getSecret, store, onMessage: handle, clientFactory: factory, clock: d.clock, log: (x) => log('listener', x),
      onStatus: (s) => { log('status', { state: s.state, retryInMs: s.retryInMs, error: s.lastError }); emit('worker:status', { ...s, paused, configured }) } })
  }
  async function start(): Promise<boolean> {
    const cfg = getConfig()
    configured = !!(cfg.mail.user && (await getSecret().then((x) => !!x, () => false)))
    if (!configured) { emit('worker:status', { state: 'stopped', lastOkAt: null, lastError: null, retryInMs: null, paused, configured }); return false }
    if (!listener) build()
    listener!.start()
    return true
  }
  async function stop(): Promise<void> { if (listener) await listener.stop() }
  async function restart(): Promise<boolean> { await stop(); listener = null; return start() }

  // First run / explicit scan: alerts are suppressed, then ONE summary "Found N transactions since <date>" (M27-5 D6c).
  async function scan(since: string, onProgress: ((p: { done: number; total: number }) => void) | undefined, rescan: boolean): Promise<FetchResult> {
    if (!listener) build()
    backfilling = true; bfItems = []
    try {
      const res = rescan ? await listener!.rescanSince(since) : await listener!.backfill({ since, onProgress })
      if (res.stoppedAt == null) {
        const now = nowMs()
        repo.setSync(db, 'first_scan_done', '1')
        if (bfItems.length) {
          const { id, summary } = writeRun(bfItems, now, 'first_scan', since)
          repo.markAwayShown(db, id, now)
          emit('away:new', { id, count: awayCount(summary), firstScan: true })
          try { showAlerts([{ ...firstScanCard(summary, since), awayRunId: id }], getConfig().alerts) } catch (e) { log('alert_failed', { error: (e as Error)?.name }) }
        }
        emit('txn:new', { ids: bfItems.map((i) => i.id) })
      }
      return res
    } finally { backfilling = false; bfItems = [] }
  }
  function status(): ListenerStatus & { paused: boolean; configured: boolean } {
    const base: ListenerStatus = listener ? listener.status() : { state: 'stopped', since: Date.now(), lastOkAt: null, lastError: null, retryInMs: null, newMails: 0 }
    return { ...base, paused, configured }
  }
  return { start, stop, restart, flush,
    backfill: (since, onProgress) => scan(since, onProgress, false),
    rescanSince: (since, onProgress) => scan(since, onProgress, true),
    checkNow: () => (listener ? listener.checkNow() : null),
    wake: async (reason) => { if (listener) await listener.wake(reason) },
    pause: (p) => { paused = p == null ? !paused : !!p; emit('worker:status', { ...status(), paused }); return paused },
    status, isConfigured: () => configured }
}

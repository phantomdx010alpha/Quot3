// Phase 320 (M27-1, M27-3): the FinTray controller inside the exe. No Electron import: every native effect is a port, so the
// whole thing is testable. IPC (`main/ipc/fintray.ts`) calls this only. Nothing here logs a subject, a body, an amount or a password.
import { AppError } from '../ipc/envelope'
import * as repo from './db/repo'
import type { FintrayDb } from './db/open'
import { reparseEmail } from './db/reparse'
import { createWorker, type AlertPayload, type Worker } from './mail/worker'
import { imapClientFactory } from './mail/defaultClient'
import type { ClientFactory, Clock, EngineConfig, WakeReason } from './mail/types'
import { createFintrayImporter, FintrayImportError, type FintrayImporter } from './import'
import { createFintrayBackup, type FintrayBackup } from './backup'
import { createScheduler, type Scheduler } from './scheduler'
import { loadRules, saveRules } from './rulesFile'
import type { FintrayConfigStore } from './settingsStore'
import type { FintrayVault } from './vault'
import { findGaps } from '../../shared/fintray/insights/balance'
import { learnCategoryRule, validateRules } from '../../shared/fintray/rules'
import { engineSlice, type FintraySettings } from '../../shared/fintray/settings'
import { fintrayBackgroundForce, fintrayTrayModel, type FintrayTrayItemId, type FintrayTrayModel } from '../../shared/fintray/trayModel'
import type { FintrayStatus } from '../../shared/fintray/channels'
import type { CardText } from '../../shared/fintray/alertPolicy'
import type { FintrayRules } from '../../shared/fintray/types'
import type { TxnFilterInput } from '../../shared/fintray/ipc'
import { FINTRAY_SYNC_WORDS, type FintraySync } from './sync'
import type { PushSender } from './push/pushSender'
import { parseServiceAccountKey } from '../../shared/fintray/pushMessage'
import { fintrayIdKey, fintrayRecordId } from '../../shared/fintray/syncRecords'
import * as syncSql from './db/syncRepo'

export interface FintrayPorts {
  /** The frameless alert card window (Electron). */
  showCards(cards: AlertPayload[], alerts: FintraySettings['alerts']): void
  closeCards(): void
  /** Windows' own notification (alerts.style = native | both). */
  nativeNotify(card: CardText): void
  /** The SECOND tray icon (Electron). */
  showTray(model: FintrayTrayModel, onAction: (id: FintrayTrayItemId) => void): void
  hideTray(): void
  /** Native save dialog; returns the chosen path or null when cancelled. The service writes the text there. */
  chooseCsvPath(defaultName: string): Promise<string | null>
  writeFile(path: string, text: string): Promise<void>
  chooseFolder(): Promise<string | null>
  /** Bring Quot3 to the front (a hidden window first). */
  showQuot3(): void
  /** Main to renderer events (`fintray:*`). */
  emit(channel: string, payload: unknown): void
}

export interface FintrayServiceDeps {
  db: FintrayDb
  config: FintrayConfigStore
  vault: FintrayVault
  rulesFile: string
  backupDir: (settings: FintraySettings) => string
  defaultImportFolder: () => string
  dataDir: string
  appVersion: string
  ports: FintrayPorts
  /** Re-apply Quot3's background mode (login item, tray) after FinTray went on or off. */
  applyBackground: () => void
  log: (event: string, data?: Record<string, unknown>) => void
  clientFactory?: ClientFactory
  clock?: Clock
  now?: () => number
  flushMs?: number
  /** Phase 323: opt-in sharing. Absent = no shared notebook in this build / test. */
  sync?: {
    engine: FintraySync
    /** One FinTray pull now, through the shared notebook's connection. */
    run(): Promise<void>
  }
  /** Phase 326 (M27-13): the FCM sender. Absent = no push in this build / test. Called only for mail that arrived on THIS PC, never for a record applied from sync. */
  push?: PushSender
  /** Real wiring passes nothing (timers are real); tests pass a scheduler-free service via `noScheduler`. */
  noScheduler?: boolean
}

export interface FintrayService {
  start(): Promise<void>
  stop(): Promise<void>
  wake(reason: WakeReason): void
  /** "FinTray on" = a Gmail address is set and the App Password is stored. */
  isOn(): boolean
  backgroundForce(): { keepRunning: boolean; startWithWindows: boolean }
  status(): FintrayStatus
  call(channel: string, input: unknown): Promise<unknown>
  /** Alert card window events (sender already checked by the card module). */
  cardClicked(card: { txnId?: number; awayRunId?: number } | null): void
  worker: Worker
}

const csvCell = (v: unknown): string => {
  let s = v == null ? '' : String(v)
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}` // spreadsheet formula guard
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}
const rupees = (paise: number): string => `${paise < 0 ? '-' : ''}${Math.floor(Math.abs(paise) / 100)}.${String(Math.abs(paise) % 100).padStart(2, '0')}`
const istStamp = (ms: number): string => new Date(ms + 330 * 60000).toISOString().replace('T', ' ').slice(0, 19)

export function createFintrayService(d: FintrayServiceDeps): FintrayService {
  const now = d.now ?? Date.now
  const { db, config, vault, ports } = d
  let rules: FintrayRules = loadRules(d.rulesFile).rules
  let rulesErrors: string[] = loadRules(d.rulesFile).errors
  let lastTrayKey = ''

  const engineConfig = (): EngineConfig => engineSlice(config.get())
  const backup: FintrayBackup = createFintrayBackup({ db, dir: () => d.backupDir(config.get()), keep: () => config.get().backup.keep, now })
  const isOn = (): boolean => !!config.get().mail.user && vault.has('appPassword')

  const worker: Worker = createWorker({
    db,
    getConfig: engineConfig,
    getRules: () => rules,
    getSecret: async () => vault.get('appPassword'),
    emit: (event, payload) => {
      if (event === 'worker:status') { ports.emit('fintray:status', status()); refreshTray() }
      else if (event === 'txn:new') { ports.emit('fintray:txn-new', payload); d.sync?.engine.localChanged() }
      else if (event === 'away:new') { ports.emit('fintray:away', payload); refreshTray() }
    },
    showAlerts: (cards) => present(cards, config.get().alerts),
    pushNew: (ids) => pushNew(ids),
    pushAway: () => { void d.push?.notifyAway().catch((e) => d.log('push_failed', { error: (e as Error)?.name })) },
    log: (e, data) => d.log(e, data),
    clientFactory: d.clientFactory,
    clock: d.clock,
    flushMs: d.flushMs
  })

  const scheduler: Scheduler | null = d.noScheduler ? null : createScheduler({
    db,
    getSettings: () => config.get(),
    runBackup: () => backup.run('auto'),
    showSummary: (card) => present([card], config.get().alerts),
    log: (e, data) => d.log(e, data),
    now
  })

  /** The record id a transaction will have on every PC (same as the sync step), or null when sharing was never set up here. */
  function recIdOfTxn(id: number): string | null {
    const org = repo.getSync(db, 'fintray_org')
    if (!org) return null
    const t = syncSql.byTxnId(db, id)
    if (!t || t.sha256.startsWith(syncSql.STUB_SHA_PREFIX)) return null
    return fintrayRecordId(org, t.account_key, fintrayIdKey({ refId: t.ref_id, direction: t.direction, originSha256: t.sha256 }))
  }
  /** Push the transactions that passed the alert rules. Ones without a record id yet are sent as ONE generic summary. */
  function pushNew(ids: number[]): void {
    const sender = d.push
    if (!sender || !config.get().push.enabled) return
    let unlinked = false
    const jobs: Promise<void>[] = []
    for (const id of ids) {
      const rec = recIdOfTxn(id)
      if (rec) jobs.push(sender.notifyTxn(rec)); else unlinked = true
    }
    if (unlinked) jobs.push(sender.notifyAway())
    void Promise.all(jobs).catch((e) => d.log('push_failed', { error: (e as Error)?.name }))
  }

  function present(cards: AlertPayload[], alerts: FintraySettings['alerts']): void {
    if (alerts.style === 'card' || alerts.style === 'both') ports.showCards(cards, alerts)
    if (alerts.style === 'native' || alerts.style === 'both') for (const c of cards) ports.nativeNotify(c)
  }

  function awayPending(): number {
    try { return repo.listAwayRuns(db, { includeDismissed: false, limit: 50 }).filter((r) => r.dismissedAt == null).length } catch { return 0 }
  }

  function status(): FintrayStatus {
    const s = worker.status()
    return { state: s.state, lastOkAt: s.lastOkAt, lastError: s.lastError, retryInMs: s.retryInMs, paused: s.paused, configured: isOn(), newMails: s.newMails, awayPending: awayPending() }
  }

  function trayAction(id: FintrayTrayItemId): void {
    if (id === 'open') { ports.showQuot3(); ports.emit('fintray:away', { open: 'today' }) }
    else if (id === 'checkNow') void worker.checkNow()
    else if (id === 'pause') { worker.pause(!worker.status().paused); ports.emit('fintray:status', status()); refreshTray() }
    else if (id === 'away') { const r = repo.listAwayRuns(db, { includeDismissed: false, limit: 1 })[0]; ports.showQuot3(); if (r) ports.emit('fintray:away', { id: r.id, open: true }) }
  }

  function refreshTray(): void {
    const st = status()
    if (!st.configured) { if (lastTrayKey !== 'off') { ports.hideTray(); lastTrayKey = 'off' }; return }
    const model = fintrayTrayModel(st)
    const key = JSON.stringify(model)
    if (key === lastTrayKey) return
    lastTrayKey = key
    ports.showTray(model, trayAction)
  }

  async function restartEngine(): Promise<void> {
    await worker.restart()
    refreshTray()
    d.applyBackground()
    ports.emit('fintray:status', status())
  }

  function learn(id: number, category: string): void {
    const t = repo.getTxnRow(db, id)
    if (!t) throw new AppError('NOT_FOUND', 'That transaction was not found.')
    repo.setMeta(db, id, { category }, now())
    if (t.counterparty) {
      const next = learnCategoryRule(rules, { counterparty: t.counterparty, category, direction: t.direction })
      const r = saveRules(d.rulesFile, next)
      if (r.ok) rules = validateRules(next).rules
    }
  }

  const pushInfo = (): Record<string, unknown> => {
    const st = d.push?.status()
    return { enabled: config.get().push.enabled, hasKey: vault.has('fcmKey'), projectId: config.get().push.projectId, available: !!d.push, state: st?.state ?? 'off', pausedUntil: st?.pausedUntil ?? null }
  }
  const syncInfo = (): Record<string, unknown> => {
    const s = d.sync?.engine.status()
    return {
      share: config.get().sync.share, signedIn: s?.signedIn ?? false, allowed: s?.allowed === true, refused: s?.allowed === false,
      lastPushAt: s?.lastPushAt ?? null, lastPullAt: s?.lastPullAt ?? null, total: s?.total ?? repo.countTxns(db), onlyHere: s?.onlyHere ?? repo.countTxns(db),
      ...(s?.error ? { error: s.error } : {})
    }
  }

  /** The one place the sharing switch acts. ON is undone when the server says this seat may not share. */
  async function afterShareChange(): Promise<void> {
    if (!d.sync) return
    d.sync.engine.shareChanged()
    if (!config.get().sync.share) return
    await d.sync.run().catch(() => undefined) // offline: stays on, checked again at the next sync
    const s = d.sync.engine.status()
    if (s.signedIn && s.allowed === false) {
      config.set({ sync: { share: false } })
      throw new AppError('VALIDATION', FINTRAY_SYNC_WORDS.notAllowed)
    }
  }

  function toFilter(f: TxnFilterInput): repo.TxnFilter {
    return { ...f, limit: f.limit ?? 50, offset: f.offset ?? 0 }
  }

  async function mailTest(): Promise<{ ok: boolean; step?: 'connect' | 'login' | 'folder'; message: string }> {
    const s = config.get()
    const pass = vault.get('appPassword')
    if (!s.mail.user) return { ok: false, step: 'connect', message: 'Enter your Gmail address first.' }
    if (!pass) return { ok: false, step: 'login', message: 'Enter the App Password first.' }
    const factory = d.clientFactory ?? imapClientFactory
    const client = factory({ host: s.mail.host, port: s.mail.port, secure: s.mail.secure, user: s.mail.user, pass })
    client.on('error', () => { /* handled below */ })
    try {
      try { await client.connect() } catch (e) {
        const auth = (e as { authenticationFailed?: boolean }).authenticationFailed === true || (e as { serverResponseCode?: string }).serverResponseCode === 'AUTHENTICATIONFAILED'
        return auth ? { ok: false, step: 'login', message: 'Gmail did not accept the address or the App Password.' } : { ok: false, step: 'connect', message: 'Could not reach Gmail. Check the internet connection.' }
      }
      try { (await client.getMailboxLock(s.mail.folder)).release() } catch { return { ok: false, step: 'folder', message: 'Signed in, but the mail folder could not be opened.' } }
      return { ok: true, message: 'Connected to Gmail.' }
    } finally { try { await client.logout() } catch { try { await client.close() } catch { /* closed */ } } }
  }

  const importer = (): FintrayImporter => createFintrayImporter({
    db,
    backupDir: d.backupDir(config.get()),
    backup: () => backup.run('pre-import'),
    rulesFile: d.rulesFile,
    settings: { exists: () => config.exists(), save: (s) => config.save(s) },
    currentMailUser: () => config.get().mail.user.toLowerCase(),
    now,
    onProgress: (p) => ports.emit('fintray:progress', { job: 'import', done: p.done, total: p.total }),
    log: { info: (m) => d.log('import', { m }), warn: (m) => d.log('import_warn', { m }) }
  })
  const importFolder = async (folder?: string): Promise<string> => {
    const f = folder ?? (await ports.chooseFolder()) ?? ''
    if (!f) throw new AppError('VALIDATION', 'No folder was chosen.')
    return f
  }

  async function call(channel: string, input: unknown): Promise<unknown> {
    const i = (input ?? {}) as Record<string, unknown> & TxnFilterInput
    switch (channel) {
      case 'fintray:settings:get': return config.get()
      case 'fintray:settings:set': {
        const before = JSON.stringify(config.get().mail)
        const shared = config.get().sync.share
        const r = config.set(input)
        if (r.settings.sync.share !== shared) await afterShareChange()
        if (JSON.stringify(r.settings.mail) !== before) await restartEngine(); else { refreshTray(); d.applyBackground() }
        return r
      }
      case 'fintray:rules:get': return { rules, errors: rulesErrors }
      case 'fintray:rules:set': {
        const r = saveRules(d.rulesFile, { ...rules, ...(input as object) })
        if (r.ok) { const l = loadRules(d.rulesFile); rules = l.rules; rulesErrors = l.errors }
        return { ok: r.ok, errors: r.errors, rules }
      }
      case 'fintray:rules:learnCategory': learn(i.id as number, i.category as string); d.sync?.engine.localChanged(); return { ok: true }
      case 'fintray:txn:list': return repo.listTxns(db, toFilter(i), rules)
      case 'fintray:txn:get': {
        const t = repo.getTxn(db, i.id as number, rules)
        if (!t) throw new AppError('NOT_FOUND', 'That transaction was not found.')
        if (i.includeRaw === true) return t
        return { ...t, emails: t.emails.map((e) => ({ ...e, body_text: '' })) }
      }
      case 'fintray:txn:setMeta': {
        if (!repo.getTxnRow(db, i.id as number)) throw new AppError('NOT_FOUND', 'That transaction was not found.')
        const { id, ...patch } = input as { id: number } & Record<string, unknown>
        repo.setMeta(db, id, patch as Parameters<typeof repo.setMeta>[2], now())
        d.sync?.engine.localChanged()
        return { ok: true }
      }
      case 'fintray:txn:facets': return { accounts: repo.listAccounts(db), kinds: repo.listKinds(db), categories: rules.categories, total: repo.countTxns(db) }
      case 'fintray:stats:summary': return { summary: repo.summary(db, toFilter(i), rules, { excludeDuplicates: config.get().totals.excludeDuplicates }), balances: repo.latestBalances(db) }
      case 'fintray:parties:list': {
        const parties = repo.listParties(db, toFilter(i), rules, { excludeDuplicates: config.get().totals.excludeDuplicates })
        return { parties }
      }
      case 'fintray:review:list': return repo.reviewQueue(db, { includeReviewed: i.includeReviewed === true })
      case 'fintray:review:reparse': return reparseEmail(db, i.emailId as number, { rules, now: now() })
      case 'fintray:review:mark': repo.setReviewState(db, i.emailId as number, i.state as string, now()); return { ok: true }
      case 'fintray:ignored:list': return { ignored: repo.listIgnored(db), patterns: rules.ignoreSubjects }
      case 'fintray:ignored:toggle': {
        const subject = String(i.subject).trim()
        const list = rules.ignoreSubjects.filter((x) => x.toLowerCase() !== subject.toLowerCase())
        if (i.ignore === true) list.push(subject)
        const r = saveRules(d.rulesFile, { ...rules, ignoreSubjects: list })
        if (r.ok) rules = validateRules({ ...rules, ignoreSubjects: list }).rules
        return { ok: r.ok }
      }
      case 'fintray:insights:gaps': { const g = findGaps(repo.balanceRows(db)); return { total: g.length, gaps: g.slice(0, 20) } }
      case 'fintray:export:csv': {
        const path = await ports.chooseCsvPath(`fintray-${istStamp(now()).slice(0, 10)}.csv`)
        if (!path) return { path: null }
        const lines = ['Date (IST),Direction,Amount (INR),Name,Kind,Account,Category,Note,Reference']
        for (let off = 0; off < 50_000; off += 200) {
          const page = repo.listTxns(db, { ...toFilter(i), limit: 200, offset: off }, rules)
          for (const t of page.rows) lines.push([istStamp(t.occurred_at), t.direction, rupees(t.amount_paise), t.counterparty_display ?? t.counterparty, t.kind, t.account_last4, t.category, t.note, t.ref_id].map(csvCell).join(','))
          if (off + 200 >= page.total) break
        }
        await ports.writeFile(path, lines.join('\r\n') + '\r\n')
        return { path }
      }
      case 'fintray:secret:set': {
        try { vault.set(i.password as string) } catch (e) { throw new AppError('IO_ERROR', e instanceof Error ? e.message : 'Could not save the password.') }
        await restartEngine()
        return { ok: true }
      }
      case 'fintray:secret:has': return { has: vault.has('appPassword') }
      case 'fintray:secret:clear': vault.clear('appPassword'); await worker.stop(); refreshTray(); d.applyBackground(); ports.emit('fintray:status', status()); return { ok: true }
      case 'fintray:mail:test': return mailTest()
      case 'fintray:mail:status': return status()
      case 'fintray:mail:checkNow': void worker.checkNow(); return status()
      case 'fintray:mail:pause': { worker.pause(typeof i.paused === 'boolean' ? i.paused : !worker.status().paused); refreshTray(); ports.emit('fintray:status', status()); return status() }
      case 'fintray:mail:start': await restartEngine(); return status()
      case 'fintray:mail:stop': await worker.stop(); ports.emit('fintray:status', status()); return status()
      case 'fintray:backfill:run':
      case 'fintray:backfill:rescan': {
        const since = i.since as string
        const progress = (p: { done: number; total: number }): void => ports.emit('fintray:progress', { job: channel.endsWith('rescan') ? 'rescan' : 'backfill', done: p.done, total: p.total })
        const r = channel.endsWith('rescan') ? await worker.rescanSince(since, progress) : await worker.backfill(since, progress)
        return { total: (r as { total?: number }).total ?? 0, processed: (r as { processed?: number }).processed ?? 0 }
      }
      case 'fintray:backup:run': return { path: await backup.run('manual') }
      case 'fintray:backup:info': { const b = backup.info(); return { lastAt: Number(repo.getSync(db, 'last_backup_at') || 0) || null, dir: b.dir, count: b.count } }
      case 'fintray:import:preview':
      case 'fintray:import:run': {
        const f = await importFolder(i.folder as string | undefined)
        try {
          if (channel.endsWith('preview')) return await importer().preview(f)
          const r = await importer().run(f)
          config.reload()
          rules = loadRules(d.rulesFile).rules
          await restartEngine()
          return r
        } catch (e) {
          if (e instanceof FintrayImportError) throw new AppError(e.code === 'NO_SOURCE' || e.code === 'NOT_FINTRAY' ? 'NOT_FOUND' : 'IO_ERROR', e.message)
          throw e
        }
      }
      case 'fintray:alert:test': present([{ kind: 'credit', title: 'Credit  Rs 1,250', detail: 'Test alert from FinTray', highlight: false }], config.get().alerts); return { ok: true }
      case 'fintray:alert:close': ports.closeCards(); return { ok: true }
      case 'fintray:alert:click': ports.showQuot3(); return { ok: true }
      case 'fintray:away:get': return { pending: repo.listAwayRuns(db, { includeDismissed: false, limit: 5 }) }
      case 'fintray:away:dismiss': repo.dismissAway(db, i.id as number, now()); ports.emit('fintray:status', status()); refreshTray(); return { ok: true }
      case 'fintray:away:open': {
        const r = repo.getAwayRun(db, i.id as number)
        if (!r) throw new AppError('NOT_FOUND', 'That summary was not found.')
        ports.showQuot3(); ports.emit('fintray:away', { id: r.id, open: true })
        return { ok: true }
      }
      case 'fintray:sync:get': return syncInfo()
      case 'fintray:sync:set': {
        const share = i.share === true
        if (share && !d.sync?.engine.status().signedIn) throw new AppError('VALIDATION', FINTRAY_SYNC_WORDS.notSignedIn)
        config.set({ sync: { share } })
        await afterShareChange()
        ports.emit('fintray:sync', syncInfo())
        return syncInfo()
      }
      case 'fintray:push:get': return pushInfo()
      case 'fintray:push:set': {
        // Phase 326: the switch, and (once per PC) the Firebase service-account key. The key text is checked, sealed in the vault and never returned.
        if (i.clearKey === true) vault.clear('fcmKey')
        let projectId = config.get().push.projectId
        if (typeof i.keyJson === 'string') {
          const k = parseServiceAccountKey(i.keyJson)
          if (!k.ok) throw new AppError('VALIDATION', k.reason)
          try { vault.set(i.keyJson, 'fcmKey') } catch (e) { throw new AppError('VALIDATION', (e as Error).message) }
          projectId = k.key.projectId
        } else if (i.clearKey === true) projectId = ''
        if (i.enabled === true && !vault.has('fcmKey')) throw new AppError('VALIDATION', 'Add the Firebase key first (Settings, FinTray, Push).')
        config.set({ push: { enabled: i.enabled === true && vault.has('fcmKey'), includeAmount: false, projectId } })
        return pushInfo()
      }
      case 'fintray:app:info': return { dataDir: d.dataDir, vaultAvailable: vault.available(), version: d.appVersion, backgroundMode: isOn(), loadErrors: [...config.loadErrors(), ...rulesErrors] }
      default: throw new AppError('VALIDATION', 'Unknown FinTray request.')
    }
  }

  return {
    worker,
    isOn,
    backgroundForce: () => fintrayBackgroundForce({ configured: isOn(), startWithQuot3: config.get().app.startWithQuot3 }),
    status,
    async start() {
      try { repo.getSync(db, 'last_ok_at') } catch { /* db unreadable: the worker reports */ }
      await worker.start().catch((e) => d.log('start_failed', { error: (e as Error)?.name }))
      refreshTray()
      scheduler?.start()
    },
    async stop() { scheduler?.stop(); await worker.stop().catch(() => undefined); ports.hideTray(); ports.closeCards() },
    wake(reason) { void worker.wake(reason).catch((e) => d.log('wake_failed', { error: (e as Error)?.name })) },
    call,
    cardClicked(card) {
      ports.showQuot3()
      if (card?.awayRunId) ports.emit('fintray:away', { id: card.awayRunId, open: true })
      else if (card?.txnId) ports.emit('fintray:txn-new', { ids: [card.txnId], open: true })
    }
  }
}

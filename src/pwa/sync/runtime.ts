import type { PhoneDb } from '../data/db'
import { getBranchLink, linkPhoneToOrganisation, validateLinkInput, type LinkInput, type LinkResult } from './branch'
import { createPhoneConnect } from './connect'
import { MASTER_ANON, MASTER_URL } from '../../shared/master/config'
import { createProfileRefresher, storeMasterProfile } from './companyProfile'
import { createPaymentsSync, type PaymentsSync } from './payments'
import { dropPayments } from '../data/paymentsRepo'
import { deleteAllFintray } from '../data/fintrayRepo'
import { createFintrayPush, type FintrayPushController } from '../native/fintrayPush'
import { isNativeApp } from '../native/platform'
import { loadNotifications } from '../native/notifications'
import { loadPush, pushBuilt } from '../native/push'
import { createPhoneMasterClient, redeemCode, type PhoneMasterClient, type RedeemResult } from './master'
import { clearSeatRemoved, createPhoneRecredential } from './recredential'
import { runRestore, type RestoreExtra, type RestoreOutcome, type RestoreProgress } from './restore'
import { createSelfChecker, type SelfChecker } from './selfCheck'
import { createPhoneSyncEngine, type PhoneSyncEngine, type PhoneSyncEngineDeps } from './engine'
import { PhoneSyncError, toSyncFailure } from './errors'
import { createSessionVault, persistSessionChanges, signOutPhone, type SessionVault } from './session'
import { PhoneSupabaseTransport, type PhoneSupabaseFactory } from './supabaseTransport'
import type { PhoneBranchInfo, PhoneBranchScope, PhoneManifestRow, PhonePullResult, PhonePushItem, PhonePushResult, PhoneSession, PhoneSharedPort } from './transport'
import type { RecordKind } from '../../shared/sync/codecV2'
import { readCachedPerms, readRightsAsk, writeCachedPerms, writeRightsAsk } from '../data/priceRights'
import {
  getSeatRightsSnapshot, publishSeatRights, setFintrayCleaner, readCachedSeatRights, readRightsStatus, resolveSeatRights, seatRightsAskDue, writeCachedSeatRights, writeRightsStatus, type SeatRightsSnapshot
} from '../data/seatRights'
import { AUTO_REFRESH_MS, REFUSED_REFRESH_MS, autoRefreshDue } from '../../shared/pricelist/perms'

/**
 * Wires the phone's sync together for the running app: ONE port that talks to the real Supabase once the phone knows the URL and key,
 * the encrypted login vault, the engine (push / pull / doorbell / first sync) and the sign-in / sign-out Settings calls.
 *
 * Why a "lazy" port: the Supabase URL and anon key are typed by the person at sign-in (nothing is built into the app) and afterwards come
 * from the vault at start. Until one of those exists every call answers "sign in again".
 */

export interface LazyPort extends PhoneSharedPort {
  /** (Re)build the real transport for this project. Safe to call again (a new URL or key). */
  configure(url: string, anonKey: string): void
  isConfigured(): boolean
}

export function createLazyPort(factory?: PhoneSupabaseFactory, makeTransport?: (url: string, anonKey: string) => PhoneSharedPort): LazyPort {
  let inner: PhoneSharedPort | null = null
  let offInner: (() => void) | null = null
  const listeners = new Set<(s: PhoneSession) => void>()
  const need = (): PhoneSharedPort => {
    if (!inner) throw new PhoneSyncError('auth_failed', 'Sign in again to keep syncing.')
    return inner
  }
  return {
    configure(url, anonKey) {
      offInner?.()
      inner = makeTransport ? makeTransport(url, anonKey) : new PhoneSupabaseTransport({ url, anonKey, factory })
      offInner = inner.onSessionChange((s) => { for (const cb of listeners) cb(s) })
    },
    isConfigured: () => inner !== null,
    signIn: async (a) => need().signIn(a),
    restoreSession: async (s) => need().restoreSession(s),
    onSessionChange(cb) { listeners.add(cb); return () => void listeners.delete(cb) },
    signOut: async () => { if (inner) await inner.signOut() },
    activate: async (a) => need().activate(a),
    branchNameFree: async (a) => need().branchNameFree(a),
    now: async () => need().now(),
    listBranches: async (a: PhoneBranchScope): Promise<PhoneBranchInfo[]> => need().listBranches(a),
    manifest: async (a: PhoneBranchScope & { kind: RecordKind; afterRecId?: string; limit?: number }): Promise<PhoneManifestRow[]> => need().manifest(a),
    push: async (a: PhoneBranchScope & { items: PhonePushItem[] }): Promise<PhonePushResult[]> => need().push(a),
    pricePermsGet: async (a) => {
      const p = need()
      if (typeof p.pricePermsGet !== 'function') throw new PhoneSyncError('server', 'This connection cannot read Price List rights.')
      return p.pricePermsGet(a)
    },
    seatRightsGet: async (a) => {
      const p = need()
      if (typeof p.seatRightsGet !== 'function') throw new PhoneSyncError('not_installed', 'This connection cannot read phone rights.')
      return p.seatRightsGet(a)
    },
    pull: async (a: PhoneBranchScope & { afterSeq: number; limit?: number }): Promise<PhonePullResult> => need().pull(a),
    fintrayPull: async (a: PhoneBranchScope & { afterSeq: number; limit?: number }): Promise<PhonePullResult> => {
      const p = need()
      if (typeof p.fintrayPull !== 'function') throw new PhoneSyncError('not_installed', 'This connection cannot read FinTray.')
      return p.fintrayPull(a)
    },
    pushTokenSet: async (a) => {
      const p = need()
      if (typeof p.pushTokenSet !== 'function') throw new PhoneSyncError('not_installed', 'This connection cannot register for notifications.')
      return p.pushTokenSet(a)
    },
    pushTokenDelete: async (a) => {
      const p = need()
      if (typeof p.pushTokenDelete !== 'function') throw new PhoneSyncError('not_installed', 'This connection cannot remove a notification token.')
      return p.pushTokenDelete(a)
    },
    subscribeDoorbell(a, onRing, onLive) {
      if (!inner) { onLive?.(false); return () => undefined }
      return inner.subscribeDoorbell(a, onRing, onLive)
    }
  }
}

export interface PhoneSyncRuntime {
  readonly engine: PhoneSyncEngine
  readonly port: LazyPort
  readonly vault: SessionVault
  /** Put a saved login back and start the engine (only does anything in the writer tab). Never throws. */
  init(): Promise<void>
  link(input: LinkInput): Promise<LinkResult>
  /** Phase 269: false until the owner fills the master address into `shared/master/config.ts` (then the one-code screen never shows). */
  masterReady(): boolean
  /** Phase 269: one code -> linked phone (Phase 268 `redeemCode`), then the existing first-sync flow starts. Never throws. */
  redeem(code: string, opts?: { branchName?: string; poPrefix?: string }): Promise<RedeemResult>
  signOut(): Promise<void>
  /** Tell the engine a bill or customer changed. */
  notifySaved(): void
  /** Phase 246: ask the server for this seat's Price List rights and cache the answer. Never throws; a failure keeps the last known rights. */
  refreshPriceRights(): Promise<void>
  /** Phase 255: the automatic refresh (start / each sync cycle / after a refused push). Throttled (60 s; 10 s after a refusal), skipped for seat 1 and an unlinked phone. Never throws. */
  autoRefreshPriceRights(afterRefused: boolean): Promise<void>
  /** Phase 281: the Payments list sync (refresh / publish). Never throws. */
  readonly payments: PaymentsSync
  /** Phase 288 (M25-7): re-reads the cached rights and asks the server (throttled unless `force`; `afterRefused` = the short 10 s gap). Publishes the result to `useSeatRights()`. Never throws. */
  refreshSeatRights(opts?: { force?: boolean; afterRefused?: boolean }): Promise<void>
  /** Phase 288: the rights this phone has right now (instant). `source` says where they come from. */
  getSeatRights(): SeatRightsSnapshot
  /** Phase 293: restore everything from the server (first sync with scope `all`, pull, company profile, payments, rights). Never throws; "Try again" is a second call. */
  restore(onProgress?: (p: RestoreProgress) => void): Promise<RestoreOutcome>
  /** Phase 294 (M25-15): the daily self-check against the server ("Check now" = `selfCheck.run()`). Never throws; one at a time. */
  readonly selfCheck: SelfChecker
  /** Phase 326: FinTray notifications (Android app only). */
  readonly fintrayPush: FintrayPushController
}

export interface PhoneSyncRuntimeOptions {
  db: PhoneDb
  appVer: string
  factory?: PhoneSupabaseFactory
  /** Tests inject a ready-made port / engine settings. */
  makeTransport?: (url: string, anonKey: string) => PhoneSharedPort
  engine?: Partial<PhoneSyncEngineDeps>
  vault?: SessionVault
  /** Tests inject a master client built on a fake fetch. Default: the real one from the build constants (not configured while they are empty). */
  master?: PhoneMasterClient
}

export function createPhoneSyncRuntime(o: PhoneSyncRuntimeOptions): PhoneSyncRuntime {
  const { db } = o
  const vault = o.vault ?? createSessionVault(db)
  const port = createLazyPort(o.factory, o.makeTransport)
  const master = o.master ?? createPhoneMasterClient({
    url: MASTER_URL, anon: MASTER_ANON, appVersion: o.appVer,
    fetchImpl: (url, init) => fetch(url, init).then((r) => ({ status: r.status, text: () => r.text() }))
  })
  const profileRefresher = createProfileRefresher({ db, vault, master }) // Phase 272: company default for the phone's share output (throttled, never throws)
  const paymentsSync = createPaymentsSync({ db, vault, master }) // Phase 281: the Payments list (throttled 5 min, never throws)
  /** Phase 294: how often the automatic check looks at the clock while the app is open (the check itself runs at most once a day). */
  const SELF_CHECK_POLL_MS = 30 * 60 * 1000
  let selfChecker: SelfChecker | null = null
  const recredential = createPhoneRecredential({ db, vault, port, master })
  const connection = createPhoneConnect(db, vault, port, recredential)
  // Phase 326 (M27-13): FinTray notifications (Android app only; everything is a no-op in the PWA). The token is uploaded only with `seeFintray`.
  const fintrayPush = createFintrayPush({
    db, native: isNativeApp, pushBuilt, loadPush, loadNotifications,
    allowed: () => getSeatRightsSnapshot().flags.seeFintray === true,
    tokenSet: async (token) => {
      const c = await connection.connect()
      if (typeof c.port.pushTokenSet !== 'function') throw new PhoneSyncError('not_installed')
      await c.port.pushTokenSet({ license: c.creds.license, token, deviceLabel: 'Phone', appVer: o.appVer })
    },
    tokenDelete: async (token) => {
      const c = await connection.connect()
      if (typeof c.port.pushTokenDelete !== 'function') throw new PhoneSyncError('not_installed')
      await c.port.pushTokenDelete({ license: c.creds.license, token })
    }
  })
  // Phase 325 (M27-7) + Phase 326: the right turned OFF in a server-confirmed answer -> remove this phone's push token on the server, then delete the local FinTray rows and reset the cursor.
  setFintrayCleaner(async () => { await fintrayPush.removeToken(); await deleteAllFintray(db) })
  // Phase 255: ask the server for this seat's Price List rights. The answer is cached; a failure keeps the last flags AND is recorded (plain words) so the sync status can show it.
  const nowIso = (): string => new Date().toISOString()
  async function refreshRights(): Promise<void> {
    try {
      const c = await connection.connect()
      if (typeof c.port.pricePermsGet !== 'function') { await writeRightsAsk(db, { at: nowIso(), error: 'This connection cannot read Price List rights.' }); return }
      const r = await c.port.pricePermsGet({ license: c.creds.license })
      await writeCachedPerms(db, r, nowIso())
      await writeRightsAsk(db, { at: nowIso(), error: '' })
    } catch (e) {
      const msg = e instanceof PhoneSyncError && e.message !== '' ? e.message : 'The main branch could not be reached.'
      try { await writeRightsAsk(db, { at: nowIso(), error: msg }) } catch { /* the last known rights stay */ }
    }
  }
  async function autoRefreshRights(afterRefused: boolean): Promise<void> {
    try {
      if (!(await getBranchLink(db)).linked) return
      const cached = await readCachedPerms(db)
      if (cached?.seatNo === 1) return // seat 1 always has everything
      if (!autoRefreshDue((await readRightsAsk(db)).at, Date.now(), afterRefused)) return
      await refreshRights()
    } catch { /* best effort */ }
  }
  // Phase 288 (M25): this phone's own rights. Cached answer + last ask -> one snapshot, published to the screens. A failure keeps the last answer.
  let hadFintray = false
  let rightsNow: SeatRightsSnapshot = resolveSeatRights({ linked: false, cached: null, status: { serverKnows: 'unknown', at: '', error: '' } })
  async function recomputeSeatRights(): Promise<void> {
    const linked = (await getBranchLink(db)).linked
    const cached = await readCachedSeatRights(db)
    const hint = cached === null ? (await readCachedPerms(db))?.seatNo ?? null : null
    rightsNow = resolveSeatRights({ linked, cached, status: await readRightsStatus(db), seatHint: hint })
    publishSeatRights(rightsNow)
    // Phase 326: the right just turned ON -> register for push now (forced); every other case is the throttled start / refresh.
    const seesFintray = rightsNow.flags.seeFintray === true
    if (seesFintray && !hadFintray) void fintrayPush.syncToken(true)
    hadFintray = seesFintray
    // Phase 290 (M25-5): without `seePayments` the phone does not keep the Payments list.
    if (!rightsNow.flags.seePayments && db.canWrite()) await dropPayments(db).catch(() => undefined)
  }
  async function refreshSeatRights(opts: { force?: boolean; afterRefused?: boolean } = {}): Promise<void> {
    try {
      await recomputeSeatRights()
      if (rightsNow.source === 'not_linked' || rightsNow.source === 'seat1') return
      const status = await readRightsStatus(db)
      if (!seatRightsAskDue(status, Date.now(), { ...opts, autoMs: AUTO_REFRESH_MS, refusedMs: REFUSED_REFRESH_MS })) return
      try {
        const c = await connection.connect()
        if (typeof c.port.seatRightsGet !== 'function') throw new PhoneSyncError('not_installed')
        const r = await c.port.seatRightsGet({ license: c.creds.license })
        await writeCachedSeatRights(db, r, nowIso())
        await writeRightsStatus(db, { serverKnows: 'yes', at: nowIso(), error: '' })
      } catch (e) {
        const f = toSyncFailure(e)
        if (f.kind === 'not_installed') await writeRightsStatus(db, { serverKnows: 'no', at: nowIso(), error: '' })
        else await writeRightsStatus(db, { serverKnows: status.serverKnows, at: nowIso(), error: f.message !== '' ? f.message : 'The main branch could not be reached.' })
      }
      await recomputeSeatRights()
    } catch { /* best effort: the last known rights stay */ }
  }
  const engine = createPhoneSyncEngine({
    db, connect: connection.connect, appVer: o.appVer,
    onFintrayPulled: (ids, first) => fintrayPush.onPulled(ids, first),
    onPushRun: (r) => { void autoRefreshRights((r.refused ?? 0) > 0); void refreshSeatRights({ afterRefused: (r.refused ?? 0) > 0 }); void profileRefresher.refresh(); void paymentsSync.refresh() },
    onRing: () => { void autoRefreshRights(true); void refreshSeatRights({ afterRefused: true }) }, // Phase 256: a ring may be a rights change (10 s throttle)
    storage: async () => {
      try {
        const e = await navigator.storage.estimate()
        return { quota: e.quota ?? null, usage: e.usage ?? null }
      } catch { return { quota: null, usage: null } }
    },
    ...o.engine
  })
  // Phase 294: the self-check. The automatic run happens at start and then when the half-hourly look finds it due (`selfCheckDue`); never during a restore (the engine is not "running" until the first sync is applied).
  selfChecker = createSelfChecker({ db, engine, connect: connection.connect })
  const checker = selfChecker
  const selfTimer = o.engine?.setTimer ?? ((fn: () => void, ms: number): unknown => setTimeout(fn, ms))
  async function autoSelfCheck(): Promise<void> {
    try {
      const s = await engine.status()
      const idle = s.outbox.pending === 0 && !s.pull.running
      const online = typeof navigator === 'undefined' || navigator.onLine !== false
      await checker.maybeRun({ online, idle })
    } catch { /* best effort */ }
    try { selfTimer(() => { void autoSelfCheck() }, SELF_CHECK_POLL_MS) } catch { /* no timer: the next start checks */ }
  }
  // Refresh tokens are single-use: every refreshed pair must reach the vault (also while linking and while the engine runs).
  persistSessionChanges(port, vault)

  return {
    engine, port, vault, fintrayPush,
    async init() {
      try {
        const saved = await vault.load()
        if (saved) port.configure(saved.supabaseUrl, saved.anonKey)
        await engine.start()
      } catch { /* a start problem never stops the app: Settings shows the state and the person can sign in again */ }
      void profileRefresher.refresh(true) // Phase 272: on start
      void paymentsSync.refresh(true) // Phase 281: on start
      void refreshSeatRights() // Phase 288: on start
      void autoSelfCheck() // Phase 294: on start (then every half hour it looks whether a day has passed)
    },
    async link(input) {
      const checked = validateLinkInput(input)
      if (checked.ok) port.configure(checked.value.supabaseUrl, checked.value.anonKey) // a bad field returns VALIDATION below, with no network call
      const r = await linkPhoneToOrganisation(db, port, vault, input)
      if (r.ok) {
        connection.reset()
        try { await engine.start() } catch { /* shown by Settings as "first sync needed" or an error on the next try */ }
      }
      return r
    },
    masterReady: () => master.configured(),
    async redeem(code, opts) {
      try {
        const r = await redeemCode({ db, vault, port, master, deviceLabel: () => 'Phone', onBundle: (b) => port.configure(b.supabaseUrl, b.anonKey) }, code, opts)
        if (r.ok) {
          await clearSeatRemoved(db).catch(() => undefined)
          if (r.profile) await storeMasterProfile(db, r.profile).catch(() => undefined) // Phase 272: the bundle already carries the company default
          connection.reset()
          try { await engine.start() } catch { /* shown as "first sync needed" or on the next try */ }
        }
        return r
      } catch {
        return { ok: false, code: 'Q3M99', message: 'Something went wrong. Try again.' }
      }
    },
    async signOut() {
      engine.stop()
      await signOutPhone(vault, port)
      connection.reset()
    },
    notifySaved() { engine.notifySaved() },
    refreshPriceRights: refreshRights,
    autoRefreshPriceRights: autoRefreshRights,
    payments: paymentsSync,
    refreshSeatRights,
    getSeatRights: () => rightsNow,
    selfCheck: checker,
    restore(onProgress) {
      return runRestore({
        db, engine, onProgress,
        fetchExtras: async (): Promise<Record<RestoreExtra, boolean>> => {
          const [company, payments] = await Promise.all([profileRefresher.refresh(true).catch(() => 'failed' as const), paymentsSync.refresh(true).catch(() => 'failed' as const)])
          await refreshSeatRights({ force: true })
          // 'skipped' = nothing to fetch with (master not switched on / no device token) and 'refused' = this seat may not see it: neither is a failure.
          const rights = rightsNow.source !== 'unknown_staff' && rightsNow.source !== 'cached_offline'
          return { company: company !== 'failed', payments: payments !== 'failed', rights }
        }
      })
    }
  }
}

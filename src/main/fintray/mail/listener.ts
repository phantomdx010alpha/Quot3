// createListener(...): Gmail IDLE + catch-up with an injected client and clock (Phase 319, M27-5 / D6). No Electron import.
// Catch-up triggers (all coalesced into one run): start, every reconnect, `wake('resume'|'unlock'|'network'|...)`, `exists`
// (IDLE), the 30 min safety net, checkNow. `sync_state.last_resume_scan_at` is written after every catch-up.
// Cursors (uidvalidity / last_uid / backfill_uid) live in THIS computer's fintray.db: every exe has its own (D4).
import { fetchNew, type FetchResult } from './fetcher'
import { realClock } from './clock'
import type { ClientFactory, Clock, EngineConfig, ImapClientLike, KeyValueStore, ListenerStatus, LogFn, MessageHandler, WakeReason } from './types'

export const IDLE_REARM_MS = 9 * 60000
export const SAFETY_MS = 30 * 60000
export const DRIFT_TICK_MS = 30000
export const DRIFT_LIMIT_MS = 90000
export const RETRY_QUARANTINE_MS = 5000
/** While reconnecting, the engine probes at least this often (no renderer, so no `online` event is needed). */
export const PROBE_MS = 60000

export function backoffMs(n: number, random: () => number): number { // min(300s, 2^n * 2s) +/- 20 %
  const base = Math.min(300000, 2000 * Math.pow(2, n))
  return Math.round(base * (1 + (random() * 0.4 - 0.2)))
}
const isAuthError = (e: unknown): boolean => !!e && ((e as { authenticationFailed?: boolean }).authenticationFailed === true || (e as { serverResponseCode?: string }).serverResponseCode === 'AUTHENTICATIONFAILED')

export interface ListenerDeps {
  getConfig: () => EngineConfig
  getSecret: () => Promise<string | null | undefined>
  store: KeyValueStore
  onMessage: MessageHandler
  onStatus?: (s: ListenerStatus) => void
  clientFactory: ClientFactory
  clock?: Clock
  log?: LogFn
}
export interface Listener {
  start(): void
  stop(): Promise<void>
  checkNow(): Promise<void>
  /** Resume / unlock / network back: scan now (reconnects at once when the link is down or may be dead). */
  wake(reason: WakeReason): Promise<void>
  /** "Rescan since <date>": forget the cursor and scan from that date; the same mails are never stored twice (ingest is idempotent). */
  rescanSince(since: string): Promise<FetchResult>
  status(): ListenerStatus
  backfill(o: { since: string; onProgress?: (p: { done: number; total: number }) => void }): Promise<FetchResult>
}

export function createListener(deps: ListenerDeps): Listener {
  const { getConfig, getSecret, store, onMessage, onStatus, clientFactory } = deps
  const clock = deps.clock || realClock
  const log: LogFn = deps.log || (() => {})
  let st: ListenerStatus = { state: 'stopped', since: clock.now(), lastOkAt: null, lastError: null, retryInMs: null, newMails: 0 }
  let gen = 0, running = false, client: ImapClientLike | null = null, secret = ''
  let timers: unknown[] = []
  let dropReject: ((e: unknown) => void) | null = null
  let catching = false, pending = false, forceNow = false, wakeSleep: (() => void) | null = null
  let failures = 0
  const tries = new Map<number, number>()

  const setStatus = (patch: Partial<ListenerStatus>): void => {
    st = { ...st, ...patch }
    if (patch.state) st.since = clock.now()
    if (onStatus) { try { onStatus({ ...st }) } catch { /* UI errors never kill the loop */ } }
  }
  const scrub = (m: unknown): string => {
    let s = String((m && (m as { message?: unknown }).message) || m || 'error')
    if (secret) s = s.split(secret).join('***')
    return s.slice(0, 200)
  }
  const addTimer = (t: unknown): unknown => { timers.push(t); return t }
  const clearAll = (): void => { for (const t of timers) { clock.clearTimeout(t); clock.clearInterval(t) } timers = [] }
  const sleep = (ms: number): Promise<void> => new Promise((res) => {
    const done = (): void => { wakeSleep = null; res() }
    wakeSleep = done
    addTimer(clock.setTimeout(done, ms))
  })

  async function heartbeat(): Promise<void> { st.lastOkAt = clock.now(); await store.set('last_ok_at', String(st.lastOkAt)) }

  async function catchUp(c: ImapClientLike, myGen: number): Promise<FetchResult> {
    const cfg = getConfig()
    const folder = cfg.mail.folder || 'INBOX'
    const lock = await c.getMailboxLock(folder)
    try {
      const uv = String(c.mailbox && c.mailbox.uidValidity)
      const prev = await store.get('uidvalidity')
      const acct = cfg.mail.user.toLowerCase()
      const prevAcct = await store.get('cursor_account')
      if (prevAcct != null && prevAcct !== acct) { // another Gmail address: the old uids belong to the other mailbox
        await store.set('last_uid', '0'); await store.set('backfill_uid', '0'); await store.set('first_scan_done', '0')
        log({ event: 'account_changed' })
      } else if (prev != null && prev !== uv) { // mailbox was rebuilt: old uids are meaningless -> re-sync from backfill.sinceDate
        await store.set('last_uid', '0'); await store.set('backfill_uid', '0')
        log({ event: 'uidvalidity_changed' })
      }
      if (prev !== uv) await store.set('uidvalidity', uv)
      if (prevAcct !== acct) await store.set('cursor_account', acct)
      const last = parseInt((await store.get('last_uid')) || '0', 10) || 0
      const sinceStr = cfg.backfill && cfg.backfill.sinceDate
      const r = await fetchNew(c, { senders: cfg.mail.senders, afterUid: last, since: last || !sinceStr ? null : new Date(sinceStr + 'T00:00:00Z'),
        onMessage, store, uidvalidity: uv, tries, log })
      if (myGen === gen) { st.newMails += r.processed; await heartbeat(); await store.set('last_resume_scan_at', String(clock.now())) }
      return r
    } finally { lock.release() }
  }

  // serialised catch-up; a request that arrives while one runs is coalesced into one more run
  async function requestCatchUp(myGen: number): Promise<void> {
    if (myGen !== gen || !client) return
    if (catching) { pending = true; return }
    catching = true
    try {
      do {
        pending = false
        if (st.state === 'idling') setStatus({ state: 'catching_up' })
        const r = await catchUp(client, myGen)
        if (myGen !== gen) return
        if (r.stoppedAt != null) addTimer(clock.setTimeout(() => { void requestCatchUp(myGen) }, RETRY_QUARANTINE_MS * (tries.get(r.stoppedAt) || 1)))
        setStatus({ state: 'idling', lastError: null, lastOkAt: st.lastOkAt })
      } while (pending && myGen === gen && client)
    } catch (e) { if (myGen === gen && dropReject) dropReject(e) }
    finally { catching = false }
  }

  async function session(myGen: number): Promise<void> {
    setStatus({ state: 'connecting', retryInMs: null })
    const cfg = getConfig()
    secret = (await getSecret()) || ''
    const c = clientFactory({ host: cfg.mail.host, port: cfg.mail.port, secure: cfg.mail.secure !== false, user: cfg.mail.user, pass: secret })
    client = c
    const dropped = new Promise<never>((_res, rej) => { dropReject = rej })
    dropped.catch(() => {}) // handled by the awaiting race below
    c.on('error', (e) => { if (myGen === gen && dropReject) dropReject(e || new Error('socket error')) })
    c.on('close', () => { if (myGen === gen && dropReject) dropReject(new Error('connection closed')) })
    c.on('exists', () => { void requestCatchUp(myGen) })
    await Promise.race([c.connect(), dropped])
    if (myGen !== gen) return
    setStatus({ state: 'catching_up' })
    catching = true
    try {
      const r = await Promise.race([catchUp(c, myGen), dropped])
      if (r.stoppedAt != null) addTimer(clock.setTimeout(() => { void requestCatchUp(myGen) }, RETRY_QUARANTINE_MS))
    } finally { catching = false }
    if (myGen !== gen) return
    failures = 0
    setStatus({ state: 'idling', lastError: null })
    await heartbeat()
    // re-arm IDLE (<= 9 min), safety-net catch-up (30 min), wake-from-sleep drift detector (30 s tick)
    addTimer(clock.setInterval(() => { c.noop().then(heartbeat).catch((e) => { if (dropReject) dropReject(e) }) }, IDLE_REARM_MS))
    addTimer(clock.setInterval(() => { void requestCatchUp(myGen) }, SAFETY_MS))
    let w0 = clock.now(), m0 = clock.mono()
    addTimer(clock.setInterval(() => {
      const w = clock.now(), m = clock.mono()
      const drift = Math.abs((w - w0) - (m - m0)); w0 = w; m0 = m
      if (drift > DRIFT_LIMIT_MS) { log({ event: 'drift', driftMs: drift }); forceNow = true; if (dropReject) dropReject(new Error('wake-from-sleep drift')) }
    }, DRIFT_TICK_MS))
    await dropped // resolves only by rejecting
  }

  async function loop(myGen: number): Promise<void> {
    while (myGen === gen) {
      try { await session(myGen) }
      catch (e) {
        if (myGen !== gen) break
        const authFail = isAuthError(e)
        const msg = scrub(e)
        await store.set('last_error', msg); await store.set('last_error_at', String(clock.now()))
        clearAll(); const old = client; client = null; dropReject = null; catching = false; pending = false
        if (old) { try { await old.close() } catch { /* already gone */ } }
        if (authFail) { setStatus({ state: 'auth_failed', lastError: msg, retryInMs: null }); break } // never retry on bad credentials
        if (forceNow) { forceNow = false; failures = 0; setStatus({ state: 'reconnecting', lastError: msg, retryInMs: 0 }); continue } // resume / drift: reconnect at once
        const ms = backoffMs(failures++, clock.random)
        const wait = failures > 4 ? Math.min(ms, PROBE_MS) : ms // after a few misses the probe cadence is 60 s
        setStatus({ state: 'reconnecting', lastError: msg, retryInMs: wait })
        await sleep(wait)
      }
    }
    if (myGen === gen) running = false
  }

  function start(): void {
    if (running) return
    running = true; gen++; failures = 0; forceNow = false; st.newMails = 0
    void loop(gen)
  }
  async function stop(): Promise<void> {
    gen++; running = false; clearAll()
    const c = client; client = null; dropReject = null; catching = false; pending = false
    if (wakeSleep) wakeSleep()
    if (c) { try { await c.logout() } catch { try { await c.close() } catch { /* ignore */ } } }
    setStatus({ state: 'stopped', retryInMs: null })
  }
  async function wake(reason: WakeReason): Promise<void> {
    if (!running) return
    log({ event: 'wake', reason })
    if (st.state === 'reconnecting' && wakeSleep) { failures = 0; wakeSleep(); return }          // link is down: try now, not after the back-off
    if (st.state === 'connecting' || st.state === 'auth_failed') return
    if (reason === 'resume' || reason === 'unlock') {                                             // the socket may be dead after sleep: fresh connection + catch-up
      if (dropReject) { forceNow = true; dropReject(new Error('wake: ' + reason)) }
      return
    }
    await requestCatchUp(gen)
  }
  async function connectOnce(): Promise<{ c: ImapClientLike; release: () => Promise<void> }> {
    const cfg = getConfig()
    const pass = await getSecret()
    secret = pass || secret
    const c = clientFactory({ host: cfg.mail.host, port: cfg.mail.port, secure: cfg.mail.secure !== false, user: cfg.mail.user, pass: pass || '' })
    c.on('error', () => {})
    await c.connect()
    return { c, release: async () => { try { await c.logout() } catch { try { await c.close() } catch { /* ignore */ } } } }
  }

  // Backfill uses its own short-lived connection; resumable via sync_state.backfill_uid (same `since` only).
  async function backfill({ since, onProgress }: { since: string; onProgress?: (p: { done: number; total: number }) => void }): Promise<FetchResult> {
    const cfg = getConfig()
    const { c, release } = await connectOnce()
    try {
      const lock = await c.getMailboxLock(cfg.mail.folder || 'INBOX')
      try {
        const uv = String(c.mailbox && c.mailbox.uidValidity)
        const sameRun = (await store.get('backfill_since')) === String(since) && (await store.get('uidvalidity')) === uv
        if (!sameRun) { await store.set('backfill_since', String(since)); await store.set('backfill_uid', '0') }
        if ((await store.get('uidvalidity')) == null) await store.set('uidvalidity', uv)
        if ((await store.get('cursor_account')) == null) await store.set('cursor_account', cfg.mail.user.toLowerCase())
        const r = await fetchNew(c, { senders: cfg.mail.senders, since: new Date(since + 'T00:00:00Z'), onMessage, store, uidvalidity: uv,
          cursorKey: 'backfill_uid', tries: new Map(), log, onProgress })
        if (r.stoppedAt == null) {
          const bu = parseInt((await store.get('backfill_uid')) || '0', 10), lu = parseInt((await store.get('last_uid')) || '0', 10)
          if (bu > lu) await store.set('last_uid', String(bu))
        }
        return r
      } finally { lock.release() }
    } finally { await release() }
  }
  async function rescanSince(since: string): Promise<FetchResult> {
    await store.set('backfill_since', ''); await store.set('backfill_uid', '0') // a fresh run, never a resumed one
    return backfill({ since })
  }
  function checkNow(): Promise<void> { return requestCatchUp(gen) }

  return { start, stop, checkNow, wake, rescanSince, status: () => ({ ...st }), backfill }
}

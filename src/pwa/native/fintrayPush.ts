/**
 * Phase 326 (M27-13) - the phone's FinTray notifications, Android app only. The PWA never imports this file's native ports (they refuse outside the app).
 * Three jobs, all best effort and none of them able to fail a sync:
 *   1. permission: ONE OS prompt, asked from a Profile button (never on start);
 *   2. token: register with Firebase and upload the token ONLY while this seat has `seeFintray` (server call `qt_push_token_set`). The token is never stored on the
 *      phone and never logged. When the right turns off the token is registered again, deleted on the server and forgotten (`removeToken`);
 *   3. local notifications: from a sync that is running (new `fintray_txn` pulled), de-duplicated by record id (`meta.fintrayNotified`, the 500 newest ids),
 *      never on the first pull, only for the last 24 h, at most 3 at once and then one summary, and a push that arrives while the app is open becomes the same
 *      kind of local notification unless the person is looking at FinTray. A tap opens the transaction (`routeForPushData`).
 * Text is generic (no amount, no name) [A]. NOT verified on a real phone, a real Firebase project or a real Supabase.
 */
import type { PhoneDb } from '../data/db'
import { FINTRAY_META, getFintrayRow } from '../data/fintrayRepo'
import { getRaw, setRaw } from '../sync/syncMeta'
import { PUSH_BODY_AWAY, PUSH_BODY_TXN, PUSH_TITLE, fintrayTag, isRecId, routeForPushData } from '../../shared/fintray/pushMessage'
import { CHANNEL_FINTRAY, notificationIdOf, type NotificationPermission, type NotificationsPort } from './notifications'
import type { PushPort } from './push'

export const NOTIFIED_CAP = 500
export const RECENT_MS = 24 * 60 * 60 * 1000
export const MAX_INDIVIDUAL = 3
/** The shortest gap between two automatic token uploads (a forced one, after the right turned ON or the button, ignores it). */
export const TOKEN_REFRESH_MS = 6 * 60 * 60 * 1000

export interface FintrayPushDeps {
  db: PhoneDb
  /** True only inside the Android app. */
  native: () => boolean
  /** True only in a build made with the Firebase file (`pushBuilt()`). */
  pushBuilt: () => boolean
  loadPush: () => Promise<PushPort>
  loadNotifications: () => Promise<NotificationsPort>
  /** Server calls (the runtime connects with the saved login). A refusal throws; this file swallows it. */
  tokenSet: (token: string) => Promise<void>
  tokenDelete: (token: string) => Promise<void>
  /** `seeFintray` right now. */
  allowed: () => boolean
  now?: () => number
}

export interface FintrayPushHandlers {
  /** Open a route string such as `#/fintray/txn/<id>`. */
  open: (route: string) => void
  /** True while the person is looking at the FinTray pages (then nothing is announced). */
  onFintrayPage?: () => boolean
}

export type PushUiState =
  | { kind: 'unavailable' } // not the Android app (the PWA has no notifications)
  | { kind: 'no_right' } // the seat may not see FinTray
  | { kind: 'ready'; permission: NotificationPermission; background: boolean }

export interface FintrayPushController {
  state(): Promise<PushUiState>
  /** The Profile button: one OS prompt, then register. Never throws. */
  enable(): Promise<{ ok: boolean; message: string }>
  start(h: FintrayPushHandlers): Promise<void>
  stop(): void
  /** Register and upload the token when everything allows it. Never throws. */
  syncToken(force?: boolean): Promise<'uploaded' | 'skipped' | 'failed'>
  /** The right turned off: delete this phone's token on the server and forget it. Never throws, never blocks the local delete. */
  removeToken(): Promise<void>
  /** From the pull: new `fintray_txn` ids. */
  onPulled(txnIds: string[], firstPull: boolean): Promise<void>
}

/** `#/fintray/txn/<id>` -> `<id>`; anything else -> undefined (the FinTray start page). */
export function paramFromRoute(route: string): string | undefined {
  const m = /^#\/fintray\/txn\/([0-9a-f-]{36})$/i.exec(route)
  return m ? m[1]!.toLowerCase() : undefined
}

export async function readNotified(db: PhoneDb): Promise<string[]> {
  const v = await getRaw<unknown>(db, FINTRAY_META.notified, [])
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(-NOTIFIED_CAP) : []
}
async function writeNotified(db: PhoneDb, ids: readonly string[]): Promise<void> {
  if (db.canWrite()) await setRaw(db, FINTRAY_META.notified, ids.slice(-NOTIFIED_CAP))
}

export function createFintrayPush(d: FintrayPushDeps): FintrayPushController {
  const now = d.now ?? ((): number => Date.now())
  let handlers: FintrayPushHandlers | null = null
  let offs: Array<() => void> = []
  let started = false
  let lastToken = 0

  const show = async (n: NotificationsPort, o: { key: string; body: string; extra: Record<string, string> }): Promise<void> => {
    await n.show({ id: notificationIdOf(o.key), channelId: CHANNEL_FINTRAY, title: PUSH_TITLE, body: o.body, extra: o.extra })
  }
  const looking = (): boolean => { try { return handlers?.onFintrayPage?.() === true } catch { return false } }
  const permissionOf = async (): Promise<NotificationPermission> => {
    try { return await (await d.loadNotifications()).permission() } catch { return 'denied' }
  }

  async function remember(ids: readonly string[]): Promise<string[]> {
    const seen = await readNotified(d.db)
    const have = new Set(seen)
    const fresh = [...new Set(ids)].filter((id) => isRecId(id) && !have.has(id))
    if (fresh.length > 0) await writeNotified(d.db, [...seen, ...fresh])
    return fresh
  }

  const tap = (data: Record<string, string>): void => {
    try {
      if (isRecId(data.recId)) void remember([data.recId]).catch(() => undefined)
      handlers?.open(routeForPushData(data))
    } catch { /* a bad tap opens nothing */ }
  }

  const c: FintrayPushController = {
    async state() {
      if (!d.native()) return { kind: 'unavailable' }
      if (!d.allowed()) return { kind: 'no_right' }
      return { kind: 'ready', permission: await permissionOf(), background: d.pushBuilt() }
    },

    async enable() {
      if (!d.native()) return { ok: false, message: 'Notifications are only available in the Android app.' }
      if (!d.allowed()) return { ok: false, message: 'This phone is not allowed to see FinTray.' }
      try {
        const n = await d.loadNotifications()
        await n.ensureChannels()
        const p = await n.requestPermission()
        if (p !== 'granted') return { ok: false, message: 'Notifications are off for Quot3. Turn them on in the phone settings.' }
      } catch { return { ok: false, message: 'Could not ask for notifications on this phone.' } }
      const r = await c.syncToken(true)
      if (!d.pushBuilt()) return { ok: true, message: 'Notifications are on while the app is open. This app build cannot notify when it is closed.' }
      return r === 'uploaded' ? { ok: true, message: 'Notifications are on.' } : { ok: true, message: 'Notifications are on while the app is open. Alerts when the app is closed could not be set up yet; they will be tried again.' }
    },

    async start(h) {
      handlers = h
      if (started || !d.native()) return
      started = true
      try {
        const n = await d.loadNotifications()
        await n.ensureChannels()
        offs.push(await n.onTap((extra) => tap(extra)))
      } catch { /* no local notifications: the app keeps working */ }
      if (d.pushBuilt()) {
        try {
          const p = await d.loadPush()
          offs.push(await p.onReceive((m) => {
            void (async () => {
              if (!d.allowed()) return
              const data = m.data
              const n = await d.loadNotifications()
              if (data.kind === 'txn' && isRecId(data.recId)) {
                const fresh = await remember([data.recId])
                if (fresh.length === 0 || looking()) return
                await show(n, { key: fintrayTag(data.recId), body: PUSH_BODY_TXN, extra: { kind: 'txn', recId: data.recId.toLowerCase() } })
              } else if (data.kind === 'away' && !looking()) {
                await show(n, { key: `fintray-away-${Math.floor(now() / 60000)}`, body: PUSH_BODY_AWAY, extra: { kind: 'away' } })
              }
            })().catch(() => undefined)
          }))
          offs.push(await p.onTap((data) => tap(data)))
        } catch { /* no push in this build */ }
      }
      void c.syncToken(false)
    },

    stop() {
      for (const f of offs) { try { f() } catch { /* already gone */ } }
      offs = []; started = false; handlers = null
    },

    async syncToken(force = false) {
      try {
        if (!d.native() || !d.pushBuilt() || !d.allowed()) return 'skipped'
        if (!force && lastToken !== 0 && now() - lastToken < TOKEN_REFRESH_MS) return 'skipped'
        if ((await permissionOf()) !== 'granted') return 'skipped'
        const p = await d.loadPush()
        const { token } = await p.register()
        if (!d.allowed()) return 'skipped' // the right went away while Firebase answered
        await d.tokenSet(token)
        lastToken = now()
        return 'uploaded'
      } catch { return 'failed' }
    },

    async removeToken() {
      try {
        lastToken = 0
        if (!d.native() || !d.pushBuilt()) return
        if ((await permissionOf()) !== 'granted') return
        const p = await d.loadPush()
        const { token } = await p.register() // the token is never kept: ask Firebase for it again, delete it, forget it
        try { await d.tokenDelete(token) } finally { await p.unregister().catch(() => undefined) }
      } catch { /* best effort: the server also drops the tokens of a seat without the right */ }
    },

    async onPulled(txnIds, firstPull) {
      try {
        const fresh = await remember(txnIds)
        if (firstPull || fresh.length === 0) return // the first pull only remembers: nothing old is announced
        if (!d.native() || !d.allowed() || looking()) return
        if ((await permissionOf()) !== 'granted') return
        const n = await d.loadNotifications()
        const from = now() - RECENT_MS
        const due: string[] = []
        for (const id of fresh) {
          const row = await getFintrayRow(d.db, id)
          if (!row || row.meta?.hidden === true) continue
          if (row.txn.dupOf && row.meta?.notDup !== true) continue
          if (row.txn.receivedAt < from) continue
          due.push(id)
        }
        for (const id of due.slice(0, MAX_INDIVIDUAL)) await show(n, { key: fintrayTag(id), body: PUSH_BODY_TXN, extra: { kind: 'txn', recId: id } })
        if (due.length > MAX_INDIVIDUAL) await show(n, { key: `fintray-away-${due[MAX_INDIVIDUAL]!}`, body: PUSH_BODY_AWAY, extra: { kind: 'away' } })
      } catch { /* never fails the sync */ }
    }
  }
  return c
}

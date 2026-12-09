// Phase 326 (M27-13): the exe sends one generic FCM message per token after a NEW transaction came from MAIL on this PC (never one
// applied from sync). Logs hold counts and HTTP status only: never a token, a key, a body, an amount or a name.
import { buildFcmMessage, classifyFcmStatus, isRecId, parseServiceAccountKey, type FcmFailure } from '../../../shared/fintray/pushMessage'
import { createFcmAuth, FcmAuthError, type FcmAuth, type HttpPort } from './fcmAuth'

export interface PushTokenStore {
  /** `qt_push_token_list`: tokens of seats whose right is on now. */
  list(): Promise<Array<{ token: string; seatNo: number }>>
  /** `qt_push_token_prune`. */
  prune(tokens: string[]): Promise<void>
}

export type PushState = 'off' | 'no_key' | 'ready' | 'key_rejected'
export interface PushStatus { state: PushState; pausedUntil: number | null; lastSent: number; lastDead: number }

export interface PushSenderDeps {
  settings: () => { enabled: boolean; includeAmount: boolean; projectId: string }
  /** The service-account JSON from the vault, or null. */
  keyText: () => string | null
  tokens: PushTokenStore
  http: HttpPort
  now?: () => number
  sleep?: (ms: number) => Promise<void>
  log: (event: string, data?: Record<string, unknown>) => void
}

export interface PushSender {
  /** One new transaction from mail. A repeat of the same record id from this PC sends nothing. */
  notifyTxn(recId: string): Promise<void>
  /** The "While you were away" summary. */
  notifyAway(): Promise<void>
  status(): PushStatus
}

const STOP_MS = 60 * 60_000
const RETRY_MS = 30_000
const REMEMBER = 200
const MAX_TOKENS = 200

export function createPushSender(d: PushSenderDeps): PushSender {
  const now = d.now ?? Date.now
  const sleep = d.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  const auth: FcmAuth = createFcmAuth({ http: d.http, now })
  const sent: string[] = []
  let pausedUntil = 0
  let lastSent = 0
  let lastDead = 0

  const state = (): PushState => {
    const s = d.settings()
    if (!s.enabled) return 'off'
    if (!d.keyText()) return 'no_key'
    return now() < pausedUntil ? 'key_rejected' : 'ready'
  }

  async function sendOne(url: string, bearer: string, body: string): Promise<FcmFailure | 'ok'> {
    for (let attempt = 1; attempt <= 2; attempt++) {
      let status = 0
      let text = ''
      try { const r = await d.http.post(url, { headers: { authorization: `Bearer ${bearer}`, 'content-type': 'application/json' }, body }); status = r.status; text = r.text } catch { status = 599 }
      if (status >= 200 && status <= 299) return 'ok'
      const kind = classifyFcmStatus(status, text)
      if (kind === 'retry' && attempt === 1) { await sleep(RETRY_MS); continue }
      d.log('fintray_push_http', { status })
      return kind === 'retry' ? 'drop' : kind
    }
    return 'drop'
  }

  async function broadcast(kind: 'txn' | 'away', recId?: string): Promise<void> {
    if (state() !== 'ready') return
    const parsed = parseServiceAccountKey(d.keyText() ?? '')
    if (!parsed.ok) { d.log('fintray_push_key_unusable'); return }
    const projectId = parsed.key.projectId
    let list: Array<{ token: string; seatNo: number }>
    try { list = (await d.tokens.list()).slice(0, MAX_TOKENS) } catch (e) { d.log('fintray_push_list_failed', { error: (e as Error)?.name }); return }
    if (list.length === 0) return
    let bearer: string
    try { bearer = await auth.token(parsed.key) } catch (e) {
      if (e instanceof FcmAuthError && e.kind === 'rejected') { pausedUntil = now() + STOP_MS; d.log('fintray_push_key_rejected') } else d.log('fintray_push_auth_failed')
      return
    }
    const url = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/messages:send`
    const dead: string[] = []
    let ok = 0
    for (const t of new Set(list.map((x) => x.token))) {
      const res = await sendOne(url, bearer, JSON.stringify(buildFcmMessage({ token: t, kind, recId })))
      if (res === 'ok') ok++
      else if (res === 'dead_token') dead.push(t)
      else if (res === 'auth') { pausedUntil = now() + STOP_MS; auth.clear(); d.log('fintray_push_key_rejected'); break }
    }
    lastSent = ok; lastDead = dead.length
    if (dead.length) { try { await d.tokens.prune(dead.slice(0, 100)) } catch (e) { d.log('fintray_push_prune_failed', { error: (e as Error)?.name }) } }
    d.log('fintray_push_done', { sent: ok, dead: dead.length })
  }

  return {
    async notifyTxn(recId) {
      if (!isRecId(recId)) return
      const key = recId.toLowerCase()
      if (sent.includes(key)) return
      sent.push(key); if (sent.length > REMEMBER) sent.shift()
      await broadcast('txn', key)
    },
    async notifyAway() { await broadcast('away') },
    status: () => ({ state: state(), pausedUntil: pausedUntil > now() ? pausedUntil : null, lastSent, lastDead })
  }
}

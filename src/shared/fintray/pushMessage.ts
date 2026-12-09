// Phase 326 (M27-13): pure helpers for FinTray push. No Node, no DOM, no network, no zod: runs in the exe, the phone and tests.
// Text is GENERIC on purpose (no amount, no name): the message passes through Google [A]. Never log a token, a key or a body.

export const PUSH_TITLE = 'FinTray'
export const PUSH_BODY_TXN = 'New bank transaction'
export const PUSH_BODY_AWAY = 'New bank transactions'
export const PUSH_COLLAPSE_KEY = 'fintray'
export const PUSH_TTL = '86400s'
export const PUSH_CHANNEL = 'fintray'
export const PUSH_ICON = 'ic_stat_quot3'

const REC_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const isRecId = (v: unknown): v is string => typeof v === 'string' && REC_ID.test(v)

/** `fintray-<first 16 hex of the record id>`: two exes that send the same transaction replace each other on screen (C3). */
export function fintrayTag(recId: string): string {
  return `fintray-${recId.replace(/-/g, '').slice(0, 16).toLowerCase()}`
}

export interface FcmMessageInput { token: string; kind: 'txn' | 'away'; recId?: string }

export interface FcmMessage {
  message: {
    token: string
    notification: { title: string; body: string }
    data: Record<string, string>
    android: { priority: 'HIGH'; collapse_key: string; ttl: string; notification: { channel_id: string; tag?: string; icon: string } }
  }
}

/** The body of `POST /v1/projects/<id>/messages:send` (M27-13). An `away` summary carries no record id and no tag. */
export function buildFcmMessage(i: FcmMessageInput): FcmMessage {
  const txn = i.kind === 'txn' && isRecId(i.recId)
  const data: Record<string, string> = { kind: txn ? 'txn' : 'away' }
  if (txn) data.recId = (i.recId as string).toLowerCase()
  const notification: FcmMessage['message']['android']['notification'] = { channel_id: PUSH_CHANNEL, icon: PUSH_ICON }
  if (txn) notification.tag = fintrayTag(i.recId as string)
  return {
    message: {
      token: i.token,
      notification: { title: PUSH_TITLE, body: txn ? PUSH_BODY_TXN : PUSH_BODY_AWAY },
      data,
      android: { priority: 'HIGH', collapse_key: PUSH_COLLAPSE_KEY, ttl: PUSH_TTL, notification }
    }
  }
}

/** What a tap or a received message means for the phone: the route to open. Unknown or hostile data opens Today, never a stranger's page. */
export function routeForPushData(data: Record<string, string> | null | undefined): string {
  const id = data && typeof data.recId === 'string' ? data.recId : ''
  return isRecId(id) ? `#/fintray/txn/${id.toLowerCase()}` : '#/fintray'
}

export interface ServiceAccountKey { projectId: string; clientEmail: string; privateKey: string }
export type ParsedKey = { ok: true; key: ServiceAccountKey } | { ok: false; reason: string }

/** Checks the Firebase service-account JSON the owner picks. The reason never echoes any part of the key. */
export function parseServiceAccountKey(text: string): ParsedKey {
  let o: unknown
  try { o = JSON.parse(text) } catch { return { ok: false, reason: 'This file is not a Firebase key (it is not valid JSON).' } }
  if (!o || typeof o !== 'object' || Array.isArray(o)) return { ok: false, reason: 'This file is not a Firebase key.' }
  const r = o as Record<string, unknown>
  const str = (k: string): string => (typeof r[k] === 'string' ? (r[k] as string).trim() : '')
  if (str('type') !== 'service_account') return { ok: false, reason: 'This is not a service-account key. Create one in Firebase, Project settings, Service accounts.' }
  const projectId = str('project_id')
  const clientEmail = str('client_email')
  const privateKey = str('private_key')
  if (!/^[a-z][a-z0-9-]{4,60}$/i.test(projectId)) return { ok: false, reason: 'The key has no usable project id.' }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clientEmail)) return { ok: false, reason: 'The key has no usable client e-mail.' }
  if (!/-----BEGIN PRIVATE KEY-----[\s\S]+-----END PRIVATE KEY-----/.test(privateKey)) return { ok: false, reason: 'The key has no private key.' }
  return { ok: true, key: { projectId, clientEmail, privateKey } }
}

export type FcmFailure = 'dead_token' | 'auth' | 'retry' | 'drop'

/** M27-13 error table. 404 / UNREGISTERED and 400 INVALID_ARGUMENT = dead token; 401 / 403 = stop; 429 / 5xx = one retry; anything else = drop. */
export function classifyFcmStatus(status: number, bodyText: string): FcmFailure {
  if (status === 401 || status === 403) return 'auth'
  if (status === 404) return 'dead_token'
  if (status === 400) return /INVALID_ARGUMENT|UNREGISTERED/.test(bodyText) ? 'dead_token' : 'drop'
  if (status === 429 || (status >= 500 && status <= 599)) return 'retry'
  if (/UNREGISTERED/.test(bodyText)) return 'dead_token'
  return 'drop'
}

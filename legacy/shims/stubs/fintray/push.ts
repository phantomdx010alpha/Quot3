// Legacy stub of src/main/fintray/push/index (M28-F3): no FCM, no key signing, no network. Constants copied.
import type { FcmAuth, HttpPort, HttpResult } from '../../../../src/main/fintray/push/fcmAuth'
import type { PushSender, PushSenderDeps } from '../../../../src/main/fintray/push/pushSender'
import { rejectOff } from '../notAvailable'

export type { FcmAuth, HttpPort, HttpResult } from '../../../../src/main/fintray/push/fcmAuth'
export type { PushSender, PushSenderDeps, PushStatus, PushState, PushTokenStore } from '../../../../src/main/fintray/push/pushSender'

export const FCM_SCOPE = 'https://www.googleapis.com/auth/firebase.messaging'
export const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token'

export class FcmAuthError extends Error {
  constructor(public readonly kind: 'rejected' | 'failed') { super(kind === 'rejected' ? 'Push key rejected' : 'Push token request failed') }
}

export function signServiceAccountJwt(_key: unknown, _nowMs: number): string { return '' }

export function createFcmAuth(_d: { http: HttpPort; now?: () => number }): FcmAuth {
  return { token: () => Promise.reject(new FcmAuthError('failed')), clear: () => undefined }
}

export function createPushSender(_d: PushSenderDeps): PushSender {
  return {
    notifyTxn: async () => undefined,
    notifyAway: async () => undefined,
    status: () => ({ state: 'off', pausedUntil: null, lastSent: 0, lastDead: 0 })
  }
}

export function fetchHttpPort(_timeoutMs = 15_000): HttpPort {
  return { post: (): Promise<HttpResult> => rejectOff() }
}

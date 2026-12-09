// Phase 326 (M27-13): OAuth access token for FCM from the Firebase service-account key, with node:crypto only (no firebase-admin, no
// google-auth-library [A]). The key text is passed in per call and never stored here, logged or returned. Claim list from Google's
// service-account flow [CHECK on a real project].
import { createSign } from 'node:crypto'
import type { ServiceAccountKey } from '../../../shared/fintray/pushMessage'

export const FCM_SCOPE = 'https://www.googleapis.com/auth/firebase.messaging'
export const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token'
const REFRESH_BEFORE_MS = 5 * 60_000

export interface HttpResult { status: number; text: string }
/** The one network door of the sender. The real one wraps `fetch`; tests pass a fake. */
export interface HttpPort {
  post(url: string, o: { headers: Record<string, string>; body: string }): Promise<HttpResult>
}

const b64url = (v: Buffer | string): string => Buffer.from(v).toString('base64url')

/** A signed RS256 JWT (header.claims.signature). `iat` and `exp` are in seconds. */
export function signServiceAccountJwt(key: ServiceAccountKey, nowMs: number): string {
  const iat = Math.floor(nowMs / 1000)
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  const claims = b64url(JSON.stringify({ iss: key.clientEmail, scope: FCM_SCOPE, aud: GOOGLE_TOKEN_URL, iat, exp: iat + 3600 }))
  const signer = createSign('RSA-SHA256')
  signer.update(`${head}.${claims}`)
  return `${head}.${claims}.${signer.sign(key.privateKey).toString('base64url')}`
}

export class FcmAuthError extends Error {
  constructor(public readonly kind: 'rejected' | 'failed') { super(kind === 'rejected' ? 'Push key rejected' : 'Push token request failed') }
}

export interface FcmAuth {
  /** A bearer token, cached until 5 minutes before it expires. Throws `FcmAuthError` (never with key text in it). */
  token(key: ServiceAccountKey): Promise<string>
  clear(): void
}

export function createFcmAuth(d: { http: HttpPort; now?: () => number }): FcmAuth {
  const now = d.now ?? Date.now
  let cache: { email: string; token: string; until: number } | null = null
  return {
    clear() { cache = null },
    async token(key) {
      if (cache && cache.email === key.clientEmail && now() < cache.until - REFRESH_BEFORE_MS) return cache.token
      let jwt: string
      try { jwt = signServiceAccountJwt(key, now()) } catch { throw new FcmAuthError('rejected') }
      const body = `grant_type=${encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer')}&assertion=${encodeURIComponent(jwt)}`
      let res: HttpResult
      try { res = await d.http.post(GOOGLE_TOKEN_URL, { headers: { 'content-type': 'application/x-www-form-urlencoded' }, body }) } catch { throw new FcmAuthError('failed') }
      if (res.status === 400 || res.status === 401 || res.status === 403) throw new FcmAuthError('rejected')
      if (res.status < 200 || res.status > 299) throw new FcmAuthError('failed')
      let parsed: unknown
      try { parsed = JSON.parse(res.text) } catch { throw new FcmAuthError('failed') }
      const o = parsed as { access_token?: unknown; expires_in?: unknown }
      if (!o || typeof o.access_token !== 'string' || o.access_token.length < 10) throw new FcmAuthError('failed')
      const secs = typeof o.expires_in === 'number' && o.expires_in > 0 ? o.expires_in : 3600
      cache = { email: key.clientEmail, token: o.access_token, until: now() + secs * 1000 }
      return o.access_token
    }
  }
}

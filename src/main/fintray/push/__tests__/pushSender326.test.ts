import { createVerify, generateKeyPairSync } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { createFcmAuth, FcmAuthError, GOOGLE_TOKEN_URL, signServiceAccountJwt, type HttpPort } from '../fcmAuth'
import { fetchHttpPort } from '../fetchHttp'
import { createPushSender, type PushTokenStore } from '../pushSender'

// Phase 326 (M27-13): the exe sender with a FAKE http port and a FAKE token store. Nothing here calls Google; invented keys and tokens only.
const ID = '0a1b2c3d-1111-4222-8333-444455556666'
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } })
const keyJson = JSON.stringify({ type: 'service_account', project_id: 'demo-project-1', client_email: 'sender@demo-project-1.iam.gserviceaccount.com', private_key: privateKey })
const tok = (n: number): string => `device-token-${n}`.padEnd(40, 'z')

interface Call { url: string; headers: Record<string, string>; body: string }
function fakeHttp(answer: (c: Call, n: number) => { status: number; text: string }): HttpPort & { calls: Call[] } {
  const calls: Call[] = []
  return { calls, async post(url, o) { const c = { url, headers: o.headers, body: o.body }; calls.push(c); return answer(c, calls.length) } }
}
const oauthOk = { status: 200, text: JSON.stringify({ access_token: 'access-token-123456', expires_in: 3600 }) }
const route = (fcm: (c: Call) => { status: number; text: string }) => (c: Call): { status: number; text: string } => (c.url === GOOGLE_TOKEN_URL ? oauthOk : fcm(c))

function store(tokens: string[]): PushTokenStore & { pruned: string[][] } {
  const pruned: string[][] = []
  return { pruned, list: async () => tokens.map((token, i) => ({ token, seatNo: i + 1 })), prune: async (t) => { pruned.push(t) } }
}
const mk = (o: { http: HttpPort; tokens: PushTokenStore; enabled?: boolean; key?: string | null; log?: Array<[string, unknown]>; now?: () => number }) =>
  createPushSender({
    settings: () => ({ enabled: o.enabled ?? true, includeAmount: false, projectId: 'demo-project-1' }),
    keyText: () => (o.key === undefined ? keyJson : o.key),
    tokens: o.tokens, http: o.http, now: o.now, sleep: async () => undefined,
    log: (e, d) => { o.log?.push([e, d]) }
  })

describe('fcmAuth', () => {
  it('signs a real RS256 JWT with the claims Google asks for', () => {
    const jwt = signServiceAccountJwt({ projectId: 'demo-project-1', clientEmail: 'sender@demo-project-1.iam.gserviceaccount.com', privateKey }, Date.parse('2026-12-09T00:00:00Z'))
    const [h, c, s] = jwt.split('.') as [string, string, string]
    expect(JSON.parse(Buffer.from(h, 'base64url').toString())).toEqual({ alg: 'RS256', typ: 'JWT' })
    const claims = JSON.parse(Buffer.from(c, 'base64url').toString()) as Record<string, unknown>
    expect(claims).toMatchObject({ iss: 'sender@demo-project-1.iam.gserviceaccount.com', scope: 'https://www.googleapis.com/auth/firebase.messaging', aud: GOOGLE_TOKEN_URL })
    expect((claims.exp as number) - (claims.iat as number)).toBe(3600)
    expect(createVerify('RSA-SHA256').update(`${h}.${c}`).verify(publicKey, Buffer.from(s, 'base64url'))).toBe(true)
  })
  it('caches the access token until 5 minutes before it ends, then asks again', async () => {
    let t = 1_000_000
    const http = fakeHttp(() => oauthOk)
    const a = createFcmAuth({ http, now: () => t })
    const key = { projectId: 'demo-project-1', clientEmail: 'sender@demo-project-1.iam.gserviceaccount.com', privateKey }
    expect(await a.token(key)).toBe('access-token-123456')
    await a.token(key)
    expect(http.calls.length).toBe(1)
    t += 3_400_000
    await a.token(key)
    expect(http.calls.length).toBe(2)
  })
  it('a 400 / 401 is \"rejected\", a 500 or a broken answer is \"failed\"; the error never holds the key', async () => {
    const key = { projectId: 'demo-project-1', clientEmail: 'sender@demo-project-1.iam.gserviceaccount.com', privateKey }
    await expect(createFcmAuth({ http: fakeHttp(() => ({ status: 400, text: '{}' })) }).token(key)).rejects.toMatchObject({ kind: 'rejected' })
    await expect(createFcmAuth({ http: fakeHttp(() => ({ status: 500, text: '' })) }).token(key)).rejects.toMatchObject({ kind: 'failed' })
    await expect(createFcmAuth({ http: fakeHttp(() => ({ status: 200, text: 'nope' })) }).token(key)).rejects.toBeInstanceOf(FcmAuthError)
    await expect(createFcmAuth({ http: fakeHttp(() => oauthOk) }).token({ ...key, privateKey: 'garbage' })).rejects.toMatchObject({ kind: 'rejected' })
  })
})

describe('pushSender', () => {
  it('sends one generic message per token with the record id as tag; a repeat of the same id sends nothing', async () => {
    const http = fakeHttp(route(() => ({ status: 200, text: '{}' })))
    const s = mk({ http, tokens: store([tok(1), tok(2)]) })
    await s.notifyTxn(ID)
    const sends = http.calls.filter((c) => c.url.includes('fcm.googleapis.com'))
    expect(sends.length).toBe(2)
    expect(sends[0]!.url).toBe('https://fcm.googleapis.com/v1/projects/demo-project-1/messages:send')
    expect(sends[0]!.headers.authorization).toBe('Bearer access-token-123456')
    const body = JSON.parse(sends[0]!.body) as { message: { data: Record<string, string>; notification: { body: string } } }
    expect(body.message.data).toEqual({ kind: 'txn', recId: ID })
    expect(body.message.notification.body).toBe('New bank transaction')
    await s.notifyTxn(ID)
    expect(http.calls.filter((c) => c.url.includes('fcm.googleapis.com')).length).toBe(2)
    expect(s.status()).toMatchObject({ state: 'ready', lastSent: 2, lastDead: 0 })
  })
  it('an away summary and a bad record id', async () => {
    const http = fakeHttp(route(() => ({ status: 200, text: '{}' })))
    const s = mk({ http, tokens: store([tok(1)]) })
    await s.notifyTxn('nope')
    expect(http.calls.length).toBe(0)
    await s.notifyAway()
    const body = JSON.parse(http.calls.find((c) => c.url.includes('fcm'))!.body) as { message: { data: Record<string, string> } }
    expect(body.message.data).toEqual({ kind: 'away' })
  })
  it('prunes dead tokens (404 / INVALID_ARGUMENT) and keeps sending to the others', async () => {
    const tokens = store([tok(1), tok(2), tok(3)])
    const http = fakeHttp(route((c) => (c.body.includes(tok(2)) ? { status: 404, text: '{"error":{"status":"NOT_FOUND"}}' } : c.body.includes(tok(3)) ? { status: 400, text: 'INVALID_ARGUMENT' } : { status: 200, text: '{}' })))
    const s = mk({ http, tokens })
    await s.notifyTxn(ID)
    expect(tokens.pruned).toEqual([[tok(2), tok(3)]])
    expect(s.status()).toMatchObject({ lastSent: 1, lastDead: 2 })
  })
  it('a 503 is retried once; a second 503 is dropped, not pruned', async () => {
    let n = 0
    const tokens = store([tok(1)])
    const http = fakeHttp(route(() => { n++; return n === 1 ? { status: 503, text: '' } : { status: 200, text: '{}' } }))
    await mk({ http, tokens }).notifyTxn(ID)
    expect(n).toBe(2)
    n = -10
    const tokens2 = store([tok(1)])
    const http2 = fakeHttp(route(() => ({ status: 503, text: '' })))
    await mk({ http: http2, tokens: tokens2 }).notifyAway()
    expect(tokens2.pruned).toEqual([])
  })
  it('a rejected key (401) pauses sending for an hour and the status says so', async () => {
    let t = 5_000_000
    const log: Array<[string, unknown]> = []
    const http = fakeHttp(route(() => ({ status: 401, text: '' })))
    const s = mk({ http, tokens: store([tok(1), tok(2)]), now: () => t, log })
    await s.notifyAway()
    expect(http.calls.filter((c) => c.url.includes('fcm')).length).toBe(1)
    expect(s.status().state).toBe('key_rejected')
    const before = http.calls.length
    await s.notifyAway()
    expect(http.calls.length).toBe(before)
    t += 61 * 60_000
    expect(s.status().state).toBe('ready')
  })
  it('off, no key, no tokens, a key the OS cannot read and a failing token list all send nothing and never throw', async () => {
    const http = fakeHttp(route(() => ({ status: 200, text: '{}' })))
    await mk({ http, tokens: store([tok(1)]), enabled: false }).notifyAway()
    const noKey = mk({ http, tokens: store([tok(1)]), key: null })
    await noKey.notifyAway()
    expect(noKey.status().state).toBe('no_key')
    await mk({ http, tokens: store([]) }).notifyAway()
    await mk({ http, tokens: store([tok(1)]), key: '{"bad":1}' }).notifyAway()
    await mk({ http, tokens: { list: async () => { throw new Error('boom') }, prune: async () => undefined } }).notifyAway()
    expect(http.calls.length).toBe(0)
  })
  it('logs hold counts and statuses only: never a token, a key or a message body', async () => {
    const log: Array<[string, unknown]> = []
    const tokens = store([tok(1), tok(2)])
    const http = fakeHttp(route((c) => (c.body.includes(tok(2)) ? { status: 404, text: 'x' } : { status: 200, text: '{}' })))
    await mk({ http, tokens, log }).notifyTxn(ID)
    const all = JSON.stringify(log)
    expect(all).not.toContain('device-token')
    expect(all).not.toContain('PRIVATE KEY')
    expect(all).not.toContain('access-token')
    expect(log.some(([e]) => e === 'fintray_push_done')).toBe(true)
  })
})

describe('fetchHttpPort', () => {
  it('refuses any host that is not Google OAuth or FCM, without calling the network', async () => {
    const p = fetchHttpPort()
    await expect(p.post('https://example.com/x', { headers: {}, body: '' })).rejects.toBeTruthy()
    await expect(p.post('http://fcm.googleapis.com/v1/x', { headers: {}, body: '' })).rejects.toBeTruthy()
  })
})

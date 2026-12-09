import { afterEach, describe, expect, it } from 'vitest'
import { backoffMs, createListener, type Listener } from '../listener'
import { fetchNew } from '../fetcher'
import { parseMime } from '../mime'
import { parseAuthResults } from '../auth'
import { FakeClient, cfg, makeClock, makeStore, makeWorld, msg, type World } from './fakeImap'
import type { EngineConfig, FetchedMail } from '../types'

const open: Listener[] = []
afterEach(async () => { for (const l of open.splice(0)) await l.stop() })

interface RigOver { world?: Partial<World>; store?: Record<string, string>; cfg?: () => EngineConfig; onMessage?: (m: FetchedMail) => Promise<void> }
function rig(over: RigOver = {}) {
  const clock = makeClock(), world = makeWorld(over.world), store = makeStore(over.store)
  const got: number[] = [], statuses: string[] = [], logs: Array<Record<string, unknown>> = []
  const onMessage = over.onMessage || (async (m: FetchedMail) => { got.push(m.uid) })
  const l = createListener({ getConfig: over.cfg || cfg(), getSecret: async () => 'S3CRET-pw', store, onMessage, onStatus: (s) => statuses.push(s.state),
    clientFactory: () => new FakeClient(world), clock, log: (x) => logs.push(x) })
  open.push(l)
  return { clock, world, store, got, statuses, logs, l }
}
const dt = (m: number, d: number) => new Date(Date.UTC(2026, m, d))

describe('listener / fetcher (ported from FinTray, fake client + manual clock)', () => {
  it('catch-up fetches only uids above last_uid, only from the configured senders (union)', async () => {
    const r = rig({ world: { messages: [msg(1), msg(2), msg(3), msg(4, 'other@x.test'), msg(5, 'second@bank.test')] }, store: { last_uid: '2', uidvalidity: '111' },
      cfg: () => ({ ...cfg()(), mail: { host: 'h', port: 993, user: 'u', folder: 'INBOX', senders: ['bankalerts@kotak.bank.in', 'second@bank.test'] } }) })
    r.l.start(); await r.clock.flush()
    expect(r.got).toEqual([3, 5]); expect(r.store.m.get('last_uid')).toBe('5')
    expect(r.l.status().state).toBe('idling'); expect(r.store.m.get('last_ok_at')).toBeTruthy()
    expect(r.statuses.slice(0, 3)).toEqual(['connecting', 'catching_up', 'idling'])
    expect(r.world.fetches.every((f) => f.query.source === true)).toBe(true)
    await r.l.stop(); expect(r.l.status().state).toBe('stopped')
  })
  it('first run (no last_uid) uses backfill.sinceDate; uidvalidity change re-syncs from it', async () => {
    const a = rig({ world: { messages: [msg(1, null, dt(0, 1)), msg(2, null, dt(0, 5))] }, cfg: () => ({ ...cfg()(), backfill: { sinceDate: '2026-01-02' } }) })
    a.l.start(); await a.clock.flush(); expect(a.got).toEqual([2]); await a.l.stop()
    const b = rig({ world: { uidValidity: 222n, messages: [msg(1, null, dt(0, 1)), msg(2, null, dt(0, 9)), msg(3, null, dt(0, 9))] },
      store: { uidvalidity: '111', last_uid: '10' }, cfg: () => ({ ...cfg()(), backfill: { sinceDate: '2026-01-02' } }) })
    b.l.start(); await b.clock.flush()
    expect(b.got).toEqual([2, 3]); expect(b.store.m.get('uidvalidity')).toBe('222'); expect(b.logs.some((x) => x.event === 'uidvalidity_changed')).toBe(true)
  })
  it('new mail while idling (exists) is caught up; IDLE re-armed every 9 min; safety net every 30 min', async () => {
    const r = rig({ world: { messages: [msg(1)] }, store: { uidvalidity: '111' } })
    r.l.start(); await r.clock.flush(); expect(r.got).toEqual([1])
    r.world.messages.push(msg(2)); r.world.clients[0]!.emit('exists', { count: 2 }); await r.clock.flush()
    expect(r.got).toEqual([1, 2])
    const s0 = r.world.searches.length
    await r.clock.advance(9 * 60000); expect(r.world.noops).toBe(1)
    await r.clock.advance(21 * 60000); expect(r.world.noops).toBeGreaterThanOrEqual(3); expect(r.world.searches.length).toBeGreaterThan(s0)
  })
  it('wake-from-sleep drift (>90 s) forces a reconnect; small noise (<90 s) does not', async () => {
    const r = rig({ store: { uidvalidity: '111' } })
    r.l.start(); await r.clock.flush(); expect(r.world.connects).toBe(1)
    r.clock.jumpWall(40000); await r.clock.advance(31000); expect(r.world.connects).toBe(1)
    r.clock.jumpWall(200000); await r.clock.advance(30000)
    await r.clock.flush(); expect(r.world.connects).toBe(2); expect(r.l.status().state).toBe('idling')
  })
  it('backoffMs: min(300s, 2^n*2s) within +/-20 % jitter', () => {
    const lo = (n: number) => backoffMs(n, () => 0), hi = (n: number) => backoffMs(n, () => 1), mid = (n: number) => backoffMs(n, () => 0.5)
    expect([0, 1, 2, 3].map(mid)).toEqual([2000, 4000, 8000, 16000]); expect(lo(0)).toBe(1600); expect(hi(0)).toBe(2400); expect(mid(20)).toBe(300000)
  })
  it('connection failures reconnect with growing back-off, the password is scrubbed, recovery resets it', async () => {
    const r = rig({ store: { uidvalidity: '111' }, world: { connectError: new Error('ECONNRESET secret S3CRET-pw') } })
    r.l.start(); await r.clock.flush(); expect(r.world.connects).toBe(1)
    expect(r.l.status().state).toBe('reconnecting'); expect(r.l.status().retryInMs).toBe(2000)
    await r.clock.advance(1999); expect(r.world.connects).toBe(1)
    await r.clock.advance(2); expect(r.world.connects).toBe(2); expect(r.l.status().retryInMs).toBe(4000)
    expect(String(r.store.m.get('last_error'))).not.toContain('S3CRET-pw'); expect(String(r.l.status().lastError)).not.toContain('S3CRET-pw')
    r.world.connectError = null; await r.clock.advance(4001); expect(r.l.status().state).toBe('idling')
  })
  it('auth failure stops retrying and reports auth_failed', async () => {
    const e = Object.assign(new Error('Invalid credentials'), { authenticationFailed: true })
    const r = rig({ world: { connectError: e } })
    r.l.start(); await r.clock.flush(); expect(r.l.status().state).toBe('auth_failed')
    await r.clock.advance(3600000); expect(r.world.connects).toBe(1)
  })
  it('a throwing onMessage does not stop the loop or advance past that uid; metadata-only logs; quarantine after 3 tries', async () => {
    let fail = true; const ok: number[] = []
    const r = rig({ world: { messages: [msg(1), msg(2), msg(3)] }, store: { uidvalidity: '111' },
      onMessage: async (m) => { if (m.uid === 2 && fail) throw new Error('boom: private body text'); ok.push(m.uid) } })
    r.l.start(); await r.clock.flush()
    expect(ok).toEqual([1]); expect(r.store.m.get('last_uid')).toBe('1'); expect(r.l.status().state).toBe('idling')
    fail = false; await r.clock.advance(6000); expect(ok).toEqual([1, 2, 3])
    expect(r.logs.every((x) => !JSON.stringify(x).includes('private body'))).toBe(true)
    const store = makeStore({ uidvalidity: '111' }), tries = new Map<number, number>(), world = makeWorld({ messages: [msg(1), msg(2), msg(3)] })
    const c = new FakeClient(world); await c.connect()
    const base = { senders: ['bankalerts@kotak.bank.in'], store, uidvalidity: '111', tries, onMessage: async (m: FetchedMail) => { if (m.uid === 2) throw new Error('private') } }
    expect((await fetchNew(c, base)).stoppedAt).toBe(2); expect((await fetchNew(c, base)).stoppedAt).toBe(2)
    const r3 = await fetchNew(c, base)
    expect(r3.quarantined).toEqual([2]); expect(r3.stoppedAt).toBeNull(); expect(JSON.parse(store.m.get('quarantined_uids') || '[]')).toEqual([{ uid: 2, uidvalidity: '111' }])
  })
  it('backfill is resumable: the second run with the same since starts after the stored cursor', async () => {
    const seen: number[] = []; let failAt = 3
    const r = rig({ world: { messages: [1, 2, 3, 4].map((u) => msg(u, null, dt(0, 10))) }, onMessage: async (m) => { if (m.uid === failAt) throw new Error('x'); seen.push(m.uid) } })
    const first = await r.l.backfill({ since: '2026-01-02' })
    expect(first.stoppedAt).toBe(3); expect(r.store.m.get('backfill_uid')).toBe('2')
    failAt = 0; const f0 = r.world.fetches.length
    const second = await r.l.backfill({ since: '2026-01-02' })
    expect(second.stoppedAt).toBeNull(); expect(seen).toEqual([1, 2, 3, 4]); expect(r.world.fetches[f0]!.range).toBe('3,4'); expect(r.store.m.get('last_uid')).toBe('4')
  })
})

describe('Phase 319 catch-up triggers (D6) and per-device cursors', () => {
  it('wake("resume") reconnects at once and scans mail that arrived while the PC was off; last_resume_scan_at is written', async () => {
    const r = rig({ world: { messages: [msg(1)] }, store: { uidvalidity: '111' } })
    r.l.start(); await r.clock.flush(); expect(r.got).toEqual([1]); expect(r.world.connects).toBe(1)
    r.world.messages.push(msg(2), msg(3))                     // arrived while the computer slept; no `exists` was ever seen
    r.clock.jumpWall(3 * 3600000); await r.l.wake('resume'); await r.clock.flush()
    expect(r.world.connects).toBe(2); expect(r.got).toEqual([1, 2, 3]); expect(r.l.status().state).toBe('idling')
    expect(Number(r.store.m.get('last_resume_scan_at'))).toBeGreaterThanOrEqual(r.clock.now())
  })
  it('wake while reconnecting skips the back-off; wake("network") on a live link just scans', async () => {
    const r = rig({ store: { uidvalidity: '111' }, world: { connectError: new Error('offline') } })
    r.l.start(); await r.clock.flush(); expect(r.world.connects).toBe(1)
    r.world.connectError = null; await r.l.wake('unlock'); await r.clock.flush()
    expect(r.world.connects).toBe(2); expect(r.l.status().state).toBe('idling')
    r.world.messages.push(msg(9)); await r.l.wake('network'); await r.clock.flush()
    expect(r.got).toEqual([9]); expect(r.world.connects).toBe(2)
  })
  it('a different Gmail address resets this computer\'s cursor (old uids belong to the other mailbox)', async () => {
    const r = rig({ world: { messages: [msg(1), msg(2)] }, store: { uidvalidity: '111', last_uid: '50', cursor_account: 'old@example.test' } })
    r.l.start(); await r.clock.flush()
    expect(r.got).toEqual([1, 2]); expect(r.store.m.get('cursor_account')).toBe('u@example.test'); expect(r.logs.some((x) => x.event === 'account_changed')).toBe(true)
  })
  it('rescanSince walks the same mails again without a second store (idempotent ingest is the worker test below)', async () => {
    const r = rig({ world: { messages: [msg(1, null, dt(0, 5)), msg(2, null, dt(0, 6))] }, store: { uidvalidity: '111' } })
    const a = await r.l.rescanSince('2026-01-01'); const b = await r.l.rescanSince('2026-01-01')
    expect(a.total).toBe(2); expect(b.total).toBe(2); expect(r.got).toEqual([1, 2, 1, 2])
  })
})

describe('mime and auth (ported)', () => {
  const H = (extra: string[] = []) => ['From: Bank Alerts <bankalerts@kotak.bank.in>', 'To: o@example.test', 'Subject: Alert Rs.100', 'Date: Mon, 07 Dec 2026 10:15:00 +0530', 'Message-ID: <abc123@example.test>', 'MIME-Version: 1.0', ...extra].join('\r\n')
  it('multipart/alternative: plain text wins, fields mapped', async () => {
    const raw = H(['Authentication-Results: mx.google.com; dkim=pass header.i=@kotak.bank.in; spf=pass; dmarc=pass', 'Content-Type: multipart/alternative; boundary="B"'])
      + '\r\n\r\n--B\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nPLAIN body Rs.100\r\n--B\r\nContent-Type: text/html; charset=utf-8\r\n\r\n<p>HTML body</p>\r\n--B--\r\n'
    const e = await parseMime(Buffer.from(raw))
    expect(e.from).toBe('bankalerts@kotak.bank.in'); expect(e.subject).toBe('Alert Rs.100'); expect(e.messageId).toBe('<abc123@example.test>')
    expect(e.date).toBe(Date.UTC(2026, 11, 7, 4, 45, 0)); expect(e.text).toMatch(/PLAIN body/); expect(e.authVerdict).toBe('pass')
  })
  it('HTML-only falls back to stripped text; quoted-printable rupee sign; unknown charset and missing headers never throw', async () => {
    const h = await parseMime(Buffer.from(H(['Content-Type: text/html; charset=utf-8']) + '\r\n\r\n<html><head><style>p{}</style></head><body><p>Rs.&nbsp;52,920 &amp; more</p><br>line2</body></html>'))
    expect(h.text).toMatch(/Rs\. 52,920 & more/); expect(h.text).toMatch(/line2/); expect(h.text).not.toMatch(/<|style/)
    const q = await parseMime(Buffer.from(H(['Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: quoted-printable']) + '\r\n\r\nReceived =E2=82=B9100 and a soft=\r\n break\r\n'))
    expect(q.text).toMatch(/Received \u20B9100 and a soft break/)
    const u = await parseMime(Buffer.from(H(['Content-Type: text/plain; charset=x-no-such-charset']) + '\r\n\r\nplain ascii Rs.5\r\n'))
    expect(u.text).toMatch(/plain ascii Rs\.5/)
    const n = await parseMime(Buffer.from('From: a@b.test\r\nSubject: x\r\nContent-Type: text/plain\r\n\r\nhi\r\n'))
    expect(n.date).toBeNull(); expect(n.authResult).toBeNull(); expect(n.authVerdict).toBe('none')
  })
  it('parseAuthResults verdicts', () => {
    expect(parseAuthResults('mx; dkim=pass; spf=pass; dmarc=pass')).toEqual({ dkim: 'pass', spf: 'pass', dmarc: 'pass', verdict: 'pass' })
    expect(parseAuthResults('mx; dkim=fail; spf=fail; dmarc=fail').verdict).toBe('fail')
    expect(parseAuthResults('mx; dkim=none; spf=softfail').verdict).toBe('fail')
    expect(parseAuthResults(undefined).verdict).toBe('none')
  })
})

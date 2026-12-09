// Fake IMAP world + manual clock for the mail-engine tests (ported from FinTray tests/mail/helpers.js). No network.
import { EventEmitter } from 'node:events'
import type { Clock, EngineConfig, ImapClientLike, ImapMessage } from '../types'

export interface TestClock extends Clock { jumpWall(ms: number): void; flush(): Promise<void>; advance(ms: number): Promise<void> }
export function makeClock(): TestClock {
  let wall = 1_700_000_000_000, mono = 0, seq = 0
  const timers = new Map<number, { fn: () => void; at: number; every?: number }>()
  const c: TestClock = {
    now: () => wall, mono: () => mono, random: () => 0.5,
    setTimeout: (fn, ms) => { const id = ++seq; timers.set(id, { fn, at: mono + ms }); return id },
    clearTimeout: (id) => { timers.delete(id as number) },
    setInterval: (fn, ms) => { const id = ++seq; timers.set(id, { fn, at: mono + ms, every: ms }); return id },
    clearInterval: (id) => { timers.delete(id as number) },
    jumpWall: (ms) => { wall += ms },                         // simulates sleep: wall moves, monotonic does not
    async flush() { for (let i = 0; i < 40; i++) await new Promise((r) => setImmediate(r)) },
    async advance(ms) {
      const end = mono + ms
      for (;;) {
        let next: { id: number; t: { fn: () => void; at: number; every?: number } } | null = null
        for (const [id, t] of timers) if (t.at <= end && (!next || t.at < next.t.at)) next = { id, t }
        if (!next) break
        wall += next.t.at - mono; mono = next.t.at
        if (next.t.every) next.t.at += next.t.every; else timers.delete(next.id)
        next.t.fn(); await c.flush()
      }
      wall += end - mono; mono = end; await c.flush()
    }
  }
  return c
}

export interface FakeMsg { uid: number; from: string; internalDate: Date; source: Buffer }
export interface World { uidValidity: bigint; messages: FakeMsg[]; connectError: Error | null; connects: number; noops: number; searches: Array<Record<string, unknown>>; fetches: Array<{ range: string; query: Record<string, unknown> }>; clients: FakeClient[] }
export const makeWorld = (over?: Partial<World>): World => ({ uidValidity: 111n, messages: [], connectError: null, connects: 0, noops: 0, searches: [], fetches: [], clients: [], ...(over || {}) })
export class FakeClient extends EventEmitter implements ImapClientLike {
  mailbox: { uidValidity: bigint } | null = null
  constructor(private w: World) { super(); w.clients.push(this) }
  async connect(): Promise<void> { this.w.connects++; if (this.w.connectError) throw this.w.connectError; this.mailbox = { uidValidity: this.w.uidValidity } }
  async getMailboxLock(): Promise<{ release(): void }> { return { release() {} } }
  async search(q: Record<string, unknown>): Promise<number[]> {
    this.w.searches.push(q)
    const from = String(q.from), uid = q.uid ? parseInt(String(q.uid), 10) : 0, since = q.since as Date | undefined
    return this.w.messages.filter((m) => m.from.includes(from) && (!uid || m.uid >= uid) && (!since || m.internalDate >= since)).map((m) => m.uid)
  }
  async *fetch(range: string, query: Record<string, unknown>): AsyncIterable<ImapMessage> {
    this.w.fetches.push({ range, query })
    const want = new Set(String(range).split(',').map(Number))
    for (const m of this.w.messages.filter((x) => want.has(x.uid)).reverse()) yield { uid: m.uid, source: m.source, internalDate: m.internalDate }
  }
  async noop(): Promise<void> { this.w.noops++ }
  async logout(): Promise<void> { this.emit('close') }
  async close(): Promise<void> { this.emit('close') }
}
export const msg = (uid: number, from?: string | null, internalDate?: Date): FakeMsg =>
  ({ uid, from: from || 'bankalerts@kotak.bank.in', internalDate: internalDate || new Date(Date.UTC(2026, 0, uid)), source: Buffer.from('mail ' + uid) })
export function makeStore(init?: Record<string, string>) {
  const m = new Map<string, string>(Object.entries(init || {}))
  return { m, get: async (k: string) => (m.has(k) ? (m.get(k) as string) : null), set: async (k: string, v: string) => { m.set(k, String(v)) } }
}
export const cfg = (o?: Partial<EngineConfig>) => (): EngineConfig => ({
  mail: { host: 'h', port: 993, secure: true, user: 'u@example.test', folder: 'INBOX', senders: ['bankalerts@kotak.bank.in'] },
  alerts: { credits: true, debits: true, minRupees: 0, highlightRupees: 0, maxAgeHours: 6, digestAbove: 3 },
  backfill: { sinceDate: '2025-01-01' }, ...(o || {})
})

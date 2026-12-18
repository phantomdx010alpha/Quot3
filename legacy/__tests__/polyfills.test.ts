import { describe, expect, it } from 'vitest'
import * as v8 from 'node:v8'
import { installPolyfills } from '../shims/polyfills'

const undici = { fetch: () => 'f', Headers: class H {}, Request: class R {}, Response: class S {}, FormData: class F {} }
const WS = class WS {}

describe('installPolyfills', () => {
  it('installs what is missing (a Node 16 like target)', () => {
    const t: Record<string, unknown> = { AbortSignal: { abort: () => 1 } }
    const done = installPolyfills(t, { undici, ws: WS, v8 })
    expect(done).toEqual(expect.arrayContaining(['fetch', 'Headers', 'Request', 'Response', 'FormData', 'WebSocket', 'structuredClone', 'AbortSignal.timeout']))
    expect(t['fetch']).toBe(undici.fetch)
    expect(t['WebSocket']).toBe(WS)
  })
  it('never replaces something that already exists (Node 22 keeps its own)', () => {
    const own = { fetch: 1, Headers: 2, Request: 3, Response: 4, FormData: 5, WebSocket: 6, structuredClone: 7, AbortSignal: { timeout: 8 } }
    const t: Record<string, unknown> = JSON.parse(JSON.stringify(own))
    ;(t['AbortSignal'] as Record<string, unknown>)['timeout'] = 8
    expect(installPolyfills(t, { undici, ws: WS, v8 })).toEqual([])
    expect(t['fetch']).toBe(1)
    expect((t['AbortSignal'] as Record<string, unknown>)['timeout']).toBe(8)
  })
  it('structuredClone copies deeply, keeps Date / Map / typed arrays', () => {
    const t: Record<string, unknown> = {}
    installPolyfills(t, { undici, ws: WS, v8 })
    const clone = t['structuredClone'] as (v: unknown) => { a: { b: number[] }; d: Date; m: Map<string, number>; u: Uint8Array }
    const src = { a: { b: [1, 2] }, d: new Date(5), m: new Map([['x', 1]]), u: new Uint8Array([1, 2]) }
    const out = clone(src)
    expect(out).toEqual(src)
    expect(out.a).not.toBe(src.a)
  })
  it('AbortSignal.timeout aborts with a TimeoutError and does not keep the process alive', async () => {
    const t: Record<string, unknown> = { AbortSignal: {} }
    installPolyfills(t, { undici, ws: WS, v8 })
    const sig = (t['AbortSignal'] as { timeout(ms: number): AbortSignal }).timeout(10)
    expect(sig.aborted).toBe(false)
    await new Promise((r) => setTimeout(r, 40))
    expect(sig.aborted).toBe(true)
    expect((sig.reason as Error).name).toBe('TimeoutError')
  })
})

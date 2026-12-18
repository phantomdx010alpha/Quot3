// Runtime polyfills for Electron 22 / Node 16.17 (M28-F4). PURE: every dependency is passed in, so this file imports nothing and is
// unit-tested under Node 22. `entry.ts` supplies the real `undici`, `ws` and `v8`. Never replaces something that already exists.
export interface UndiciLike { fetch: unknown; Headers: unknown; Request: unknown; Response: unknown; FormData?: unknown }
export interface V8Like { serialize(v: unknown): Uint8Array; deserialize(b: Uint8Array): unknown }
/** `Blob` is optional: Node 16 has it only as `require('buffer').Blob` (no global); `print/electronImagePort.ts` builds a PNG `Blob` for the clipboard. */
export interface PolyfillDeps { undici: UndiciLike; ws: unknown; v8: V8Like; Blob?: unknown }

type Slot = Record<string, unknown>

/** Installs what Node 16.17 lacks onto `target` (the real `globalThis` in production). Returns the names it installed (for tests / logs). */
export function installPolyfills(target: Slot, deps: PolyfillDeps): string[] {
  const done: string[] = []
  const put = (name: string, value: unknown): void => {
    if (typeof target[name] === 'undefined' && typeof value !== 'undefined') { target[name] = value; done.push(name) }
  }
  // fetch family: `src/` code calls the global `fetch` directly (index.ts master client, sync/transport.ts, services/releaseFeed.ts).
  put('fetch', deps.undici.fetch)
  put('Headers', deps.undici.Headers)
  put('Request', deps.undici.Request)
  put('Response', deps.undici.Response)
  put('FormData', deps.undici.FormData)
  // WebSocket for supabase-js realtime (the `ws` class has the browser-like constructor).
  put('WebSocket', deps.ws)
  // structuredClone (Node 17+): same-process copy through v8 serialise / deserialise.
  put('Blob', deps.Blob)
  put('structuredClone', (v: unknown): unknown => deps.v8.deserialize(deps.v8.serialize(v)))
  // AbortSignal.timeout (Node 17.3+). The timer never keeps the process alive.
  const AS = target['AbortSignal'] as (Slot & { abort?: unknown }) | undefined
  if (AS && typeof AS['timeout'] === 'undefined') {
    AS['timeout'] = (ms: number): AbortSignal => {
      const c = new AbortController()
      const t = setTimeout(() => {
        const e = new Error('The operation was aborted due to timeout')
        e.name = 'TimeoutError'
        c.abort(e)
      }, ms)
      ;(t as unknown as { unref?: () => void }).unref?.()
      return c.signal
    }
    done.push('AbortSignal.timeout')
  }
  return done
}

// Phase 326: the real `HttpPort` (global `fetch`, Node 22 / Electron main only). Only fcm.googleapis.com and oauth2.googleapis.com are
// ever called by the sender; anything else is refused here. 15 s timeout. Never logs.
import type { HttpPort } from './fcmAuth'

const ALLOWED = new Set(['fcm.googleapis.com', 'oauth2.googleapis.com'])

export function fetchHttpPort(timeoutMs = 15_000): HttpPort {
  return {
    async post(url, o) {
      const u = new URL(url)
      if (u.protocol !== 'https:' || !ALLOWED.has(u.hostname)) throw new Error('blocked host')
      const ctl = new AbortController()
      const timer = setTimeout(() => ctl.abort(), timeoutMs)
      try {
        const r = await fetch(url, { method: 'POST', headers: o.headers, body: o.body, signal: ctl.signal })
        return { status: r.status, text: await r.text() }
      } finally { clearTimeout(timer) }
    }
  }
}

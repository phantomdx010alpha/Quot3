// parseMime(bytes) -> a mail ready for ingest. uid / uidvalidity / folder / accountKey are filled by the caller.
// The body text is parsed in memory only; nothing here logs or stores it.
import { simpleParser } from 'mailparser'
import { parseAuthResults, type AuthVerdict } from './auth'

const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rupee: '\u20B9' }
export function htmlToText(html: string): string {
  return String(html || '')
    .replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>|<\/(p|div|tr|li|h\d|table)>/gi, '\n')
    .replace(/<\/t[dh]>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&#x([0-9a-f]+);/gi, (_m, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_m, d: string) => String.fromCodePoint(+d))
    .replace(/&([a-z]+);/gi, (m, n: string) => ENT[n.toLowerCase()] ?? m)
    .replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
}
function authHeader(headers: Map<string, unknown>): string | undefined {
  const h = headers.get('authentication-results')
  if (Array.isArray(h)) return h.map((x) => String((x && (x as { value?: unknown }).value) || x)).join('; ')
  if (h == null) return undefined
  return typeof h === 'object' ? String((h as { value?: unknown }).value ?? '') : String(h)
}
export interface ParsedMime {
  messageId: string | null; from: string; subject: string; date: number | null; text: string
  authResult: string | null; authVerdict: AuthVerdict['verdict']; raw: Uint8Array
}
export async function parseMime(buffer: Uint8Array): Promise<ParsedMime> {
  const p = await simpleParser(buffer)
  const from = p.from && p.from.value && p.from.value[0] ? String(p.from.value[0].address || '') : ''
  const html = typeof p.html === 'string' ? p.html : ''
  const text = ((p.text && p.text.trim()) ? p.text : htmlToText(html)).replace(/\u00a0/g, ' ')
  const auth = authHeader(p.headers)
  const v = parseAuthResults(auth)
  return {
    messageId: p.messageId || null, from, subject: p.subject || '',
    date: p.date instanceof Date && !isNaN(p.date.getTime()) ? p.date.getTime() : null, text,
    authResult: auth ? `${v.verdict} (dkim=${v.dkim} spf=${v.spf} dmarc=${v.dmarc})` : null, authVerdict: v.verdict, raw: buffer
  }
}

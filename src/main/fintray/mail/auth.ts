// parseAuthResults(headerValue) -> {dkim, spf, dmarc, verdict}. Pure; never throws.
export interface AuthVerdict { dkim: string; spf: string; dmarc: string; verdict: 'pass' | 'fail' | 'none' }
export function parseAuthResults(value: unknown): AuthVerdict {
  let s: unknown = value
  if (s && typeof s === 'object') { const o = s as { value?: unknown; text?: unknown }; s = o.value != null ? o.value : (o.text || '') }
  const str = String(s || '')
  const out: AuthVerdict = { dkim: 'none', spf: 'none', dmarc: 'none', verdict: 'none' }
  for (const k of ['dkim', 'spf', 'dmarc'] as const) {
    const m = str.match(new RegExp('(?:^|[\\s;])' + k + '\\s*=\\s*([a-z]+)', 'i'))
    if (m && m[1]) out[k] = m[1].toLowerCase()
  }
  const v = [out.dkim, out.spf, out.dmarc]
  const bad = (x: string): boolean => x === 'fail' || x === 'softfail' || x === 'permerror'
  if (out.dmarc === 'fail' || (!(out.dkim === 'pass' || out.spf === 'pass') && v.some(bad))) out.verdict = 'fail'
  else if (out.dmarc === 'pass' || out.dkim === 'pass' || out.spf === 'pass') out.verdict = 'pass'
  return out
}

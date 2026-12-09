/** FinTray money: INTEGER PAISE only (M27 rule 10v). Never mixed with bill money (decimal.js strings). */

/** "2,81,048.00" -> 28104800 ; "Rs.0" -> 0 ; no float math. Returns null when no number is found. */
export function parseRupees(s: unknown): number | null {
  if (s == null) return null
  const m = /([\d,]+)(?:\.(\d{1,2}))?/.exec(String(s))
  if (!m) return null
  const whole = (m[1] ?? '').replace(/,/g, '')
  if (!/^\d+$/.test(whole)) return null
  const frac = ((m[2] ?? '') + '00').slice(0, 2)
  return parseInt(whole, 10) * 100 + parseInt(frac, 10)
}

/** Indian digit grouping on an integer string: 1234567 -> 12,34,567 */
export function groupIndian(intStr: string): string {
  if (intStr.length <= 3) return intStr
  const last3 = intStr.slice(-3)
  let rest = intStr.slice(0, -3)
  const parts: string[] = []
  while (rest.length > 2) {
    parts.unshift(rest.slice(-2))
    rest = rest.slice(0, -2)
  }
  if (rest) parts.unshift(rest)
  return parts.join(',') + ',' + last3
}

export interface FormatRupeesOpts {
  /** drop ".00" */
  compact?: boolean
  /** add "+" for positive amounts */
  signed?: boolean
}

/** paise (integer) -> "\u20B91,84,300.50"; returns '' for a non-integer. The ONE FinTray formatRupees. */
export function formatRupees(paise: number, opts: FormatRupeesOpts = {}): string {
  if (!Number.isInteger(paise)) return ''
  const neg = paise < 0
  const abs = Math.abs(paise)
  const whole = Math.floor(abs / 100)
  const frac = abs % 100
  let s = groupIndian(String(whole))
  if (!(opts.compact && frac === 0)) s += '.' + String(frac).padStart(2, '0')
  const sign = neg ? '-' : opts.signed && paise > 0 ? '+' : ''
  return sign + '\u20B9' + s
}

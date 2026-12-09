const MON: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
export const IST_MS = 330 * 60 * 1000;
// "04-12-2026" | "03-DEC-2026" | "18-Nov-2026" (day first) -> {y,m,d} | null
export interface DateParts { y: number; m: number; d: number }
export interface TimeParts { h: number; mi: number; s: number }
export function parseDate(str: unknown): DateParts | null {
  const m = /(\d{2})-(\d{2}|[A-Za-z]{3})-(\d{4})/.exec(String(str || ''));
  if (!m) return null;
  const d = parseInt(m[1] ?? '', 10), y = parseInt(m[3] ?? '', 10);
  const m2 = m[2] ?? ''
  const mo = /^\d+$/.test(m2) ? parseInt(m2, 10) : MON[m2.toLowerCase()]
  if (!mo || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return { y, m: mo, d };
}
// "13:38:38" -> {h,mi,s} | null
export function parseTime(str: unknown): TimeParts | null {
  const m = /(\d{2}):(\d{2}):(\d{2})/.exec(String(str || ''));
  return m ? { h: Number(m[1]), mi: Number(m[2]), s: Number(m[3]) } : null;
}
// IST = UTC+05:30, no DST. No time in body => header time-of-day on that IST date.
export function toEpochIST(date: DateParts | null, time: TimeParts | null, headerMs: number): { ms: number; timeSource: 'body' | 'header' } {
  if (!date) return { ms: headerMs, timeSource: 'header' };
  let h: number, mi: number, s: number, src: 'body' | 'header';
  if (time) { h = time.h; mi = time.mi; s = time.s; src = 'body'; }
  else {
    const hd = new Date(headerMs + IST_MS);
    h = hd.getUTCHours(); mi = hd.getUTCMinutes(); s = hd.getUTCSeconds(); src = 'header';
  }
  return { ms: Date.UTC(date.y, date.m - 1, date.d, h, mi, s) - IST_MS, timeSource: src };
}
// IST calendar date string for an epoch ms: "2026-12-04"
export function istDate(ms: number): string { return new Date(ms + IST_MS).toISOString().slice(0, 10); }

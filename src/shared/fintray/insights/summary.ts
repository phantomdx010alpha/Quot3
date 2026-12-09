// Daily summary (Phase 5e). Pure. rows: visible transactions of one IST day.
import { formatRupees } from '../money'
const IST = 330 * 60000;
export interface DaySummary { count: number; inPaise: number; outPaise: number }
export const istDayKey = (ms: number): string => new Date(ms + IST).toISOString().slice(0, 10);
export function istDayRange(ms: number): { key: string; from: number; to: number } { const k = istDayKey(ms), start = Date.parse(k + 'T00:00:00Z') - IST; return { key: k, from: start, to: start + 86400000 }; }
export function summarize(rows: Array<{ direction: string; amount_paise: number }>): DaySummary {
  const s: DaySummary = { count: 0, inPaise: 0, outPaise: 0 };
  for (const r of rows) { s.count++; if (r.direction === 'credit') s.inPaise += r.amount_paise; else s.outPaise += r.amount_paise; }
  return s;
}
// payload for the card manager, or null when there was no activity (summary is skipped)
export function summaryPayload(s: DaySummary): { kind: 'digest'; title: string; detail: string; highlight: false; txnId: null } | null {
  if (!s.count) return null;
  const parts: string[] = [];
  if (s.inPaise) parts.push('Received ' + formatRupees(s.inPaise, { compact: true }));
  if (s.outPaise) parts.push('Sent ' + formatRupees(s.outPaise, { compact: true }));
  parts.push(s.count + (s.count === 1 ? ' transaction' : ' transactions'));
  return { kind: 'digest', title: 'Today', detail: parts.join(' · '), highlight: false, txnId: null };
}

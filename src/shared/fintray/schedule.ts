// Phase 320: when the periodic jobs are due, and where the alert cards sit. Pure (clock is an input). IST day buckets as in FinTray.
import { istDayRange } from './insights/summary'

const IST = 330 * 60000
export function backupDue(b: { enabled: boolean; everyHours: number } | null | undefined, lastAtMs: number, now: number): boolean {
  return !!b && b.enabled && now - (lastAtMs || 0) >= b.everyHours * 3600000
}
/** The daily summary runs once per IST day, at or after the configured IST time. */
export function summaryDue(ds: { enabled: boolean; time: string } | null | undefined, now: number, lastDay: string | null): boolean {
  if (!ds || !ds.enabled || !/^\d{2}:\d{2}$/.test(ds.time || '')) return false
  const d = new Date(now + IST)
  const nowMin = d.getUTCHours() * 60 + d.getUTCMinutes()
  const [h, m] = ds.time.split(':').map(Number) as [number, number]
  return nowMin >= h * 60 + m && lastDay !== istDayRange(now).key
}

export type CardPosition = 'bottom-right' | 'bottom-left' | 'top-right' | 'top-left'
export const CARD_W = 340
export const CARD_H = 96
export const CARD_GAP = 10
export const CARD_MARGIN = 16
/** Top-left corner of the n-th card (0 = nearest the corner) inside a work area; stacks away from the screen corner. */
export function cardSlot(area: { x: number; y: number; width: number; height: number }, pos: CardPosition, n: number): { x: number; y: number } {
  const left = pos.endsWith('left')
  const top = pos.startsWith('top')
  const x = left ? area.x + CARD_MARGIN : area.x + area.width - CARD_W - CARD_MARGIN
  const step = n * (CARD_H + CARD_GAP)
  const y = top ? area.y + CARD_MARGIN + step : area.y + area.height - CARD_H - CARD_MARGIN - step
  return { x, y }
}

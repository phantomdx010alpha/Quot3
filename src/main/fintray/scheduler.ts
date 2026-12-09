// Phase 320 (M27-1): periodic jobs (backup, daily summary). No Electron import: clock, db and effects are injected (testable).
// `tick()` runs every minute (and once shortly after start). The daily summary runs once per IST day at / after the configured
// IST time; a day with no activity is skipped, not retried (FinTray's rule).
import * as repo from './db/repo'
import type { FintrayDb } from './db/open'
import { istDayRange, summarize, summaryPayload } from '../../shared/fintray/insights/summary'
import { backupDue, summaryDue } from '../../shared/fintray/schedule'
import type { FintraySettings } from '../../shared/fintray/settings'
import type { CardText } from '../../shared/fintray/alertPolicy'

export interface SchedulerDeps {
  db: FintrayDb
  getSettings: () => FintraySettings
  runBackup: () => Promise<unknown> | unknown
  showSummary: (card: CardText) => void
  log: (event: string, data?: Record<string, unknown>) => void
  now?: () => number
  /** Only the real wiring passes timers; tests call `tick()` directly. */
  setInterval?: (fn: () => void, ms: number) => unknown
  clearInterval?: (h: unknown) => void
}
export interface Scheduler { tick(): Promise<void>; start(): void; stop(): void }

export const TICK_MS = 60_000

export function createScheduler(d: SchedulerDeps): Scheduler {
  const clock = d.now ?? Date.now
  let handle: unknown = null
  let running = false
  async function tick(): Promise<void> {
    if (running) return
    running = true
    try {
      const cfg = d.getSettings(), t = clock()
      try {
        if (backupDue(cfg.backup, parseInt(repo.getSync(d.db, 'last_backup_at') || '0', 10), t)) {
          await d.runBackup()
          repo.setSync(d.db, 'last_backup_at', String(t))
        }
      } catch (e) { d.log('backup_failed', { error: (e as Error)?.name }) }
      try {
        if (summaryDue(cfg.alerts.dailySummary, t, repo.getSync(d.db, 'last_summary_day'))) {
          const day = istDayRange(t)
          repo.setSync(d.db, 'last_summary_day', day.key) // evaluated for today: no retry, even if skipped for no activity
          const p = summaryPayload(summarize(repo.rowsBetween(d.db, day.from, day.to, { excludeDuplicates: cfg.totals.excludeDuplicates })))
          if (p) { d.showSummary({ kind: 'digest', title: p.title, detail: p.detail, highlight: false }); d.log('daily_summary', { shown: true }) } else d.log('daily_summary', { shown: false })
        }
      } catch (e) { d.log('summary_failed', { error: (e as Error)?.name }) }
    } finally { running = false }
  }
  return {
    tick,
    start() {
      if (handle) return
      const si = d.setInterval ?? ((fn: () => void, ms: number) => { const h = setInterval(fn, ms); h.unref?.(); return h })
      handle = si(() => { void tick() }, TICK_MS)
      const first = setTimeout(() => { void tick() }, 5000)
      first.unref?.()
    },
    stop() {
      if (handle) (d.clearInterval ?? ((h: unknown) => clearInterval(h as ReturnType<typeof setInterval>)))(handle)
      handle = null
    }
  }
}

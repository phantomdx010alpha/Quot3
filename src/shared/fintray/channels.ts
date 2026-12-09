// Phase 320: FinTray channel names and event names as PLAIN constants (no zod): the sandboxed preload imports this file, and a
// preload cannot load zod. The zod schemas live in `ipc.ts` (main only).
export const FINTRAY_CHANNELS = [
  'fintray:settings:get',
  'fintray:settings:set',
  'fintray:rules:get',
  'fintray:rules:set',
  'fintray:rules:learnCategory',
  'fintray:txn:list',
  'fintray:txn:get',
  'fintray:txn:setMeta',
  'fintray:txn:facets',
  'fintray:stats:summary',
  'fintray:parties:list',
  'fintray:review:list',
  'fintray:review:reparse',
  'fintray:review:mark',
  'fintray:ignored:list',
  'fintray:ignored:toggle',
  'fintray:insights:gaps',
  'fintray:export:csv',
  'fintray:secret:set',
  'fintray:secret:has',
  'fintray:secret:clear',
  'fintray:mail:test',
  'fintray:mail:status',
  'fintray:mail:checkNow',
  'fintray:mail:pause',
  'fintray:mail:start',
  'fintray:mail:stop',
  'fintray:backfill:run',
  'fintray:backfill:rescan',
  'fintray:backup:run',
  'fintray:backup:info',
  'fintray:import:preview',
  'fintray:import:run',
  'fintray:alert:test',
  'fintray:alert:close',
  'fintray:alert:click',
  'fintray:away:get',
  'fintray:away:dismiss',
  'fintray:away:open',
  'fintray:sync:get',
  'fintray:sync:set',
  'fintray:push:get',
  'fintray:push:set',
  'fintray:app:info'
] as const
export type FintrayChannel = (typeof FINTRAY_CHANNELS)[number]
export const isFintrayChannel = (v: unknown): v is FintrayChannel => typeof v === 'string' && (FINTRAY_CHANNELS as readonly string[]).includes(v)

/** Answered with a plain "not available yet". Empty since Phase 326 (`sync:set` works since 323, `push:set` since 326). */
export const FINTRAY_LATER: readonly FintrayChannel[] = []

/** The channels the alert card window may send (its own preload; the sender is taken from the event, never from the payload). */
export const FINTRAY_CARD_CHANNELS = ['fintray:alert:close', 'fintray:alert:click'] as const
/** Main to the card window: one card to show. */
export const FINTRAY_CARD_EVENT = 'fintray:card'

/** Main to renderer events (one allow-list; `EVENT_CHANNELS` in `shared/ipc.ts` includes these). */
export const FINTRAY_EVENTS = ['fintray:status', 'fintray:txn-new', 'fintray:away', 'fintray:progress', 'fintray:sync'] as const
export type FintrayEvent = (typeof FINTRAY_EVENTS)[number]

/** Status the pages show (no server text, no addresses). */
export interface FintrayStatus {
  state: 'stopped' | 'connecting' | 'catching_up' | 'idling' | 'reconnecting' | 'auth_failed'
  lastOkAt: number | null
  lastError: string | null
  retryInMs: number | null
  paused: boolean
  configured: boolean
  newMails: number
  awayPending: number
}

/** Typed call shape used by `window.quot3.fintray`. Row shapes are `unknown` until the pages (321-322) fix them [A]. */
export type FintrayCall<I, O> = (input: I) => Promise<{ ok: true; data: O } | { ok: false; error: { code: string; message: string; details?: unknown } }>

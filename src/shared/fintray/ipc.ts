// Phase 320 (M27-3): the `fintray:*` IPC contract. Pure. Every payload is validated with these schemas in main; the preload
// bridge only forwards to channels named here. Channels whose service does not exist yet (sync = 323, push = 326) are listed in
// `FINTRAY_LATER` and answered with a plain "not available yet" (never silently succeeding).
import { z } from 'zod'
import { fintrayPatchSchema } from './settings'
import type { FintrayChannel } from './channels'

const empty = z.object({}).strict()
const id = z.number().int().positive()
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')

/** Same fields as the repo's `TxnFilter` (times are epoch ms); `limit` <= 200. `hidden` of the contract is `includeHidden` here [A]. */
export const txnFilterSchema = z.object({
  q: z.string().max(200).optional(),
  from: z.number().int().optional(),
  to: z.number().int().optional(),
  direction: z.enum(['credit', 'debit']).optional(),
  kind: z.string().max(60).optional(),
  account: z.string().max(12).optional(),
  party: z.string().max(200).optional(),
  partyNames: z.array(z.string().max(200)).max(50).optional(),
  partyUnknown: z.boolean().optional(),
  category: z.string().max(40).optional(),
  includeHidden: z.boolean().optional(),
  includeDup: z.boolean().optional(),
  limit: z.number().int().min(1).max(200).optional(),
  offset: z.number().int().min(0).max(1_000_000).optional()
}).strict()
export type TxnFilterInput = z.infer<typeof txnFilterSchema>

/** Partial rules.json: given sections REPLACE the stored ones; `validateRules` (shared/fintray/rules) is the final judge, bad input saves nothing. */
const rulesPatch = z.object({
  ignoreSubjects: z.array(z.string().max(200)).max(500).optional(),
  categories: z.array(z.string().max(40)).max(200).optional(),
  aliases: z.array(z.object({ match: z.string().max(200), name: z.string().max(200) }).passthrough()).max(2000).optional(),
  categoryRules: z.array(z.object({}).passthrough()).max(2000).optional(),
  customTemplates: z.array(z.object({}).passthrough()).max(100).optional()
}).strict()

export const FINTRAY_SCHEMAS = {
  'fintray:settings:get': empty,
  'fintray:settings:set': fintrayPatchSchema,
  'fintray:rules:get': empty,
  'fintray:rules:set': rulesPatch,
  'fintray:rules:learnCategory': z.object({ id, category: z.string().trim().min(1).max(40) }).strict(),
  'fintray:txn:list': txnFilterSchema,
  'fintray:txn:get': z.object({ id, includeRaw: z.boolean().optional() }).strict(),
  'fintray:txn:setMeta': z.object({
    id,
    category: z.string().trim().max(40).nullable().optional(),
    note: z.string().max(500).nullable().optional(),
    tags: z.array(z.string().trim().min(1).max(24)).max(10).optional(),
    hidden: z.boolean().optional(),
    notDup: z.boolean().optional()
  }).strict(),
  'fintray:txn:facets': empty,
  'fintray:stats:summary': txnFilterSchema,
  'fintray:parties:list': txnFilterSchema,
  'fintray:review:list': z.object({ includeReviewed: z.boolean().optional() }).strict(),
  'fintray:review:reparse': z.object({ emailId: id }).strict(),
  'fintray:review:mark': z.object({ emailId: id, state: z.string().trim().min(1).max(20) }).strict(),
  'fintray:ignored:list': empty,
  'fintray:ignored:toggle': z.object({ subject: z.string().trim().min(1).max(200), ignore: z.boolean() }).strict(),
  'fintray:insights:gaps': empty,
  'fintray:export:csv': txnFilterSchema,
  'fintray:secret:set': z.object({ password: z.string().min(1).max(64) }).strict(),
  'fintray:secret:has': empty,
  'fintray:secret:clear': empty,
  'fintray:mail:test': empty,
  'fintray:mail:status': empty,
  'fintray:mail:checkNow': empty,
  'fintray:mail:pause': z.object({ paused: z.boolean().optional() }).strict(),
  'fintray:mail:start': empty,
  'fintray:mail:stop': empty,
  'fintray:backfill:run': z.object({ since: ymd }).strict(),
  'fintray:backfill:rescan': z.object({ since: ymd }).strict(),
  'fintray:backup:run': empty,
  'fintray:backup:info': empty,
  'fintray:import:preview': z.object({ folder: z.string().min(1).max(500).optional() }).strict(),
  'fintray:import:run': z.object({ folder: z.string().min(1).max(500).optional() }).strict(),
  'fintray:alert:test': empty,
  'fintray:alert:close': empty,
  'fintray:alert:click': empty,
  'fintray:away:get': empty,
  'fintray:away:dismiss': z.object({ id }).strict(),
  'fintray:away:open': z.object({ id }).strict(),
  'fintray:sync:get': empty,
  'fintray:sync:set': z.object({ share: z.boolean() }).strict(),
  'fintray:push:get': empty,
  'fintray:push:set': z.object({ enabled: z.boolean(), includeAmount: z.boolean(), keyJson: z.string().min(1).max(20000).optional(), clearKey: z.boolean().optional() }).strict(),
  'fintray:app:info': empty
} as const satisfies Record<FintrayChannel, z.ZodTypeAny>

export type { FintrayChannel } from './channels'
export { FINTRAY_CHANNELS, FINTRAY_LATER, FINTRAY_CARD_CHANNELS, FINTRAY_EVENTS, isFintrayChannel } from './channels'

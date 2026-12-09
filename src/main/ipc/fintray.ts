import { FINTRAY_SCHEMAS, FINTRAY_CHANNELS, type FintrayChannel } from '../../shared/fintray/ipc'
import type { FintrayService } from '../fintray/service'
import { wrapHandler } from './envelope'

/** `fintray:*` handlers (Phase 320, M27-3). Every payload is validated with the zod schema of its channel; the service is the only thing called. */
export function fintrayHandlers(svc: FintrayService): Record<string, (raw: unknown) => Promise<unknown>> {
  const out: Record<string, (raw: unknown) => Promise<unknown>> = {}
  for (const ch of FINTRAY_CHANNELS as readonly FintrayChannel[]) out[ch] = wrapHandler(FINTRAY_SCHEMAS[ch], (input: unknown) => svc.call(ch, input))
  return out
}

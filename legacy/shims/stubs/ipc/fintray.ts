// Legacy stub of src/main/ipc/fintray (M28-F3): every `fintray:*` channel answers "not available in this edition".
// (Not reached in practice: `fintray` stays null in index.ts, so these are never registered.)
import { FINTRAY_CHANNELS } from '../../../../src/shared/fintray/channels'
import { offHandlers } from '../notAvailable'

export function fintrayHandlers(_svc: unknown): Record<string, (raw: unknown) => Promise<unknown>> {
  return offHandlers(FINTRAY_CHANNELS)
}

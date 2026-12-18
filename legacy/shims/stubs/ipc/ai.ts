// Legacy stub of src/main/ipc/ai (M28-F3): the same `ai:*` channel names (read from the original), each answering "not available in this edition".
import { offHandlers } from '../notAvailable'

export type { AiAdminPort, AiPorts } from '../../../../src/main/ipc/ai'

export const AI_CHANNELS = ['ai:status', 'ai:embed', 'ai:suggestGroups', 'ai:searchSentence', 'ai:admin', 'ai:pause', 'ai:resume', 'ai:rebuild', 'ai:deleteData', 'ai:suggestForParty'] as const

export function aiHandlers(_p: unknown): Record<string, (raw: unknown) => Promise<unknown>> {
  return offHandlers(AI_CHANNELS)
}

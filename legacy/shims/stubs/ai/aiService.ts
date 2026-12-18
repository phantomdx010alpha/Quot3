// Legacy stub of src/main/ai/aiService (M28-F3): the AI is "not installed". Nothing is spawned; every embed answers `off`.
import type { AiService, AiServiceDeps } from '../../../../src/main/ai/aiService'

export type { WorkerHandle, AiServiceDeps, AiService } from '../../../../src/main/ai/aiService'

export function createAiService(deps: AiServiceDeps): AiService {
  return {
    status: () => ({ state: 'notInstalled', modelId: deps.model.id, dim: deps.model.dim, loaded: false, reason: 'Not available in this edition', embedded: 0 }),
    embed: async () => ({ ok: false, reason: 'off' }),
    cancel: () => 0,
    restart: () => undefined,
    shutdown: () => undefined
  }
}

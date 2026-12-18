// Legacy stub of src/main/ai/indexer (M28-F3): never schedules, never reads bill names, never writes the vector cache.
import type { Indexer, IndexerDeps, IndexerProgress } from '../../../../src/main/ai/indexer'

export type { IndexerProgress, IndexerDeps, Indexer } from '../../../../src/main/ai/indexer'

export const INDEX_GROUP = 'indexer'

export const modelCacheKey = (m: { id: string; revision: string }): string => `${m.id}@${m.revision || 'unpinned'}`

export function createIndexer(_deps: IndexerDeps): Indexer {
  const off = (): IndexerProgress => ({ state: 'off', total: 0, done: 0, pending: 0 })
  return {
    scan: () => undefined,
    notifyBills: () => undefined,
    pause: () => undefined,
    resume: () => undefined,
    dropAll: () => 0,
    progress: off,
    onProgress: () => () => undefined,
    stop: () => undefined
  }
}

// Legacy stub of src/main/ai/spawnUtility (M28-F3): no utility process (the embed worker is not a build input in this edition).
import type { WorkerHandle } from '../../../../src/main/ai/aiService'
import { NOT_IN_EDITION } from '../notAvailable'

export function createUtilitySpawner(_workerFile: string): () => WorkerHandle {
  return () => { throw new Error(NOT_IN_EDITION) } // never called: the stub AI service never spawns
}

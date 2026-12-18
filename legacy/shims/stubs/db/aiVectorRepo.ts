// Legacy stub of src/main/db/aiVectorRepo (M28-F3). Migration 0010 still creates `ai_text_vectors` (same schema in both editions);
// the stub never reads or writes it, so the table stays empty. No better-sqlite3 value import.
import type { AiVectorRepo, BillNameSource } from '../../../../src/main/db/aiVectorRepo'

export type { AiVectorRow, AiVectorInput, AiVectorRepo, BillNameSource } from '../../../../src/main/db/aiVectorRepo'

export function createAiVectorRepo(_sqlite: unknown): AiVectorRepo {
  return {
    getMany: () => [],
    have: () => new Set<string>(),
    upsertMany: () => 0,
    count: () => 0,
    deleteAll: () => 0,
    deleteByModel: () => 0,
    deleteOtherModels: () => 0
  }
}

export function createBillNameSource(_sqlite: unknown): BillNameSource {
  return { listNames: () => [] }
}

/** Nothing to strip (the stub never fills the cache; an old file's rows are harmless, keyed by content). */
export function stripAiVectorsFromFile(_file: string): boolean { return false }

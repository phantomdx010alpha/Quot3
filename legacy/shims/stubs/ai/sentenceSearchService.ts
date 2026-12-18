// Legacy stub of src/main/ai/sentenceSearchService (M28-F3): no model scores, no formats. History search keeps its normal Fuse path.
import type { SentenceSearchDeps, SentenceSearchService } from '../../../../src/main/ai/sentenceSearchService'

export type { SentenceSearchInput, SentenceSearchDeps, SentenceSearchService } from '../../../../src/main/ai/sentenceSearchService'

export const SENTENCE_GROUP = 'sentence'

/** Same pure maths as the original. */
export function similarityScore(cos: number, threshold: number): number {
  if (!(cos >= threshold)) return 0
  const span = 1 - threshold
  return span <= 0 ? 1 : Math.min(1, Math.max(0.05, (cos - threshold) / span))
}

export function createSentenceSearchService(_deps: SentenceSearchDeps): SentenceSearchService {
  return { searchSentence: async () => ({ scores: {}, formats: {}, embeddingsUsed: false }) }
}

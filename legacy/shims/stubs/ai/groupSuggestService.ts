// Legacy stub of src/main/ai/groupSuggestService (M28-F3): no suggested group merges.
import type { GroupSuggestDeps, GroupSuggestService } from '../../../../src/main/ai/groupSuggestService'

export type { GroupSuggestOutput, GroupSuggestDeps, GroupSuggestService } from '../../../../src/main/ai/groupSuggestService'

export const GROUP_SUGGEST_FETCH = 8

export function createGroupSuggestService(_deps: GroupSuggestDeps): GroupSuggestService {
  return { suggestGroups: () => ({ suggestions: [], embeddingsUsed: false }) }
}

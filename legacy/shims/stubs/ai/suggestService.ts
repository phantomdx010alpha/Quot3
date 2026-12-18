// Legacy stub of src/main/ai/suggestService (M28-F3): no party-history suggestions.
import type { SuggestDeps, SuggestService } from '../../../../src/main/ai/suggestService'
import type { SaleLine } from '../../../../src/shared/items/sales'
import type { HistoryLine } from '../../../../src/shared/ai/partyHistory'

export type { SuggestInput, SuggestOutput, SuggestDeps, SuggestService } from '../../../../src/main/ai/suggestService'

export const SUGGEST_GROUP = 'suggest'

// Same plain mapping as the original (pure; copied so the original module and its engine are not bundled).
export function toHistoryLine(l: SaleLine): HistoryLine {
  return { billId: l.billId, name: l.name, qty: l.qty, unit: null, rate: l.rate, billDate: l.billDate, createdAt: l.createdAt, gst: l.gst, formatLabel: l.gst ? 'GST' : 'Non-GST' }
}

export function createSuggestService(_deps: SuggestDeps): SuggestService {
  return { suggestForParty: async () => ({ suggestions: [], embeddingsUsed: false }) }
}

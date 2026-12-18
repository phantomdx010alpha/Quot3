// Legacy stub of src/main/fintray/alertCard (M28-F3): no card window is ever created.
import type { AlertCardManager } from '../../../../src/main/fintray/alertCard'

export type { AlertCardManager } from '../../../../src/main/fintray/alertCard'

export const CARD_CSP = "default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src 'none'; base-uri 'none'; form-action 'none'"

export function cardHtml(): string { return '' }

export function createAlertCardManager(_opts: { preloadPath: string; onClick: (card: { txnId?: number; awayRunId?: number } | null) => void }): AlertCardManager {
  return { show: () => undefined, closeAll: () => undefined }
}

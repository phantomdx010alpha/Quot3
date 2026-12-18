// Legacy stub of src/main/fintray/sync (M28-F3): FinTray sync is off. Words copied (the original pulls in the FinTray database layer).
import type { FintraySync, FintraySyncDeps } from '../../../../src/main/fintray/sync'

export type { FintraySyncDeps, FintraySyncStatus, FintraySync } from '../../../../src/main/fintray/sync'

export const FINTRAY_SYNC_WORDS = {
  notSignedIn: 'Sign in to the shared notebook first (Settings, Sync).',
  notAllowed: 'Seat 1 has not allowed this seat to share FinTray.',
  notInstalled: 'The Supabase project is not ready for FinTray yet. Run supabase/sql/24_fintray_records.sql first.',
  failed: 'The last FinTray sync did not finish. It will be tried again.'
} as const

export function createFintraySync(_d: FintraySyncDeps): FintraySync {
  return {
    encode: () => null,
    sent: () => undefined,
    refused: () => undefined,
    pull: async () => undefined,
    localChanged: () => undefined,
    shareChanged: () => undefined,
    status: () => ({ signedIn: false, allowed: null, lastPushAt: null, lastPullAt: null, error: null, total: 0, onlyHere: 0 })
  }
}

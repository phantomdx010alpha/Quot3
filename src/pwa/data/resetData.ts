import type { PhoneDb, StoreName } from './db'
import { assertSeatRight } from './seatRights'

/** "Reset phone data" (Phase 185). Erases the bills, customers, drafts and the sync bookkeeping on THIS phone only.
 *  Kept on purpose: settings (company, share defaults, theme, the sign-in vault and the app-lock PIN) and the branch link
 *  INCLUDING `po_counter`, so a PO number this phone already issued is never issued again. The sync cursor is cleared,
 *  so a linked phone loads the notebook again from the server. Unsent changes are lost (the screen says so). One transaction: all or nothing. */
export const RESET_STORES = ['bills', 'bill_rows', 'bill_revisions', 'parties', 'drafts', 'sync_record_state', 'sync_outbox', 'sync_aside'] as const satisfies readonly StoreName[]

export async function resetPhoneData(db: PhoneDb): Promise<void> {
  assertSeatRight('exportData', 'reset the phone\'s data')
  db.assertWritable()
  await db.store.transaction([...RESET_STORES, 'meta'], 'readwrite', async (tx) => {
    for (const name of RESET_STORES) await tx.clear(name)
    await tx.put('meta', { key: 'server_seq', value: null })
    // Phase 292: the "had data" marker in `meta` is cleared too, so an erase the person chose is never reported as a browser wipe.
    await tx.put('meta', { key: 'protect.had_data', value: false })
  })
}

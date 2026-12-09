import { openPhoneDb, PhoneDbError, type PhoneDb } from '../data/db'
import { ensureMeta } from '../data/metaRepo'
import { getSetting } from '../data/settingsRepo'
import { createAppLock } from '../sync/appLock'
import { requestPersistence } from '../platform/storage'
import { createPhoneSyncRuntime } from '../sync/runtime'
import { createQrPort } from '../share/qrImage'
import { setQrPort } from './kit/paymentsModel'
import { acquireWriterLock, browserWriterEnv } from '../platform/writerLock'
import type { AppServices } from './services'
import { DEFAULT_THEME, isThemeName, type ThemeName } from './themes'
import { resolveLayout } from './layouts/layoutRegistry'
import { schedulePartyPrebuild } from './kit/partyPrebuild'
import { noteHadRecords } from './protectionRead'

/** Opens the phone database for the real app: single-writer lock, database, first-run meta, persistence request, saved theme.
 *  Never throws: a failure becomes `services.error` and the Dashboard shows it. Only the browser calls this (tests build `AppServices` by hand). */
let booting: Promise<AppServices> | null = null
/** Start-up runs ONCE per page: a second call (React StrictMode runs effects twice in development) gets the same result. A second run would ask
 *  for the single-writer lock again, be refused because this very page already holds it, and leave the page read-only (Save buttons greyed). */
export function bootstrapServices(): Promise<AppServices> {
  booting ??= startServices()
  return booting
}

async function startServices(): Promise<AppServices> {
  try {
    const lock = await acquireWriterLock(browserWriterEnv())
    const db: PhoneDb = await openPhoneDb({ writer: lock })
    await ensureMeta(db, new Date())
    if (db.canWrite() && typeof navigator !== 'undefined') await requestPersistence(navigator)
    const savedTheme = await getSetting(db, 'theme.name')
    const theme: ThemeName = isThemeName(savedTheme) ? savedTheme : DEFAULT_THEME
    const layout = resolveLayout(await getSetting(db, 'ui.layout'))
    schedulePartyPrebuild(db, layout) // Phase 191 [A]: new layouts only (idle moment); classic does nothing
    const startLocked = await createAppLock(db).isEnabled().catch(() => false)
    // Phase 187b: the real sync. The runtime only starts workers in the writer tab (engine.start checks db.canWrite()).
    const version = typeof __QUOT3_APP_VERSION__ === 'string' ? __QUOT3_APP_VERSION__ : 'unknown'
    const runtime = createPhoneSyncRuntime({ db, appVer: version })
    setQrPort(createQrPort()) // Phase 298 (planned as 282): the QR picture (bundled library, no network)
    void runtime.init()
    // Phase 292: ask the browser to keep the data again after the first save on this page (it may say yes once the phone has real data in it).
    let askedAfterSave = false
    void noteHadRecords(db) // Phase 292: the second "had data" marker (IndexedDB meta), set once there is something to lose
    const afterSave = (): void => {
      runtime.notifySaved()
      void noteHadRecords(db)
      if (askedAfterSave || typeof navigator === 'undefined') return
      askedAfterSave = true
      void requestPersistence(navigator)
    }
    return {
      db, theme, layout, startLocked,
      engine: runtime.engine, syncEngine: runtime.engine,
      sync: { link: (i) => runtime.link(i), signOut: () => runtime.signOut(), checkPriceRights: () => runtime.refreshPriceRights(), selfCheck: { run: () => runtime.selfCheck.run(), last: () => runtime.selfCheck.last() } }, // Phase 294
      connectCode: { ready: () => runtime.masterReady(), redeem: (c, o) => runtime.redeem(c, o) },
      restore: { run: (onProgress) => runtime.restore(onProgress) }, // Phase 293
      onDataChanged: afterSave,
      refreshPriceRights: () => runtime.refreshPriceRights(),
      payments: runtime.payments,
      fintrayPush: runtime.fintrayPush
    }
  } catch (e) {
    const msg = e instanceof PhoneDbError ? e.message : `Could not start: ${e instanceof Error ? e.message : String(e)}`
    return { db: null, error: msg, engine: null }
  }
}

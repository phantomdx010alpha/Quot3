import { randomUUID } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { arch, homedir, hostname, platform, release } from 'node:os'
import { join } from 'node:path'
import { app, BrowserWindow, clipboard, shell } from 'electron'
import { registerIpc } from './ipc/register'
import { createLogger } from './logger'
import { createStartupMarks } from '../shared/perf/startupMarks'
import { createCrashState, installCrashHandlers } from './crash'
import { createAuditRepo } from './db/auditRepo'
import { createDiagnosticsRepo } from './db/diagnosticsRepo'
import { createAuditService } from './services/auditService'
import { createDiagnosticsService } from './services/diagnosticsService'
import { createUpdateService } from './services/updateService'
import { createElectronUpdaterPort } from './services/updaterPort'
import { openDatabase } from './db/connection'
import { getLocalBranch } from './db/seed'
import { peekNextPoNumber } from './db/poCounter'
import { createSettingsRepo } from './db/settingsRepo'
import { createPartyRepo } from './db/partyRepo'
import { seedHistoricalBills } from './services/seedHistory'
import { createPartyService } from './services/partyService'
import { createHistoryRepo } from './db/historyRepo'
import { createHistoryService } from './services/historyService'
import { createItemsRepo } from './db/itemsRepo'
import { createItemsService } from './services/itemsService'
import { createItemRulesRepo } from './db/itemRulesRepo'
import { ITEM_RULE_REVISION } from '../shared/sync/itemRule'
import { createItemRuleApplier } from './sync/itemRuleApplier'
import { createBillRepo } from './db/billRepo'
import { createBillService } from './services/billService'
import { readRoundOffSetting } from '../shared/calc/billOptions'
import { createDraftRepo } from './db/draftRepo'
import { createDraftService } from './services/draftService'
import { createTrashRepo } from './db/trashRepo'
import { createCustomerRepo } from './db/customerRepo'
import { createDashboardRepo } from './db/dashboardRepo'
import { createBranchRepo } from './db/branchRepo'
import { createAppSettingsService } from './services/appSettingsService'
import { createElectronSettingsPorts } from './import/electronSettingsPorts'
import { createDashboardService, latestBackupTime } from './services/dashboardService'
import { createDashboardLiveService } from './services/dashboardLiveService'
import { createFetchDashHttp } from './services/dashboardHttp'
import { createCustomerService } from './services/customerService'
import { createPartyImportService } from './services/partyImportService'
import { createPartyImportRepo } from './db/partyImportRepo'
import { createExcelSheetReader } from './import/excelSheetReader'
import { createElectronFilePicker } from './import/electronFilePicker'
import { createElectronLegacyPicker, pickLegacyInventoryFile, writeReportFile } from './import/electronLegacyPicker'
import { createLegacyImportService } from './services/legacyImportService'
import { createLegacyImportRepo } from './db/legacyImportRepo'
import { createLegacyWatchRepo } from './db/legacyWatchRepo'
import { createLegacyWatchApply } from './services/legacyWatchApply'
import { createLegacyWatchService } from './services/legacyWatchService'
import { createTrashService } from './services/trashService'
import { createRevisionService } from './services/revisionService'
import { createSettingsService } from './services/settingsService'
import { createPrintService } from './services/printService'
import { createElectronPrintPort } from './print/electronPrintPort'
import { createElectronPdfFiles } from './print/electronPdfFiles'
import { createElectronImagePort } from './print/electronImagePort'
import { createImageService } from './services/imageService'
import { readImageScale } from '../shared/print/imageFlow'
import { createThemeService } from './services/themeService'
import { createBackupService } from './services/backupService'
import { createPriceListService } from './services/priceListService'
import { createPriceRightsService } from './services/priceRightsService'
import { createSeatRightsService } from './services/seatRightsService'
import { createPriceActivityService } from './services/priceActivityService'
import { createPriceListImportService } from './services/priceListImportService'
import { readLegacyInventory } from './db/legacyInventoryReader'
import { createPriceListRepo } from './db/priceListRepo'
import { PRICE_REVISION } from '../shared/sync/priceListRecords'
import { createPriceLogRepo } from './db/priceLogRepo'
import { PRICELIST_KEYS, readPriceListSettings } from '../shared/pricelist/settings'
import { createGithubReleaseFeed } from './services/releaseFeed'
import { createLicenseService } from './sync/licenseService'
import { createBootstrapService } from './sync/bootstrapService'
import { createBootstrapRepo } from './db/bootstrapRepo'
import { createOutbox } from './sync/outbox'
import { createPushWorker } from './sync/pushWorker'
import { createPullWorker } from './sync/pullWorker'
import { createSyncManager } from './sync/syncManager'
import { SHARED_KEYS, createSharedActivation } from './sync/activationV2'
import { createSharedBranches } from './sync/sharedBranches'
import { createSharedSyncService, singleFlightCompare } from './sync/sharedSyncService'
import { AppError } from './ipc/envelope'
import { createCutoverService } from './sync/cutoverService'
import { createCompareService } from './sync/compareService'
import { createLocalCompareSources } from './sync/billRecordV2'
import { createPushWorkerV2 } from './sync/pushWorkerV2'
import { createPullWorkerV2 } from './sync/pullWorkerV2'
import { createRecordApplierV2 } from './sync/recordApplierV2'
import { createAsideService } from './sync/asideService'
import { createAsideApply, createHeldService } from './sync/heldService'
import { createDoorbell } from './sync/doorbell'
import { createThemeShare } from './sync/themeShare'
import { createWorkerSwitch, type WorkerSwitch } from './sync/workerSwitch'
import { readClock } from './sync/sharedState'
import type { SharedBranch } from './sync/sharedTransport'
import type { RemoteApplier } from './sync/remoteApplier'
import { SHARED_POLL_MS, type PullStatus } from '../shared/sync/pull'
import type { PushStatus } from '../shared/sync/push'
import { partyRecordId } from '../shared/customers/duplicates'
import { createRemoteApplier } from './sync/remoteApplier'
import { createRemoteApplyRepo } from './db/remoteApplyRepo'
import { createOutboxRepo } from './db/outboxRepo'
import { createSyncStateRepo } from './db/syncStateRepo'
import { createSyncRecordRepo } from './db/syncRecordRepo'
import { createElectronSecretStore } from './sync/electronSecretStore'
import { MASTER_ANON, MASTER_URL } from '../shared/master/config'
import { createMasterClient } from './sync/master/masterClient'
import { createMasterStore } from './sync/master/masterStore'
import { createMasterService } from './sync/master/masterService'
import { createCompanyProfileService } from './services/companyProfileService'
import { startProfileHeartbeat } from './sync/master/profileHeartbeat'
import { encodeLogoPng } from './import/electronLogoEncoder'
import { startSilentAdopt } from './sync/master/silentAdopt'
import { SupabaseTransport } from './sync/transport'
import { SupabaseSharedTransport } from './sync/sharedTransport'
import { createBackupRepo } from './db/backupRepo'
import { applyPendingRestore } from './db/pendingRestore'
import { applyPendingWipeData } from './db/wipeApply'
import { createWipeService } from './services/wipeService'
import { createElectronBackupPorts } from './import/electronBackupPorts'
import { dataLayout, ensureDataDirs, resolveDataDir } from './paths'
import { isTrustedUrl } from './security'
import { createMainWindow, installSessionSecurity } from './window'
import { resolveAppIcon } from './appIcon'
import { confirmCloseAction, secondInstanceAction, shouldStartHidden, windowAllClosedAction } from '../shared/background'
import { createBackgroundService, type BackgroundService } from './services/backgroundService'
import { createElectronBackgroundPorts } from './services/backgroundElectron'
import { openFintrayDb } from './fintray/db/open'
import { createFintrayService, type FintrayService } from './fintray/service'
import { createFintraySync, type FintraySync } from './fintray/sync'
import { createPushSender, fetchHttpPort, type PushTokenStore } from './fintray/push'
import type { PushTokenCalls } from './sync/sharedTransport'
import { createFintrayConfigStore } from './fintray/settingsStore'
import { createFintrayVault } from './fintray/vault'
import { createAlertCardManager } from './fintray/alertCard'
import { createElectronFintrayPorts } from './fintray/electronPorts'
import { resolveRuntimePaths } from './runtimePaths'
import { registerGameScheme, installGameHost } from './games/gameProtocolElectron'
import { createGameCatalog } from './games/gameCatalog'
import { createAiService } from './ai/aiService'
import { createSuggestService } from './ai/suggestService'
import { createGroupSuggestService } from './ai/groupSuggestService'
import { createSentenceSearchService } from './ai/sentenceSearchService'
import { createIndexer, modelCacheKey } from './ai/indexer'
import { createAiVectorRepo, createBillNameSource } from './db/aiVectorRepo'
import { aiDiagnosticsLine } from '../shared/ai/aiAdmin'
import { createUtilitySpawner } from './ai/spawnUtility'
import { modelFilesBytes, modelFilesPresent } from './ai/modelFiles'
import { DEFAULT_MODEL, modelDir } from '../shared/ai/modelConfig'
import { APP_ID, APP_NAME } from '../shared/appInfo'

const isDev = !app.isPackaged
// Phase 64: shipped files (migrations, fonts, icons) - beside the asar when installed, in the source tree in dev.
const runtimePaths = resolveRuntimePaths({ isPackaged: app.isPackaged, resourcesPath: process.resourcesPath, appPath: app.getAppPath() })
const devUrl = isDev ? process.env['ELECTRON_RENDERER_URL'] : undefined
// Phase 198 (M19 Games): the q3game:// scheme must be registered before the app is ready.
registerGameScheme()

// Phase 2: data lives under %LOCALAPPDATA%\Quot3 (not Roaming). MUST run before app is ready.
const layout = dataLayout(
  resolveDataDir({ platform: process.platform, env: process.env, homedir: homedir() })
)
ensureDataDirs(layout)
app.setName(APP_NAME)
// Phase 63: a stable Windows AppUserModelID so the taskbar icon, pins and notifications belong to Quot3 (matches the installer appId, Phase 64).
if (process.platform === 'win32') app.setAppUserModelId(APP_ID)
app.setPath('userData', layout.root)

const log = createLogger({ dir: layout.logs, echo: isDev })
// Phase 61: crash bookkeeping + global error handlers (main process). Scrubbed log lines only; never any bill content.
const crashState = createCrashState({ dir: layout.logs, version: app.getVersion() })
installCrashHandlers({ proc: process, app, log, state: crashState, home: homedir() })

// Phase 68: start-up timing (ms since the process started); one log line is written when the page has loaded.
const startup = createStartupMarks(() => process.uptime() * 1000)
// Phase 154: several windows (instances) share this ONE main process, one database handle and one PO counter, so two windows can never
// be given the same PO number (the number is allocated inside the save transaction, `allocatePoNumber`). Events go to every window.
const windows = new Set<BrowserWindow>()
const broadcast = (channel: string, payload: unknown): void => {
  for (const w of windows) if (!w.isDestroyed() && !w.webContents.isDestroyed()) w.webContents.send(channel, payload)
}
/** The window that asked to close and is waiting for its unsaved-changes answer (`app:confirmQuit`). */
let askingToClose: BrowserWindow | null = null
const confirmedClose = new WeakSet<BrowserWindow>()
let openWindowRef: ((first: boolean) => BrowserWindow) | null = null
const openWindow = (first: boolean): void => { openWindowRef?.(first) }
/** Phase 28: the window close button is held until the renderer's unsaved-changes guard answers (`app:confirmQuit`). */
let quitConfirmed = false
// Phase 161: background mode. `explicitQuit` = Quit from the tray (really quits, after the unsaved-changes guard); `hiddenWindows` = windows hidden
// instead of closed while "keep running" is on; `background` exists once the app is ready.
let explicitQuit = false
let background: BackgroundService | null = null
const hiddenWindows = new Set<BrowserWindow>()
const keepRunning = (): boolean => background?.settings().keepRunning ?? false
/** Bring back a hidden window, or open one when none exists (tray Open, second launch). */
const showOrOpenWindow = (): void => {
  const hidden = [...hiddenWindows].find((w) => !w.isDestroyed())
  if (hidden) {
    hiddenWindows.delete(hidden)
    hidden.show()
    if (hidden.isMinimized()) hidden.restore()
    hidden.focus()
    return
  }
  const any = [...windows].find((w) => !w.isDestroyed())
  if (any) { if (any.isMinimized()) any.restore(); any.focus(); return }
  openWindow(false)
}

// Single-instance lock: a second launch just focuses the first window.
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  // Phase 154: launching Quot3 again opens one more window in this process (no second process, so one database writer).
  app.on('second-instance', () => {
    // Phase 161: a hidden (background) window is shown again instead of opening another one.
    const act = secondInstanceAction({ windowCount: windows.size, hiddenCount: hiddenWindows.size })
    if (act === 'show-hidden') showOrOpenWindow()
    else if (act === 'open-new') openWindow(false)
    else if (background) openWindow(false)
  })

  void app.whenReady().then(() => {
    startup.mark('app_ready')
    const trust = { devUrl, rendererDir: join(__dirname, '../renderer') }
    log.info('Quot3 starting', { version: app.getVersion(), dataDir: layout.root, isDev })
    // Phase 61: was the last run closed properly? (the notice is shown on the Dashboard until dismissed)
    const started = crashState.begin()
    if (started.fresh) log.warn('The previous run did not close properly', { kind: started.notice?.kind })
    app.on('will-quit', () => crashState.end())
    // Phase 5: open the real database (migrations + pre-migration backup + local branch seed).
    // Migrations: source tree in dev, `resources/migrations` when installed (Phase 64 extraResources).
    // Phase 50: a Restore / Reset staged by the previous run is applied BEFORE the database is opened.
    const pending = applyPendingRestore(layout.root, join(layout.root, 'quot3.db'))
    if (pending.applied) log.warn('Applied a staged change to the database file', { action: pending.applied })
    if (pending.error) log.error('Could not apply the staged restore / reset', { error: pending.error })
    const wipeStaged = pending.applied === 'wipe'
    const dbh = openDatabase({
      file: join(layout.root, 'quot3.db'),
      migrationsDir: runtimePaths.migrationsDir,
      backupsDir: layout.backups,
      log
    })
    startup.mark('db_open')
    const settings = createSettingsService(createSettingsRepo(dbh.sqlite), { writable: dbh.writable })
    // Phase 61: the audit log service (bill create / edit / delete / restore, backup restore / reset / import, crash recovery; older writers keep their own inserts).
    const audit = createAuditService(
      { repo: createAuditRepo(dbh.sqlite), branchId: () => (dbh.writable ? getLocalBranch(dbh.sqlite).id : null), retention: () => settings.get('audit.retentionDays'), log },
      { writable: dbh.writable }
    )
    if (pending.applied && pending.applied !== 'wipe') audit.record({ entity: 'backup', action: pending.applied, detail: { staged: true } })
    // Phase 90: a staged Start fresh finishes here (data clear for Level 1, PO restart number for both). Never queued for sync.
    if (wipeStaged && dbh.writable) {
      const w = applyPendingWipeData(dbh.sqlite, layout.root)
      if (w.applied) { log.warn('Start fresh applied', { level: w.applied.level, poStart: w.applied.poStart }); audit.record({ entity: 'backup', action: 'wipe', detail: { level: w.applied.level, poStart: w.applied.poStart, cleared: w.applied.cleared } }) }
      if (w.error) log.error('Could not finish the staged Start fresh', { error: w.error })
    }
    if (started.fresh && started.notice) audit.record({ entity: 'app', action: 'crash_recovered', detail: { kind: started.notice.kind, at: started.notice.at } })
    const appSettings = createAppSettingsService({ settings, branches: createBranchRepo(dbh.sqlite), assetsDir: layout.assets, ports: createElectronSettingsPorts() }, { writable: dbh.writable })
    const partyRepo = createPartyRepo(dbh.sqlite)
    const parties = createPartyService(partyRepo, { writable: dbh.writable })
    // Phase 140b: set below, once both engines exist (everything that queues a change calls it only after start-up).
    let pushSwitch: WorkerSwitch<PushStatus>
    // Phase 140b: while the shared notebook is activated a customer's id is the same on every computer (derived from the organisation + name) and every
    // customer change is queued for sending; otherwise (no sync, or the old sync) ids are random and nothing extra is queued, exactly as before.
    const newPartyId = (nameNorm: string): string => { const org = sharedActivation.credentials()?.orgId; return org ? partyRecordId(org, nameNorm) : randomUUID() }
    const emitPartyRecords = (ids: readonly string[]): void => {
      if (!sharedActivation.isActivated()) return
      for (const id of ids) outbox.capture({ billId: id, revision: 0, op: 'upsert' })
      pushSwitch.kick()
    }
    const customers = createCustomerService(
      { parties: partyRepo, customers: createCustomerRepo(dbh.sqlite), branchId: () => (dbh.writable ? getLocalBranch(dbh.sqlite).id : null), newPartyId, emit: emitPartyRecords },
      { writable: dbh.writable }
    )
    const partyImport = createPartyImportService(
      { parties: partyRepo, imports: createPartyImportRepo(dbh.sqlite), reader: createExcelSheetReader(), branchId: () => (dbh.writable ? getLocalBranch(dbh.sqlite).id : null) },
      { writable: dbh.writable }
    )
    const dashboard = createDashboardService({ repo: createDashboardRepo(dbh.sqlite), customers, lastBackup: () => latestBackupTime(layout.backups) })
    const dashboardLive = createDashboardLiveService({ http: createFetchDashHttp(), settings, log })
    const backup = createBackupService(
      { sqlite: dbh.sqlite, repo: createBackupRepo(dbh.sqlite), root: layout.root, backupsDir: layout.backups, schemaVersion: dbh.schemaVersion, ports: createElectronBackupPorts(), log },
      { writable: dbh.writable, audit: audit.record }
    )
    // Phase 50 / 275: surplus backups are pruned first (newest 3 automatic, newest 3 per safety kind, manual never), then the first launch of the day makes an automatic backup; never blocks start-up.
    void backup.autoIfDue().catch((err) => log.warn('Automatic backup failed', { err }))
    // Phase 52: license activation + branch registration (sync itself stays off; nothing here contacts Supabase at start-up).
    const license = createLicenseService(
      { sync: createSyncStateRepo(dbh.sqlite), branches: createBranchRepo(dbh.sqlite), secrets: createElectronSecretStore(), makeTransport: (c) => new SupabaseTransport(c), log },
      { writable: dbh.writable }
    )
    // Phase 140b: the shared notebook (v2). Its keys are `shared.*`, so it can sit beside the old sync until the cutover is done.
    const syncState = createSyncStateRepo(dbh.sqlite)
    const makeSharedTransport = (c: { url: string; anonKey: string }): SupabaseSharedTransport => new SupabaseSharedTransport(c)
    // Phase 267 (M24): silent re-credential. The activation asks the master ONCE (device token, 60 s gap) when the seat password stops working;
    // the master service is built right after it, so the two are tied together through these late-bound refs.
    const masterRefs: { svc: ReturnType<typeof createMasterService> | null; store: ReturnType<typeof createMasterStore> | null } = { svc: null, store: null }
    // Version 0.1.84: "connect with a seat code" on the exe. The shared-sync service is built further down, so it is reached through this late-bound ref.
    const sharedSyncRef: { svc: ReturnType<typeof createSharedSyncService> | null } = { svc: null }
    const sharedActivation = createSharedActivation(
      {
        sync: syncState, branches: createBranchRepo(dbh.sqlite), secrets: createElectronSecretStore(), makeTransport: makeSharedTransport, log,
        recredential: {
          hasDeviceToken: () => masterRefs.store?.link() != null,
          refresh: async () => (masterRefs.svc ? masterRefs.svc.refreshCredentials() : { ok: false as const, code: 'Q3M04', message: '' })
        }
      },
      { writable: dbh.writable }
    )
    // Phase 263 (M24): the master client. Built here; the `master:*` channels call it, and since Phase 267 the shared-sync sign-in does (auth_failed only).
    const masterSecrets = createElectronSecretStore()
    const masterStore = createMasterStore({ kv: syncState, secrets: masterSecrets })
    masterRefs.store = masterStore
    // Phase 270 (M24): the company profile (company default from the master + this PC's overrides). Built before the master service because that service hands it the downloaded profile.
    const companyProfile = createCompanyProfileService({ settings, app: appSettings, assetsDir: layout.assets, master: () => masterRefs.svc, encodePng: encodeLogoPng, log, writable: dbh.writable })
    appSettings.setDecorator(companyProfile.decorate)
    const masterSvc = createMasterService({
      // Version 0.1.84: only ever reached on a computer that is NOT signed in (redeemBlocked refuses otherwise, before the master is called).
      redeemBlocked: () => (sharedActivation.isActivated() || license.isActivated() ? 'This computer is already signed in to sync, so it was left as it is. To connect with a code, sign out of sync here first.' : null),
      applyBundle: async (b, o) => {
        if (!sharedSyncRef.svc) throw new AppError('IO_ERROR', 'Sync is not ready yet. Try again in a moment.')
        if (sharedActivation.isActivated() || license.isActivated()) throw new AppError('VALIDATION', 'This computer is already signed in to sync.')
        const branchName = (o?.branchName ?? '').trim()
        const poPrefix = (o?.poPrefix ?? '').trim()
        if (branchName === '' || poPrefix === '') throw new AppError('VALIDATION', 'Type a branch name and a PO prefix for this computer.')
        await sharedSyncRef.svc.activate({ supabaseUrl: b.supabaseUrl, anonKey: b.anonKey, licenseKey: b.license, email: b.seat.email, password: b.seat.password, branchName, poPrefix })
      },
      applyProfile: (p) => companyProfile.applyProfile(p),
      afterLink: () => companyProfile.publishLocal(),
      client: createMasterClient({ url: MASTER_URL, anon: MASTER_ANON, fetchImpl: (u, i) => fetch(u, i), log }),
      store: masterStore,
      applyCredentials: async (r) => { if (r.seat.password !== null) sharedActivation.storeSeatPassword(r.seat.password, r.seat.email) },
      config: { url: MASTER_URL, anon: MASTER_ANON },
      company: {
        credentials: () => { const c = sharedActivation.credentials(); return c ? { url: c.url, anonKey: c.anonKey, license: c.license } : null },
        accessToken: async () => {
          if (!sharedActivation.isActivated()) return null
          await sharedActivation.connect() // refreshes the stored session when it is old
          const blob = syncState.get(SHARED_KEYS.sessionBlob)
          return blob ? (JSON.parse(masterSecrets.decrypt(blob)) as { accessToken?: string }).accessToken ?? null : null
        }
      },
      appVersion: app.getVersion(), deviceLabel: () => hostname().slice(0, 40), newReqId: () => randomUUID(), log
    })
    masterRefs.svc = masterSvc
    // Phase 58: new-branch bootstrap = merge a backup from another branch (never a restore; the license and keys here are untouched).
    const bootstrap = createBootstrapService(
      {
        repo: createBootstrapRepo(dbh.sqlite), branches: createBranchRepo(dbh.sqlite), backupsDir: layout.backups, schemaVersion: dbh.schemaVersion,
        safetyBackup: async () => (await backup.create('manual')).file, isActivated: () => license.isActivated() || sharedActivation.isActivated(), log
      },
      { writable: dbh.writable }
    )
    // Phase 54: every bill save / delete / restore records one outbox row inside its own transaction (only while a license is activated).
    const outbox = createOutbox({ repo: createOutboxRepo(dbh.sqlite), capturing: () => license.isActivated() || sharedActivation.isActivated() })
    const capture = (i: { billId: string; revision: number; op?: 'upsert' | 'delete' }): void => { outbox.capture({ billId: i.billId, revision: i.revision, op: i.op ?? 'upsert' }); pushSwitch.kick() }
    const billRepo = createBillRepo(dbh.sqlite)
    // Phase 111: owner item rules. Every local rule change (save / remove / undo) records one outbox row inside its own transaction, like a bill
    // (id = the rule's id, revision 0); the push worker sends it as an `item_rule` snapshot. Rules received from other branches never come back out.
    const itemRules = createItemRulesRepo(dbh.sqlite, { onChange: (r) => { outbox.capture({ billId: r.id, revision: ITEM_RULE_REVISION, op: r.deletedAt ? 'delete' : 'upsert' }); pushSwitch.kick() } })
    // Phase 241 (M23): the Price List repo is built ONCE and shared by the service, the legacy import and the sync. Every local change (and every child
    // a delete / restore of a tab or category touched) records one outbox row inside its own write (id = the record id, revision 0); records received
    // from other PCs go through `applyRemote` and never come back out.
    const priceRepo = createPriceListRepo(dbh.sqlite, { onChange: (cs) => { for (const c of cs) outbox.capture({ billId: c.id, revision: PRICE_REVISION, op: c.deleted ? 'delete' : 'upsert' }); pushSwitch.kick() } })
    // Phase 55: the push worker sends captured changes (encrypted, one copy per other branch) every 15 s and shortly after a save. Idle while sync is not activated.
    const pushWorker = createPushWorker(
      { outbox: outbox.repo, bills: billRepo, itemRules, credentials: () => license.credentials(), encryptionKey: () => license.encryptionKey(), recipients: () => license.recipients(), makeTransport: (c) => new SupabaseTransport(c), log, progress: (p) => { broadcast('sync:progress', p) } }
    )
    app.on('will-quit', () => pushWorker.stop())
    // Phase 56: the pull worker brings in changes from other branches (every 30 s). It never touches the bill open in the editor.
    const remoteRepo = createRemoteApplyRepo(dbh.sqlite)
    const remote = createRemoteApplier({
      repo: remoteRepo, sync: syncState, localBranchId: () => getLocalBranch(dbh.sqlite).id, log,
      emit: (channel, payload) => { broadcast(channel, payload) }
    })
    // Phase 87: one-time repair - bills received before parties were created on receive get linked by exact normalised name.
    try {
      if (dbh.writable && syncState.get('sync.partiesRelinked') === undefined) {
        const r = remote.relinkParties()
        syncState.set('sync.partiesRelinked', '1')
        if (r.linked > 0) log.info('Linked received bills to parties', r)
      }
    } catch (e) { log.warn('Could not relink received bills to parties', { err: e instanceof Error ? e.message : String(e) }) }
    const pullWorker = createPullWorker({
      sync: syncState, repo: remoteRepo, applier: remote, itemRules: createItemRuleApplier({ rules: itemRules, localBranchId: () => getLocalBranch(dbh.sqlite).id, log }), credentials: () => license.credentials(), encryptionKey: () => license.encryptionKey(),
      makeTransport: (c) => new SupabaseTransport(c), emit: (channel, payload) => { broadcast(channel, payload) }, log,
      progress: (p) => { broadcast('sync:progress', p) }
    })
    app.on('will-quit', () => pullWorker.stop())
    // Phase 133: set-aside records (needs a newer app) cannot be edited or deleted locally.
    const syncRecords = createSyncRecordRepo(dbh.sqlite)
    const send = (channel: string, payload: unknown): void => { broadcast(channel, payload) }
    const sharedOn = (): boolean => sharedActivation.isActivated()
    const sharedClockOffset = (): number | null => readClock(syncState).offsetMs

    // Phase 140b: the shared-notebook engine (Phases 132-138), built once and left idle until this computer signs in. Same assembly as the Phase 135 test harness.
    let knownBranches: readonly SharedBranch[] = []
    let heldRef: ReturnType<typeof createHeldService> | null = null
    const sharedApplier = createRecordApplierV2(
      {
        repo: remoteRepo, bills: billRepo, outbox: outbox.repo, itemRules, priceList: priceRepo, localBranchId: () => getLocalBranch(dbh.sqlite).id, branches: () => knownBranches,
        isAside: (k, r) => syncRecords.isAside(k, r), isOpen: (b) => heldRef?.isOpen(b) ?? false,
        onBillChanged: (id) => send('bills:remoteChanged', { id, held: false }),
        rememberBase: (kind, recId, version, hash, serverSeq) => syncRecords.putState({ kind, recId, baseVersion: version, baseHash: hash, serverSeq, syncedAt: new Date().toISOString() }),
        log
      },
      { newId: () => randomUUID() }
    )
    const sharedHeld = createHeldService({ records: syncRecords, sync: syncState, applier: sharedApplier, offsetMs: sharedClockOffset, onLoaded: (id) => send('bills:remoteChanged', { id, held: false }) })
    heldRef = sharedHeld
    const sharedAside = createAsideService({ repo: syncRecords, apply: createAsideApply({ applier: sharedApplier, records: syncRecords, offsetMs: sharedClockOffset }) })
    const connectShared = (): ReturnType<typeof sharedActivation.connect> => sharedActivation.connect()
    let rightsAuto: ((afterRefused: boolean) => void) | null = null // set once the rights service exists (Phase 255)
    // Phase 323: set when FinTray starts (below). FinTray uses the SAME outbox, push worker and pull round as everything else.
    let fintraySync: FintraySync | null = null
    const pushV2 = createPushWorkerV2({
      fintray: {
        encode: (id, o) => { if (!fintraySync) throw new Error('FinTray is not running.'); return fintraySync.encode(id, o) },
        sent: (id, seq) => fintraySync?.sent(id, seq), refused: (k, id) => fintraySync?.refused(k, id)
      },
      outbox: outbox.repo, bills: billRepo, revisions: remoteRepo, itemRules, parties: partyRepo, priceList: priceRepo, records: syncRecords, sync: syncState, connect: connectShared,
      appVer: app.getVersion(), newId: () => randomUUID(), log, progress: (p) => { send('sync:progress', p) },
      onRun: (r) => rightsAuto?.(r.refused > 0) // Phase 255: re-read the Price List rights each cycle / after a refusal
    })
    const pullV2 = createPullWorkerV2(
      { records: syncRecords, sync: syncState, aside: sharedAside, retryAside: () => sharedAside.retryAside(), applier: sharedApplier, connect: connectShared, setBranches: (l) => { knownBranches = l }, log, progress: (p) => { send('sync:progress', p) }, after: async (ctx) => { await fintraySync?.pull(ctx) } },
      { pollMs: SHARED_POLL_MS }
    )
    const compareV2 = singleFlightCompare(createCompareService({
      records: syncRecords, sync: syncState, connect: connectShared, log, progress: (p) => { send('sync:progress', p) },
      sources: createLocalCompareSources({ bills: billRepo, heads: () => remoteRepo.heads(), outbox: outbox.repo, itemRules, parties: partyRepo, priceList: priceRepo, appVer: app.getVersion() })
    }))
    // Phase 171: the theme service is built here (not at registerIpc) so theme sharing can share the doorbell and the shared-notebook connection.
    const themeServiceRef = createThemeService({ dir: layout.themes, log, settings, openPath: (d) => shell.openPath(d), applyTitleBar: (o) => { if (process.platform === 'win32') for (const w of windows) if (!w.isDestroyed()) w.setTitleBarOverlay(o) } })
    const themeShareRef = createThemeShare({
      themes: themeServiceRef, sync: syncState, settings, connect: async () => { const c = await connectShared(); return { transport: c.transport, creds: c.creds } },
      isSignedIn: sharedOn, appVer: app.getVersion(), log, onChanged: () => send('themes:changed', {})
    })
    themeShareRef.start()
    const doorbell = createDoorbell({ connect: async () => ({ transport: (await sharedActivation.connect()).transport }), orgId: () => sharedActivation.credentials()?.orgId ?? null, kick: () => { pullV2.kick(); themeShareRef.kick(); rightsAuto?.(true) /* Phase 256: a ring may be a rights change; re-read (10 s throttle) */ }, log })
    app.on('will-quit', () => { pushV2.stop(); pullV2.stop(); doorbell.stop(); themeShareRef.stop() })
    // One push and one pull as far as the manager is concerned: v1 until the shared notebook is activated, v2 afterwards.
    pushSwitch = createWorkerSwitch<PushStatus>({
      v1: pushWorker, v2: pushV2, useV2: sharedOn,
      status: (v2) => { if (!v2) return pushWorker.status(); const st = pushV2.status(); return { ...st, block: st.block as PushStatus['block'] } }
    })
    const pullSwitch = createWorkerSwitch<PullStatus>({
      v1: pullWorker, v2: pullV2, useV2: sharedOn, onV2Start: () => doorbell.start(), onV2Stop: () => doorbell.stop(),
      status: (v2) => {
        if (!v2) return pullWorker.status()
        const st = pullV2.status()
        return {
          running: st.running, block: st.block as PullStatus['block'], consecutiveFailures: st.consecutiveFailures, nextDelayMs: st.nextDelayMs, lastRunAt: st.lastRunAt,
          lastSuccessAt: st.lastSuccessAt, lastError: st.lastError, appliedTotal: st.appliedTotal, cursor: st.cursor, unacked: 0, skipped: [], held: sharedHeld.list()
        }
      }
    })
    // The editor's open bill, held changes and conflicts: the shared notebook's own services once it is activated, the old ones before.
    const remoteFacade: RemoteApplier = {
      ...remote,
      setOpenBill: (id) => { remote.setOpenBill(id); sharedHeld.setOpenBill(id) },
      openBill: () => (sharedOn() ? sharedHeld.openBill() : remote.openBill()),
      held: () => (sharedOn() ? sharedHeld.list() : remote.held()),
      conflicts: () => (sharedOn() ? [] : remote.conflicts()),
      resolve: (id, choice) => (sharedOn() ? sharedHeld.resolve(id, choice) : remote.resolve(id, choice))
    }
    // Phase 59: the manager owns start / stop of both workers (the owner's on / off switch), the status the UI shows and Retry.
    const syncManager = createSyncManager(
      {
        license, sync: syncState, push: pushSwitch, pull: pullSwitch, outbox, remote: remoteFacade, asideCounts: () => sharedAside.countsByKind(), asideFailedBills: () => sharedAside.failedBills(),
        shared: {
          isActivated: sharedOn,
          compareNeeded: () => compareV2.needed(),
          extra: () => {
            const blocks: string[] = [pushV2.status().block, pullV2.status().block]
            const clock = sharedClockOffset()
            return { live: doorbell.status().mode === 'live', serverPaused: blocks.includes('paused'), signedOut: blocks.includes('auth'), ...(clock !== null ? { clockOffsetMs: clock } : {}) }
          }
        },
        emit: send, log
      },
      { writable: dbh.writable }
    )
    syncManager.start()
    const stopSyncWatch = syncManager.watch()
    app.on('will-quit', () => { stopSyncWatch(); syncManager.stop() })
    const sharedEngine = {
      start: () => syncManager.start(),
      stop: () => syncManager.stop(),
      afterCompare: () => { syncManager.start(); pushSwitch.kick(); pullSwitch.kick() }
    }
    // Phase 140: the move from the old sync. Step 1 stops the v1 workers (after a forced backup), step 3 is the first compare, step 4 the customer unify.
    const branchRepo = createBranchRepo(dbh.sqlite)
    const cutover = createCutoverService(
      {
        sync: syncState, backup: { create: (k) => backup.create(k) }, stopV1: () => syncManager.suspend(), v2: sharedActivation, compare: compareV2,
        customers: { unify: () => customers.unify() }, afterCompare: sharedEngine.afterCompare,
        audit: (a) => branchRepo.audit({ at: new Date().toISOString(), branchId: dbh.writable ? getLocalBranch(dbh.sqlite).id : null, entity: a.entity, entityId: a.entityId, action: a.action, detailJson: a.detailJson }),
        log
      },
      { writable: dbh.writable }
    )
    const sharedSync = createSharedSyncService({
      activation: sharedActivation,
      branches: createSharedBranches({ activation: sharedActivation, sync: syncState, makeTransport: makeSharedTransport, log }),
      compare: compareV2, engine: sharedEngine, cutoverNeeded: () => cutover.status().needed, log
    })
    sharedSyncRef.svc = sharedSync
    if (dbh.writable && sharedOn()) {
      // After an app update a set-aside record may be readable now; a compare that was cut short (the app closed) carries on by itself (outside the cutover wizard).
      try { sharedAside.retryAside() } catch (e) { log.warn('Could not retry the set-aside records', { error: e instanceof Error ? e.message : String(e) }) }
      if (compareV2.needed() && !cutover.status().needed) void sharedSync.compare().catch((e) => log.warn('The first compare did not finish', { error: e instanceof Error ? e.message : String(e) }))
    }
    const bills = createBillService({ sqlite: dbh.sqlite, bills: billRepo, parties: partyRepo }, { writable: dbh.writable, outbox: capture, audit: audit.record, roundOff: () => readRoundOffSetting(settings.getAll()), isAside: (id) => syncRecords.isAside('bill', id), newPartyId, partyCreated: (id) => emitPartyRecords([id]) })
    const revisions = createRevisionService({ bills: billRepo })
    const history = createHistoryService(createHistoryRepo(dbh.sqlite))
    // Phase 110: the Items read model (read-only over bills; owner rules from Phase 109).
    const items = createItemsService({
      repo: createItemsRepo(dbh.sqlite),
      rules: () => itemRules.list(),
      // Phase 113: owner decisions are Item rules (synced like any rule); a read-only database refuses them.
      ruleOps: dbh.writable
        ? {
            save: (i, at) => ({ changed: itemRules.save(i, { at, branchId: getLocalBranch(dbh.sqlite).id }).changed }),
            undoLast: (at) => itemRules.undoLast({ at, branchId: getLocalBranch(dbh.sqlite).id }) !== null,
            hasUndo: () => itemRules.lastDecision() !== null
          }
        : undefined
    })
    // Phase 242 (M23): who may edit the Price List on this PC (cached rights; no sync = full rights).
    const seatNoNow = (): number | null => { const n = Number(syncState.get(SHARED_KEYS.seatNo)); return sharedActivation.isActivated() && Number.isInteger(n) && n > 0 ? n : null }
    const priceRights = createPriceRightsService({ sync: syncState, syncActive: () => sharedActivation.isActivated(), seatNo: seatNoNow, connect: connectShared, log })
    // Phase 286 (M25): per-phone rights (seat 1 reads and sets; the desktop itself is never restricted).
    const seatRights = createSeatRightsService({ sync: syncState, syncActive: () => sharedActivation.isActivated(), seatNo: seatNoNow, connect: connectShared, log })
    rightsAuto = (afterRefused) => { void priceRights.auto(afterRefused).catch(() => undefined) }
    // Phase 236 (M23): the Price List storage; Phase 242 adds the seat number and the local rights guard.
    const priceList = createPriceListService(
      { repo: priceRepo, logRepo: createPriceLogRepo(dbh.sqlite), branchId: () => (dbh.writable ? getLocalBranch(dbh.sqlite).id : null) },
      {
        writable: dbh.writable,
        seatNo: seatNoNow,
        rights: () => priceRights.own(),
        defaultColumns: () => settings.getAll()[PRICELIST_KEYS.defaultColumns],
        logRetentionDays: () => readPriceListSettings(settings.getAll()).logRetentionDays,
        backupBefore: () => backup.create('pre-wipe')
      }
    )
    // Phase 237 (M23): the legacy inventory import (read-only source, `pre-import` backup, one transaction).
    const priceImport = createPriceListImportService(
      { repo: priceRepo, logRepo: createPriceLogRepo(dbh.sqlite), branchId: () => (dbh.writable ? getLocalBranch(dbh.sqlite).id : null), tiers: () => priceList.tree().tiers, readLegacy: readLegacyInventory, backup: { create: (k) => backup.create(k) } },
      { writable: dbh.writable, seatNo: seatNoNow, rights: () => priceRights.own() }
    )
    // Phase 243 (M23): the activity list. Shared sync on = the server log, seat 1 only; otherwise this PC's own log (this PC counts as main [A]).
    const priceActivity = createPriceActivityService({
      local: priceList, syncActive: () => sharedActivation.isActivated(), seatNo: seatNoNow, connect: connectShared, log,
      settings: () => { const p = readPriceListSettings(settings.getAll()); return { logVisible: p.logVisible, logRetentionDays: p.logRetentionDays } }
    })
    void priceActivity.trimServer()
    if (dbh.writable) { try { priceList.trimLog() } catch (e) { log.warn('The Price List log could not be trimmed', { error: e instanceof Error ? e.message : String(e) }) } }
    // Phase 86: the legacy-bill import (Phase 85 service). Deletes made by `undo` reach the outbox like any delete; the bulk enqueue on import is Phase 88.
    const legacyImport = createLegacyImportService(
      { sqlite: dbh.sqlite, repo: createLegacyImportRepo(dbh.sqlite), bills: billRepo, backup: { create: (k) => backup.create(k) }, logsDir: layout.logs, log },
      { writable: dbh.writable, audit: audit.record, outbox: capture, outboxMany: (l) => { outbox.captureMany(l); pushSwitch.kick() } }
    )
    // Phase 160: the legacy folder watcher (OFF until the owner turns it on in Settings). Writes go only through the Phase 159 engine,
    // which uses the normal bill write path (`capture` feeds the sync outbox). The tray / login item is Phase 161, its Settings section Phase 162.
    const legacyWatchRepo = createLegacyWatchRepo(dbh.sqlite)
    const legacyWatchApply = createLegacyWatchApply(
      { sqlite: dbh.sqlite, repo: legacyWatchRepo, importRepo: createLegacyImportRepo(dbh.sqlite), bills: billRepo, backup: { create: (k) => backup.create(k) }, log },
      { writable: dbh.writable, audit: audit.record, outbox: capture }
    )
    const legacyWatch = createLegacyWatchService({
      apply: legacyWatchApply,
      repo: legacyWatchRepo,
      settings,
      syncOn: () => { const o = syncManager.overview(); return o.activated && o.enabled },
      log
    })
    if (dbh.writable) legacyWatch.start()
    app.on('will-quit', () => legacyWatch.stop())
    // Phase 161: background mode (login item, tray, wake rescan). Both switches are OFF by default; the Settings section is Phase 162.
    const trayIcon = resolveAppIcon({ resourcesPath: process.resourcesPath, appPath: app.getAppPath(), platform: process.platform })
    // Phase 320 (M27): FinTray inside the exe. Its own database (`fintray.db`), settings file, vault and second tray icon. If its database
    // cannot be opened (for example it was made by a newer Quot3), FinTray stays off and Quot3 itself is unaffected.
    let fintray: FintrayService | null = null
    try {
      const fdb = openFintrayDb(join(layout.root, 'fintray.db'))
      const cards = createAlertCardManager({ preloadPath: join(__dirname, '../preload/fintrayCard.js'), onClick: (c) => fintray?.cardClicked(c) })
      const fintrayConfig = createFintrayConfigStore({ file: join(layout.root, 'fintray-config.json') })
      const engine = createFintraySync({
        db: fdb,
        share: () => fintrayConfig.get().sync.share,
        mailUser: () => fintrayConfig.get().mail.user,
        orgId: () => (sharedActivation.isActivated() ? (sharedActivation.credentials()?.orgId ?? null) : null),
        outbox: outbox.repo, records: syncRecords, kickPush: () => pushSwitch.kick(), offsetMs: sharedClockOffset, appVer: app.getVersion(),
        onApplied: (ids) => broadcast('fintray:txn-new', { ids }),
        log: (event, data) => log.info(`FinTray ${event}`, data)
      })
      fintraySync = engine
      const fintrayVault = createFintrayVault({ file: join(layout.root, 'fintray-vault.json'), secrets: createElectronSecretStore() })
      // Phase 326 (M27-13): token list / prune go through the shared notebook's connection (SQL 26). No tokens, keys or bodies are logged.
      const pushTokens: PushTokenStore = {
        async list() {
          if (!sharedActivation.isActivated()) return []
          const c = await connectShared()
          const t = c.transport as unknown as Partial<PushTokenCalls>
          return typeof t.pushTokenList === 'function' ? t.pushTokenList({ license: c.creds.license }) : []
        },
        async prune(tokens) {
          if (!sharedActivation.isActivated() || tokens.length === 0) return
          const c = await connectShared()
          const t = c.transport as unknown as Partial<PushTokenCalls>
          if (typeof t.pushTokenPrune === 'function') await t.pushTokenPrune({ license: c.creds.license, tokens })
        }
      }
      const pushSender = createPushSender({
        settings: () => fintrayConfig.get().push,
        keyText: () => fintrayVault.get('fcmKey'),
        tokens: pushTokens,
        http: fetchHttpPort(),
        log: (event, data) => log.info(`FinTray ${event}`, data)
      })
      fintray = createFintrayService({
        push: pushSender,
        sync: { engine, run: async () => { if (!sharedActivation.isActivated()) return; const c = await connectShared(); await engine.pull({ transport: c.transport, creds: c.creds, offsetMs: sharedClockOffset() }) } },
        db: fdb,
        config: fintrayConfig,
        vault: fintrayVault,
        rulesFile: join(layout.root, 'fintray-rules.json'),
        backupDir: (s) => (s.backup.dir || join(layout.backups, 'fintray')),
        defaultImportFolder: () => join(process.env['LOCALAPPDATA'] ?? app.getPath('appData'), 'FinTray'),
        dataDir: layout.root,
        appVersion: app.getVersion(),
        ports: createElectronFintrayPorts({ iconPath: trayIcon, cards, showQuot3: showOrOpenWindow, emit: (c, p) => broadcast(c, p), parent: () => BrowserWindow.getFocusedWindow() ?? [...windows][0] ?? null }),
        applyBackground: () => background?.apply(),
        log: (event, data) => log.info(`FinTray ${event}`, data)
      })
      app.on('will-quit', () => { void fintray?.stop(); try { fdb.close() } catch { /* closing */ } })
    } catch (err) {
      log.warn('FinTray could not start; the rest of Quot3 is not affected', { error: err instanceof Error ? err.name : 'unknown' })
    }
    background = createBackgroundService({
      settings,
      force: () => fintray?.backgroundForce() ?? { keepRunning: false, startWithWindows: false },
      onWake: () => fintray?.wake('resume'),
      ports: createElectronBackgroundPorts(trayIcon, showOrOpenWindow),
      watch: legacyWatch,
      openWindow: showOrOpenWindow,
      quit: () => { explicitQuit = true; app.quit() },
      loginItemSupported: process.platform === 'win32' && app.isPackaged,
      log
    })
    background.start()
    void fintray?.start().then(() => background?.apply())
    app.on('will-quit', () => background?.stop())
    const hiddenStart = shouldStartHidden({ argv: process.argv, keepRunning: background.settings().keepRunning, platform: process.platform })
    // Changing a background.* or legacyWatch.* setting applies at once (login item, tray, tray menu).
    // Phase 230 (M22): set once the AI service exists; turning `ai.enabled` on or off calls it (stops the worker when off, starts indexing when on).
    let aiApply: (() => void) | null = null
    let aiDiag: (() => string) | null = null
    const settingsForIpc: typeof settings = { ...settings, set: (k, v) => { settings.set(k, v); if (k.startsWith('background.') || k.startsWith('legacyWatch.')) background?.apply(); if (k === 'ai.enabled') { try { aiApply?.() } catch (e) { log.warn('AI apply failed', { error: String(e) }) } } } }
    const drafts = createDraftService(createDraftRepo(dbh.sqlite), {
      writable: dbh.writable,
      branchId: () => (dbh.writable ? getLocalBranch(dbh.sqlite).id : null)
    })
    const trash = createTrashService(
      { repo: createTrashRepo(dbh.sqlite), branchId: () => (dbh.writable ? getLocalBranch(dbh.sqlite).id : null) },
      { writable: dbh.writable, retention: () => settings.get('trash.retentionDays'), outbox: capture, audit: audit.record }
    )
    if (dbh.writable) {
      // Phase 43: bills in Recently deleted for longer than the retention (30 days) are purged, with ONE audit row.
      try {
        const purged = trash.autoPurge()
        if (purged > 0) log.info('Purged old deleted bills', { purged })
      } catch (err) {
        log.warn('Trash auto-purge failed', { err })
      }
      // Phase 61: activity-log rows older than the retention (default 365 days) go, with ONE audit row.
      try {
        const removed = audit.purgeOld()
        if (removed > 0) log.info('Removed old activity log entries', { removed })
      } catch (err) {
        log.warn('Activity log sweep failed', { err })
      }
      // Phase 29: drafts untouched for more than 14 days go (with an audit row) before the rest are offered for recovery.
      try {
        const removed = drafts.cleanupStale()
        if (removed > 0) log.info('Removed stale drafts', { removed })
      } catch (err) {
        log.warn('Draft cleanup failed', { err })
      }
    }
    if (isDev && dbh.writable) {
      const seeded = parties.seedSamples()
      if (seeded > 0) log.info('Seeded sample parties (dev, empty table)', { seeded })
      // Phase 32: opt-in only (QUOT3_SEED_HISTORY=1), and only into a database with no bills at all.
      if (process.env['QUOT3_SEED_HISTORY'] === '1') {
        try {
          const n = seedHistoricalBills(bills, dbh.sqlite)
          if (n > 0) log.info('Seeded historical bills (dev, no bills yet)', { n })
        } catch (err) {
          log.warn('Historical bill seed failed', { err })
        }
      }
    }
    app.on('will-quit', () => dbh.close())
    const diagnostics = createDiagnosticsService({
      logsDir: layout.logs, home: homedir(), log, state: crashState,
      versions: { version: app.getVersion(), electron: process.versions.electron ?? '', chrome: process.versions.chrome ?? '', node: process.versions.node, dev: isDev },
      os: { platform: platform(), release: release(), arch: arch() },
      db: () => ({ schemaVersion: dbh.schemaVersion, writable: dbh.writable, counts: createDiagnosticsRepo(dbh.sqlite).counts() }),
      sync: () => ({ activated: license.isActivated() || sharedActivation.isActivated(), mode: syncManager.overview().mode }),
      ai: () => aiDiag?.() ?? '',
      writeClipboard: (t) => clipboard.writeText(t)
    })
    // Phase 71: the image service owns the warm hidden window and the content-hash PNG cache; it is warmed once the app is up and disposed on quit.
    const imageService = createImageService({
      print: { resolveOutput: (r) => printService.resolveOutput(r) },
      port: createElectronImagePort(log),
      getScale: () => readImageScale(settings.getAll()), // Phase 72: Settings > Image quality
      log,
      // Dev flag: QUOT3_IMAGE_DEBUG=1 also writes every copied PNG to the temp folder for inspection.
      debugWrite: process.env.QUOT3_IMAGE_DEBUG === '1' ? (png) => { const f = join(app.getPath('temp'), `quot3-image-${Date.now()}.png`); writeFileSync(f, png); return f } : undefined
    })
    app.on('will-quit', () => imageService.dispose())
    setTimeout(() => imageService.warm(), 1500) // after first paint, so start-up is not slowed
    const printService = createPrintService({ port: createElectronPrintPort(), files: createElectronPdfFiles(), settings, logoDataUrl: appSettings.logoDataUrl, effectiveCompany: () => companyProfile.effective(), resourcesRoot: runtimePaths.resourcesRoot, log })
    // Phase 62: updates. Checks run in the background; the install only ever starts from the owner's click (and is refused while a bill is unsaved).
    const updates = createUpdateService({
      port: createElectronUpdaterPort(), settings, version: app.getVersion(), packaged: app.isPackaged, log,
      emit: (channel, payload) => { broadcast(channel, payload) },
      prepareInstall: () => { quitConfirmed = true },
      // 0.1.5 choose app version: GitHub release list, a 'pre-rollback' backup before the install, and the database's own format number.
      releases: createGithubReleaseFeed(), backup: { create: () => backup.create('pre-rollback') }, dbSchema: () => Math.max(dbh.openedVersion, dbh.schemaVersion),
      audit: audit.record
    })
    updates.start()
    app.on('will-quit', () => updates.stop())
    installSessionSecurity(isDev)
    // Phase 198: the read-only games host (nothing is listed until Phase 199 adds games; no network is ever used for games).
    const gamesRoot = join(runtimePaths.resourcesRoot, 'games')
    const gameCatalog = createGameCatalog({ gamesRoot, warn: (m, extra) => log.warn(m, extra as Record<string, unknown>) })
    installGameHost({ gamesRoot, frameAncestors: devUrl ? new URL(devUrl).origin : 'file:', warn: (m, extra) => log.warn(m, extra as Record<string, unknown>) })
    // Phase 223 (M22): the local AI service. Nothing is spawned until `ai.enabled` is on AND something asks for an embedding (the worker loads lazily).
    const aiModelRoot = join(runtimePaths.resourcesRoot, modelDir(DEFAULT_MODEL))
    const aiService = createAiService({
      model: DEFAULT_MODEL,
      modelRoot: aiModelRoot,
      modelPresent: () => modelFilesPresent(DEFAULT_MODEL, aiModelRoot),
      spawn: createUtilitySpawner(join(__dirname, 'embedWorker.js')),
      isEnabled: () => settings.get('ai.enabled') === true,
      log: (m, extra) => log.warn(m, extra as Record<string, unknown>)
    })
    app.on('will-quit', () => aiService.shutdown())
    // Phase 225: party purchase-history suggestions (reads bills via the items read model and the vector cache; writes nothing).
    const aiSuggest = createSuggestService({
      items, ai: aiService, vectors: createAiVectorRepo(dbh.sqlite), modelKey: modelCacheKey(DEFAULT_MODEL), threshold: DEFAULT_MODEL.thresholds.history,
      isEnabled: () => settings.get('ai.enabled') === true, log: (m, extra) => log.warn(m, extra as Record<string, unknown>)
    })
    // Phase 227: suggested group merges for the Items page (reads the items read model and cached vectors; writes nothing).
    const aiGroupSuggest = createGroupSuggestService({
      items, vectors: createAiVectorRepo(dbh.sqlite), modelKey: modelCacheKey(DEFAULT_MODEL), threshold: DEFAULT_MODEL.thresholds.group,
      isOn: () => settings.get('ai.enabled') === true && settings.get('ai.itemSuggestions') === true, log: (m, extra) => log.warn(m, extra as Record<string, unknown>)
    })
    // Phase 229: plain-sentence search re-rank + bill formats (reads the items index and cached vectors; writes nothing).
    const aiSentence = createSentenceSearchService({
      items, ai: aiService, vectors: createAiVectorRepo(dbh.sqlite), modelKey: modelCacheKey(DEFAULT_MODEL), threshold: DEFAULT_MODEL.thresholds.sentence,
      isEnabled: () => settings.get('ai.enabled') === true, isRerankOn: () => settings.get('ai.enabled') === true && settings.get('ai.sentenceSearch') === true,
      log: (m, extra) => log.warn(m, extra as Record<string, unknown>)
    })
    // Phase 230 (M22): the background indexer + the Settings > AI controls. It only ever writes the vector cache. Nothing starts while `ai.enabled` is off.
    const aiRepo = createAiVectorRepo(dbh.sqlite)
    const aiModelKey = modelCacheKey(DEFAULT_MODEL)
    const aiIndexer = createIndexer({
      repo: aiRepo, names: createBillNameSource(dbh.sqlite), embed: (t, k, o) => aiService.embed(t, k, o), cancel: (g) => aiService.cancel(g),
      modelKey: aiModelKey, dim: DEFAULT_MODEL.dim, isEnabled: () => settings.get('ai.enabled') === true,
      schedule: (fn) => { const t = setTimeout(fn, 250); return () => clearTimeout(t) }, log: (m, extra) => log.warn(m, extra as Record<string, unknown>)
    })
    app.on('will-quit', () => aiIndexer.stop())
    const aiAdminState = () => {
      const status = aiService.status()
      const present = status.state !== 'notInstalled'
      return { status, progress: aiIndexer.progress(), vectors: aiRepo.count(aiModelKey), ...(present ? { modelBytes: modelFilesBytes(DEFAULT_MODEL, aiModelRoot) } : {}) }
    }
    aiDiag = () => aiDiagnosticsLine(settings.get('ai.enabled') === true, { status: aiService.status(), vectors: aiRepo.count(aiModelKey) })
    aiApply = () => {
      if (settings.get('ai.enabled') === true) { aiIndexer.resume(); aiIndexer.scan() } else { aiIndexer.pause(); aiService.shutdown() }
    }
    // A quiet start: five seconds after launch, only when AI is on, work out which item names still need a vector.
    setTimeout(() => { try { if (settings.get('ai.enabled') === true) aiIndexer.scan() } catch (e) { log.warn('AI start scan failed', { error: String(e) }) } }, 5000)
    // Phase 264 (M24): one silent adopt after start. Scheduled, never awaited, never throws; does nothing unless the master is configured, this PC has no device token and shared sync is on.
    const silentAdopt = startSilentAdopt({ master: masterSvc, sharedActive: () => sharedActivation.isActivated(), schedule: (fn, ms) => { const t = setTimeout(fn, ms); return () => clearTimeout(t) }, log })
    app.on('will-quit', () => silentAdopt.cancel())
    // Phase 270 (M24): download the company profile shortly after start and every 6 hours (only when linked; never blocks start).
    const profileHeartbeat = startProfileHeartbeat({ master: masterSvc, publishLocal: () => companyProfile.publishLocal(), schedule: (fn, ms) => { const t = setTimeout(fn, ms); return () => clearTimeout(t) }, log })
    app.on('will-quit', () => profileHeartbeat.cancel())
    registerIpc({
      ...(fintray ? { fintray } : {}),
      info: {
        version: app.getVersion(),
        dataDir: layout.root,
        platform: process.platform,
        devMode: isDev
      },
      log,
      themes: themeServiceRef,
      master: masterSvc,
      companyProfile,
      themeShare: themeShareRef,
      ai: { service: aiService, admin: {
        state: aiAdminState,
        pause: () => aiIndexer.pause(),
        resume: () => { aiIndexer.resume(); aiIndexer.scan() },
        rebuild: () => { aiIndexer.dropAll(); aiIndexer.resume(); aiIndexer.scan() },
        deleteData: () => { const n = aiIndexer.dropAll(); return { ok: true, removed: n } }
      }, suggest: aiSuggest, groupSuggest: aiGroupSuggest, sentence: aiSentence },
      games: { catalog: gameCatalog, readState: () => settings.get('games.state'), writeState: (json) => { settings.set('games.state', JSON.parse(json)) }, readShowChinese: () => settings.get('games.showChinese') },
      settings: settingsForIpc,
      appSettings,
      backup,
      wipe: createWipeService({ root: layout.root, backup: { create: (k) => backup.create(k) }, restart: () => createElectronBackupPorts().restart(), log, audit: audit.record }, { writable: dbh.writable }),
      publisher: { writeText: (t) => clipboard.writeText(t), openExternal: (u) => shell.openExternal(u) },
      bootstrap,
      license,
      audit,
      diagnostics,
      updates,
      outbox,
      syncManager,
      sharedSync,
      cutover,
      remote: remoteFacade,
      parties,
      customers,
      partyImport,
      legacyImport,
      legacyWatch,
      legacyWatchApply,
      legacyDeps: { picker: createElectronLegacyPicker(), writeText: writeReportFile, emit: (channel, payload) => { broadcast(channel, payload) } },
      filePicker: createElectronFilePicker(),
      dashboard,
      dashboardLive,
      history,
      items,
      priceList,
      priceImport: { service: priceImport, pickFile: pickLegacyInventoryFile },
      priceRights,
      seatRights,
      priceActivity,
      itemsEmit: (channel, payload) => { broadcast(channel, payload) },
      trash,
      revisions,
      bills,
      drafts,
      print: printService,
      image: imageService,
      confirmQuit: () => {
        // Phase 154: with several windows open, only the window that asked is closed; the last one quits the app.
        const w = askingToClose
        askingToClose = null
        // Phase 161: with "keep running" the last window is hidden (the tray brings it back); Quit from the tray, an update install and
        // a closed extra window behave as before.
        const act = confirmCloseAction({ keepRunning: keepRunning(), explicitQuit, windowCount: windows.size })
        if (act === 'hide-window' && w && !w.isDestroyed()) {
          hiddenWindows.add(w)
          w.hide()
          return
        }
        if (act === 'close-window' && w && !w.isDestroyed()) {
          confirmedClose.add(w)
          w.close()
          return
        }
        quitConfirmed = true
        app.quit()
      },
      dbInfo: () => {
        const branch = getLocalBranch(dbh.sqlite)
        return {
          userVersion: dbh.sqlite.pragma('user_version', { simple: true }) as number,
          schemaVersion: dbh.schemaVersion,
          writable: dbh.writable,
          localBranchPrefix: branch.poPrefix,
          nextPoPreview: peekNextPoNumber(dbh.sqlite, branch.id)
        }
      },
      isTrustedSender: (url) => isTrustedUrl(url, trust)
    })
    const openWindow = (first: boolean): BrowserWindow => {
      const win = createMainWindow({
        preloadPath: join(__dirname, '../preload/index.js'),
        indexHtml: join(__dirname, '../renderer/index.html'),
        trust,
        isDev,
        log,
        iconPath: resolveAppIcon({ resourcesPath: process.resourcesPath, appPath: app.getAppPath(), platform: process.platform }),
        startHidden: first && hiddenStart
      })
      if (first && hiddenStart) hiddenWindows.add(win) // Phase 161: login-item start with keep-running: the tray opens it
      win.on('show', () => { hiddenWindows.delete(win) })
      // Windows sign-out / shutdown must not wait for the unsaved-changes guard (drafts are kept on disk).
      win.on('session-end', () => { quitConfirmed = true })
      // A further window opens slightly offset from the one in front, so it is visibly a new window.
      if (!first) {
        const front = BrowserWindow.getFocusedWindow() ?? [...windows].find((w) => !w.isDestroyed())
        if (front && !front.isMaximized() && !front.isFullScreen()) {
          const bounds = front.getBounds()
          win.setPosition(bounds.x + 32, bounds.y + 32)
        }
      }
      windows.add(win)
      if (first) {
        win.once('ready-to-show', () => startup.mark('window_shown'))
        win.webContents.once('did-finish-load', () => {
          startup.mark('page_loaded')
          log.info('Start-up timing (ms since the process started)', startup.report())
        })
        // Phase 29: once the page has loaded, tell it which unsaved bills survived the last run (it also pulls `drafts:list` on mount,
        // so whichever side is ready first wins). Phase 154: ONLY the first window is offered them; a later window would offer the
        // live drafts of the windows that are open right now.
        win.webContents.once('did-finish-load', () => {
          try {
            const recoverable = drafts.list()
            if (recoverable.length > 0) win.webContents.send('drafts:recoverable', { drafts: recoverable })
          } catch (err) {
            log.warn('Could not list recoverable drafts', { err })
          }
        })
      }
      win.on('close', (e) => {
        const wc = win.webContents
        if (quitConfirmed || confirmedClose.has(win) || wc.isDestroyed() || wc.isCrashed()) return
        e.preventDefault()
        askingToClose = win
        wc.send('app:before-quit', {})
      })
      win.on('unresponsive', () => log.warn('The window is not responding'))
      win.on('responsive', () => log.info('The window responds again'))
      win.on('closed', () => {
        windows.delete(win)
        if (askingToClose === win) askingToClose = null
      })
      return win
    }
    openWindowRef = openWindow
    openWindow(true)
    if (process.env['QUOT3_SMOKE_EXIT'] === '1') setTimeout(() => { quitConfirmed = true; app.quit() }, 2500)
  })

  app.on('window-all-closed', () => { if (windowAllClosedAction({ keepRunning: keepRunning(), quitting: quitConfirmed || explicitQuit }) === 'quit') app.quit() })
}

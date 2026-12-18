// Module swap map for the legacy build (M28-F0.1). Key = ABSOLUTE-from-repo-root source path without extension,
// value = shim path relative to the repo root. Later phases append entries (stubs 331, window 335, db 333, ...).
export const SWAP_MAP: Readonly<Record<string, string>> = {
  'src/shared/edition': 'legacy/shims/edition.ts',
  // Phase 331: FinTray (main), 8 modules
  'src/main/fintray/db/open': 'legacy/shims/stubs/fintray/dbOpen.ts',
  'src/main/fintray/service': 'legacy/shims/stubs/fintray/service.ts',
  'src/main/fintray/sync': 'legacy/shims/stubs/fintray/sync.ts',
  'src/main/fintray/push/index': 'legacy/shims/stubs/fintray/push.ts',
  'src/main/fintray/settingsStore': 'legacy/shims/stubs/fintray/settingsStore.ts',
  'src/main/fintray/vault': 'legacy/shims/stubs/fintray/vault.ts',
  'src/main/fintray/alertCard': 'legacy/shims/stubs/fintray/alertCard.ts',
  'src/main/fintray/electronPorts': 'legacy/shims/stubs/fintray/electronPorts.ts',
  // Phase 331: AI (main), 8 modules
  'src/main/ai/aiService': 'legacy/shims/stubs/ai/aiService.ts',
  'src/main/ai/suggestService': 'legacy/shims/stubs/ai/suggestService.ts',
  'src/main/ai/groupSuggestService': 'legacy/shims/stubs/ai/groupSuggestService.ts',
  'src/main/ai/sentenceSearchService': 'legacy/shims/stubs/ai/sentenceSearchService.ts',
  'src/main/ai/indexer': 'legacy/shims/stubs/ai/indexer.ts',
  'src/main/ai/spawnUtility': 'legacy/shims/stubs/ai/spawnUtility.ts',
  'src/main/ai/modelFiles': 'legacy/shims/stubs/ai/modelFiles.ts',
  'src/main/db/aiVectorRepo': 'legacy/shims/stubs/db/aiVectorRepo.ts',
  // Phase 331: games (main), 2 modules
  'src/main/games/gameProtocolElectron': 'legacy/shims/stubs/games/gameProtocolElectron.ts',
  'src/main/games/gameCatalog': 'legacy/shims/stubs/games/gameCatalog.ts',
  // Phase 331: IPC (main), 3 modules
  'src/main/ipc/ai': 'legacy/shims/stubs/ipc/ai.ts',
  'src/main/ipc/fintray': 'legacy/shims/stubs/ipc/fintray.ts',
  'src/main/ipc/games': 'legacy/shims/stubs/ipc/games.ts',
  // Phase 332: 3D / shader theme scenes (renderer), 2 modules: nothing is drawn and `three` is never imported
  'src/renderer/components/layout/BackgroundLayer': 'legacy/shims/stubs/theme/BackgroundLayer.tsx',
  'src/renderer/theme/scenes/sceneHost': 'legacy/shims/stubs/theme/sceneHost.ts',
  // Phase 333: database schema guard (M28-F7): same exports as db/migrate, refuses a database from a newer Quot3
  'src/main/db/migrate': 'legacy/shims/migrate.ts',
  // Phase 335: Windows 7 window (normal frame, no title bar overlay), its renderer strip, and the Electron 22 clipboard
  'src/main/window': 'legacy/shims/window.ts',
  'src/renderer/components/layout/TitleBar': 'legacy/shims/stubs/theme/TitleBar.tsx',
  'src/main/clipboardCompat': 'legacy/shims/clipboardCompat.ts'
}

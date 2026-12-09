import type { CapacitorConfig } from '@capacitor/cli'

/** Phase 308 (Milestone 26). FROZEN in `API_CONTRACTS.md` M26-7: `appId`, `androidScheme` and `hostname` fix the WebView origin (https://localhost).
 *  Changing any of them makes the app forget its localStorage. NEVER set `server.url` (the files are bundled; the app works offline).
 *  The `CapacitorUpdater` block is for Phase 310 (manual mode, no cloud address); it does nothing until that plugin is installed. */
const config: CapacitorConfig = {
  appId: 'app.quot3.phone',
  appName: 'Quot3',
  webDir: 'dist-app',
  android: { path: 'android', allowMixedContent: false },
  server: { androidScheme: 'https', hostname: 'localhost' },
  plugins: {
    // Phase 315 (M27-13): a push that arrives while the app is open is handled by the app itself (no system banner).
    PushNotifications: { presentationOptions: [] },
    LocalNotifications: { smallIcon: 'ic_stat_quot3' },
    CapacitorUpdater: {
      autoUpdate: false,
      resetWhenUpdate: true,
      appReadyTimeout: 20000,
      autoDeleteFailed: true,
      autoDeletePrevious: true,
      statsUrl: '',
      channelUrl: '',
      updateUrl: '',
      allowModifyUrl: false,
      httpsOnly: true
    }
  }
}

export default config

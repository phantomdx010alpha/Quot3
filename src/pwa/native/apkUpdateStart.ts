/** Real wiring of the automatic APK download for the Android app (Phase 316, M27-11). Loaded only from `webUpdate.ts` (itself lazy, native only).
 *  Builds the executor with the real installer + notification ports and the status-line store. Never throws: no installer = no auto-download, the M26 browser link still works. */
import { fetchManifest, DEFAULT_APP_FEED, type WebManifest } from './webUpdate'
import { createApkUpdater, type ApkUpdater } from './apkUpdate'
import { loadApkInstaller } from './apkInstaller'
import { loadNotifications } from './notifications'
import { setUpdateStatus } from '../platform/updateStatus'

export async function startApkUpdates(o: { installedVersionCode: () => Promise<number>; fetchFn?: typeof fetch }): Promise<ApkUpdater | null> {
  try {
    const installer = await loadApkInstaller()
    const apk = createApkUpdater({
      installer,
      notifications: loadNotifications,
      fetchManifest: (): Promise<WebManifest | null> => fetchManifest(DEFAULT_APP_FEED, o.fetchFn),
      installedVersionCode: o.installedVersionCode,
      setStatusLine: (words) => setUpdateStatus({ apkLine: words === '' ? null : words }),
      explain: (words) => setUpdateStatus({ apkLine: words }),
      onState: (s) => setUpdateStatus({ apkReady: s.s === 'ready' })
    })
    await apk.start()
    return apk
  } catch { return null }
}

/** The app-file installer port (Phase 315, Milestone 27; frozen in `API_CONTRACTS.md` M27-12). Used by Phase 316's download logic.
 *  This file imports NOTHING from Capacitor: the plugin binding is in `apkInstallerPlugin.ts`, reached only through the dynamic `import()` below
 *  and only when `isNativeApp()`. In a browser every call refuses. NOT verified on a real phone: download, resume, SHA check, the install screen. */
import { isNativeApp } from './platform'

export type ApkErrorCode = 'NO_NETWORK' | 'METERED' | 'STORAGE' | 'SIZE' | 'CANCELLED' | 'IO' | 'BAD_ARGS' | `HTTP_${number}`
export type ApkVerifyWhy = 'missing' | 'size' | 'sha' | 'package' | 'version'

export interface ApkInstallerPort {
  status(): Promise<{ online: boolean; metered: boolean; freeBytes: number; canInstall: boolean; files: { name: string; size: number; partial: boolean }[] }>
  download(o: { url: string; fileName: string; sha256: string; size: number; onlyUnmetered: boolean; resume: boolean }): Promise<{ bytes: number }>
  cancel(): Promise<void>
  verify(o: { fileName: string; sha256: string; size: number; versionCode: number }): Promise<{ ok: boolean; why?: ApkVerifyWhy }>
  /** Starts Android's own installer screen. The person always taps Install there: nothing is installed silently. */
  install(o: { fileName: string }): Promise<void>
  canRequestInstall(): Promise<{ allowed: boolean }>
  openInstallSettings(): Promise<void>
  deleteFiles(o: { keep?: string }): Promise<{ deleted: number }>
  /** `off()` removes the listener. */
  onProgress(cb: (e: { bytes: number; total: number }) => void): Promise<() => void>
}

/** Same rules as the Java side: only these names and these hosts are ever used (checked again natively). */
export const APK_FILE_NAME = /^Quot3-\d+\.\d+\.\d+\.apk$/
export const APK_ALLOWED_HOSTS: readonly string[] = ['github.com', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com']

/** True when `url` is an https address on an allowed host. */
export function isAllowedApkUrl(url: string): boolean {
  try {
    const u = new URL(url)
    return u.protocol === 'https:' && APK_ALLOWED_HOSTS.includes(u.hostname.toLowerCase())
  } catch {
    return false
  }
}

let injected: ApkInstallerPort | undefined
let loaded: Promise<ApkInstallerPort> | undefined

/** Tests only: use this port instead of loading the plugin. `undefined` restores the real loader. */
export function setApkInstallerForTests(p: ApkInstallerPort | undefined): void {
  injected = p
  loaded = undefined
}

/** The plugin port, loaded once. Rejects outside the app (a browser must never reach the plugin). */
export function loadApkInstaller(): Promise<ApkInstallerPort> {
  if (injected) return Promise.resolve(injected)
  if (!isNativeApp()) return Promise.reject(new Error('The app-file installer is only available in the Android app.'))
  loaded ??= import('./apkInstallerPlugin').then((m) => m.createApkInstaller())
  return loaded
}

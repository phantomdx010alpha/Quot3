/** Capacitor binding of `ApkInstallerPort` (Phase 315, M27-12). App only: loaded by `apkInstaller.ts` through a dynamic `import()`.
 *  The Java side is `android/app/src/main/java/app/quot3/phone/ApkInstallerPlugin.java`. NOT verified on a real phone. */
import { registerPlugin } from '@capacitor/core'
import type { ApkInstallerPort } from './apkInstaller'

interface Raw {
  status(): Promise<Awaited<ReturnType<ApkInstallerPort['status']>>>
  download(o: Parameters<ApkInstallerPort['download']>[0]): Promise<{ bytes: number }>
  cancel(): Promise<void>
  verify(o: Parameters<ApkInstallerPort['verify']>[0]): Promise<Awaited<ReturnType<ApkInstallerPort['verify']>>>
  install(o: { fileName: string }): Promise<void>
  canRequestInstall(): Promise<{ allowed: boolean }>
  openInstallSettings(): Promise<void>
  deleteFiles(o: { keep?: string }): Promise<{ deleted: number }>
  addListener(name: 'progress', cb: (e: { bytes: number; total: number }) => void): Promise<{ remove(): Promise<void> }>
}

export function createApkInstaller(): ApkInstallerPort {
  const p = registerPlugin<Raw>('ApkInstaller')
  return {
    status: () => p.status(),
    download: (o) => p.download(o),
    cancel: () => p.cancel(),
    verify: (o) => p.verify(o),
    install: (o) => p.install(o),
    canRequestInstall: () => p.canRequestInstall(),
    openInstallSettings: () => p.openInstallSettings(),
    deleteFiles: (o) => p.deleteFiles(o),
    async onProgress(cb) {
      const h = await p.addListener('progress', cb)
      return () => { void h.remove() }
    }
  }
}

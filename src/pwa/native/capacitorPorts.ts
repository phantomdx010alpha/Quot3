/** Capacitor implementations of `NativePorts` (Phase 308, M26). App only: loaded by `ports.ts` through a dynamic `import()`.
 *  NOT verified on a real phone: the share sheet, the Documents folder, the back button and the system browser. */
import { App } from '@capacitor/app'
import { Browser } from '@capacitor/browser'
import { Clipboard } from '@capacitor/clipboard'
import { Directory, Filesystem } from '@capacitor/filesystem'
import { Share } from '@capacitor/share'
import type { NativePorts } from './ports'

const safeName = (n: string): string => n.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+/, '').slice(0, 120) || 'file'

export function createCapacitorPorts(): NativePorts {
  return {
    async share(o) {
      try {
        const uris: string[] = []
        for (const f of o.files ?? []) {
          const w = await Filesystem.writeFile({ path: safeName(f.name), data: f.base64, directory: Directory.Cache })
          uris.push(w.uri)
        }
        await Share.share({ title: o.title, text: o.text, files: uris.length > 0 ? uris : undefined })
        return 'shared'
      } catch (e) {
        if (/cancel/i.test(e instanceof Error ? e.message : String(e))) return 'cancelled'
        throw e
      }
    },
    async saveFile(o) {
      const path = safeName(o.name)
      await Filesystem.writeFile({ path, data: o.base64, directory: Directory.Documents, recursive: true })
      return { where: `Documents/${path}` }
    },
    async copyText(text) {
      await Clipboard.write({ string: text })
    },
    onBack(handler) {
      const h = App.addListener('backButton', () => { handler() })
      return () => { void h.then((x) => x.remove()) }
    },
    async openUrl(url) {
      await Browser.open({ url })
    },
    async appInfo() {
      const i = await App.getInfo()
      return { version: i.version, versionCode: Number(i.build) || 0 }
    },
    async exitApp() {
      await App.exitApp()
    }
  }
}

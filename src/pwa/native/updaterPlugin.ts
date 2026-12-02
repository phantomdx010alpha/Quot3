/** The live-update plugin behind `UpdaterPort` (Phase 310, Milestone 26). App only: loaded by `webUpdate.ts` through a dynamic `import()`.
 *  MANUAL mode only: `capacitor.config.ts` has `autoUpdate: false` and empty cloud addresses; this file calls only download, set, delete, current, notifyAppReady and the failure event.
 *  NOT verified on a real phone: download of a GitHub release asset, apply, rollback. */
import { CapacitorUpdater } from '@capgo/capacitor-updater'
import type { UpdaterPort } from './webUpdate'

export function createCapgoUpdater(): UpdaterPort {
  return {
    async current() {
      const r = await CapacitorUpdater.current()
      return { version: r.bundle.version, native: r.native }
    },
    async download({ url, version, checksum }) {
      const b = await CapacitorUpdater.download({ url, version, checksum })
      return { id: b.id, version: b.version, checksum: b.checksum }
    },
    async set(id) { await CapacitorUpdater.set({ id }) },
    async remove(id) { await CapacitorUpdater.delete({ id }) },
    async notifyAppReady() { await CapacitorUpdater.notifyAppReady() },
    onFailed(handler) {
      const h = CapacitorUpdater.addListener('updateFailed', (e) => handler({ version: e.bundle.version }))
      return () => { void h.then((x) => x.remove()) }
    }
  }
}

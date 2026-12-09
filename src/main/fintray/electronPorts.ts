// Phase 320: the real Electron side of FinTray (second tray icon, Windows notification, dialogs). Not unit tested: needs the owner's
// Windows PC. All logic lives in `service.ts` / `shared/fintray/*`; this file only forwards.
import { writeFile } from 'node:fs/promises'
import { dialog, Menu, nativeImage, Notification, Tray } from 'electron'
import type { FintrayPorts } from './service'
import type { AlertCardManager } from './alertCard'

export function createElectronFintrayPorts(o: {
  iconPath: string | undefined
  cards: AlertCardManager
  showQuot3: () => void
  emit: (channel: string, payload: unknown) => void
  parent: () => Electron.BrowserWindow | null
}): FintrayPorts {
  let tray: Tray | null = null
  return {
    showCards: (cards, alerts) => o.cards.show(cards, alerts),
    closeCards: () => o.cards.closeAll(),
    nativeNotify: (card) => {
      try { if (Notification.isSupported()) new Notification({ title: card.title, body: card.detail, silent: true }).show() } catch { /* no notification service */ }
    },
    showTray: (model, onAction) => {
      if (!tray) {
        const img = o.iconPath ? nativeImage.createFromPath(o.iconPath) : nativeImage.createEmpty()
        tray = new Tray(img)
        tray.on('click', () => onAction('open'))
      }
      tray.setToolTip(model.tooltip)
      tray.setContextMenu(Menu.buildFromTemplate(model.items.map((i) => ({ label: i.label, click: () => onAction(i.id) }))))
    },
    hideTray: () => { tray?.destroy(); tray = null },
    chooseCsvPath: async (defaultName) => {
      const w = o.parent()
      const opts = { title: 'Save FinTray export', defaultPath: defaultName, filters: [{ name: 'CSV', extensions: ['csv'] }] }
      const r = w ? await dialog.showSaveDialog(w, opts) : await dialog.showSaveDialog(opts)
      return r.canceled || !r.filePath ? null : r.filePath
    },
    writeFile: (path, text) => writeFile(path, text, 'utf8'),
    chooseFolder: async () => {
      const w = o.parent()
      const opts = { title: 'Choose the old FinTray data folder', properties: ['openDirectory' as const] }
      const r = w ? await dialog.showOpenDialog(w, opts) : await dialog.showOpenDialog(opts)
      return r.canceled || !r.filePaths[0] ? null : r.filePaths[0]
    },
    showQuot3: o.showQuot3,
    emit: o.emit
  }
}

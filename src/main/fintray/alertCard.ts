// Phase 320 (M27-1 / M27-13): the alert card window. Frameless, always on top, never takes focus. Electron only (not unit tested:
// needs a real Windows desktop). SECURITY: sandbox, contextIsolation, no nodeIntegration; navigation and new windows denied; the page is a
// STATIC skeleton with a CSP that forbids every script (`script-src 'none'`); its own preload draws the text with `textContent` only.
// No remote content. [A] The skeleton carries its few style rules inline (`style-src 'unsafe-inline'`): there is no stylesheet file to
// load from a data: page, and inline CSS cannot run code. Correction to M27-13's `style-src 'self'`.
import { BrowserWindow, ipcMain, screen } from 'electron'
import { CARD_H, CARD_W, cardSlot } from '../../shared/fintray/schedule'
import { FINTRAY_CARD_EVENT } from '../../shared/fintray/channels'
import type { AlertPayload } from './mail/worker'
import type { FintraySettings } from '../../shared/fintray/settings'

export const CARD_CSP = "default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src 'none'; base-uri 'none'; form-action 'none'"

export function cardHtml(): string {
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${CARD_CSP}"><style>
html,body{margin:0;background:transparent;font-family:"Segoe UI",system-ui,sans-serif;user-select:none;overflow:hidden}
#c{box-sizing:border-box;width:${CARD_W}px;height:${CARD_H}px;margin:0;padding:14px 16px;border-radius:12px;background:#1f2430;color:#f2f4f8;border:1px solid #394055;cursor:pointer}
#c.hl{border-color:#e0b34a}
#t{font-size:16px;font-weight:700;line-height:1.3;word-break:break-word}
#d{margin-top:6px;font-size:12px;line-height:1.35;color:#a9b0c0;word-break:break-word}
#w{margin-top:4px;font-size:12px;color:#e0b34a}
</style></head><body><div id="c"><div id="t"></div><div id="d"></div><div id="w"></div></div></body></html>`
}

export interface AlertCardManager {
  show(cards: AlertPayload[], alerts: FintraySettings['alerts']): void
  closeAll(): void
}

export function createAlertCardManager(opts: { preloadPath: string; onClick: (card: { txnId?: number; awayRunId?: number } | null) => void }): AlertCardManager {
  const cards = new Map<number, { win: BrowserWindow; payload: AlertPayload; timer: ReturnType<typeof setTimeout> | null }>() // key = webContents id
  let position: FintraySettings['alerts']['position'] = 'bottom-right'
  let maxStack = 3

  function layout(): void {
    const area = screen.getPrimaryDisplay().workArea
    let n = 0
    for (const { win } of cards.values()) {
      if (win.isDestroyed()) continue
      const p = cardSlot(area, position, n++)
      win.setBounds({ x: p.x, y: p.y, width: CARD_W, height: CARD_H })
    }
  }
  function close(id: number): void {
    const c = cards.get(id)
    if (!c) return
    if (c.timer) clearTimeout(c.timer)
    cards.delete(id)
    if (!c.win.isDestroyed()) c.win.destroy()
    layout()
  }

  // Only a card window may use these two channels (sender checked against our own map).
  ipcMain.on('fintray:alert:close', (e) => { if (cards.has(e.sender.id)) close(e.sender.id) })
  ipcMain.on('fintray:alert:click', (e) => {
    const c = cards.get(e.sender.id)
    if (!c) return
    opts.onClick({ txnId: c.payload.txnId, awayRunId: c.payload.awayRunId })
    close(e.sender.id)
  })

  return {
    show(payloads, alerts) {
      position = alerts.position
      maxStack = alerts.maxStack
      for (const payload of payloads) {
        while (cards.size >= maxStack) { const oldest = cards.keys().next().value as number | undefined; if (oldest === undefined) break; close(oldest) }
        const win = new BrowserWindow({
          width: CARD_W, height: CARD_H, show: false, frame: false, transparent: true, resizable: false, movable: false, skipTaskbar: true,
          alwaysOnTop: true, focusable: false, hasShadow: false,
          webPreferences: { preload: opts.preloadPath, sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true, devTools: false }
        })
        const id = win.webContents.id
        win.webContents.on('will-navigate', (ev) => ev.preventDefault())
        win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
        const timer = alerts.durationSec > 0 ? setTimeout(() => close(id), alerts.durationSec * 1000) : null
        timer?.unref?.()
        cards.set(id, { win, payload, timer })
        win.webContents.once('did-finish-load', () => {
          if (win.isDestroyed()) return
          win.webContents.send(FINTRAY_CARD_EVENT, { title: payload.title, detail: payload.detail, warn: payload.warn ?? '', highlight: payload.highlight })
          layout()
          win.showInactive()
        })
        void win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(cardHtml()))
      }
    },
    closeAll() { for (const id of [...cards.keys()]) close(id) }
  }
}

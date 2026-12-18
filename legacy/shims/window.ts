// Legacy (Windows 7 / Electron 22) replacement for src/main/window.ts (M28 Phase 335). Swapped in by legacySwap (swapMap.ts).
// Same exports as the original. Differences, all deliberate:
//  1. a normal native frame: no `titleBarStyle: 'hidden'`, no `titleBarOverlay` (see windowOptions.ts);
//  2. `setTitleBarOverlay` on the created window is a no-op, so the theme service's `applyTitleBar` (index.ts) does nothing and logs nothing;
//  3. no "leave the game" key hook (games are not in this edition).
// Everything else (CSP headers, permission denial, window.open / navigation / webview blocking) is the original's, line for line:
// legacy/__tests__/windowShim.test.ts compares the two files for the security lines.
import { BrowserWindow, session } from 'electron'
import type { Logger } from '../../src/main/logger'
import { buildCsp, isTrustedUrl, type TrustConfig } from '../../src/main/security'
import { legacyWindowConstructorOptions } from './windowOptions'

/** Kept for export parity with the original (the renderer still reports a title bar colour; main ignores it here). */
export const DEFAULT_TITLEBAR_OVERLAY = { color: '#0b1424', symbolColor: '#e6ecf7', height: 32 } as const

export interface WindowOptions {
  preloadPath: string
  /** Absolute path to out/renderer/index.html (production). */
  indexHtml: string
  trust: TrustConfig
  isDev: boolean
  log: Logger
  iconPath?: string
  startHidden?: boolean
}

/** CSP via response headers for every response the default session serves. */
export function installSessionSecurity(isDev: boolean): void {
  const ses = session.defaultSession
  const csp = buildCsp(isDev)
  ses.webRequest.onHeadersReceived((details, callback) => {
    if (details.url.startsWith('q3game:')) { callback({ responseHeaders: details.responseHeaders }); return }
    callback({
      responseHeaders: { ...details.responseHeaders, 'Content-Security-Policy': [csp] }
    })
  })
  // The app needs no device/notification/etc. permissions.
  ses.setPermissionRequestHandler((_wc, _permission, callback) => callback(false))
  ses.setPermissionCheckHandler(() => false)
}

export function createMainWindow(opts: WindowOptions): BrowserWindow {
  const win = new BrowserWindow(legacyWindowConstructorOptions({ preloadPath: opts.preloadPath, iconPath: opts.iconPath, isDev: opts.isDev }))
  // The window has no overlay, so a later `setTitleBarOverlay(...)` from the theme service must do nothing.
  win.setTitleBarOverlay = (): void => undefined

  const wc = win.webContents
  // Deny every window.open. Internal print/image windows are created by main directly.
  wc.setWindowOpenHandler(() => ({ action: 'deny' }))
  wc.on('will-navigate', (event, url) => {
    if (!isTrustedUrl(url, opts.trust)) {
      event.preventDefault()
      opts.log.warn('Blocked navigation', { url })
    }
  })
  wc.on('will-attach-webview', (event) => event.preventDefault())

  win.once('ready-to-show', () => { if (!opts.startHidden) win.show() })

  if (opts.trust.devUrl) void win.loadURL(opts.trust.devUrl)
  else void win.loadFile(opts.indexHtml)

  return win
}

// Windows 7 window options (M28 Phase 335). PURE: no electron import, so it is unit-tested under Node.
// Windows 7 has no themed caption overlay (`titleBarOverlay` needs Windows 10 DWM and Electron 20+ on a modern shell):
// the legacy window keeps the NORMAL native frame (title, minimize / maximize / close, resize edges). The menu bar stays hidden as today (Alt shows it).
export interface LegacyWindowInput { preloadPath: string; iconPath?: string | undefined; isDev: boolean }

export function legacyWindowConstructorOptions(o: LegacyWindowInput): Record<string, unknown> {
  return {
    width: 1280,
    height: 760,
    minWidth: 1024,
    minHeight: 600,
    show: false,
    autoHideMenuBar: true,
    // No `titleBarStyle`, no `titleBarOverlay`, no `frame: false`: the OS draws the caption.
    ...(o.iconPath ? { icon: o.iconPath } : {}),
    webPreferences: {
      preload: o.preloadPath,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
      devTools: o.isDev
    }
  }
}

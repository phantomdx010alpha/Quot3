import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { legacyWindowConstructorOptions } from '../shims/windowOptions'
import { createLegacyClipboard, LegacyClipboardItem, type RawClipboard22 } from '../shims/legacyClipboard'
import { installPolyfills } from '../shims/polyfills'
import { SWAP_MAP } from '../shims/swapMap'
import { TitleBar, isWindowsRenderer } from '../shims/stubs/theme/TitleBar'

const root = resolve(__dirname, '..', '..')
const read = (p: string): string => readFileSync(resolve(root, p), 'utf8')

describe('legacy window options (Windows 7)', () => {
  const o = legacyWindowConstructorOptions({ preloadPath: 'p.js', iconPath: 'i.ico', isDev: false })
  it('uses the normal native frame: no overlay, no hidden title bar, no frameless window', () => {
    expect(o).not.toHaveProperty('titleBarStyle')
    expect(o).not.toHaveProperty('titleBarOverlay')
    expect(o).not.toHaveProperty('frame')
    expect(o['autoHideMenuBar']).toBe(true)
    expect(o['show']).toBe(false)
    expect(o['icon']).toBe('i.ico')
  })
  it('keeps the same hardened web preferences as the modern window', () => {
    expect(o['webPreferences']).toEqual({ preload: 'p.js', contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true, allowRunningInsecureContent: false, devTools: false })
    expect(legacyWindowConstructorOptions({ preloadPath: 'p', isDev: true })['webPreferences']).toMatchObject({ devTools: true })
    expect(legacyWindowConstructorOptions({ preloadPath: 'p', isDev: true })).not.toHaveProperty('icon')
  })
  it('keeps the modern size and minimum size', () => {
    expect(o).toMatchObject({ width: 1280, height: 760, minWidth: 1024, minHeight: 600 })
  })
})

describe('legacy window shim (fake electron)', () => {
  it('creates the window with the legacy options, makes setTitleBarOverlay a no-op and keeps navigation guards', async () => {
    const created: { opts: Record<string, unknown>; win: Record<string, unknown> }[] = []
    class FakeWin {
      webContents = { setWindowOpenHandler: vi.fn(), on: vi.fn() }
      setTitleBarOverlay = vi.fn(() => { throw new Error('real overlay must not be called') })
      once = vi.fn()
      loadFile = vi.fn()
      loadURL = vi.fn()
      constructor(public opts: Record<string, unknown>) { created.push({ opts, win: this as unknown as Record<string, unknown> }) }
    }
    vi.resetModules()
    vi.doMock('electron', () => ({ BrowserWindow: FakeWin, session: { defaultSession: {} } }))
    const shim = await import('../shims/window')
    const log = { warn: vi.fn(), info: vi.fn(), error: vi.fn(), debug: vi.fn() }
    const win = shim.createMainWindow({ preloadPath: 'p.js', indexHtml: 'index.html', trust: { devUrl: undefined } as never, isDev: false, log: log as never })
    const first = created[0]
    expect(first?.opts).not.toHaveProperty('titleBarOverlay')
    expect(() => win.setTitleBarOverlay({ color: '#000', symbolColor: '#fff', height: 32 })).not.toThrow()
    const wc = (win as unknown as FakeWin).webContents
    expect(wc.setWindowOpenHandler).toHaveBeenCalledOnce()
    const events = wc.on.mock.calls.map((c) => c[0])
    expect(events).toEqual(expect.arrayContaining(['will-navigate', 'will-attach-webview']))
    expect((win as unknown as FakeWin).loadFile).toHaveBeenCalledWith('index.html')
    vi.doUnmock('electron')
  })
  it('keeps every security line of the original window.ts (drift guard)', () => {
    const orig = read('src/main/window.ts')
    const shim = read('legacy/shims/window.ts')
    for (const needle of [
      'buildCsp(isDev)', "'Content-Security-Policy': [csp]", 'setPermissionRequestHandler((_wc, _permission, callback) => callback(false))',
      'setPermissionCheckHandler(() => false)', "setWindowOpenHandler(() => ({ action: 'deny' }))", "wc.on('will-attach-webview', (event) => event.preventDefault())",
      'isTrustedUrl(url, opts.trust)', 'event.preventDefault()'
    ]) {
      expect(orig, `original lacks: ${needle}`).toContain(needle)
      expect(shim, `shim lacks: ${needle}`).toContain(needle)
    }
    expect(read('legacy/shims/windowOptions.ts')).toContain('sandbox: true')
  })
})

describe('legacy renderer title bar', () => {
  it('draws nothing and never claims to be the Windows strip', () => {
    expect(TitleBar()).toBeNull()
    expect(isWindowsRenderer()).toBe(false)
  })
})

describe('legacy clipboard over the Electron 22 API', () => {
  const make = (formats: Record<string, string> = {}) => {
    const written: unknown[] = []
    const raw: RawClipboard22 = {
      readText: () => 'plain',
      write: (d) => { written.push(d) },
      readBuffer: (f) => Buffer.from(formats[f] ?? '', 'utf8'),
      availableFormats: () => Object.keys(formats)
    }
    const images = { createFromBuffer: (b: Buffer) => ({ png: b.length }) }
    return { cb: createLegacyClipboard(raw, images), written }
  }
  it('writes text + html in ONE call (the grid copy for Excel)', async () => {
    const { cb, written } = make()
    await cb.write([new LegacyClipboardItem({ 'text/plain': 'a\tb', 'text/html': '<table></table>' })])
    expect(written).toEqual([{ text: 'a\tb', html: '<table></table>' }])
  })
  it('writes a PNG blob as an image (copy as image)', async () => {
    const { cb, written } = make()
    const png = new Uint8Array([137, 80, 78, 71, 1, 2, 3])
    await cb.write([new LegacyClipboardItem({ 'image/png': new Blob([png], { type: 'image/png' }) })])
    expect(written).toEqual([{ image: { png: 7 } }])
  })
  it('refuses a format it cannot carry and writes nothing for an empty item', async () => {
    const { cb, written } = make()
    await expect(cb.write([new LegacyClipboardItem({ 'application/x-other': 'x' })])).rejects.toThrow(/not supported/)
    await cb.write([new LegacyClipboardItem({})])
    expect(written).toEqual([])
  })
  it('reads text and one item with the available formats (custom flavour readable, else absent)', async () => {
    const { cb } = make({ 'text/plain': 'x', 'web application/x-q3': '{"a":1}' })
    expect(await cb.readText()).toBe('plain')
    const items = await cb.read()
    expect(items).toHaveLength(1)
    expect(items[0]?.types).toEqual(['text/plain', 'web application/x-q3'])
    expect(await (await items[0]!.getType('web application/x-q3')).text()).toBe('{"a":1}')
    expect(await make().cb.read()).toEqual([])
  })
})

describe('Blob polyfill and swap entries', () => {
  it('installs Blob only when the target has none', () => {
    const deps = { undici: { fetch: 1, Headers: 1, Request: 1, Response: 1 }, ws: 1, v8: { serialize: () => new Uint8Array(), deserialize: () => 1 }, Blob: class B {} }
    const t: Record<string, unknown> = {}
    expect(installPolyfills(t, deps as never)).toContain('Blob')
    const own = class O {}
    const t2: Record<string, unknown> = { Blob: own }
    expect(installPolyfills(t2, deps as never)).not.toContain('Blob')
    expect(t2['Blob']).toBe(own)
  })
  it('the three Phase 335 swaps are registered and the modern clipboardCompat is a pure re-export', () => {
    expect(SWAP_MAP['src/main/window']).toBe('legacy/shims/window.ts')
    expect(SWAP_MAP['src/renderer/components/layout/TitleBar']).toBe('legacy/shims/stubs/theme/TitleBar.tsx')
    expect(SWAP_MAP['src/main/clipboardCompat']).toBe('legacy/shims/clipboardCompat.ts')
    expect(read('src/main/clipboardCompat.ts')).toContain("export { clipboard, ClipboardItem } from 'electron'")
  })
  it('the print fallback is gated by the edition switch (modern build keeps its error)', () => {
    const s = read('src/main/print/electronPrintPort.ts')
    expect(s).toContain("if (err !== '' && IS_LEGACY) return htmlPrint(html, o)")
    expect(s).toContain("if (err !== '') return { ok: false as const, cancelled: false, reason: `No PDF app could open the bill")
  })
})

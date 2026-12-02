// Pure build rules shared by `vite.pwa.config.ts` and its tests (Phase 308, Milestone 26). No Vite import, so a test can load it cheaply.

/** M26-11 (frozen in `API_CONTRACTS.md`): the app's Content-Security-Policy. No `worker-src`, no `manifest-src` (no service worker, no web manifest in the app). */
export const APP_CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; " +
  "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://github.com https://objects.githubusercontent.com https://release-assets.githubusercontent.com; " +
  "object-src 'none'; base-uri 'self'; frame-ancestors 'none'"

/** Modules that exist only for the Android app. A chunk made ONLY of these is native-only. */
const NATIVE_MODULE = /[\\/]node_modules[\\/](@capacitor|@capacitor-community|@aparajita)[\\/]|[\\/]src[\\/]pwa[\\/]native[\\/]|[\\/]src[\\/]pwa[\\/]data[\\/]sqlite[\\/]/

export interface ChunkLike {
  readonly isEntry?: boolean
  readonly moduleIds?: readonly string[]
}

/** True for a lazy chunk whose every module is native-only. The entry chunk is never native-only (it holds `native/platform.ts` and `native/ports.ts`, which are tiny and static). */
export function isNativeOnlyChunk(c: ChunkLike): boolean {
  const ids = c.moduleIds ?? []
  return c.isEntry !== true && ids.length > 0 && ids.every((id) => NATIVE_MODULE.test(id))
}

/** The files a PWA service worker precaches: every emitted file except native-only chunks (the browser never requests them). */
export function pwaPrecacheFiles(bundle: Readonly<Record<string, ChunkLike & { readonly type?: string }>>): string[] {
  return Object.entries(bundle)
    .filter(([, c]) => !(c.type === 'chunk' && isNativeOnlyChunk(c)))
    .map(([f]) => '/' + f)
}

/** The app's `index.html`: no web manifest link, a CSP `<meta>` first in `<head>`. */
export function appIndexHtml(html: string): string {
  const noManifest = html.replace(/\s*<link rel="manifest"[^>]*>/i, '')
  const meta = `<meta http-equiv="Content-Security-Policy" content="${APP_CSP}" />`
  return noManifest.replace(/<head>/i, `<head>\n    ${meta}`)
}

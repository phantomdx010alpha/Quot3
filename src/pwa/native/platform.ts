/** Is this the Android app (Capacitor) or a browser? (Phase 306, Milestone 26; frozen in `API_CONTRACTS.md` M26-5.)
 *  Reads `globalThis.Capacitor` LAZILY at call time; never imports `@capacitor/core` (the native layer injects the global), so the browser PWA bundle carries nothing of Capacitor.
 *  False in browsers and in tests unless a test injects a probe or a `Capacitor` global. */
export type NativeProbe = () => boolean

let injected: NativeProbe | undefined

/** Tests only: replace the probe. `undefined` restores the real one. */
export function setNativeProbe(probe: NativeProbe | undefined): void {
  injected = probe
}

export function isNativeApp(): boolean {
  try {
    if (injected) return injected() === true
    const cap = (globalThis as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor
    return cap?.isNativePlatform?.() === true
  } catch {
    return false
  }
}

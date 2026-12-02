/** Native replacements for browser-only pieces (Phase 308, Milestone 26; names frozen in `API_CONTRACTS.md` M26-5).
 *  This file imports NOTHING from Capacitor: the Capacitor code is in `capacitorPorts.ts`, reached only through the dynamic `import()` below
 *  and only when `isNativeApp()`, so the browser PWA bundle never carries it. [A] `exitApp` is added to the frozen list (the back button needs it). */
import { isNativeApp } from './platform'

export interface NativePorts {
  share(opts: { title?: string; text?: string; files?: { name: string; mime: string; base64: string }[] }): Promise<'shared' | 'cancelled'>
  saveFile(opts: { name: string; mime: string; base64: string }): Promise<{ where: string }>
  copyText(text: string): Promise<void>
  /** `handler` returns true = handled. `off()` removes the listener. */
  onBack(handler: () => boolean): () => void
  openUrl(url: string): Promise<void>
  appInfo(): Promise<{ version: string; versionCode: number }>
  exitApp(): Promise<void>
}

let injected: NativePorts | undefined
let loaded: Promise<NativePorts> | undefined

/** Tests only: use these ports instead of loading Capacitor. `undefined` restores the real loader. */
export function setNativePortsForTests(p: NativePorts | undefined): void {
  injected = p
  loaded = undefined
}

/** The Capacitor ports, loaded once. Throws when called outside the app (a browser must never reach Capacitor). */
export function loadNativePorts(): Promise<NativePorts> {
  if (injected) return Promise.resolve(injected)
  if (!isNativeApp()) return Promise.reject(new Error('Native ports are only available in the Android app.'))
  loaded ??= import('./capacitorPorts').then((m) => m.createCapacitorPorts())
  return loaded
}

export function bytesToBase64(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

export async function blobToBase64(blob: Blob): Promise<string> {
  return bytesToBase64(new Uint8Array(await blob.arrayBuffer()))
}

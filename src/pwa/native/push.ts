/** Push (FCM) receiving port (Phase 315, M27-13). No Capacitor import here; the binding is `pushPlugin.ts`, loaded only when `isNativeApp()` AND the build has Firebase (`__QUOT3_PUSH__`).
 *  Without `google-services.json` at build time `pushBuilt()` is false and nothing here ever calls the plugin (a missing Firebase config could fail inside the plugin). NOT verified on a real phone. */
import { isNativeApp } from './platform'

export interface PushPort {
  /** Registers with Firebase and resolves with the device token. Never log or store the token outside the company server call. */
  register(): Promise<{ token: string }>
  /** A message that arrived while the app was open. */
  onReceive(cb: (m: { title: string; body: string; data: Record<string, string> }) => void): Promise<() => void>
  /** The person tapped a system notification (app closed or in the background). */
  onTap(cb: (data: Record<string, string>) => void): Promise<() => void>
  /** Forget the token on this device (flag turned off). */
  unregister(): Promise<void>
}

/** True only in an app build that was made with the Firebase file (CI sets `QUOT3_PUSH=1`). */
export function pushBuilt(): boolean {
  return typeof __QUOT3_PUSH__ !== 'undefined' && __QUOT3_PUSH__ === true
}

let injected: PushPort | undefined
let loaded: Promise<PushPort> | undefined

export function setPushForTests(p: PushPort | undefined): void {
  injected = p
  loaded = undefined
}

export function loadPush(): Promise<PushPort> {
  if (injected) return Promise.resolve(injected)
  if (!isNativeApp()) return Promise.reject(new Error('Push is only available in the Android app.'))
  if (!pushBuilt()) return Promise.reject(new Error('This app build has no push configuration.'))
  loaded ??= import('./pushPlugin').then((m) => m.createPush())
  return loaded
}

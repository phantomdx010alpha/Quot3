/** Local notifications port (Phase 315, M27-12/13). No Capacitor import here; the binding is `notificationsPlugin.ts`, loaded only when `isNativeApp()`.
 *  Channels (D24): `fintray` (importance high) and `quot3_update` (default). The OS permission POST_NOTIFICATIONS is shared with push: ask ONCE, here.
 *  NOT verified on a real phone. */
import { isNativeApp } from './platform'

export const CHANNEL_FINTRAY = 'fintray'
export const CHANNEL_UPDATE = 'quot3_update'
export type NotificationPermission = 'granted' | 'denied' | 'prompt'

export interface NotificationsPort {
  /** Creates both channels (safe to call on every start). */
  ensureChannels(): Promise<void>
  permission(): Promise<NotificationPermission>
  /** ONE OS prompt (Android 13+). Call from a button, never on start. */
  requestPermission(): Promise<NotificationPermission>
  show(o: { id: number; channelId: typeof CHANNEL_FINTRAY | typeof CHANNEL_UPDATE; title: string; body: string; extra?: Record<string, string> }): Promise<void>
  /** `cb` gets the `extra` of the tapped notification. `off()` removes the listener. */
  onTap(cb: (extra: Record<string, string>) => void): Promise<() => void>
}

let injected: NotificationsPort | undefined
let loaded: Promise<NotificationsPort> | undefined

export function setNotificationsForTests(p: NotificationsPort | undefined): void {
  injected = p
  loaded = undefined
}

export function loadNotifications(): Promise<NotificationsPort> {
  if (injected) return Promise.resolve(injected)
  if (!isNativeApp()) return Promise.reject(new Error('Notifications are only available in the Android app.'))
  loaded ??= import('./notificationsPlugin').then((m) => m.createNotifications())
  return loaded
}

/** A stable positive 31-bit id from text (Android notification ids are ints): the same record never shows twice. */
export function notificationIdOf(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619) }
  return (h >>> 0) & 0x7fffffff
}

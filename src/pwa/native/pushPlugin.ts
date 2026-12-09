/** Capacitor binding of `PushPort` (Phase 315, M27-13). App only. NOT verified on a real phone. */
import { PushNotifications } from '@capacitor/push-notifications'
import type { PushPort } from './push'

const asData = (d: unknown): Record<string, string> => {
  const out: Record<string, string> = {}
  if (d && typeof d === 'object') for (const [k, v] of Object.entries(d as Record<string, unknown>)) if (typeof v === 'string') out[k] = v
  return out
}

export function createPush(): PushPort {
  return {
    async register() {
      let settle: (r: { token: string } | Error) => void = () => {}
      const result = new Promise<{ token: string } | Error>((resolve) => { settle = resolve })
      const regH = await PushNotifications.addListener('registration', (t) => settle({ token: t.value }))
      const errH = await PushNotifications.addListener('registrationError', () => settle(new Error('registration failed')))
      try {
        await PushNotifications.register()
        const r = await result
        if (r instanceof Error) throw r
        return r
      } finally {
        void regH.remove()
        void errH.remove()
      }
    },
    async onReceive(cb) {
      const h = await PushNotifications.addListener('pushNotificationReceived', (n) => cb({ title: n.title ?? '', body: n.body ?? '', data: asData(n.data) }))
      return () => { void h.remove() }
    },
    async onTap(cb) {
      const h = await PushNotifications.addListener('pushNotificationActionPerformed', (a) => cb(asData(a.notification.data)))
      return () => { void h.remove() }
    },
    async unregister() { await PushNotifications.unregister() }
  }
}

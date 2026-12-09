/** Capacitor binding of `NotificationsPort` (Phase 315, M27-12). App only. NOT verified on a real phone. */
import { LocalNotifications } from '@capacitor/local-notifications'
import { CHANNEL_FINTRAY, CHANNEL_UPDATE, type NotificationsPort } from './notifications'

export function createNotifications(): NotificationsPort {
  return {
    async ensureChannels() {
      await LocalNotifications.createChannel({ id: CHANNEL_FINTRAY, name: 'FinTray', description: 'New bank transactions', importance: 4, visibility: 0 })
      await LocalNotifications.createChannel({ id: CHANNEL_UPDATE, name: 'App updates', description: 'A new Quot3 version is ready', importance: 3, visibility: 1 })
    },
    async permission() {
      const r = await LocalNotifications.checkPermissions()
      return r.display === 'granted' ? 'granted' : r.display === 'denied' ? 'denied' : 'prompt'
    },
    async requestPermission() {
      const r = await LocalNotifications.requestPermissions()
      return r.display === 'granted' ? 'granted' : r.display === 'denied' ? 'denied' : 'prompt'
    },
    async show(o) {
      await LocalNotifications.schedule({ notifications: [{ id: o.id, channelId: o.channelId, title: o.title, body: o.body, smallIcon: 'ic_stat_quot3', extra: o.extra ?? {} }] })
    },
    async onTap(cb) {
      const h = await LocalNotifications.addListener('localNotificationActionPerformed', (e) => cb((e.notification.extra ?? {}) as Record<string, string>))
      return () => { void h.remove() }
    }
  }
}

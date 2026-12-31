// Notifications. Two paths:
//   1. Local: while the app runs (foreground or recently backgrounded) every new inbox entry from the
//      live stream becomes a system notification. Works without any account.
//   2. Remote (FCM on Android, APNs on iOS): the device token is registered with the backend
//      (POST /api/push/native), which then pushes like it does for Web Push. Needs the app built with
//      a google-services.json (see README) — without it getDevicePushTokenAsync fails and we stay local.
import * as Notifications from 'expo-notifications'
import { AppState, Platform } from 'react-native'
import type { InboxItem } from '@shared/types'
import { api } from './connection'
import { withAccount } from './accounts'
import { cacheSpace } from './cache'
import { targetUrl } from './notify-target'
import { loadAutomationPush, pushEnabled, rememberPushEndpoint } from './push-settings'
import { track } from './analytics'

export const CHANNEL = 'hermes'

Notifications.setNotificationHandler({
  // In the foreground the app shows its own toast; only background/remote ones reach the tray.
  handleNotification: async () => ({ shouldShowBanner: false, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: true }),
})

export type NotificationPermission = 'granted' | 'denied' | 'prompt' | 'unsupported'
export async function notificationPermission(ask: boolean): Promise<NotificationPermission> {
  if (ask) await setupNotifications(true)
  const p = await Notifications.getPermissionsAsync()
  return p.granted ? 'granted' : p.canAskAgain ? 'prompt' : 'denied'
}

export async function setupNotifications(ask: boolean) {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(CHANNEL, {
      name: 'Agentbox',
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 120, 80, 120],
      lightColor: '#615fff',
    })
  }
  const current = await Notifications.getPermissionsAsync()
  if (current.granted || !ask) return current.granted
  return (await Notifications.requestPermissionsAsync()).granted
}

/** Not in the foreground: new inbox entries become system notifications instead of toasts. */
export const appInBackground = () => AppState.currentState !== 'active'

export const notifyInboxItem = (item: InboxItem, label: string, title: string) => notify(`${label} · ${title}`, item.text, targetUrl(item), item.id, item.sessionId)

/** `route`: what a tap opens; `id`: the same one again replaces it. */
export async function notify(title: string, text: string, route: string, id: string, sessionId: string | null = null) {
  try {
    await Notifications.scheduleNotificationAsync({
      content: {
        title,
        body: text.length > 140 ? `${text.slice(0, 139)}…` : text,
        // url: the route a tap opens (components/PlatformShell.tsx), the same the backend's pushes carry.
        data: { url: withAccount(route, cacheSpace()), sessionId },
        ...(Platform.OS === 'android' ? { channelId: CHANNEL } : {}),
      },
      trigger: null,
    })
  } catch { /* no permission */ }
}

/** Test notification from Settings (local path). */
export const testNotification = () => Notifications.scheduleNotificationAsync({
  content: { title: 'Agentbox', body: 'Lokale Benachrichtigung funktioniert.', data: {}, ...(Platform.OS === 'android' ? { channelId: CHANNEL } : {}) },
  trigger: { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds: 2 },
})

/** Remote push: registers the FCM/APNs token with the backend. Resolves to the state for Settings. */
export async function registerRemotePush(): Promise<'on' | 'unavailable' | 'denied' | 'backend-missing' | 'needs-install'> {
  if (!(await setupNotifications(true))) return 'denied'
  let token: Notifications.DevicePushToken
  try { token = await Notifications.getDevicePushTokenAsync() } catch { return 'unavailable' }
  try {
    const r = await api<{ endpoint?: string }>('/api/push/native', { method: 'POST', json: { token: token.data, kind: token.type === 'ios' ? 'apns' : 'fcm', platform: Platform.OS, account: cacheSpace(), settings: await loadAutomationPush() } })
    rememberPushEndpoint(r?.endpoint)
    track('push_enabled')
    return 'on'
  } catch { return 'backend-missing' }
}

/** Push is on for this device: the account that just opened sends its own too (best effort). */
export async function syncRemotePush() {
  if (await pushEnabled()) await registerRemotePush().catch(() => {})
}

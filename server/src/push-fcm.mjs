// Native push for the Android app through Firebase Cloud Messaging (HTTP v1 API), next to Web Push.
// Off unless AGENTBOX_UI_FCM_SERVICE_ACCOUNT points to a Firebase service-account JSON (from the
// Firebase project the app was built with: its google-services.json and this key belong together).
// Signing in and sending is @mxgi/app-kit; this file only turns a notification into Firebase's message.

import { createFcm } from '@mxgi/app-kit/server';

/** Payload as for Web Push: { title, body, tag, url, badge }. */
export function fcmMessage({ title, body, tag, url, badge }, { urgent = false, ttl = 3600 } = {}) {
  return {
    data: Object.fromEntries(Object.entries({ url, tag, badge }).filter(([, v]) => v != null).map(([k, v]) => [k, String(v)])),
    notification: { title: title || 'Agentbox', body: body || '' },
    android: {
      priority: urgent ? 'HIGH' : 'NORMAL',
      ttl: `${ttl}s`,
      // channel_id: the app's notification channel (app/src/lib/notify.ts).
      notification: { channel_id: 'hermes', tag: tag || undefined, ...(typeof badge === 'number' ? { notification_count: badge } : {}) },
    },
  };
}

/** send() resolves to 'ok' | 'gone' (token no longer valid: remove it) | 'failed'. Throws for a broken service account. */
export function createFcmSender(serviceAccountJson, { fetch, log = console.log } = {}) {
  const fcm = createFcm(serviceAccountJson, { fetch, log: (message) => log(`push: ${message}`) });
  return { send: (token, payload, options) => fcm.send(token, fcmMessage(payload, options)) };
}

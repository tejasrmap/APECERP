import { Capacitor } from '@capacitor/core';
import { PushNotifications } from '@capacitor/push-notifications';
import type { User } from 'firebase/auth';
import { auth } from '../firebase';
import { getOrCreateDeviceId } from './attendanceService';
import { resolvePortalApiEndpoint } from '../utils/portalApi';

const PUSH_CHANNEL_ID = 'apec_erp_alerts';

let activeRegisteredUid: string | null = null;
let listenersBound = false;

export interface PushDeviceRegistrationOptions {
  user: User;
  employeeId?: string;
  userEmail?: string;
  profileEmail?: string;
  onNotificationTap?: (deepLink: string) => void;
  onForegroundPush?: (payload: { title: string; body: string; deepLink?: string; category?: string }) => void;
}

/**
 * Registers the current native Android/iOS device with FCM and persists its token
 * on the backend (`POST /api/notifications/push`), creating the high-priority channel.
 */
export async function registerPushDevice(opts: PushDeviceRegistrationOptions): Promise<void> {
  const { user, employeeId, userEmail, profileEmail, onNotificationTap, onForegroundPush } = opts;
  if (!user) return;

  if (!Capacitor.isNativePlatform()) {
    if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission().catch(() => {});
    }
    return;
  }

  try {
    let perm = await PushNotifications.checkPermissions();
    if (perm.receive === 'prompt') {
      perm = await PushNotifications.requestPermissions();
    }
    if (perm.receive !== 'granted') {
      return;
    }

    if (Capacitor.getPlatform() === 'android') {
      await PushNotifications.createChannel({
        id: PUSH_CHANNEL_ID,
        name: 'APEC ERP Alerts & Chat',
        description: 'Shift dispatches, messages, and important ERP alerts',
        importance: 5,
        visibility: 1,
        sound: 'default',
        vibration: true,
        lights: true,
      }).catch(() => {});
    }

    if (listenersBound) {
      await PushNotifications.removeAllListeners().catch(() => {});
      listenersBound = false;
    }

    const deviceId = getOrCreateDeviceId();

    await PushNotifications.addListener('registration', async (tokenObj) => {
      const fcmToken = String(tokenObj?.value || '').trim();
      if (!fcmToken) return;
      try {
        const idToken = await user.getIdToken(false);
        await fetch(resolvePortalApiEndpoint('/api/notifications/push'), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            action: 'register',
            deviceId,
            fcmToken,
            platform: Capacitor.getPlatform(),
            employeeId: employeeId || '',
            profileEmail: (profileEmail || userEmail || '').toLowerCase(),
          }),
        });
        activeRegisteredUid = user.uid;
      } catch (err) {
        console.warn('FCM backend registration failed:', err);
      }
    });

    await PushNotifications.addListener('registrationError', (err) => {
      console.warn('Native FCM registration error:', err);
    });

    await PushNotifications.addListener('pushNotificationReceived', (notification) => {
      const title = String(notification?.title || 'APEC ERP');
      const body = String(notification?.body || '');
      const deepLink = notification?.data?.deepLink ? String(notification.data.deepLink) : undefined;
      const category = notification?.data?.category ? String(notification.data.category) : undefined;
      if (onForegroundPush && (title || body)) {
        onForegroundPush({ title, body, deepLink, category });
      }
    });

    await PushNotifications.addListener('pushNotificationActionPerformed', (action) => {
      const deepLink = action?.notification?.data?.deepLink;
      if (deepLink && onNotificationTap) {
        onNotificationTap(String(deepLink));
      }
    });

    listenersBound = true;

    if (activeRegisteredUid !== user.uid) {
      await PushNotifications.register();
    } else {
      await PushNotifications.register();
    }
  } catch (err) {
    console.warn('Push device registration skipped:', err);
  }
}

/**
 * Best-effort deactivation of this device's FCM token before logout so a signed-out
 * phone immediately stops receiving pushes for the prior account.
 */
export async function unregisterPushDevice(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  const currentUser = auth?.currentUser;
  if (!currentUser) return;

  try {
    const idToken = await currentUser.getIdToken(false);
    const deviceId = getOrCreateDeviceId();
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 1200) : null;

    await fetch(resolvePortalApiEndpoint('/api/notifications/push'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        action: 'unregister',
        deviceId,
      }),
      ...(controller ? { signal: controller.signal } : {}),
    });

    if (timer) clearTimeout(timer);
    activeRegisteredUid = null;
  } catch {
    // Non-fatal: logout proceeds even if offline
  }
}

/**
 * Best-effort remote FCM dispatch via the trusted backend (`/api/notifications/push`).
 */
export async function sendRemotePushNotification(params: {
  recipientEmail?: string;
  recipientEmployeeId?: string;
  recipientUid?: string;
  audience?: 'GROUP' | 'ALL';
  category: 'CHAT' | 'SCHEDULE' | 'ALERT' | 'GENERAL';
  title: string;
  body: string;
  deepLink?: string;
}): Promise<void> {
  const currentUser = auth?.currentUser;
  if (!currentUser) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

  try {
    const idToken = await currentUser.getIdToken(false);
    await fetch(resolvePortalApiEndpoint('/api/notifications/push'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        action: 'send',
        ...params,
      }),
    });
  } catch {
    // Best-effort remote push should never block chat or scheduling Firestore commits
  }
}

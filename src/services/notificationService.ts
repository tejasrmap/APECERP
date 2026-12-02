/**
 * APEC ERP — Attendance Notifications & Capacitor Push Service
 *
 * Manages native Capacitor Push Notifications (FCM via @capacitor/push-notifications@8),
 * browser Notification API fallback, device token persistence & refresh, deduplicated
 * notification dispatch, read state updates, and employee preferences.
 */

import { Capacitor } from '@capacitor/core';
import { PushNotifications } from '@capacitor/push-notifications';
import { doc, setDoc, updateDoc, serverTimestamp } from 'firebase/firestore';
import { auth, db } from '../firebase';
import { EmployeeNotificationPreferences } from '../types/attendance';
import { getOrCreateDeviceId } from './attendanceService';
import { getApiBaseUrl } from '../utils/qrAttendanceEngine';
import { buildNotificationDedupKey } from '../utils/notificationEngine';

export async function registerAttendancePushDevice(params: {
  canonicalEmployeeKey: string;
  userEmail: string;
  onDeepLink?: (path: string) => void;
}): Promise<{ registered: boolean; status: string; token?: string }> {
  const deviceId = getOrCreateDeviceId();

  if (Capacitor.isNativePlatform()) {
    try {
      let perm = await PushNotifications.checkPermissions();
      if (perm.receive === 'prompt') {
        perm = await PushNotifications.requestPermissions();
      }
      if (perm.receive !== 'granted') {
        return { registered: false, status: 'PERMISSION_DENIED' };
      }

      const tokenPromise = new Promise<string>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('FCM registration timeout')), 12_000);
        PushNotifications.addListener('registration', (t) => {
          clearTimeout(timer);
          resolve(t.value);
        });
        PushNotifications.addListener('registrationError', (err) => {
          clearTimeout(timer);
          reject(err);
        });
      });

      await PushNotifications.addListener('pushNotificationActionPerformed', (action) => {
        const deepLink = action?.notification?.data?.deepLink;
        if (deepLink && params.onDeepLink) {
          params.onDeepLink(String(deepLink));
        }
      });

      await PushNotifications.register();
      const fcmToken = await tokenPromise;

      if (db && fcmToken) {
        await setDoc(
          doc(db, 'employee_push_tokens', deviceId),
          {
            deviceId,
            canonicalEmployeeKey: params.canonicalEmployeeKey,
            userEmail: params.userEmail.toLowerCase(),
            platform: Capacitor.getPlatform(),
            fcmToken,
            enabled: true,
            updatedAtIso: new Date().toISOString(),
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
      }

      return { registered: true, status: 'FCM_REGISTERED', token: fcmToken };
    } catch (err: any) {
      return { registered: false, status: err?.message || 'NATIVE_PUSH_FAILED' };
    }
  }

  // Browser notification fallback registration
  if (typeof window !== 'undefined' && 'Notification' in window) {
    try {
      const p =
        Notification.permission === 'default'
          ? await Notification.requestPermission()
          : Notification.permission;
      return { registered: p === 'granted', status: `WEB_${p.toUpperCase()}` };
    } catch {
      return { registered: false, status: 'WEB_UNSUPPORTED' };
    }
  }

  return { registered: false, status: 'UNSUPPORTED_PLATFORM' };
}

export async function dispatchAttendanceNotification(params: {
  recipientKey: string;
  recipientEmail: string;
  targetRole?: 'EMPLOYEE' | 'MANAGER' | 'ADMIN';
  category: string;
  priority: 'INFO' | 'IMPORTANT' | 'CRITICAL';
  title: string;
  message: string;
  deepLink?: string;
  contextId: string;
  sessionId?: string | null;
  operationId?: string | null;
}): Promise<void> {
  const dedupKey = buildNotificationDedupKey({
    recipientKey: params.recipientKey,
    category: params.category,
    contextId: params.contextId,
  });

  try {
    const idToken = await auth?.currentUser?.getIdToken(false);
    if (idToken && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
      const resp = await fetch(`${getApiBaseUrl()}/api/notifications/dispatch`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          dedupKey,
          recipientKey: params.recipientKey,
          recipientEmail: params.recipientEmail,
          targetRole: params.targetRole || 'EMPLOYEE',
          category: params.category,
          priority: params.priority,
          title: params.title,
          message: params.message,
          deepLink: params.deepLink || '/dashboard/attendance',
          sessionId: params.sessionId || null,
          operationId: params.operationId || null,
        }),
      });
      if (resp.ok) return;
    }
  } catch {
    // Fallback cleanly to Firestore in-app record below
  }

  if (!db) return;
  try {
    await setDoc(
      doc(db, 'attendance_notifications', dedupKey),
      {
        id: dedupKey,
        dedupKey,
        recipientKey: params.recipientKey,
        recipientEmail: params.recipientEmail,
        targetRole: params.targetRole || 'EMPLOYEE',
        category: params.category,
        priority: params.priority,
        title: params.title,
        message: params.message,
        deepLink: params.deepLink || '/dashboard/attendance',
        sessionId: params.sessionId || null,
        operationId: params.operationId || null,
        isRead: false,
        pushDeliveryState: 'IN_APP_ONLY',
        pushDeliveredCount: 0,
        createdAtIso: new Date().toISOString(),
        createdAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch {
    // Non-fatal: never block attendance confirmation on notification side-effect
  }
}

export async function markNotificationAsRead(notificationId: string): Promise<void> {
  if (!db || !notificationId) return;
  await updateDoc(doc(db, 'attendance_notifications', notificationId), {
    isRead: true,
    readAtIso: new Date().toISOString(),
  });
}

export async function saveNotificationPreferences(
  prefs: EmployeeNotificationPreferences
): Promise<{ ok: boolean; error?: string }> {
  if (!db) return { ok: false, error: 'Database unavailable' };
  try {
    await setDoc(
      doc(db, 'employee_notification_preferences', prefs.canonicalEmployeeKey),
      {
        ...prefs,
        updatedAtIso: new Date().toISOString(),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Failed to save preferences.' };
  }
}

/**
 * APEC ERP - Location Tracking Integrity Engine
 * Evaluates real-time device signals, classifies tracking health,
 * manages the heartbeat pipeline, and records interruption lifecycles.
 */

import {
  TrackingIntegrityStatus,
  TrackingInterruptionType,
  AlertSeverity,
  TrackingHeartbeat,
  TrackingIntegrityEvent,
  LocationCoordinates
} from '../types/trackingIntegrity';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { auth, db } from '../firebase';
import {
  collection,
  addDoc,
  updateDoc,
  doc,
  query,
  where,
  getDocs,
  Timestamp,
  serverTimestamp,
  limit,
  orderBy
} from 'firebase/firestore';

export interface TrackingStateInputs {
  isOnShift: boolean;
  gpsEnabled: boolean;
  permissionStatus: 'FINE' | 'COARSE' | 'BACKGROUND' | 'RESTRICTED' | 'REVOKED';
  trackingServiceRunning: boolean;
  networkOnline: boolean;
  lastLocationTimeMs?: number | null;
  lastHeartbeatTimeMs?: number | null;
  currentTimeMs?: number;
  providerAvailable?: boolean;
}

// Configurable timing thresholds (in milliseconds)
export const INTEGRITY_THRESHOLDS = {
  HEARTBEAT_INTERVAL_MS: 60_000,        // Heartbeat emission rate: 60 seconds
  STALE_HEARTBEAT_WARNING_MS: 180_000,  // 3 minutes without heartbeat -> Warning
  CRITICAL_STALE_MS: 600_000,          // 10 minutes without heartbeat -> Critical / Stale
  LOCATION_UPDATE_WARNING_MS: 180_000,  // 3 minutes without GPS coordinate
  CRITICAL_LOCATION_GAP_MS: 600_000    // 10 minutes without GPS during active shift
};

/**
 * Deterministic State Machine Classifier
 * Evaluates real-time signals and produces unambiguous tracking status.
 */
export function classifyTrackingStatus(inputs: TrackingStateInputs): TrackingIntegrityStatus {
  const now = inputs.currentTimeMs || Date.now();

  // If not on shift, tracking is inactive
  if (!inputs.isOnShift) {
    return 'ACTIVE';
  }

  // 1. Device Offline check (network unreachable)
  if (!inputs.networkOnline) {
    return 'DEVICE_OFFLINE';
  }

  // 2. Location permissions revoked or restricted
  if (inputs.permissionStatus === 'REVOKED' || inputs.permissionStatus === 'RESTRICTED') {
    return 'PERMISSION_REVOKED';
  }

  // 3. Android GPS / Location Services explicitly disabled
  if (!inputs.gpsEnabled) {
    return 'GPS_DISABLED';
  }

  // 4. Background tracking service unexpectedly stopped
  if (!inputs.trackingServiceRunning) {
    return 'TRACKING_INTERRUPTED';
  }

  // 5. Heartbeat timeliness evaluation
  if (inputs.lastHeartbeatTimeMs) {
    const heartbeatAge = now - inputs.lastHeartbeatTimeMs;
    if (heartbeatAge > INTEGRITY_THRESHOLDS.CRITICAL_STALE_MS) {
      return 'HEARTBEAT_STALE';
    } else if (heartbeatAge > INTEGRITY_THRESHOLDS.STALE_HEARTBEAT_WARNING_MS) {
      return 'HEARTBEAT_STALE';
    }
  }

  // 6. Location Provider unavailable / no GPS fix
  if (inputs.providerAvailable === false) {
    return 'LOCATION_UNAVAILABLE';
  }

  // 7. Location fix timeliness during active shift
  if (inputs.lastLocationTimeMs) {
    const locAge = now - inputs.lastLocationTimeMs;
    if (locAge > INTEGRITY_THRESHOLDS.CRITICAL_LOCATION_GAP_MS) {
      return 'LOCATION_UNAVAILABLE';
    }
  }

  return 'ACTIVE';
}

/**
 * Native Tracking Bridge Interface
 */
interface NativeTrackingPluginInterface {
  startTracking(options: any): Promise<void>;
  stopTracking(): Promise<void>;
  requestLocationPermission?(): Promise<{ granted: boolean }>;
  getTrackingIntegrityStatus?(): Promise<{
    gpsEnabled: boolean;
    permissionStatus: string;
    isTrackingActive: boolean;
    serviceRunning?: boolean;
    hasSessionConfig?: boolean;
    batteryLevel?: number;
    lastLocationTime?: number;
    lastHeartbeatTime?: number;
  }>;
  openLocationSettings?(): Promise<void>;
  openAppSettings?(): Promise<void>;
}

export const NativeTracking = registerPlugin<NativeTrackingPluginInterface>('NativeTracking');

/**
 * Launch Android Location Settings
 * Allows employee to re-enable GPS with 1 tap directly from the app
 */
export async function openDeviceLocationSettings(): Promise<void> {
  const platform = Capacitor.getPlatform();
  if (platform === 'android') {
    try {
      if (NativeTracking.openLocationSettings) {
        await NativeTracking.openLocationSettings();
        return;
      }
    } catch (e) {
      console.warn('Native openLocationSettings fallback:', e);
    }
  }
}

/**
 * Launch Android App Settings
 * Allows employee to restore background location permissions
 */
export async function openAppPermissionSettings(): Promise<void> {
  const platform = Capacitor.getPlatform();
  if (platform === 'android') {
    try {
      if (NativeTracking.openAppSettings) {
        await NativeTracking.openAppSettings();
        return;
      }
    } catch (e) {
      console.warn('Native openAppSettings fallback:', e);
    }
  }
}

/**
 * Local offline queue for integrity events and heartbeats
 */
const OFFLINE_STORAGE_KEY = 'apec_offline_integrity_queue';

export function queueOfflineIntegrityItem(item: any): void {
  try {
    const raw = localStorage.getItem(OFFLINE_STORAGE_KEY);
    const list: any[] = raw ? JSON.parse(raw) : [];
    list.push({ ...item, queuedAt: Date.now() });
    if (list.length > 100) list.shift(); // Keep latest 100 items
    localStorage.setItem(OFFLINE_STORAGE_KEY, JSON.stringify(list));
  } catch (err) {
    console.error('Failed to queue offline integrity item:', err);
  }
}

export async function flushOfflineIntegrityQueue(): Promise<void> {
  if (!navigator.onLine || !db) return;
  try {
    const raw = localStorage.getItem(OFFLINE_STORAGE_KEY);
    if (!raw) return;
    const list: any[] = JSON.parse(raw);
    if (list.length === 0) return;

    const remaining: any[] = [];
    for (const item of list) {
      try {
        if (item._collection === 'tracking_integrity_events') {
          delete item._collection;
          await addDoc(collection(db, 'tracking_integrity_events'), {
            ...item,
            flushedFromOfflineQueue: true,
            serverTimestamp: serverTimestamp()
          });
        } else if (item._collection === 'tracking_heartbeats') {
          delete item._collection;
          await addDoc(collection(db, 'tracking_heartbeats'), {
            ...item,
            flushedFromOfflineQueue: true,
            serverTimestamp: serverTimestamp()
          });
        }
      } catch (err) {
        remaining.push(item);
      }
    }

    if (remaining.length > 0) {
      localStorage.setItem(OFFLINE_STORAGE_KEY, JSON.stringify(remaining));
    } else {
      localStorage.removeItem(OFFLINE_STORAGE_KEY);
    }
  } catch (err) {
    console.error('Error flushing offline integrity queue:', err);
  }
}

/**
 * Records a new Tracking Interruption Event in Firestore
 * Deduplicates open events to avoid duplicate alerts
 */
export async function recordTrackingInterruption(params: {
  employeeId: string;
  userName?: string;
  userEmail?: string;
  shiftId?: string;
  eventType: TrackingInterruptionType;
  severity: AlertSeverity;
  lastValidLocation?: LocationCoordinates | null;
  lastValidGpsTime?: string | null;
  lastHeartbeatTime?: string | null;
  metadata?: Record<string, any>;
}): Promise<string | null> {
  if (!db) return null;

  try {
    // 1. Check for existing open interruption of the same type for this employee
    const eventsRef = collection(db, 'tracking_integrity_events');
    const q = query(
      eventsRef,
      where('employeeId', '==', params.employeeId),
      where('status', '==', 'OPEN'),
      where('eventType', '==', params.eventType),
      limit(1)
    );
    const existingSnap = await getDocs(q);

    if (!existingSnap.empty) {
      // Event already open and recorded, do not duplicate
      return existingSnap.docs[0].id;
    }

    const nowISO = new Date().toISOString();
    const eventData: any = {
      employeeId: params.employeeId,
      ...(auth?.currentUser?.uid ? { authUid: auth.currentUser.uid, userId: auth.currentUser.uid } : {}),
      userName: params.userName || '',
      userEmail: params.userEmail || '',
      shiftId: params.shiftId || '',
      eventType: params.eventType,
      severity: params.severity,
      status: 'OPEN',
      startTime: nowISO,
      detectionTime: nowISO,
      recoveryTime: null,
      durationMs: 0,
      lastValidGpsLocation: params.lastValidLocation || null,
      lastValidGpsTime: params.lastValidGpsTime || null,
      lastHeartbeatTime: params.lastHeartbeatTime || null,
      recoveryStatus: 'PENDING',
      connectivityStatus: navigator.onLine ? 'ONLINE' : 'OFFLINE',
      metadata: params.metadata || {},
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    };

    if (!navigator.onLine) {
      queueOfflineIntegrityItem({ ...eventData, _collection: 'tracking_integrity_events' });
      return 'offline-queued';
    }

    const docRef = await addDoc(eventsRef, eventData);

    // 2. Also emit an Admin Alert for critical/warning interruptions
    if (params.severity === 'CRITICAL' || params.severity === 'WARNING') {
      try {
        const title = params.eventType === 'GPS_DISABLED' 
          ? `GPS Disabled: ${params.userName || params.employeeId}`
          : params.eventType === 'PERMISSION_REVOKED'
          ? `Location Permission Revoked: ${params.userName || params.employeeId}`
          : `Tracking Interrupted: ${params.userName || params.employeeId}`;

        const message = params.eventType === 'GPS_DISABLED'
          ? `Employee disabled device location services during an active shift.`
          : params.eventType === 'PERMISSION_REVOKED'
          ? `Location permissions were revoked or restricted on employee device.`
          : `Tracking updates stopped flowing. Heartbeat or service interrupted.`;

        await addDoc(collection(db, 'admin_alerts'), {
          eventId: docRef.id,
          employeeId: params.employeeId,
          ...(auth?.currentUser?.uid ? { authUid: auth.currentUser.uid, userId: auth.currentUser.uid } : {}),
          employeeName: params.userName || params.employeeId,
          employeeEmail: params.userEmail || '',
          alertType: params.eventType,
          severity: params.severity,
          title,
          message,
          status: 'ACTIVE',
          createdAt: serverTimestamp(),
          lastValidLocation: params.lastValidLocation || null
        });
      } catch (alertErr) {
        console.error('Failed to create admin alert document:', alertErr);
      }
    }

    return docRef.id;
  } catch (err) {
    console.error('Failed to record tracking interruption:', err);
    queueOfflineIntegrityItem({
      ...params,
      status: 'OPEN',
      startTime: new Date().toISOString(),
      detectionTime: new Date().toISOString(),
      _collection: 'tracking_integrity_events'
    });
    return null;
  }
}

/**
 * Closes an open interruption event when tracking restores
 */
export async function closeTrackingInterruption(params: {
  employeeId: string;
  eventType?: TrackingInterruptionType;
  recoveryStatus?: 'RECOVERED_AUTOMATICALLY' | 'RESTORED_BY_USER' | 'SHIFT_ENDED';
}): Promise<void> {
  if (!db || !navigator.onLine) return;

  try {
    const eventsRef = collection(db, 'tracking_integrity_events');
    let q = query(
      eventsRef,
      where('employeeId', '==', params.employeeId),
      where('status', '==', 'OPEN')
    );

    const snap = await getDocs(q);
    if (snap.empty) return;

    const now = Date.now();
    const nowISO = new Date(now).toISOString();

    for (const docSnap of snap.docs) {
      const data = docSnap.data();
      const startTimeMs = data.startTime ? new Date(data.startTime).getTime() : now;
      const durationMs = Math.max(0, now - startTimeMs);

      await updateDoc(doc(db, 'tracking_integrity_events', docSnap.id), {
        status: 'CLOSED',
        recoveryTime: nowISO,
        durationMs: durationMs,
        recoveryStatus: params.recoveryStatus || 'RECOVERED_AUTOMATICALLY',
        updatedAt: serverTimestamp()
      });
    }
  } catch (err) {
    console.error('Failed to close tracking interruption:', err);
  }
}

/**
 * Dispatch Heartbeat to Firestore
 */
export async function sendTrackingHeartbeat(heartbeat: TrackingHeartbeat): Promise<void> {
  if (!db) return;

  try {
    const payload = {
      ...heartbeat,
      ...(auth?.currentUser?.uid ? { authUid: auth.currentUser.uid, userId: heartbeat.userId || auth.currentUser.uid } : {}),
      timestamp: new Date().toISOString(),
      serverTimestamp: serverTimestamp()
    };

    if (!navigator.onLine) {
      queueOfflineIntegrityItem({ ...payload, _collection: 'tracking_heartbeats' });
      return;
    }

    await addDoc(collection(db, 'tracking_heartbeats'), payload);

    // Also update session summary if trackingSessionId is present
    if (heartbeat.trackingSessionId) {
      const sessionRef = doc(db, 'tracking_sessions', heartbeat.trackingSessionId);
      await updateDoc(sessionRef, {
        lastHeartbeat: new Date().toISOString(),
        lastStatus: heartbeat.status,
        batteryLevel: heartbeat.batteryLevel ?? null,
        updatedAt: serverTimestamp()
      }).catch(() => {});
    }
  } catch (err) {
    queueOfflineIntegrityItem({ ...heartbeat, _collection: 'tracking_heartbeats' });
  }
}

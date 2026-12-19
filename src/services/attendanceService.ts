/**
 * APEC ERP — Transactional Backend Attendance Service
 *
 * Provides:
 * 1. Atomic Firestore `runTransaction` check-in & check-out with employee active-session locking.
 * 2. Strict `operationId` backend idempotency (safe across double-taps, retries, and timeouts).
 * 3. Pre-flight + in-transaction duplicate check-in rejection (never auto-closes open sessions).
 * 4. Offline & timeout durable queue (`PENDING_SYNC`) with exact-same `operationId` replay.
 * 5. Non-destructive auditable Checkout Correction Requests & Admin Corrections.
 */

import {
  collection,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  Timestamp,
  updateDoc,
  where,
  addDoc,
} from 'firebase/firestore';
import { auth, db } from '../firebase';
import {
  AttendanceCorrectionRequest,
  AttendanceLocationRecord,
  AttendanceSessionLifecycle,
  AttendanceSessionRecord,
  GeofenceResult,
  PendingAttendanceOperation,
} from '../types/attendance';
import {
  buildEmployeeSessions,
  BUSINESS_TIMEZONE,
  classifyShortSession,
  createOperationId,
  DEFAULT_ATTENDANCE_POLICY,
  doesRecordBelongToEmployee,
  resolveCanonicalEmployeeKey,
  toBusinessDateKey,
} from '../utils/attendanceSessionEngine';
import { parseTimestamp } from '../utils/liveTrackingService';

export const PENDING_ATTENDANCE_OPS_KEY = 'apec_pending_attendance_ops';
export const DEVICE_ID_STORAGE_KEY = 'apec_device_id';
const TRANSACTION_TIMEOUT_MS = 15_000;

function hasBrowserStorage(): boolean {
  return (
    typeof localStorage !== 'undefined' &&
    typeof localStorage.getItem === 'function' &&
    typeof localStorage.setItem === 'function'
  );
}

export function getOrCreateDeviceId(): string {
  if (!hasBrowserStorage()) return 'server-device';
  let id = localStorage.getItem(DEVICE_ID_STORAGE_KEY);
  if (!id) {
    id = `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    localStorage.setItem(DEVICE_ID_STORAGE_KEY, id);
  }
  return id;
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      const err: any = new Error(`Request timeout (${timeoutMs}ms) during ${label}`);
      err.code = 'deadline-exceeded';
      err.isTimeout = true;
      reject(err);
    }, timeoutMs);

    promise
      .then((res) => {
        clearTimeout(timer);
        resolve(res);
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

function isTransientNetworkError(err: any): boolean {
  if (!err) return false;
  if (err.isTimeout) return true;
  const code = String(err.code || '').toLowerCase();
  const msg = String(err.message || '').toLowerCase();
  return (
    code === 'unavailable' ||
    code === 'deadline-exceeded' ||
    code === 'aborted' ||
    msg.includes('network') ||
    msg.includes('offline') ||
    msg.includes('failed to fetch') ||
    msg.includes('timeout') ||
    (typeof navigator !== 'undefined' && navigator.onLine === false)
  );
}

export interface SubmitPunchParams {
  operationId?: string;
  punchType: 'punch_in' | 'punch_out';
  employee: {
    id?: string;
    userId?: string;
    employeeId?: string;
    name: string;
    email: string;
    department?: string;
    designation?: string;
    role?: string;
  };
  photoUrl: string;
  location: AttendanceLocationRecord;
  geofenceStatus?: GeofenceResult | null;
  targetSessionId?: string | null;
  capturedAtIso?: string;
  platform?: string;
  appVersion?: string;
  recentLogs?: any[];
}

export interface SubmitPunchResult {
  ok: boolean;
  code:
    | 'CONFIRMED'
    | 'IDEMPOTENT_REPLAY'
    | 'DUPLICATE_OPEN_SESSION'
    | 'NO_OPEN_SESSION'
    | 'INVALID_SESSION_STATE'
    | 'PENDING_SYNC'
    | 'IN_PROGRESS'
    | 'FAILED';
  message: string;
  operationId: string;
  sessionId?: string;
  logId?: string;
  durationMs?: number | null;
  existingSession?: AttendanceSessionRecord | null;
  pendingOperation?: PendingAttendanceOperation;
  shortSessionReview?: boolean;
}

/**
 * Abstract backend transaction adapter so production Firestore and unit-test stores
 * execute the exact same locking, validation, and idempotency logic.
 */
export interface AttendanceStoreAdapter {
  isConfigured(): boolean;
  isOnline(): boolean;
  fetchRecentEmployeeLogs(employee: SubmitPunchParams['employee']): Promise<any[]>;
  runAtomicPunch(fn: (tx: AtomicTx) => Promise<SubmitPunchResult>): Promise<SubmitPunchResult>;
  writeSideEffects?(params: {
    employee: SubmitPunchParams['employee'];
    punchType: 'punch_in' | 'punch_out';
    photoUrl: string;
    location: AttendanceLocationRecord;
    geofenceStatus?: GeofenceResult | null;
    timestampIso: string;
    sessionId: string;
  }): Promise<void>;
}

export interface AtomicTx {
  getOperation(operationId: string): Promise<any | null>;
  setOperation(operationId: string, data: any): Promise<void>;
  getLock(canonicalKey: string): Promise<any | null>;
  setLock(canonicalKey: string, data: any): Promise<void>;
  getSession(sessionId: string): Promise<any | null>;
  setSession(sessionId: string, data: any, merge?: boolean): Promise<void>;
  setAttendanceLog(logId: string, data: any): Promise<void>;
}

// Track in-flight operations per canonical employee key + punchType inside current browser tab
const inFlightSubmissions = new Map<string, Promise<SubmitPunchResult>>();

/**
 * Core deterministic + transactional punch submission algorithm (shared by Production & Tests).
 */
export async function executeTransactionalPunch(
  params: SubmitPunchParams,
  adapter: AttendanceStoreAdapter
): Promise<SubmitPunchResult> {
  const canonicalKey = resolveCanonicalEmployeeKey(params.employee);
  const operationId =
    params.operationId || createOperationId(params.punchType, canonicalKey, Date.now());
  const inFlightKey = `${canonicalKey}::${params.punchType}`;

  // Double-tap guard within same JS runtime: wait on existing active submission instead of firing 2 writes
  const activePromise = inFlightSubmissions.get(inFlightKey);
  if (activePromise) {
    return activePromise;
  }

  const runPromise = (async (): Promise<SubmitPunchResult> => {
    const capturedAtIso = params.capturedAtIso || new Date().toISOString();
    const capturedDate = parseTimestamp(capturedAtIso) || new Date();
    const businessDate = toBusinessDateKey(capturedDate);
    const empId = params.employee.employeeId || 'APEC-MEMBER';
    const authUid = auth?.currentUser?.uid || null;
    const deviceId = getOrCreateDeviceId();

    if (!adapter.isConfigured()) {
      return {
        ok: false,
        code: 'FAILED',
        message: 'Backend database is not configured.',
        operationId,
      };
    }

    if (!adapter.isOnline()) {
      const pendingOp: PendingAttendanceOperation = {
        operationId,
        canonicalEmployeeKey: canonicalKey,
        employeeId: empId,
        userId: params.employee.userId || params.employee.id,
        userName: params.employee.name,
        userEmail: params.employee.email,
        punchType: params.punchType,
        targetSessionId: params.targetSessionId || null,
        capturedAtIso,
        date: businessDate,
        location: params.location,
        geofenceStatus: params.geofenceStatus || null,
        capturedPhotoBase64: params.photoUrl.startsWith('data:') ? params.photoUrl : null,
        uploadedPhotoUrl: !params.photoUrl.startsWith('data:') ? params.photoUrl : null,
        deviceId,
        platform: params.platform || 'web',
        status: 'PENDING_SYNC',
        retryCount: 0,
        lastError: 'Device offline during submission.',
        lastAttemptAtIso: new Date().toISOString(),
      };
      savePendingOperation(pendingOp);
      return {
        ok: false,
        code: 'PENDING_SYNC',
        message:
          'You appear to be offline. Your attendance action is saved locally and queued for backend sync — it is NOT confirmed yet.',
        operationId,
        pendingOperation: pendingOp,
      };
    }

    try {
      // Pre-fetch recent attendance logs to catch legacy pre-migration open sessions cleanly
      let recentLogs: any[] = params.recentLogs || [];
      try {
        const fetched = await adapter.fetchRecentEmployeeLogs(params.employee);
        if (Array.isArray(fetched) && fetched.length > 0) {
          recentLogs = fetched;
        }
      } catch (prefetchErr) {
        // Non-fatal: continue to authoritative transaction
        console.warn('Prefetch attendance logs warning:', prefetchErr);
      }

      const derivedLegacySessions = buildEmployeeSessions({
        employee: params.employee,
        logs: recentLogs,
        nowMs: capturedDate.getTime(),
      });
      const openDerivedSession =
        derivedLegacySessions.find(
          (s) => s.date === businessDate && Boolean(s.checkInTimestamp) && !s.checkOutTimestamp
        ) || null;

      const txResult = await adapter.runAtomicPunch(async (tx) => {
        // 1. Strict Backend Idempotency Check
        const existingOp = await tx.getOperation(operationId);
        if (existingOp && existingOp.status === 'CONFIRMED') {
          return {
            ok: true,
            code: 'IDEMPOTENT_REPLAY' as const,
            message: 'Attendance operation was already confirmed by server.',
            operationId,
            sessionId: existingOp.sessionId,
            logId: existingOp.logId,
            durationMs: existingOp.durationMs ?? null,
          };
        }

        // 2. Read authoritative employee active lock
        const lockDoc = await tx.getLock(canonicalKey);
        const lockHasOpenSession = Boolean(
          lockDoc &&
            lockDoc.activeSessionId &&
            (lockDoc.status === 'CLOCKED_IN' ||
              lockDoc.status === 'INTERRUPTED' ||
              lockDoc.status === 'CHECKOUT_PENDING')
        );

        let lockedSessionDoc: any = null;
        if (lockHasOpenSession && lockDoc?.activeSessionId) {
          lockedSessionDoc = await tx.getSession(lockDoc.activeSessionId);
          // Verify locked session wasn't already closed/cancelled out-of-band
          if (
            lockedSessionDoc &&
            (lockedSessionDoc.status === 'COMPLETED' ||
              lockedSessionDoc.status === 'ADMIN_CORRECTED' ||
              lockedSessionDoc.status === 'CANCELLED' ||
              Boolean(lockedSessionDoc.checkOutTimestamp))
          ) {
            lockedSessionDoc = null;
          }
        }

        if (params.punchType === 'punch_in') {
          const lockedDate = lockedSessionDoc?.checkInTimestamp
            ? toBusinessDateKey(lockedSessionDoc.checkInTimestamp, BUSINESS_TIMEZONE)
            : lockedSessionDoc?.date || '';
          const sameDayLockedSession = lockedSessionDoc && lockedDate === businessDate ? lockedSessionDoc : null;

          const blockingSession: AttendanceSessionRecord | null = sameDayLockedSession
            ? (sameDayLockedSession as AttendanceSessionRecord)
            : openDerivedSession;

          if (blockingSession) {
            return {
              ok: false,
              code: 'DUPLICATE_OPEN_SESSION' as const,
              message:
                'You already have an active check-in session today. Please Punch Out before checking in again.',
              operationId,
              existingSession: blockingSession,
            };
          }

          const sessionId = `sess_${canonicalKey}_${capturedDate.getTime().toString(36)}_${operationId.slice(-6)}`;
          const punchInLogId = operationId;

          const logPayload = {
            employeeId: empId,
            userId: params.employee.userId || params.employee.id || authUid || null,
            ...(authUid ? { authUid } : {}),
            canonicalEmployeeKey: canonicalKey,
            userName: params.employee.name,
            userEmail: params.employee.email,
            type: 'punch_in',
            sessionId,
            operationId,
            date: businessDate,
            photoUrl: params.photoUrl,
            location: params.location,
            geofenceStatus: params.geofenceStatus || null,
            deviceId,
            platform: params.platform || 'web',
            appVersion: params.appVersion || null,
            timestamp: capturedAtIso,
          };

          const sessionPayload: Partial<AttendanceSessionRecord> = {
            id: sessionId,
            sessionId,
            canonicalEmployeeKey: canonicalKey,
            employeeId: empId,
            userId: params.employee.userId || params.employee.id || authUid || null,
            ...(authUid ? { authUid } as any : {}),
            userName: params.employee.name,
            userEmail: params.employee.email,
            date: businessDate,
            status: 'CLOCKED_IN',
            checkInLogId: punchInLogId,
            checkOutLogId: null,
            checkInTimestamp: capturedAtIso,
            checkOutTimestamp: null,
            checkInLocation: params.location,
            checkOutLocation: null,
            durationMs: null,
            geofenceStatus: params.geofenceStatus || null,
            operationIdIn: operationId,
            operationIdOut: null,
            deviceId,
            platform: params.platform || 'web',
            appVersion: params.appVersion || null,
          };

          await tx.setAttendanceLog(punchInLogId, logPayload);
          await tx.setSession(sessionId, sessionPayload, false);
          await tx.setLock(canonicalKey, {
            canonicalEmployeeKey: canonicalKey,
            employeeId: empId,
            userEmail: params.employee.email,
            ...(authUid ? { authUid } : {}),
            activeSessionId: sessionId,
            checkInLogId: punchInLogId,
            checkInTimestamp: capturedAtIso,
            checkInLocation: params.location,
            status: 'CLOCKED_IN',
            deviceId,
            updatedAtIso: capturedAtIso,
          });
          await tx.setOperation(operationId, {
            operationId,
            canonicalEmployeeKey: canonicalKey,
            employeeId: empId,
            userEmail: params.employee.email,
            ...(authUid ? { authUid } : {}),
            punchType: 'punch_in',
            status: 'CONFIRMED',
            sessionId,
            logId: punchInLogId,
            timestamp: capturedAtIso,
          });

          return {
            ok: true,
            code: 'CONFIRMED' as const,
            message: 'Checked in successfully.',
            operationId,
            sessionId,
            logId: punchInLogId,
          };
        }

        // PUNCH OUT PATH
        let targetSession: any = null;
        if (params.targetSessionId) {
          targetSession = await tx.getSession(params.targetSessionId);
          if (!targetSession && openDerivedSession?.sessionId === params.targetSessionId) {
            targetSession = openDerivedSession;
          }
        }
        if (!targetSession && lockedSessionDoc) {
          targetSession = lockedSessionDoc;
        }
        if (!targetSession && openDerivedSession) {
          targetSession = openDerivedSession;
        }

        if (!targetSession) {
          return {
            ok: false,
            code: 'NO_OPEN_SESSION' as const,
            message:
              'No active open check-in session was found to close. Punch-out requires an open attendance session.',
            operationId,
          };
        }

        if (
          targetSession.status === 'COMPLETED' ||
          targetSession.status === 'ADMIN_CORRECTED' ||
          targetSession.status === 'CANCELLED' ||
          Boolean(targetSession.checkOutTimestamp)
        ) {
          return {
            ok: false,
            code: 'INVALID_SESSION_STATE' as const,
            message: 'Target attendance session has already been closed.',
            operationId,
            existingSession: targetSession,
          };
        }

        const inDate = parseTimestamp(targetSession.checkInTimestamp);
        const durationMs = inDate ? capturedDate.getTime() - inDate.getTime() : 0;

        if (durationMs < 0) {
          return {
            ok: false,
            code: 'INVALID_SESSION_STATE' as const,
            message: 'Checkout timestamp cannot precede original check-in timestamp.',
            operationId,
            existingSession: targetSession,
          };
        }

        const shortCheck = classifyShortSession(durationMs, DEFAULT_ATTENDANCE_POLICY);
        const nextStatus: AttendanceSessionLifecycle = 'COMPLETED';
        const punchOutLogId = operationId;
        const targetSid = targetSession.sessionId || targetSession.id;

        const outLogPayload = {
          employeeId: empId,
          userId: params.employee.userId || params.employee.id || authUid || null,
          ...(authUid ? { authUid } : {}),
          canonicalEmployeeKey: canonicalKey,
          userName: params.employee.name,
          userEmail: params.employee.email,
          type: 'punch_out',
          sessionId: targetSid,
          relatedCheckInId: targetSession.checkInLogId || null,
          operationId,
          date: businessDate,
          durationMs,
          shortSessionReview: false,
          photoUrl: params.photoUrl,
          location: params.location,
          deviceId,
          platform: params.platform || 'web',
          appVersion: params.appVersion || null,
          timestamp: capturedAtIso,
        };

        await tx.setAttendanceLog(punchOutLogId, outLogPayload);
        await tx.setSession(
          targetSid,
          {
            ...targetSession,
            id: targetSid,
            sessionId: targetSid,
            canonicalEmployeeKey: canonicalKey,
            ...(authUid && !(targetSession as any).authUid ? { authUid } : {}),
            status: nextStatus,
            checkOutLogId: punchOutLogId,
            checkOutTimestamp: capturedAtIso,
            checkOutLocation: params.location,
            durationMs,
            shortSessionCategory: shortCheck.category,
            requiresReview: false,
            reviewReason: null,
            operationIdOut: operationId,
          },
          true
        );

        await tx.setLock(canonicalKey, {
          canonicalEmployeeKey: canonicalKey,
          employeeId: empId,
          userEmail: params.employee.email,
          ...(authUid ? { authUid } : {}),
          activeSessionId: null,
          status: 'NOT_CLOCKED_IN',
          lastCompletedSessionId: targetSid,
          updatedAtIso: capturedAtIso,
        });

        await tx.setOperation(operationId, {
          operationId,
          canonicalEmployeeKey: canonicalKey,
          employeeId: empId,
          userEmail: params.employee.email,
          ...(authUid ? { authUid } : {}),
          punchType: 'punch_out',
          status: 'CONFIRMED',
          sessionId: targetSid,
          logId: punchOutLogId,
          durationMs,
          timestamp: capturedAtIso,
        });

        return {
          ok: true,
          code: 'CONFIRMED' as const,
          message: shortCheck.requiresReview
            ? 'Checked out successfully. Session flagged for short-duration policy review.'
            : 'Checked out successfully.',
          operationId,
          sessionId: targetSid,
          logId: punchOutLogId,
          durationMs,
          shortSessionReview: shortCheck.requiresReview,
        };
      });

      if (txResult.ok && txResult.code === 'CONFIRMED' && adapter.writeSideEffects) {
        // Run non-authoritative telemetry & activity feed AFTER transaction commit; never fail punch on side-effects
        adapter
          .writeSideEffects({
            employee: params.employee,
            punchType: params.punchType,
            photoUrl: params.photoUrl,
            location: params.location,
            geofenceStatus: params.geofenceStatus,
            timestampIso: capturedAtIso,
            sessionId: txResult.sessionId || '',
          })
          .catch((sideErr) => {
            console.warn('Non-fatal punch side-effect write warning:', sideErr);
          });
      }

      if (txResult.ok) {
        removePendingOperation(operationId);
      }

      return txResult;
    } catch (err: any) {
      if (isTransientNetworkError(err)) {
        const pendingOp: PendingAttendanceOperation = {
          operationId,
          canonicalEmployeeKey: canonicalKey,
          employeeId: empId,
          userId: params.employee.userId || params.employee.id,
          userName: params.employee.name,
          userEmail: params.employee.email,
          punchType: params.punchType,
          targetSessionId: params.targetSessionId || null,
          capturedAtIso,
          date: businessDate,
          location: params.location,
          geofenceStatus: params.geofenceStatus || null,
          capturedPhotoBase64: params.photoUrl.startsWith('data:') ? params.photoUrl : null,
          uploadedPhotoUrl: !params.photoUrl.startsWith('data:') ? params.photoUrl : null,
          deviceId,
          platform: params.platform || 'web',
          status: 'PENDING_SYNC',
          retryCount: 1,
          lastError: err?.message || 'Network timeout / connection interrupted',
          lastAttemptAtIso: new Date().toISOString(),
        };
        savePendingOperation(pendingOp);
        return {
          ok: false,
          code: 'PENDING_SYNC',
          message:
            'Network connection was interrupted or timed out before confirmation. Your punch is queued with its idempotency ID and will sync safely.',
          operationId,
          pendingOperation: pendingOp,
        };
      }

      return {
        ok: false,
        code: 'FAILED',
        message: err?.message || 'Attendance submission failed. Original state preserved.',
        operationId,
      };
    }
  })().finally(() => {
    inFlightSubmissions.delete(inFlightKey);
  });

  inFlightSubmissions.set(inFlightKey, runPromise);
  return runPromise;
}

/**
 * Production Firestore Adapter implementation
 */
export function createFirestoreAttendanceAdapter(): AttendanceStoreAdapter {
  const isPermissionError = (err: any) =>
    String(err?.code || '').toLowerCase().includes('permission-denied') ||
    String(err?.message || '').toLowerCase().includes('missing or insufficient permissions');

  return {
    isConfigured: () => Boolean(db),
    isOnline: () => (typeof navigator === 'undefined' ? true : navigator.onLine !== false),

    async fetchRecentEmployeeLogs(employee) {
      if (!db) return [];
      const ref = collection(db, 'attendance');
      const queries = [];
      if (employee.email) {
        const trimmedEmail = employee.email.trim();
        const lowerEmail = trimmedEmail.toLowerCase();
        queries.push(query(ref, where('userEmail', '==', lowerEmail), limit(60)));
        if (trimmedEmail !== lowerEmail) {
          queries.push(query(ref, where('userEmail', '==', trimmedEmail), limit(60)));
        }
      }
      if (employee.employeeId && employee.employeeId !== 'APEC-MEMBER') {
        queries.push(query(ref, where('employeeId', '==', employee.employeeId), limit(60)));
      }
      const uid = employee.userId || auth?.currentUser?.uid;
      if (uid) {
        queries.push(query(ref, where('authUid', '==', uid), limit(60)));
      }
      if (queries.length === 0) {
        queries.push(query(ref, orderBy('timestamp', 'desc'), limit(60)));
      }
      const settled = await withTimeout(
        Promise.allSettled(queries.map((q) => getDocs(q))),
        8000,
        'fetchRecentEmployeeLogs'
      );
      const map = new Map<string, any>();
      settled.forEach((res) => {
        if (res.status === 'fulfilled') {
          res.value.docs.forEach((d: any) => {
            const raw = (d.data() || {}) as Record<string, any>;
            const iso = parseTimestamp(raw.timestamp)?.toISOString() || new Date().toISOString();
            map.set(d.id, { id: d.id, ...raw, timestamp: iso });
          });
        }
      });
      return Array.from(map.values()).filter((l) => doesRecordBelongToEmployee(l, employee));
    },

    async runAtomicPunch(fn) {
      if (!db) {
        throw new Error('Firestore not initialized');
      }

      const executeWithCollections = async (includeAuxiliaryCollections: boolean) => {
        return withTimeout(
          runTransaction(db, async (tx) => {
            const atomicTx: AtomicTx = {
              async getOperation(opId) {
                if (!includeAuxiliaryCollections) {
                  const snap = await tx.get(doc(db, 'attendance', opId));
                  if (!snap.exists()) return null;
                  const data = snap.data() || {};
                  return { status: 'CONFIRMED', sessionId: data.sessionId, logId: snap.id, durationMs: data.durationMs ?? null };
                }
                const snap = await tx.get(doc(db, 'attendance_operations', opId));
                return snap.exists() ? snap.data() : null;
              },
              async setOperation(opId, data) {
                if (!includeAuxiliaryCollections) return;
                tx.set(doc(db, 'attendance_operations', opId), {
                  ...data,
                  serverTimestamp: serverTimestamp(),
                });
              },
              async getLock(key) {
                if (!includeAuxiliaryCollections) return null;
                const snap = await tx.get(doc(db, 'attendance_active_locks', key));
                return snap.exists() ? snap.data() : null;
              },
              async setLock(key, data) {
                if (!includeAuxiliaryCollections) return;
                tx.set(
                  doc(db, 'attendance_active_locks', key),
                  { ...data, updatedAt: serverTimestamp() },
                  { merge: true }
                );
              },
              async getSession(sid) {
                if (!includeAuxiliaryCollections) return null;
                const snap = await tx.get(doc(db, 'attendance_sessions', sid));
                return snap.exists() ? { id: snap.id, ...snap.data() } : null;
              },
              async setSession(sid, data, merge = true) {
                if (!includeAuxiliaryCollections) return;
                tx.set(
                  doc(db, 'attendance_sessions', sid),
                  { ...data, updatedAt: serverTimestamp() },
                  { merge }
                );
              },
              async setAttendanceLog(logId, data) {
                const tsDate = parseTimestamp(data.timestamp) || new Date();
                tx.set(doc(db, 'attendance', logId), {
                  ...data,
                  timestamp: Timestamp.fromDate(tsDate),
                  clientTimestampIso: tsDate.toISOString(),
                  serverTimestamp: serverTimestamp(),
                });
              },
            };
            return fn(atomicTx);
          }),
          TRANSACTION_TIMEOUT_MS,
          'attendanceRunTransaction'
        );
      };

      try {
        return await executeWithCollections(true);
      } catch (err: any) {
        // Graceful fallback if Firebase Console rules only whitelist `attendance` collection
        if (isPermissionError(err)) {
          console.warn(
            'Auxiliary attendance lock/session collections blocked by Firestore rules; falling back to attendance-only atomic idempotency.'
          );
          return await executeWithCollections(false);
        }
        throw err;
      }
    },

    async writeSideEffects(params) {
      if (!db) return;
      const nowDate = parseTimestamp(params.timestampIso) || new Date();
      try {
        await addDoc(collection(db, 'telemetry'), {
          employeeId: params.employee.employeeId || 'APEC-MEMBER',
          userId: params.employee.userId || params.employee.id || auth?.currentUser?.uid || null,
          ...(auth?.currentUser?.uid ? { authUid: auth.currentUser.uid } : {}),
          userName: params.employee.name,
          userEmail: params.employee.email,
          type: params.punchType,
          date: toBusinessDateKey(nowDate),
          sessionId: params.sessionId,
          photoUrl: params.photoUrl,
          location: params.location,
          timestamp: Timestamp.fromDate(nowDate),
        });
      } catch (tErr) {
        console.warn('Telemetry mirror write warning:', tErr);
      }

      try {
        let activityDesc = `Location: ${(params.location.address || '').slice(0, 60)}`;
        if (params.geofenceStatus) {
          if (params.geofenceStatus.status === 'Verified') {
            activityDesc = `📍 Verified On-Site (${params.geofenceStatus.assignedProjectName}) · ${activityDesc}`;
          } else if (params.geofenceStatus.status === 'Off-Site') {
            activityDesc = `⚠️ Off-Site (${((params.geofenceStatus.distanceMeters || 0) / 1000).toFixed(2)} km from ${params.geofenceStatus.assignedProjectName}) · ${activityDesc}`;
          }
        }
        await addDoc(collection(db, 'activities'), {
          title: `${params.employee.name} Punched ${params.punchType === 'punch_in' ? 'In' : 'Out'}`,
          desc: activityDesc,
          type: 'task',
          sessionId: params.sessionId,
          timestamp: Timestamp.fromDate(nowDate),
        });
      } catch (aErr) {
        console.warn('Activities log write warning:', aErr);
      }
    },
  };
}

// Local durable pending-queue helpers
export function loadPendingOperations(): PendingAttendanceOperation[] {
  if (!hasBrowserStorage()) return [];
  try {
    const raw = localStorage.getItem(PENDING_ATTENDANCE_OPS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function savePendingOperation(op: PendingAttendanceOperation): void {
  if (!hasBrowserStorage()) return;
  try {
    const list = loadPendingOperations();
    const idx = list.findIndex((item) => item.operationId === op.operationId);
    if (idx >= 0) {
      list[idx] = { ...op, retryCount: (list[idx].retryCount || 0) + 1 };
    } else {
      list.unshift(op);
    }
    localStorage.setItem(PENDING_ATTENDANCE_OPS_KEY, JSON.stringify(list.slice(0, 30)));
  } catch (err) {
    console.warn('Failed to persist pending attendance operation:', err);
  }
}

export function removePendingOperation(operationId: string): void {
  if (!hasBrowserStorage()) return;
  try {
    const list = loadPendingOperations().filter((op) => op.operationId !== operationId);
    localStorage.setItem(PENDING_ATTENDANCE_OPS_KEY, JSON.stringify(list));
  } catch {
    // ignore
  }
}

export async function flushPendingAttendanceOperations(
  uploadPhotoFn: (base64OrUrl: string, empId: string) => Promise<string>,
  adapter: AttendanceStoreAdapter = createFirestoreAttendanceAdapter()
): Promise<{ syncedCount: number; remainingCount: number; results: SubmitPunchResult[] }> {
  const queue = loadPendingOperations().filter(
    (op) => op.status === 'PENDING_SYNC' || op.status === 'SYNCING'
  );
  if (queue.length === 0 || !adapter.isOnline() || !adapter.isConfigured()) {
    return { syncedCount: 0, remainingCount: queue.length, results: [] };
  }

  let syncedCount = 0;
  const results: SubmitPunchResult[] = [];
  // Replay oldest-first to preserve causal check-in -> check-out sequence
  const chronological = [...queue].reverse();

  for (const op of chronological) {
    let photoUrl = op.uploadedPhotoUrl || op.capturedPhotoBase64 || '';
    if (photoUrl.startsWith('data:')) {
      try {
        photoUrl = await uploadPhotoFn(photoUrl, op.employeeId);
      } catch {
        // Keep base64 fallback so retry doesn't stall forever
      }
    }

    const res = await executeTransactionalPunch(
      {
        operationId: op.operationId,
        punchType: op.punchType,
        employee: {
          id: op.userId,
          userId: op.userId,
          employeeId: op.employeeId,
          name: op.userName,
          email: op.userEmail,
        },
        photoUrl,
        location: op.location,
        geofenceStatus: op.geofenceStatus,
        targetSessionId: op.targetSessionId,
        capturedAtIso: op.capturedAtIso,
        platform: op.platform,
      },
      adapter
    );

    results.push(res);
    if (res.ok || res.code === 'DUPLICATE_OPEN_SESSION' || res.code === 'INVALID_SESSION_STATE') {
      // Confirmed OR permanently invalid/already completed on backend => remove from pending queue
      removePendingOperation(op.operationId);
      if (res.ok) syncedCount++;
    }
  }

  return {
    syncedCount,
    remainingCount: loadPendingOperations().length,
    results,
  };
}

/**
 * Employee submits an auditable Checkout Correction Request or Assistance Request
 * without altering original check-in data.
 */
export async function submitCorrectionRequest(params: {
  session: AttendanceSessionRecord;
  requestType: 'CHECKOUT_CORRECTION' | 'ADMIN_ASSISTANCE';
  requestedCheckoutTimestamp?: string | null;
  reason: string;
  requestedBy: string;
}): Promise<{ ok: boolean; id?: string; error?: string }> {
  const reqPayload: AttendanceCorrectionRequest = {
    sessionId: params.session.sessionId,
    checkInLogId: params.session.checkInLogId,
    canonicalEmployeeKey: params.session.canonicalEmployeeKey,
    employeeId: params.session.employeeId,
    employeeName: params.session.userName,
    employeeEmail: params.session.userEmail,
    checkInTimestamp: params.session.checkInTimestamp || new Date().toISOString(),
    requestedCheckoutTimestamp: params.requestedCheckoutTimestamp || null,
    requestType: params.requestType,
    reason: params.reason.trim() || 'Missed punch-out recovery request',
    status: 'PENDING_ADMIN_REVIEW',
    requestedBy: params.requestedBy,
    requestedAt: new Date().toISOString(),
  };

  if (!db) {
    return { ok: false, error: 'Database unavailable' };
  }

  try {
    const docRef = await withTimeout(
      addDoc(collection(db, 'attendance_correction_requests'), {
        ...reqPayload,
        ...(auth?.currentUser?.uid ? { authUid: auth.currentUser.uid, requestedByUid: auth.currentUser.uid } : {}),
        serverTimestamp: serverTimestamp(),
      }),
      10_000,
      'submitCorrectionRequest'
    );

    try {
      await addDoc(collection(db, 'activities'), {
        title: 'Attendance Correction Requested',
        desc: `${params.session.userName} (${params.session.employeeId}) requested ${params.requestType.replace(/_/g, ' ').toLowerCase()} for check-in on ${params.session.date}. Reason: ${reqPayload.reason}`,
        type: 'alert',
        sessionId: params.session.sessionId,
        timestamp: serverTimestamp(),
      });
    } catch {
      // non-fatal
    }

    return { ok: true, id: docRef.id };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Unable to submit correction request.' };
  }
}

function stripUndefinedDeep(value: any): any {
  if (Array.isArray(value)) {
    return value.filter((item) => item !== undefined).map(stripUndefinedDeep);
  }
  if (
    value &&
    typeof value === 'object' &&
    Object.getPrototypeOf(value) === Object.prototype
  ) {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(value)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out;
  }
  return value;
}

/**
 * Auditable Administrator Correction:
 * Preserves original timestamps/locations verbatim inside `adminCorrection` snapshot,
 * records corrected checkout/status + actor + reason, and clears active lock if needed.
 */
export async function applyAdminSessionCorrection(params: {
  session: AttendanceSessionRecord;
  correctedCheckoutIso?: string | null;
  correctedStatus: 'ADMIN_CORRECTED' | 'CANCELLED' | 'COMPLETED';
  correctionReason: string;
  adminId: string;
  adminName: string;
  correctionRequestId?: string | null;
}): Promise<{ ok: boolean; error?: string }> {
  if (!db) return { ok: false, error: 'Firestore not initialized' };
  const reason = params.correctionReason.trim();
  if (!reason) {
    return { ok: false, error: 'An administrative correction reason is mandatory for audit compliance.' };
  }

  const nowIso = new Date().toISOString();
  const inMs = params.session.checkInTimestamp
    ? parseTimestamp(params.session.checkInTimestamp)?.getTime() || 0
    : 0;
  const outDate = params.correctedCheckoutIso ? parseTimestamp(params.correctedCheckoutIso) : null;
  const durationMs =
    outDate && inMs > 0 ? outDate.getTime() - inMs : params.session.durationMs ?? null;

  if (durationMs !== null && durationMs < 0) {
    return { ok: false, error: 'Corrected checkout timestamp cannot precede original check-in timestamp.' };
  }

  try {
    // Safely probe whether `attendance_sessions/{sid}` exists using a list query so legacy
    // sessions without a session doc don't fail `tx.get` on `resource == null`.
    const sid = params.session.sessionId;
    const existingListSnap = await withTimeout(
      getDocs(query(collection(db, 'attendance_sessions'), where('sessionId', '==', sid), limit(1))),
      8_000,
      'probeAdminCorrectionSession'
    ).catch(() => null);
    const sessionDocAlreadyExists = Boolean(existingListSnap && !existingListSnap.empty);

    await withTimeout(
      runTransaction(db, async (tx) => {
        const sessRef = doc(db, 'attendance_sessions', sid);
        const lockRef = doc(db, 'attendance_active_locks', params.session.canonicalEmployeeKey);

        const sessSnap = sessionDocAlreadyExists ? await tx.get(sessRef) : null;
        const lockSnap = await tx.get(lockRef);

        const existingData = sessSnap?.exists() ? sessSnap.data() : {};
        const originalSnapshot = {
          originalCheckInTimestamp:
            existingData.adminCorrection?.originalCheckInTimestamp ??
            params.session.checkInTimestamp,
          originalCheckOutTimestamp:
            existingData.adminCorrection?.originalCheckOutTimestamp ??
            params.session.checkOutTimestamp,
          originalStatus: existingData.adminCorrection?.originalStatus ?? params.session.status,
          correctedCheckoutTimestamp: outDate ? outDate.toISOString() : params.session.checkOutTimestamp,
          correctedStatus: params.correctedStatus,
          correctionReason: reason,
          correctedBy: params.adminId,
          correctedByName: params.adminName,
          correctedAt: nowIso,
        };

        if (sessSnap?.exists()) {
          // Only update mutable review/checkout fields so immutable-key rules never reject existing docs
          tx.set(
            sessRef,
            stripUndefinedDeep({
              status: params.correctedStatus,
              checkOutTimestamp: outDate ? outDate.toISOString() : params.session.checkOutTimestamp ?? null,
              durationMs,
              requiresReview: false,
              reviewReason: `Admin corrected: ${reason}`,
              adminCorrection: originalSnapshot,
              updatedAt: serverTimestamp(),
            }),
            { merge: true }
          );
        } else {
          tx.set(
            sessRef,
            stripUndefinedDeep({
              ...params.session,
              id: sid,
              sessionId: sid,
              status: params.correctedStatus,
              checkOutTimestamp: outDate ? outDate.toISOString() : params.session.checkOutTimestamp ?? null,
              durationMs,
              requiresReview: false,
              reviewReason: `Admin corrected: ${reason}`,
              adminCorrection: originalSnapshot,
              updatedAt: serverTimestamp(),
            }),
            { merge: true }
          );
        }

        // Release lock if this session is currently locking the employee
        if (lockSnap.exists() && lockSnap.data()?.activeSessionId === sid) {
          tx.set(
            lockRef,
            {
              activeSessionId: null,
              status: 'NOT_CLOCKED_IN',
              lastCorrectedSessionId: sid,
              updatedAt: serverTimestamp(),
            },
            { merge: true }
          );
        }

        // If cancelled, mark underlying raw attendance logs non-destructively (never delete history!)
        if (params.correctedStatus === 'CANCELLED') {
          if (params.session.checkInLogId) {
            tx.set(
              doc(db, 'attendance', params.session.checkInLogId),
              {
                status: 'CANCELLED',
                isCancelled: true,
                cancelledAt: nowIso,
                cancelledBy: params.adminId,
                cancelReason: reason,
              },
              { merge: true }
            );
          }
          if (params.session.checkOutLogId) {
            tx.set(
              doc(db, 'attendance', params.session.checkOutLogId),
              {
                status: 'CANCELLED',
                isCancelled: true,
                cancelledAt: nowIso,
                cancelledBy: params.adminId,
                cancelReason: reason,
              },
              { merge: true }
            );
          }
        }

        if (params.correctionRequestId) {
          tx.set(
            doc(db, 'attendance_correction_requests', params.correctionRequestId),
            {
              status: 'APPROVED',
              reviewedBy: params.adminId,
              reviewedByName: params.adminName,
              reviewedAt: nowIso,
              reviewNotes: reason,
            },
            { merge: true }
          );
        }
      }),
      TRANSACTION_TIMEOUT_MS,
      'applyAdminSessionCorrection'
    );

    try {
      await addDoc(collection(db, 'activities'), {
        title: `Attendance ${params.correctedStatus === 'CANCELLED' ? 'Cancelled (Audited)' : 'Corrected'} by Admin`,
        desc: `${params.session.userName} (${params.session.employeeId}) session ${params.session.sessionId} updated to ${params.correctedStatus} by ${params.adminName}. Reason: ${reason}`,
        type: 'alert',
        sessionId: params.session.sessionId,
        timestamp: serverTimestamp(),
      });
    } catch {
      // non-fatal
    }

    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Failed to apply admin correction.' };
  }
}

/**
 * Non-destructive cancellation for individual attendance log entries (preserves full original document).
 */
export async function softCancelAttendanceLog(params: {
  log: any;
  adminId: string;
  adminName: string;
  reason: string;
}): Promise<{ ok: boolean; error?: string }> {
  if (!db) return { ok: false, error: 'Firestore not initialized' };
  const cleanReason = params.reason.trim() || 'Administrative audit cancellation';
  const nowIso = new Date().toISOString();

  try {
    await withTimeout(
      updateDoc(doc(db, 'attendance', params.log.id), {
        status: 'CANCELLED',
        isCancelled: true,
        cancelledAt: nowIso,
        cancelledBy: params.adminId,
        cancelledByName: params.adminName,
        cancelReason: cleanReason,
      }),
      10_000,
      'softCancelAttendanceLog'
    );

    if (params.log.sessionId) {
      try {
        await updateDoc(doc(db, 'attendance_sessions', params.log.sessionId), {
          status: 'CANCELLED',
          requiresReview: false,
          reviewReason: `Log cancelled by ${params.adminName}: ${cleanReason}`,
          adminCorrection: {
            originalCheckInTimestamp: params.log.timestamp || null,
            correctedStatus: 'CANCELLED',
            correctionReason: cleanReason,
            correctedBy: params.adminId,
            correctedByName: params.adminName,
            correctedAt: nowIso,
          },
        });
      } catch {
        // non-fatal if legacy session without session doc
      }
    }

    const canonicalKey =
      params.log.canonicalEmployeeKey ||
      resolveCanonicalEmployeeKey({
        employeeId: params.log.employeeId,
        email: params.log.userEmail,
        id: params.log.userId,
      });
    if (canonicalKey && canonicalKey !== 'unknown') {
      try {
        await withTimeout(
          runTransaction(db, async (tx) => {
            const lockRef = doc(db, 'attendance_active_locks', canonicalKey);
            const lockSnap = await tx.get(lockRef);
            if (
              lockSnap.exists() &&
              (lockSnap.data()?.checkInLogId === params.log.id ||
                (params.log.sessionId && lockSnap.data()?.activeSessionId === params.log.sessionId))
            ) {
              tx.set(
                lockRef,
                {
                  activeSessionId: null,
                  status: 'NOT_CLOCKED_IN',
                  updatedAt: serverTimestamp(),
                },
                { merge: true }
              );
            }
          }),
          8000,
          'releaseLockOnCancel'
        );
      } catch {
        // non-fatal
      }
    }

    try {
      await addDoc(collection(db, 'activities'), {
        title: 'Attendance Record Voided (Preserved)',
        desc: `Attendance record for ${params.log.userName || 'Employee'} (${params.log.employeeId || 'ID'}) voided non-destructively by ${params.adminName}. Reason: ${cleanReason}`,
        type: 'alert',
        timestamp: serverTimestamp(),
      });
    } catch {
      // non-fatal
    }

    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Failed to void attendance record.' };
  }
}

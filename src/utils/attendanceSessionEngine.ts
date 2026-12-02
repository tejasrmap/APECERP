/**
 * APEC ERP — Deterministic Attendance Session Lifecycle & Integrity Engine
 *
 * Single authoritative pure-TS module shared across Attendance UI, Dashboard Overview,
 * Live Tracking, Tracking Health Monitor, Reports Engine, and Automated Tests.
 */

import {
  AttendanceCorrectionRequest,
  AttendanceLocationRecord,
  AttendancePolicyConfig,
  AttendanceSessionLifecycle,
  AttendanceSessionRecord,
  AttendanceUiState,
  EmployeeAttendanceState,
  LocationCaptureSource,
  PendingAttendanceOperation,
  ShortSessionCategory,
} from '../types/attendance';
import { isOperationalIndiaCoordinate, isValidCoordinate, parseTimestamp } from './liveTrackingService';

export const BUSINESS_TIMEZONE = 'Asia/Kolkata';

export const DEFAULT_ATTENDANCE_POLICY: AttendancePolicyConfig = {
  shortSessionThresholdMs: 5 * 60_000,      // < 5 min triggers policy short-session review
  accidentalPunchThresholdMs: 2 * 60_000,   // < 2 min classified as possible accidental punch
  duplicateWindowMs: 5 * 60_000,            // <= 5 min repeated check-in/out window
  staleOpenSessionHours: 16,                // > 16h or prior-day unclosed => CHECKOUT_PENDING
  locationDisplacementMeters: 50_000,       // > 50 km within short window => location review
  displacementWindowMs: 30 * 60_000,
  maxAcceptableAccuracyMeters: 500,
};

/**
 * Generates a unique, collision-resistant idempotency identifier for a single punch intent.
 */
export function createOperationId(
  punchType: 'punch_in' | 'punch_out',
  canonicalEmpKey: string,
  nowMs: number = Date.now()
): string {
  const safeKey = canonicalEmpKey.replace(/[^a-z0-9_-]/gi, '_').slice(0, 24) || 'member';
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 12)
      : `${Math.random().toString(36).slice(2, 10)}${nowMs.toString(36)}`;
  return `op_${punchType}_${safeKey}_${nowMs.toString(36)}_${rand}`;
}

/**
 * Resolves a deterministic, Firestore-doc-ID-safe canonical employee key.
 * Uses lowercase employeeId when available (never empty/generic), falling back to email or id.
 */
export function resolveCanonicalEmployeeKey(employee: {
  employeeId?: string | null;
  email?: string | null;
  userEmail?: string | null;
  id?: string | null;
  userId?: string | null;
} | null | undefined): string {
  if (!employee) return 'unknown';
  const empId = (employee.employeeId || '').trim().toLowerCase();
  const raw =
    (empId && empId !== 'apec-member' && empId !== 'n/a' ? empId : '') ||
    (employee.email || employee.userEmail || '').trim().toLowerCase() ||
    (employee.userId || employee.id || '').trim().toLowerCase() ||
    'unknown';
  // Firestore document IDs must not contain `/`
  return raw.replace(/[/\\.\s#$\[\]]+/g, '_');
}

/**
 * Returns YYYY-MM-DD in the configured business timezone (default Asia/Kolkata).
 */
export function toBusinessDateKey(
  input: any,
  timeZone: string = BUSINESS_TIMEZONE
): string {
  const date = parseTimestamp(input);
  if (!date) return '';
  try {
    return date.toLocaleDateString('en-CA', { timeZone });
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

/**
 * Validates and enriches captured coordinates while preserving raw latitude/longitude.
 */
export function validateAndBuildLocationRecord(params: {
  latitude: number;
  longitude: number;
  accuracy?: number | null;
  address?: string | null;
  gpsCapturedAtMs?: number | null;
  locationSource?: LocationCaptureSource;
  isMockLocation?: boolean;
  capturedAtMs?: number;
  policy?: AttendancePolicyConfig;
}): { valid: boolean; error?: string; location?: AttendanceLocationRecord } {
  const {
    latitude,
    longitude,
    accuracy = 0,
    address,
    gpsCapturedAtMs,
    locationSource = 'gps-high-accuracy',
    isMockLocation = false,
    capturedAtMs = Date.now(),
    policy = DEFAULT_ATTENDANCE_POLICY,
  } = params;

  if (!isValidCoordinate(latitude, longitude)) {
    return {
      valid: false,
      error: 'Invalid GPS coordinates received (zero or out-of-range). Please re-capture location.',
    };
  }

  const latNum = Number(latitude);
  const lngNum = Number(longitude);
  const accNum = Number.isFinite(Number(accuracy)) && Number(accuracy) >= 0 ? Number(accuracy) : 0;

  const isInsideIndia = isOperationalIndiaCoordinate(latNum, lngNum);
  const notes: string[] = [];
  if (isMockLocation) {
    notes.push('Mock location provider flagged by OS');
  }
  if (!isInsideIndia) {
    notes.push(
      `Coordinates (${latNum.toFixed(4)}, ${lngNum.toFixed(4)}) fall outside standard India operational region — flagged for review`
    );
  }
  if (accNum > policy.maxAcceptableAccuracyMeters) {
    notes.push(`Low GPS accuracy (±${Math.round(accNum)}m)`);
  }

  const resolvedTz =
    typeof Intl !== 'undefined'
      ? Intl.DateTimeFormat().resolvedOptions().timeZone || BUSINESS_TIMEZONE
      : BUSINESS_TIMEZONE;

  const gpsIso =
    gpsCapturedAtMs && Number.isFinite(gpsCapturedAtMs) && gpsCapturedAtMs > 0
      ? new Date(gpsCapturedAtMs).toISOString()
      : new Date(capturedAtMs).toISOString();

  const cleanAddress =
    typeof address === 'string' && address.trim()
      ? address.trim()
      : `Coordinates: ${latNum.toFixed(6)}, ${lngNum.toFixed(6)}`;

  return {
    valid: true,
    location: {
      latitude: latNum,
      longitude: lngNum,
      accuracy: accNum,
      address: cleanAddress,
      gpsCapturedAt: gpsIso,
      locationSource,
      timezone: resolvedTz,
      timezoneOffsetMinutes: new Date(capturedAtMs).getTimezoneOffset(),
      isMockLocation,
      isOutsideOperationalRegion: !isInsideIndia,
      locationIntegrityNote: notes.length > 0 ? notes.join('; ') : null,
    },
  };
}

/**
 * Classifies completed sessions under configurable policy thresholds without deleting/hiding them.
 */
export function classifyShortSession(
  durationMs: number,
  policy: AttendancePolicyConfig = DEFAULT_ATTENDANCE_POLICY
): {
  category: ShortSessionCategory | null;
  requiresReview: boolean;
  reason: string | null;
} {
  if (durationMs < 0) {
    return {
      category: 'REQUIRES_REVIEW',
      requiresReview: true,
      reason: 'Checkout timestamp precedes check-in timestamp.',
    };
  }
  if (durationMs < policy.accidentalPunchThresholdMs) {
    const secs = Math.max(1, Math.round(durationMs / 1000));
    return {
      category: 'POSSIBLE_ACCIDENTAL_PUNCH',
      requiresReview: true,
      reason: `Session lasted ${secs}s (< ${Math.round(policy.accidentalPunchThresholdMs / 60_000)}m threshold) — possible accidental punch or quick retry; preserved for admin review.`,
    };
  }
  if (durationMs < policy.shortSessionThresholdMs) {
    const mins = (durationMs / 60_000).toFixed(1);
    return {
      category: 'REQUIRES_REVIEW',
      requiresReview: true,
      reason: `Short session (${mins}m < ${Math.round(policy.shortSessionThresholdMs / 60_000)}m policy threshold) — preserved for review.`,
    };
  }
  return { category: null, requiresReview: false, reason: null };
}

/**
 * Matches a raw attendance log/session against a candidate employee profile.
 */
export function doesRecordBelongToEmployee(
  record: any,
  employee: {
    id?: string | null;
    userId?: string | null;
    employeeId?: string | null;
    email?: string | null;
    userEmail?: string | null;
  } | null | undefined
): boolean {
  if (!record || !employee) return false;

  const targetEmpId = (employee.employeeId || '').trim().toLowerCase();
  const targetEmail = (employee.email || employee.userEmail || '').trim().toLowerCase();
  const targetDocId = (employee.id || '').trim();
  const targetUid = (employee.userId || '').trim();

  const recEmpId = (record.employeeId || '').trim().toLowerCase();
  const recEmail = (record.userEmail || record.email || record.employeeEmail || '').trim().toLowerCase();
  const recUid = (record.userId || '').trim();
  const recCanonical = (record.canonicalEmployeeKey || '').trim().toLowerCase();

  const targetCanonical = resolveCanonicalEmployeeKey(employee);

  if (targetCanonical && targetCanonical !== 'unknown' && recCanonical && recCanonical === targetCanonical) {
    return true;
  }
  if (targetEmpId && targetEmpId !== 'apec-member' && recEmpId && recEmpId === targetEmpId) {
    return true;
  }
  if (targetEmail && recEmail && recEmail === targetEmail) {
    return true;
  }
  if ((targetDocId && recUid === targetDocId) || (targetUid && recUid === targetUid)) {
    return true;
  }
  return false;
}

export interface DeriveAttendanceStateInput {
  employee: any;
  logs: any[];
  sessionDocs?: AttendanceSessionRecord[];
  correctionRequests?: AttendanceCorrectionRequest[];
  pendingOperations?: PendingAttendanceOperation[];
  hasActiveInterruption?: boolean;
  lastCheckoutFailed?: boolean;
  nowMs?: number;
  timeZone?: string;
  policy?: AttendancePolicyConfig;
}

/**
 * Builds normalized attendance sessions for a single employee from both explicit `attendance_sessions`
 * docs and raw chronological `attendance` logs, excluding soft-cancelled items from open locks
 * while keeping full historical audit visibility.
 */
export function buildEmployeeSessions(params: {
  employee: any;
  logs: any[];
  sessionDocs?: AttendanceSessionRecord[];
  correctionRequests?: AttendanceCorrectionRequest[];
  hasActiveInterruption?: boolean;
  nowMs?: number;
  timeZone?: string;
  policy?: AttendancePolicyConfig;
}): AttendanceSessionRecord[] {
  const {
    employee,
    logs,
    sessionDocs = [],
    correctionRequests = [],
    hasActiveInterruption = false,
    nowMs = Date.now(),
    timeZone = BUSINESS_TIMEZONE,
    policy = DEFAULT_ATTENDANCE_POLICY,
  } = params;

  const todayDateKey = toBusinessDateKey(new Date(nowMs), timeZone);
  const canonicalKey = resolveCanonicalEmployeeKey(employee);
  const staleLimitMs = policy.staleOpenSessionHours * 3600_000;

  // Map correction requests by sessionId (latest takes precedence)
  const corrBySession = new Map<string, AttendanceCorrectionRequest>();
  correctionRequests
    .filter((c) => doesRecordBelongToEmployee(c, employee) || c.canonicalEmployeeKey === canonicalKey)
    .forEach((c) => {
      const existing = corrBySession.get(c.sessionId);
      if (!existing || (c.requestedAt || '') > (existing.requestedAt || '')) {
        corrBySession.set(c.sessionId, c);
      }
    });

  // Index explicit session documents if present
  const sessionMap = new Map<string, AttendanceSessionRecord>();
  sessionDocs
    .filter((s) => doesRecordBelongToEmployee(s, employee) || s.canonicalEmployeeKey === canonicalKey)
    .forEach((s) => {
      sessionMap.set(s.sessionId || s.id, { ...s });
    });

  // Filter raw logs belonging to this employee (excluding explicitly soft-cancelled logs from active pairing)
  const empLogs = (logs || [])
    .filter((l) => l && doesRecordBelongToEmployee(l, employee) && l.status !== 'CANCELLED' && !l.isCancelled)
    .sort((a, b) => {
      const tA = parseTimestamp(a.timestamp)?.getTime() || 0;
      const tB = parseTimestamp(b.timestamp)?.getTime() || 0;
      return tA - tB;
    });

  const sessions: AttendanceSessionRecord[] = [];
  const handledSessionIds = new Set<string>();

  // Helper to resolve location record cleanly
  const toLoc = (loc: any): AttendanceLocationRecord | null => {
    if (!loc || typeof loc !== 'object') return null;
    const lat = Number(loc.latitude);
    const lng = Number(loc.longitude);
    if (!isValidCoordinate(lat, lng)) return null;
    return {
      latitude: lat,
      longitude: lng,
      accuracy: Number(loc.accuracy) || 0,
      address: loc.address || `Coordinates: ${lat.toFixed(6)}, ${lng.toFixed(6)}`,
      gpsCapturedAt: loc.gpsCapturedAt || null,
      locationSource: loc.locationSource || 'legacy-untagged',
      timezone: loc.timezone,
      timezoneOffsetMinutes: loc.timezoneOffsetMinutes,
      isMockLocation: Boolean(loc.isMockLocation),
      isOutsideOperationalRegion: Boolean(loc.isOutsideOperationalRegion),
      locationIntegrityNote: loc.locationIntegrityNote || null,
    };
  };

  // First process raw logs that share an explicit sessionId
  const pairedLogIds = new Set<string>();
  const logsByExplicitSession = new Map<string, { inLog?: any; outLog?: any }>();

  empLogs.forEach((l) => {
    if (l.sessionId) {
      const bucket = logsByExplicitSession.get(l.sessionId) || {};
      if (l.type === 'punch_in' && !bucket.inLog) bucket.inLog = l;
      if (l.type === 'punch_out' && !bucket.outLog) bucket.outLog = l;
      logsByExplicitSession.set(l.sessionId, bucket);
    }
  });

  // Also honor sessionDocs that already track status cleanly
  sessionMap.forEach((docSess, sid) => {
    handledSessionIds.add(sid);
    const linked = logsByExplicitSession.get(sid);
    if (linked?.inLog) pairedLogIds.add(linked.inLog.id);
    if (linked?.outLog) pairedLogIds.add(linked.outLog.id);

    const checkInIso = docSess.checkInTimestamp || (linked?.inLog ? parseTimestamp(linked.inLog.timestamp)?.toISOString() || null : null);
    const checkOutIso = docSess.checkOutTimestamp || (linked?.outLog ? parseTimestamp(linked.outLog.timestamp)?.toISOString() || null : null);

    let status: AttendanceSessionLifecycle = docSess.status;
    let durationMs = docSess.durationMs ?? null;
    let shortCat = docSess.shortSessionCategory || null;
    let requiresReview = Boolean(docSess.requiresReview);
    let reviewReason = docSess.reviewReason || null;

    if (status === 'CANCELLED') {
      sessions.push({ ...docSess, status: 'CANCELLED' });
      return;
    }

    if (docSess.adminCorrection && status === 'ADMIN_CORRECTED') {
      sessions.push({
        ...docSess,
        checkInTimestamp: checkInIso,
        checkOutTimestamp: docSess.adminCorrection.correctedCheckoutTimestamp || checkOutIso,
      });
      return;
    }

    if (checkInIso && checkOutIso) {
      const inMs = parseTimestamp(checkInIso)?.getTime() || 0;
      const outMs = parseTimestamp(checkOutIso)?.getTime() || 0;
      durationMs = outMs - inMs;
      const shortCheck = classifyShortSession(durationMs, policy);
      if (shortCheck.requiresReview) {
        status = 'REQUIRES_REVIEW';
        shortCat = shortCheck.category;
        requiresReview = true;
        reviewReason = shortCheck.reason;
      } else if (status !== 'ADMIN_CORRECTED') {
        status = 'COMPLETED';
      }
    } else if (checkInIso && !checkOutIso) {
      const inMs = parseTimestamp(checkInIso)?.getTime() || 0;
      const refDateKey = toBusinessDateKey(inMs, timeZone);
      const elapsed = nowMs - inMs;
      const corr = corrBySession.get(sid);
      if (corr && corr.status === 'PENDING_ADMIN_REVIEW') {
        status = 'REQUIRES_REVIEW';
        requiresReview = true;
        reviewReason = `Correction requested: ${corr.reason}`;
      } else if (refDateKey !== todayDateKey || elapsed >= staleLimitMs) {
        status = 'CHECKOUT_PENDING';
        requiresReview = true;
        reviewReason =
          refDateKey !== todayDateKey
            ? `Prior shift (${refDateKey}) missing punch-out.`
            : 'Session exceeded 16h window without punch-out.';
      } else if (hasActiveInterruption) {
        status = 'INTERRUPTED';
      } else {
        status = 'CLOCKED_IN';
      }
    }

    sessions.push({
      ...docSess,
      sessionId: sid,
      canonicalEmployeeKey: canonicalKey,
      status,
      checkInLogId: docSess.checkInLogId || linked?.inLog?.id || null,
      checkOutLogId: docSess.checkOutLogId || linked?.outLog?.id || null,
      checkInTimestamp: checkInIso,
      checkOutTimestamp: checkOutIso,
      checkInLocation: docSess.checkInLocation || toLoc(linked?.inLog?.location),
      checkOutLocation: docSess.checkOutLocation || toLoc(linked?.outLog?.location),
      durationMs,
      shortSessionCategory: shortCat,
      requiresReview,
      reviewReason,
      attendanceSource: docSess.attendanceSource || linked?.inLog?.attendanceSource || linked?.outLog?.attendanceSource,
      qrVerification: docSess.qrVerification || linked?.inLog?.qrVerification || linked?.outLog?.qrVerification || null,
      faceVerification: docSess.faceVerification || linked?.inLog?.faceVerification || linked?.outLog?.faceVerification || null,
    });
  });

  // Chronologically pair remaining logs (including legacy logs without `attendance_sessions` doc)
  let openIn: any | null = null;

  const finalizeUnlinkedPair = (inLog: any | null, outLog: any | null, forcedReason?: string) => {
    if (!inLog && !outLog) return;
    const sid = inLog?.sessionId || outLog?.sessionId || (inLog && outLog ? `${inLog.id}--${outLog.id}` : (inLog?.id || outLog?.id));
    if (handledSessionIds.has(sid)) return;
    handledSessionIds.add(sid);

    const primary = inLog || outLog;
    const inDate = inLog ? parseTimestamp(inLog.timestamp) : null;
    const outDate = outLog ? parseTimestamp(outLog.timestamp) : null;
    const dateKey = toBusinessDateKey(inDate || outDate, timeZone);

    let status: AttendanceSessionLifecycle = 'COMPLETED';
    let durationMs: number | null = null;
    let shortCat: ShortSessionCategory | null = null;
    let requiresReview = false;
    let reviewReason: string | null = forcedReason || null;

    if (inDate && outDate) {
      durationMs = outDate.getTime() - inDate.getTime();
      const shortCheck = classifyShortSession(durationMs, policy);
      if (shortCheck.requiresReview) {
        status = 'REQUIRES_REVIEW';
        shortCat = shortCheck.category;
        requiresReview = true;
        reviewReason = shortCheck.reason;
      } else {
        status = 'COMPLETED';
      }
    } else if (inDate && !outDate) {
      const elapsed = nowMs - inDate.getTime();
      const corr = corrBySession.get(sid);
      if (corr && corr.status === 'PENDING_ADMIN_REVIEW') {
        status = 'REQUIRES_REVIEW';
        requiresReview = true;
        reviewReason = `Correction requested: ${corr.reason}`;
      } else if (forcedReason) {
        status = 'CHECKOUT_PENDING';
        requiresReview = true;
      } else if (dateKey !== todayDateKey || elapsed >= staleLimitMs) {
        status = 'CHECKOUT_PENDING';
        requiresReview = true;
        reviewReason =
          dateKey !== todayDateKey
            ? `Prior shift (${dateKey}) open without punch-out.`
            : 'Shift exceeded 16 hours without punch-out.';
      } else if (hasActiveInterruption) {
        status = 'INTERRUPTED';
      } else {
        status = 'CLOCKED_IN';
      }
    } else if (!inDate && outDate) {
      status = 'REQUIRES_REVIEW';
      requiresReview = true;
      reviewReason = 'Punch-out recorded without a matching check-in.';
    }

    sessions.push({
      id: sid,
      sessionId: sid,
      canonicalEmployeeKey: canonicalKey,
      employeeId: primary.employeeId || employee?.employeeId || 'N/A',
      userId: primary.userId || employee?.id,
      userName: primary.userName || employee?.name || 'Employee',
      userEmail: primary.userEmail || employee?.email || '',
      date: dateKey,
      status,
      checkInLogId: inLog?.id || null,
      checkOutLogId: outLog?.id || null,
      checkInTimestamp: inDate ? inDate.toISOString() : null,
      checkOutTimestamp: outDate ? outDate.toISOString() : null,
      checkInLocation: toLoc(inLog?.location),
      checkOutLocation: toLoc(outLog?.location),
      durationMs,
      geofenceStatus: inLog?.geofenceStatus || null,
      shortSessionCategory: shortCat,
      requiresReview,
      reviewReason,
      operationIdIn: inLog?.operationId || null,
      operationIdOut: outLog?.operationId || null,
      attendanceSource: inLog?.attendanceSource || outLog?.attendanceSource,
      qrVerification: inLog?.qrVerification || outLog?.qrVerification || null,
      faceVerification: inLog?.faceVerification || outLog?.faceVerification || null,
    });
  };

  empLogs.forEach((l) => {
    if (pairedLogIds.has(l.id)) return;
    if (l.sessionId && sessionMap.has(l.sessionId)) return;

    if (l.type === 'punch_in') {
      if (openIn) {
        finalizeUnlinkedPair(
          openIn,
          null,
          'Previous check-in remained open when another check-in occurred.'
        );
      }
      openIn = l;
    } else if (l.type === 'punch_out') {
      if (openIn) {
        finalizeUnlinkedPair(openIn, l);
        openIn = null;
      } else {
        finalizeUnlinkedPair(null, l);
      }
    }
  });

  if (openIn) {
    finalizeUnlinkedPair(openIn, null);
  }

  return sessions.sort((a, b) => {
    const tA = a.checkInTimestamp || a.checkOutTimestamp || '';
    const tB = b.checkInTimestamp || b.checkOutTimestamp || '';
    return tB.localeCompare(tA);
  });
}

/**
 * Authoritative resolver used by Attendance UI, Status Indicators, Dashboard, and Tests.
 */
export function deriveEmployeeAttendanceState(input: DeriveAttendanceStateInput): EmployeeAttendanceState {
  const nowMs = input.nowMs ?? Date.now();
  const timeZone = input.timeZone ?? BUSINESS_TIMEZONE;
  const todayDateKey = toBusinessDateKey(new Date(nowMs), timeZone);
  const canonicalKey = resolveCanonicalEmployeeKey(input.employee);
  const policy = input.policy ?? DEFAULT_ATTENDANCE_POLICY;

  const sessions = buildEmployeeSessions({
    employee: input.employee,
    logs: input.logs,
    sessionDocs: input.sessionDocs,
    correctionRequests: input.correctionRequests,
    hasActiveInterruption: input.hasActiveInterruption,
    nowMs,
    timeZone,
    policy,
  });

  const pendingOps = (input.pendingOperations || []).filter(
    (op) =>
      (op.status === 'PENDING_SYNC' || op.status === 'SYNCING') &&
      (op.canonicalEmployeeKey === canonicalKey || doesRecordBelongToEmployee(op, input.employee))
  );

  // Determine active today session vs unresolved prior/stale session
  const currentActiveSession =
    sessions.find(
      (s) =>
        (s.status === 'CLOCKED_IN' || s.status === 'INTERRUPTED') &&
        s.date === todayDateKey &&
        !s.checkOutTimestamp
    ) || null;

  const unresolvedPreviousSession =
    sessions.find(
      (s) =>
        !s.checkOutTimestamp &&
        (s.status === 'CHECKOUT_PENDING' ||
          (s.status === 'REQUIRES_REVIEW' && Boolean(s.checkInTimestamp) && !s.checkOutTimestamp) ||
          ((s.status === 'CLOCKED_IN' || s.status === 'INTERRUPTED') && s.date !== todayDateKey))
    ) || null;

  const latestCompletedSession =
    sessions.find(
      (s) =>
        s.date === todayDateKey &&
        (s.status === 'COMPLETED' || s.status === 'ADMIN_CORRECTED' || (s.status === 'REQUIRES_REVIEW' && Boolean(s.checkOutTimestamp)))
    ) || null;

  // Sum verified duration worked today (completed sessions today + elapsed active session)
  const completedTodayMs = sessions
    .filter(
      (s) =>
        s.date === todayDateKey &&
        s.checkInTimestamp &&
        s.checkOutTimestamp &&
        s.status !== 'CANCELLED' &&
        (s.durationMs ?? 0) >= 0
    )
    .reduce((acc, s) => acc + (s.durationMs || 0), 0);

  const activeElapsedMs =
    currentActiveSession?.checkInTimestamp
      ? Math.max(0, nowMs - (parseTimestamp(currentActiveSession.checkInTimestamp)?.getTime() || nowMs))
      : 0;

  const unresolvedCorrection =
    unresolvedPreviousSession && input.correctionRequests
      ? input.correctionRequests.find(
          (c) => c.sessionId === unresolvedPreviousSession.sessionId && c.status === 'PENDING_ADMIN_REVIEW'
        ) || null
      : null;

  const hasPendingIn = pendingOps.some((op) => op.punchType === 'punch_in');
  const hasPendingOut = pendingOps.some((op) => op.punchType === 'punch_out');

  let uiState: AttendanceUiState = 'READY_TO_PUNCH_IN';
  let lifecycleStatus: AttendanceSessionLifecycle = 'NOT_CLOCKED_IN';

  if (input.lastCheckoutFailed) {
    uiState = 'CHECKOUT_NOT_CONFIRMED';
    lifecycleStatus = currentActiveSession?.status || unresolvedPreviousSession?.status || 'CHECKOUT_PENDING';
  } else if (hasPendingIn || hasPendingOut) {
    uiState = 'ATTENDANCE_SYNC_PENDING';
    lifecycleStatus = 'PENDING_SYNC';
  } else if (unresolvedPreviousSession) {
    uiState = 'SESSION_REQUIRES_REVIEW';
    lifecycleStatus = unresolvedPreviousSession.status;
  } else if (currentActiveSession) {
    uiState = currentActiveSession.status === 'INTERRUPTED' ? 'SESSION_REQUIRES_REVIEW' : 'CURRENT_SESSION_ACTIVE';
    lifecycleStatus = currentActiveSession.status;
  } else if (latestCompletedSession) {
    uiState = 'ATTENDANCE_COMPLETED';
    lifecycleStatus = 'COMPLETED';
  }

  let canPunchIn = true;
  let punchInBlockReason: string | null = null;

  if (hasPendingIn) {
    canPunchIn = false;
    punchInBlockReason = 'A check-in request is currently waiting for backend synchronization confirmation.';
  } else if (currentActiveSession) {
    canPunchIn = false;
    const inTimeStr = currentActiveSession.checkInTimestamp
      ? new Date(currentActiveSession.checkInTimestamp).toLocaleTimeString('en-US', {
          timeZone,
          hour: '2-digit',
          minute: '2-digit',
          hour12: true,
        })
      : '';
    punchInBlockReason = `You already have an active open attendance session started at ${inTimeStr}. Please Punch Out to close it before starting a new session.`;
  } else if (unresolvedPreviousSession) {
    canPunchIn = false;
    punchInBlockReason = `Previous session on ${unresolvedPreviousSession.date || 'a prior date'} is still unclosed (${unresolvedPreviousSession.status}). Resolve or submit a checkout correction before punching in.`;
  }

  const canPunchOut = Boolean((currentActiveSession || unresolvedPreviousSession) && !hasPendingOut);

  return {
    canonicalEmployeeKey: canonicalKey,
    uiState,
    lifecycleStatus,
    currentActiveSession,
    unresolvedPreviousSession,
    latestCompletedSession,
    pendingOperations: pendingOps,
    pendingCorrectionForUnresolved: unresolvedCorrection,
    canPunchIn,
    canPunchOut,
    punchInBlockReason,
    todayCompletedMs: completedTodayMs + activeElapsedMs,
  };
}

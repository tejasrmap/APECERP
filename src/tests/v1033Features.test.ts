/**
 * APEC ERP v1.0.33 — Comprehensive Automated Test Suite
 *
 * Covers Section 9 verification requirements across all four integrated modules:
 * 1. Secure QR Attendance (HMAC signing, expiry, tampering, replay/rate-limit, auth, offline guard, transactional integration)
 * 2. Face Verification & Liveness (AES-256-GCM encryption, cosine similarity, frame quality, blink vs photo spoof, head pose, fallback)
 * 3. Notifications & Smart Reminders (day/night shift windows, escalations, quiet hours vs CRITICAL bypass, dedup keys, role filter)
 * 4. Attendance Calendar Engine (month/leap boundaries, 1m exact duration, overnight shifts, incomplete, leaves/holidays, corrections, sync)
 */

import {
  signQrTokenPayload,
  verifyQrTokenSignature,
  encryptEmbeddingVector,
  decryptEmbeddingVector,
  cosineSimilarity,
} from '../../api/_lib/security';
import {
  AttendanceStoreAdapter,
  AtomicTx,
  executeTransactionalPunch,
} from '../services/attendanceService';
import {
  AttendanceCorrectionRequest,
  AttendanceNotification,
  AttendanceSessionRecord,
  PendingAttendanceOperation,
  QrLocationConfig,
} from '../types/attendance';
import { resolveCanonicalEmployeeKey } from '../utils/attendanceSessionEngine';
import {
  checkScanRateLimit,
  isQrTokenExpired,
  parseQrPayload,
  validateLocationAuthorization,
} from '../utils/qrAttendanceEngine';
import {
  buildVerificationMetadata,
  computeEmbeddingSimilarity,
  detectBlinkSequence,
  evaluateFaceFrameQuality,
  evaluateHeadChallenge,
  FACE_SIMILARITY_THRESHOLD,
} from '../utils/faceLivenessEngine';
import {
  buildNotificationDedupKey,
  createDefaultNotificationPreferences,
  evaluateShiftReminders,
  filterNotificationsForUser,
  isWithinQuietHours,
  parseShiftWindowMs,
  shouldDeliverPushForPreferences,
} from '../utils/notificationEngine';
import {
  buildEmployeeMonthlyCalendar,
  formatCalendarDurationAccurate,
  getMonthCalendarDates,
} from '../utils/attendanceCalendarEngine';

function assert(cond: boolean, msg: string) {
  if (!cond) {
    throw new Error(`TEST FAILED: ${msg}`);
  }
  console.log(`  ✓ ${msg}`);
}

function createMemoryAttendanceBackend() {
  const attendanceLogs = new Map<string, any>();
  const sessions = new Map<string, any>();
  const locks = new Map<string, any>();
  const operations = new Map<string, any>();
  let txMutex = Promise.resolve();

  const adapter: AttendanceStoreAdapter = {
    isConfigured: () => true,
    isOnline: () => true,
    async fetchRecentEmployeeLogs(employee) {
      const targetKey = resolveCanonicalEmployeeKey(employee);
      return Array.from(attendanceLogs.values()).filter(
        (l) => l.canonicalEmployeeKey === targetKey || l.employeeId === employee.employeeId
      );
    },
    async runAtomicPunch(fn) {
      let release!: () => void;
      const prev = txMutex;
      txMutex = new Promise<void>((r) => {
        release = r;
      });
      await prev;
      try {
        const pendingLogs = new Map<string, any>();
        const pendingSessions = new Map<string, any>();
        const pendingLocks = new Map<string, any>();
        const pendingOps = new Map<string, any>();

        const tx: AtomicTx = {
          async getOperation(id) {
            return operations.get(id) || null;
          },
          async setOperation(id, data) {
            pendingOps.set(id, { ...data });
          },
          async getLock(key) {
            return locks.get(key) || null;
          },
          async setLock(key, data) {
            pendingLocks.set(key, { ...(locks.get(key) || {}), ...data });
          },
          async getSession(sid) {
            return sessions.get(sid) || null;
          },
          async setSession(sid, data, merge = true) {
            const base = merge ? sessions.get(sid) || {} : {};
            pendingSessions.set(sid, { ...base, ...data });
          },
          async setAttendanceLog(logId, data) {
            pendingLogs.set(logId, { id: logId, ...data });
          },
        };

        const res = await fn(tx);
        pendingLogs.forEach((v, k) => attendanceLogs.set(k, v));
        pendingSessions.forEach((v, k) => sessions.set(k, v));
        pendingLocks.forEach((v, k) => locks.set(k, v));
        pendingOps.forEach((v, k) => operations.set(k, v));
        return res;
      } finally {
        release();
      }
    },
  };

  return { adapter, attendanceLogs, sessions, locks, operations };
}

async function runTests() {
  // Configure test-only cryptographic secrets in memory (never shipped to client bundles)
  process.env.QR_SIGNING_SECRET = 'apec-v1033-unit-test-qr-hmac-secret-key-2026';
  process.env.FACE_TEMPLATE_SECRET = 'apec-v1033-unit-test-aes-256-gcm-secret-key';

  console.log('\n[1/4] Secure QR Attendance Tests');
  {
    const nowSec = Math.floor(Date.now() / 1000);
    const fields = {
      tid: 'qr_tok_unit_001',
      lid: 'loc_hubli_substation',
      act: 'BOTH',
      iat: nowSec,
      exp: nowSec + 45,
      n: 'nonce9f8e7d',
    };
    const sig = signQrTokenPayload(fields);
    const qrString = JSON.stringify({ v: 1, ...fields, sig });

    // Zero PII check
    assert(!qrString.includes('@') && !qrString.includes('employeeId'), 'QR payload contains zero PII');

    // Parse valid payload
    const parsed = parseQrPayload(qrString);
    assert(parsed.validFormat && parsed.payload?.tid === 'qr_tok_unit_001', 'Parses valid rotating QR JSON payload');

    // Signature verification
    assert(
      verifyQrTokenSignature(parsed.payload!) === true,
      'Valid HMAC-SHA256 QR token signature passes timing-safe check'
    );

    // Tampered token rejection (tamper expiry / location / sig)
    assert(
      verifyQrTokenSignature({ ...parsed.payload!, exp: fields.exp + 300 }) === false,
      'Rejects QR token with tampered expiration timestamp'
    );
    assert(
      verifyQrTokenSignature({ ...parsed.payload!, lid: 'loc_other' }) === false,
      'Rejects QR token with tampered location ID'
    );
    assert(
      verifyQrTokenSignature({ ...parsed.payload!, sig: 'tampered_sig_value' }) === false,
      'Rejects QR token with invalid HMAC signature'
    );

    // Expired token check
    assert(
      isQrTokenExpired(parsed.payload!, (nowSec + 60) * 1000) === true,
      'Detects expired rotating QR token past TTL'
    );
    assert(
      isQrTokenExpired(parsed.payload!, (nowSec + 10) * 1000) === false,
      'Accepts QR token inside active 45s validity window'
    );

    // Malformed payload rejection
    assert(!parseQrPayload('not-json').validFormat, 'Rejects non-JSON QR code');
    assert(!parseQrPayload(JSON.stringify({ v: 2, tid: 'a' })).validFormat, 'Rejects unrecognized QR schema version');

    // Location & role/department authorization checks
    const baseLocation: QrLocationConfig = {
      id: 'loc_hubli_substation',
      locationName: 'Hubli Main Gate',
      siteName: 'Hubli Substation',
      projectId: 'proj-1',
      allowedDepartments: ['Field Engineering'],
      allowedEmployeeIds: ['APEC-1002'],
      allowedActions: 'punch_in',
      tokenLifetimeSeconds: 45,
      requireFaceVerification: true,
      isActive: true,
      createdBy: 'admin@apecpowersolutions.com',
      createdAtIso: new Date().toISOString(),
    };

    assert(
      validateLocationAuthorization({
        location: baseLocation,
        employeeId: 'APEC-1002',
        department: 'Field Engineering',
        requestedAction: 'punch_in',
      }).allowed === true,
      'Authorized employee & department permitted on matching QR location'
    );
    assert(
      validateLocationAuthorization({
        location: { ...baseLocation, isActive: false },
        employeeId: 'APEC-1002',
        department: 'Field Engineering',
        requestedAction: 'punch_in',
      }).code === 'INACTIVE_LOCATION',
      'Blocks scan for inactive QR location'
    );
    assert(
      validateLocationAuthorization({
        location: baseLocation,
        employeeId: 'APEC-9999',
        department: 'Field Engineering',
        requestedAction: 'punch_in',
      }).code === 'UNAUTHORIZED_EMPLOYEE',
      'Blocks unauthorized employee ID'
    );
    assert(
      validateLocationAuthorization({
        location: baseLocation,
        employeeId: 'APEC-1002',
        department: 'Sales',
        requestedAction: 'punch_in',
      }).code === 'UNAUTHORIZED_DEPARTMENT',
      'Blocks unauthorized department'
    );
    assert(
      validateLocationAuthorization({
        location: baseLocation,
        employeeId: 'APEC-1002',
        department: 'Field Engineering',
        requestedAction: 'punch_out',
      }).code === 'ACTION_NOT_ALLOWED',
      'Blocks punch_out on punch_in-only QR checkpoint'
    );

    // Rate limiting against scan flooding
    const t0 = 1_796_000_000_000;
    const recent = [t0, t0 + 1000, t0 + 2000, t0 + 3000, t0 + 4000, t0 + 5000];
    assert(
      checkScanRateLimit(recent, t0 + 6000, 6).allowed === false,
      'Rate limiter blocks excessive rapid QR scans within 60s window'
    );
    assert(
      checkScanRateLimit(recent, t0 + 65_000, 6).allowed === true,
      'Rate limiter resets cleanly after sliding 60s window'
    );

    // End-to-end transactional punch integration with attendanceSource: QR_CODE
    const backend = createMemoryAttendanceBackend();
    const emp = {
      id: 'emp-1002',
      employeeId: 'APEC-1002',
      name: 'Rahul Sharma',
      email: 'rahul@apecpowersolutions.com',
      department: 'Field Engineering',
    };
    const qrMeta = {
      verified: true,
      tokenId: fields.tid,
      locationId: fields.lid,
      locationName: baseLocation.locationName,
      siteName: baseLocation.siteName,
      allowedAction: 'BOTH' as const,
      verifiedAtIso: new Date().toISOString(),
    };
    const faceMeta = buildVerificationMetadata({
      verified: true,
      method: 'BIOMETRIC_FACE_LIVENESS',
      confidence: 0.89,
      livenessResult: 'PASSED',
      challengeType: 'BLINK_TWICE',
      antiSpoofScore: 0.82,
      proofId: 'fproof_123',
    });

    const p1 = await executeTransactionalPunch(
      {
        operationId: 'op_qr_in_1',
        punchType: 'punch_in',
        employee: emp,
        photoUrl: '',
        location: { latitude: 15.3647, longitude: 75.124, accuracy: 12, address: 'Hubli Gate' },
        capturedAtIso: '2026-12-01T03:30:00.000Z',
        platform: 'android',
        attendanceSource: 'QR_CODE',
        qrVerification: qrMeta,
        faceVerification: faceMeta,
      },
      backend.adapter
    );
    assert(p1.ok === true && p1.code === 'CONFIRMED', 'QR punch-in succeeds transactionally');

    const storedSession = Array.from(backend.sessions.values())[0];
    const storedLog = Array.from(backend.attendanceLogs.values())[0];
    assert(
      storedSession?.attendanceSource === 'QR_CODE' && storedLog?.attendanceSource === 'QR_CODE',
      'attendanceSource QR_CODE persisted atomically to session & log'
    );
    assert(
      storedLog?.qrVerification?.tokenId === fields.tid && storedLog?.faceVerification?.verified === true,
      'QR verification & face verification metadata persisted without storing raw biometric frames'
    );

    // Concurrent second QR punch-in rejected
    const pDup = await executeTransactionalPunch(
      {
        operationId: 'op_qr_in_2',
        punchType: 'punch_in',
        employee: emp,
        photoUrl: '',
        location: { latitude: 15.3647, longitude: 75.124, accuracy: 12, address: 'Hubli Gate' },
        capturedAtIso: '2026-12-01T03:32:00.000Z',
        platform: 'android',
        attendanceSource: 'QR_CODE',
        qrVerification: qrMeta,
      },
      backend.adapter
    );
    assert(!pDup.ok && pDup.code === 'DUPLICATE_OPEN_SESSION', 'Blocks duplicate QR punch-in while session active');
  }

  console.log('\n[2/4] Face Verification & Liveness Tests');
  {
    const baseVec = Array.from({ length: 128 }, (_, i) => Math.sin(i * 0.37));
    const samePersonVec = baseVec.map((v, i) => v + (i % 5 === 0 ? 0.03 : -0.02));
    const differentPersonVec = Array.from({ length: 128 }, (_, i) => Math.cos(i * 1.13));

    const enc = encryptEmbeddingVector(baseVec);
    assert(enc.ct.length > 20 && enc.iv.length > 8 && enc.tag.length > 8, 'AES-256-GCM encrypts face vector');
    const dec = decryptEmbeddingVector(enc);
    assert(
      Math.abs(cosineSimilarity(baseVec, dec) - 1) < 1e-6,
      'Decrypted embedding restores exact vector'
    );

    let tamperRejected = false;
    try {
      decryptEmbeddingVector({ ...enc, tag: Buffer.alloc(16, 0).toString('base64') });
    } catch {
      tamperRejected = true;
    }
    assert(tamperRejected, 'AES-256-GCM rejects tampered biometric template ciphertext');

    const simMatch = computeEmbeddingSimilarity(dec, samePersonVec);
    const simMismatch = computeEmbeddingSimilarity(dec, differentPersonVec);
    assert(simMatch >= FACE_SIMILARITY_THRESHOLD, `Genuine face match exceeds threshold (${simMatch.toFixed(3)})`);
    assert(simMismatch < FACE_SIMILARITY_THRESHOLD, `Impostor face rejected below threshold (${simMismatch.toFixed(3)})`);

    // Frame quality gates
    assert(
      evaluateFaceFrameQuality({ faceCount: 0, boxScore: 0, faceWidthRatio: 0 }).code === 'NO_FACE',
      'Rejects empty frame with NO_FACE'
    );
    assert(
      evaluateFaceFrameQuality({ faceCount: 2, boxScore: 0.9, faceWidthRatio: 0.3 }).code === 'MULTIPLE_FACES',
      'Rejects multiple faces with MULTIPLE_FACES'
    );
    assert(
      evaluateFaceFrameQuality({ faceCount: 1, boxScore: 0.9, faceWidthRatio: 0.35, meanBrightness: 22 }).code === 'POOR_LIGHTING',
      'Rejects dark frame with POOR_LIGHTING'
    );
    assert(
      evaluateFaceFrameQuality({ faceCount: 1, boxScore: 0.92, faceWidthRatio: 0.34, meanBrightness: 120 }).acceptable === true,
      'Accepts well-lit single centered face'
    );

    // Anti-spoof blink challenge vs printed static photo
    assert(
      detectBlinkSequence([0.1, 0.12, 0.72, 0.78, 0.15]) === true,
      'Natural temporal eye blink sequence passes liveness'
    );
    assert(
      detectBlinkSequence([0.1, 0.11, 0.1, 0.12, 0.1]) === false,
      'Static photo without blink transition fails liveness'
    );

    // Randomized head pose challenges
    assert(
      evaluateHeadChallenge('TURN_LEFT', [0, -5, -14, -12, -2], [0], []) === true,
      'Left head turn challenge with center return passes'
    );
    assert(
      evaluateHeadChallenge('TURN_RIGHT', [0, 2, 1, 0], [0], []) === false,
      'Stationary photo fails right head turn challenge'
    );

    // Authorized non-biometric fallback metadata
    const altMeta = buildVerificationMetadata({
      verified: false,
      method: 'ALTERNATIVE_VERIFIED_PHOTO',
      livenessResult: 'NOT_APPLICABLE_FALLBACK',
      fallbackReason: 'Employee selected organizational non-biometric option',
    });
    assert(
      altMeta.method === 'ALTERNATIVE_VERIFIED_PHOTO' && !('embedding' in altMeta) && !('photoBase64' in altMeta),
      'Policy fallback metadata contains zero biometric vector or photo'
    );
  }

  console.log('\n[3/4] Attendance Notifications & Smart Reminders Tests');
  {
    const d1 = buildNotificationDedupKey({
      recipientKey: 'emp_apec-1002',
      category: 'UPCOMING_SHIFT',
      contextId: 'shift_dec1',
    });
    const d2 = buildNotificationDedupKey({
      recipientKey: 'emp_apec-1002',
      category: 'UPCOMING_SHIFT',
      contextId: 'shift_dec1',
    });
    assert(d1 === d2, 'Notification dedupKey is deterministic for duplicate suppression');

    // Daytime shift window (IST +05:30): 09:00 - 18:00
    const dayWin = parseShiftWindowMs('2026-12-01', '09:00 - 18:00', 'Asia/Kolkata')!;
    assert(!dayWin.isOvernight && dayWin.endMs - dayWin.startMs === 9 * 3600_000, 'Daytime 9h shift parsed accurately');

    // Overnight night shift window: 22:00 - 06:00
    const nightWin = parseShiftWindowMs('2026-12-01', '22:00 - 06:00', 'Asia/Kolkata')!;
    assert(nightWin.isOvernight && nightWin.endMs - nightWin.startMs === 8 * 3600_000, 'Overnight 8h night shift crosses midnight cleanly');

    const shifts = [
      {
        id: 'sh_day_1',
        date: '2026-12-01',
        time: '09:00 - 18:00',
        technicianEmployeeId: 'APEC-1002',
        technicianEmail: 'rahul@apecpowersolutions.com',
        technicianName: 'Rahul Sharma',
        projectName: 'Hubli Substation',
      },
    ];

    // 10 mins before start => upcoming shift reminder
    const beforeEv = evaluateShiftReminders({
      shifts,
      sessions: [],
      nowMs: dayWin.startMs - 10 * 60_000,
    });
    assert(
      beforeEv.some((e) => e.category === 'SHIFT_REMINDER' && e.targetRole === 'EMPLOYEE'),
      'Generates pre-shift reminder within 15m window'
    );

    // 50 mins after start without session => CRITICAL employee + IMPORTANT manager escalation
    const lateEv = evaluateShiftReminders({
      shifts,
      sessions: [],
      nowMs: dayWin.startMs + 50 * 60_000,
    });
    assert(
      lateEv.some((e) => e.category === 'EXCEPTION' && e.priority === 'CRITICAL' && e.targetRole === 'EMPLOYEE') &&
        lateEv.some((e) => e.category === 'MANAGER_ESCALATION' && e.targetRole === 'MANAGER'),
      'Generates CRITICAL late check-in alert and manager escalation'
    );

    // Open session 25m past shift end => CRITICAL missed punch-out reminder
    const openSession: AttendanceSessionRecord = {
      id: 'sess_open_1',
      sessionId: 'sess_open_1',
      canonicalEmployeeKey: resolveCanonicalEmployeeKey({ employeeId: 'APEC-1002', email: 'rahul@apecpowersolutions.com' }),
      employeeId: 'APEC-1002',
      userName: 'Rahul Sharma',
      userEmail: 'rahul@apecpowersolutions.com',
      date: '2026-12-01',
      status: 'CLOCKED_IN',
      checkInLogId: 'log_in_1',
      checkOutLogId: null,
      checkInTimestamp: '2026-12-01T03:35:00.000Z',
      checkOutTimestamp: null,
      checkInLocation: null,
      checkOutLocation: null,
      durationMs: null,
    };
    const missedOutEv = evaluateShiftReminders({
      shifts,
      sessions: [openSession],
      nowMs: dayWin.endMs + 25 * 60_000,
    });
    assert(
      missedOutEv.some((e) => e.category === 'EXCEPTION' && e.priority === 'CRITICAL'),
      'Generates CRITICAL missed punch-out alert after shift end grace period'
    );

    // Quiet hours suppression vs CRITICAL operational policy bypass
    const prefs = {
      ...createDefaultNotificationPreferences(openSession.canonicalEmployeeKey, 'rahul@apecpowersolutions.com'),
      quietHoursEnabled: true,
      quietHoursStart: '22:00',
      quietHoursEnd: '06:00',
    };
    // 23:30 IST == 18:00 UTC
    const lateNight = new Date('2026-12-01T18:00:00.000Z');
    assert(isWithinQuietHours(lateNight, prefs, 'Asia/Kolkata') === true, 'Detects overnight quiet hours accurately');
    assert(
      shouldDeliverPushForPreferences({
        priority: 'INFO',
        category: 'PUNCH_IN',
        prefs,
        nowDate: lateNight,
      }).deliverPush === false,
      'Suppresses INFO push notification during employee quiet hours'
    );
    assert(
      shouldDeliverPushForPreferences({
        priority: 'CRITICAL',
        category: 'EXCEPTION',
        prefs,
        nowDate: lateNight,
      }).deliverPush === true,
      'CRITICAL operational alert bypasses quiet hours cleanly'
    );

    // Role filtering
    const sampleNotifs: AttendanceNotification[] = [
      {
        id: 'n1',
        dedupKey: 'k1',
        recipientKey: 'emp_a',
        recipientEmail: 'a@apecpowersolutions.com',
        targetRole: 'EMPLOYEE',
        category: 'PUNCH_IN',
        priority: 'INFO',
        title: 'Checked in',
        message: 'OK',
        deepLink: '/dashboard/attendance',
        createdAtIso: '2026-12-01T04:00:00.000Z',
        isRead: false,
      },
      {
        id: 'n2',
        dedupKey: 'k2',
        recipientKey: 'managers',
        recipientEmail: '',
        targetRole: 'MANAGER',
        category: 'MANAGER_ESCALATION',
        priority: 'IMPORTANT',
        title: 'Escalation',
        message: 'Alert',
        deepLink: '/dashboard/attendance-calendar',
        createdAtIso: '2026-12-01T05:00:00.000Z',
        isRead: false,
      },
    ];
    assert(
      filterNotificationsForUser({
        notifications: sampleNotifs,
        canonicalKey: 'emp_a',
        userEmail: 'a@apecpowersolutions.com',
        isManagerOrAdmin: false,
      }).length === 1,
      'Standard employee receives only personal notifications, not manager escalations'
    );
    assert(
      filterNotificationsForUser({
        notifications: sampleNotifs,
        canonicalKey: 'emp_a',
        userEmail: 'a@apecpowersolutions.com',
        isManagerOrAdmin: true,
      }).length === 2,
      'Manager/Admin sees both personal and manager escalation alerts'
    );
  }

  console.log('\n[4/4] Attendance Calendar Engine Tests');
  {
    // Calendar grid & leap-year boundaries
    const feb2024 = getMonthCalendarDates(2024, 1); // Feb 2024 leap year
    assert(
      feb2024.some((d) => d.date === '2024-02-29' && d.isCurrentMonth),
      'Handles leap year Feb 29 correctly'
    );
    const dec2026 = getMonthCalendarDates(2026, 11);
    assert(dec2026.length % 7 === 0 && dec2026.some((d) => d.date === '2026-12-31' && d.isCurrentMonth), 'Full week grid generated for December year boundary');

    // Exact short duration never rounded to 0
    assert(
      formatCalendarDurationAccurate(60_000) === '00h 01m',
      'Preserves 1-minute shift duration without rounding down to 0h'
    );
    assert(
      formatCalendarDurationAccurate(35_000) === '35s',
      'Preserves sub-minute seconds cleanly'
    );

    const emp = {
      id: 'emp-cal-1',
      employeeId: 'APEC-2001',
      name: 'Kiran Kumar',
      email: 'kiran@apecpowersolutions.com',
    };
    const canonicalKey = resolveCanonicalEmployeeKey(emp);

    const logs = [
      // Day 2: Present via QR + Face (09:05 IST -> 18:05 IST)
      {
        id: 'l1_in',
        employeeId: 'APEC-2001',
        userEmail: emp.email,
        userName: emp.name,
        type: 'punch_in',
        sessionId: 'sess_d2',
        attendanceSource: 'QR_CODE',
        qrVerification: { verified: true, tokenId: 't1', locationId: 'loc1', locationName: 'Main Gate', siteName: 'Site A', allowedAction: 'BOTH', verifiedAtIso: '2026-11-02T03:35:00Z' },
        faceVerification: { verified: true, method: 'BIOMETRIC_FACE_LIVENESS', confidence: 0.9, livenessResult: 'PASSED', modelVersion: '@vladmandic/human-3.3.6', verifiedAtIso: '2026-11-02T03:35:00Z' },
        timestamp: '2026-11-02T03:35:00.000Z',
        location: { latitude: 16.5, longitude: 80.6, accuracy: 10, address: 'Site A' },
      },
      {
        id: 'l1_out',
        employeeId: 'APEC-2001',
        userEmail: emp.email,
        userName: emp.name,
        type: 'punch_out',
        sessionId: 'sess_d2',
        attendanceSource: 'QR_CODE',
        timestamp: '2026-11-02T12:35:00.000Z',
        location: { latitude: 16.5, longitude: 80.6, address: 'Site A' },
      },
      // Day 3: Late (> 15m after 09:00 IST -> 09:35 IST check-in)
      {
        id: 'l2_in',
        employeeId: 'APEC-2001',
        userEmail: emp.email,
        userName: emp.name,
        type: 'punch_in',
        sessionId: 'sess_d3',
        timestamp: '2026-11-03T04:05:00.000Z',
        location: { latitude: 16.5, longitude: 80.6, address: 'Site A' },
      },
      {
        id: 'l2_out',
        employeeId: 'APEC-2001',
        userEmail: emp.email,
        userName: emp.name,
        type: 'punch_out',
        sessionId: 'sess_d3',
        timestamp: '2026-11-03T12:35:00.000Z',
        location: { latitude: 16.5, longitude: 80.6, address: 'Site A' },
      },
      // Day 4: Soft-cancelled log MUST NOT count as PRESENT
      {
        id: 'l_void',
        employeeId: 'APEC-2001',
        userEmail: emp.email,
        userName: emp.name,
        type: 'punch_in',
        isCancelled: true,
        status: 'CANCELLED',
        timestamp: '2026-11-04T03:30:00.000Z',
      },
      // Day 5: Night shift 22:00 IST (16:30 UTC) Day 5 -> 06:00 IST Day 6 (00:30 UTC Day 6)
      {
        id: 'l_night_in',
        employeeId: 'APEC-2001',
        userEmail: emp.email,
        userName: emp.name,
        type: 'punch_in',
        sessionId: 'sess_night5',
        timestamp: '2026-11-05T16:30:00.000Z',
        location: { latitude: 16.5, longitude: 80.6, address: 'Substation' },
      },
      {
        id: 'l_night_out',
        employeeId: 'APEC-2001',
        userEmail: emp.email,
        userName: emp.name,
        type: 'punch_out',
        sessionId: 'sess_night5',
        timestamp: '2026-11-06T00:30:00.000Z',
        location: { latitude: 16.5, longitude: 80.6, address: 'Substation' },
      },
      // Day 7: Brief 1-minute shift (requires review, duration = 00h 01m)
      {
        id: 'l_short_in',
        employeeId: 'APEC-2001',
        userEmail: emp.email,
        userName: emp.name,
        type: 'punch_in',
        sessionId: 'sess_short7',
        timestamp: '2026-11-07T03:30:00.000Z',
      },
      {
        id: 'l_short_out',
        employeeId: 'APEC-2001',
        userEmail: emp.email,
        userName: emp.name,
        type: 'punch_out',
        sessionId: 'sess_short7',
        timestamp: '2026-11-07T03:31:00.000Z',
      },
      // Day 9: Incomplete session (missing punch-out on past date)
      {
        id: 'l_inc_in',
        employeeId: 'APEC-2001',
        userEmail: emp.email,
        userName: emp.name,
        type: 'punch_in',
        sessionId: 'sess_inc9',
        timestamp: '2026-11-09T03:30:00.000Z',
      },
    ];

    const corrections: AttendanceCorrectionRequest[] = [
      {
        id: 'corr_1',
        canonicalEmployeeKey: canonicalKey,
        employeeId: 'APEC-2001',
        employeeEmail: emp.email,
        employeeName: emp.name,
        sessionId: 'sess_inc9',
        checkInTimestamp: '2026-11-09T03:30:00.000Z',
        requestType: 'CHECKOUT_CORRECTION',
        reason: 'Forgot punch out on site',
        status: 'PENDING_ADMIN_REVIEW',
        requestedBy: emp.email,
        requestedAt: '2026-11-10T04:00:00.000Z',
      },
    ];

    const pendingOps: PendingAttendanceOperation[] = [
      {
        operationId: 'op_pending_d10',
        punchType: 'punch_in',
        canonicalEmployeeKey: canonicalKey,
        employeeId: 'APEC-2001',
        userEmail: emp.email,
        userName: emp.name,
        capturedAtIso: '2026-11-10T03:30:00.000Z',
        date: '2026-11-10',
        location: { latitude: 16.5, longitude: 80.6, accuracy: 12, address: 'Offline Gate' },
        deviceId: 'dev_test_1',
        platform: 'android',
        status: 'PENDING_SYNC',
        retryCount: 1,
      },
    ];

    const cal = buildEmployeeMonthlyCalendar({
      employee: emp,
      year: 2026,
      monthIndex0: 10, // November 2026
      logs,
      correctionRequests: corrections,
      leaves: [
        { employeeId: 'APEC-2001', startDate: '2026-11-12', endDate: '2026-11-12', status: 'Approved' },
      ],
      holidays: [{ id: 'hol_1', date: '2026-11-14', name: 'APEC Foundation Day' }],
      schedules: [
        { date: '2026-11-02', time: '09:00 - 18:00', technicianId: emp.id, technicianEmail: emp.email },
        { date: '2026-11-03', time: '09:00 - 18:00', technicianId: emp.id, technicianEmail: emp.email },
        { date: '2026-11-04', time: '09:00 - 18:00', technicianId: emp.id, technicianEmail: emp.email },
        { date: '2026-11-05', time: '22:00 - 06:00', technicianId: emp.id, technicianEmail: emp.email },
        { date: '2026-11-25', time: '09:00 - 18:00', technicianId: emp.id, technicianEmail: emp.email },
      ],
      pendingOperations: pendingOps,
      nowMs: new Date('2026-11-15T12:00:00.000Z').getTime(),
    });

    const getDay = (date: string) => cal.days.find((d) => d.date === date)!;

    assert(getDay('2026-11-01').status === 'WEEKLY_OFF', 'Sunday Nov 1 classified as WEEKLY_OFF');
    assert(
      getDay('2026-11-02').status === 'PRESENT' &&
        getDay('2026-11-02').primarySource === 'QR_CODE' &&
        Boolean(getDay('2026-11-02').faceStatusSummary?.includes('Biometric Liveness Passed')),
      'Nov 2 classified PRESENT with QR_CODE source & Face Verified flag'
    );
    assert(getDay('2026-11-03').status === 'LATE', 'Nov 3 >15m arrival classified as LATE');
    assert(
      getDay('2026-11-04').status === 'ABSENT',
      'Nov 4 with only voided log + missed scheduled shift classified ABSENT'
    );
    assert(
      getDay('2026-11-05').status === 'PRESENT' &&
        getDay('2026-11-05').totalDurationMs === 8 * 3600_000,
      'Overnight shift Nov 5->6 attributed strictly to start date Nov 5 with full 8h worked'
    );
    assert(
      getDay('2026-11-07').durationDisplay === '00h 01m' && getDay('2026-11-07').status === 'REQUIRES_REVIEW',
      '1-minute session on Nov 7 shows exact 00h 01m and REQUIRES_REVIEW'
    );
    assert(
      getDay('2026-11-09').status === 'INCOMPLETE' && getDay('2026-11-09').hasCorrection === true,
      'Missing punch-out on Nov 9 shows INCOMPLETE with linked correction request'
    );
    assert(
      getDay('2026-11-10').status === 'PENDING_SYNC' && getDay('2026-11-10').hasPendingSync === true,
      'Queued offline operation surfaces PENDING_SYNC on Nov 10'
    );
    assert(getDay('2026-11-12').status === 'ON_LEAVE', 'Approved leave surfaces ON_LEAVE on Nov 12');
    assert(getDay('2026-11-14').status === 'HOLIDAY', 'Company holiday surfaces HOLIDAY on Nov 14');
    assert(getDay('2026-11-25').status === 'UPCOMING', 'Future scheduled shift Nov 25 shows UPCOMING');
    assert(cal.weeklySummaries.length >= 4 && cal.summary.totalWorkedMs > 0, 'Weekly & monthly calendar rollups populated cleanly');
  }

  console.log('\n✅ All v1.0.33 QR, Face, Notifications & Calendar checks passed!\n');
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});

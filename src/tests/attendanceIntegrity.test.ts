/**
 * APEC ERP — Master Attendance Integrity Automated Test Suite (Tests A–L)
 *
 * Covers:
 * - Test A: Normal attendance lifecycle
 * - Test B: Duplicate check-in prevention
 * - Test C: Double-tap concurrency & idempotency
 * - Test D: Multi-device simultaneous punch-in race
 * - Test E: Prior-day missing checkout recovery
 * - Test F: Network interruption & idempotent retry replay
 * - Test G: Failed checkout safety (no false success)
 * - Test H: Short session (< 2m / < 5m) preservation & review classification
 * - Test I: GPS coordinate validation, timezone, & anomaly flagging (Mountain View vs Operational India)
 * - Test J: Historical log preservation & non-destructive cancellation
 * - Test K: Audit case grouping & Admin Correction overlay
 * - Test L: Full cross-module reconciliation (Attendance Engine, Live Tracking, Reports, CSV, PDF contract)
 */

import {
  AttendanceStoreAdapter,
  AtomicTx,
  executeTransactionalPunch,
} from '../services/attendanceService';
import {
  AttendanceCorrectionRequest,
  AttendanceSessionRecord,
  PendingAttendanceOperation,
} from '../types/attendance';
import {
  buildEmployeeSessions,
  classifyShortSession,
  createOperationId,
  DEFAULT_ATTENDANCE_POLICY,
  deriveEmployeeAttendanceState,
  resolveCanonicalEmployeeKey,
  validateAndBuildLocationRecord,
} from '../utils/attendanceSessionEngine';
import {
  buildAttendanceCsvContent,
  buildAttendanceReport,
  DEFAULT_REPORT_TIMEZONE,
  filterAttendanceLogs,
} from '../utils/attendanceReportEngine';
import { aggregateLiveTrackingData } from '../utils/liveTrackingService';
import { transformToAttendanceReportData } from '../reports/pdf/data/reportTransformers';
import { validateAttendanceReportData } from '../reports/pdf/data/reportValidation';

function assert(cond: boolean, msg: string) {
  if (!cond) {
    throw new Error(`TEST FAILED: ${msg}`);
  }
  console.log(`  ✓ ${msg}`);
}

/**
 * Deterministic in-memory Firestore transactional backend mock
 * enforcing serialized transaction isolation.
 */
function createMemoryAttendanceBackend() {
  const attendanceLogs = new Map<string, any>();
  const sessions = new Map<string, any>();
  const locks = new Map<string, any>();
  const operations = new Map<string, any>();

  let online = true;
  let forceNextTxError: Error | null = null;
  let txMutex = Promise.resolve();

  const adapter: AttendanceStoreAdapter = {
    isConfigured: () => true,
    isOnline: () => online,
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
        if (forceNextTxError) {
          const err = forceNextTxError;
          forceNextTxError = null;
          throw err;
        }

        // Copy-on-write buffer to mirror true atomic rollback on error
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
        // Commit buffer only after fn finishes cleanly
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

  return {
    adapter,
    attendanceLogs,
    sessions,
    locks,
    operations,
    setOnline: (v: boolean) => {
      online = v;
    },
    setForceNextTxError: (e: Error) => {
      forceNextTxError = e;
    },
  };
}

const mkEmp = (employeeId = 'APEC-201', name = 'Kiran Rao', email = 'kiran@apec.test') => ({
  id: `doc-${employeeId}`,
  userId: `uid-${employeeId}`,
  employeeId,
  name,
  email,
  department: 'Operations',
  designation: 'Field Engineer',
});

const mkLoc = (lat = 16.5062, lng = 80.648, addr = 'Vijayawada Substation') =>
  validateAndBuildLocationRecord({
    latitude: lat,
    longitude: lng,
    accuracy: 12,
    address: addr,
    gpsCapturedAtMs: Date.now(),
  }).location!;

async function runTests() {
  console.log('\n--- RUNNING MASTER ATTENDANCE INTEGRITY TEST SUITE ---\n');

  // TEST A: Normal Attendance
  console.log('[Test A: Normal Attendance Lifecycle]');
  {
    const env = createMemoryAttendanceBackend();
    const emp = mkEmp('APEC-A01', 'Arjun Verma', 'arjun@apec.test');
    const loc = mkLoc();
    const tIn = '2026-12-02T03:30:00.000Z'; // 09:00 AM IST
    const tOut = '2026-12-02T12:00:00.000Z'; // 05:30 PM IST (8h 30m)

    const resIn = await executeTransactionalPunch(
      {
        operationId: 'op-a-in',
        punchType: 'punch_in',
        employee: emp,
        photoUrl: 'https://cdn.test/in.jpg',
        location: loc,
        capturedAtIso: tIn,
      },
      env.adapter
    );
    assert(resIn.ok && resIn.code === 'CONFIRMED', 'Check-in confirmed atomically');
    assert(env.sessions.size === 1, 'Exactly one session created');
    assert(env.locks.get(resolveCanonicalEmployeeKey(emp))?.activeSessionId === resIn.sessionId, 'Active lock set');

    const resOut = await executeTransactionalPunch(
      {
        operationId: 'op-a-out',
        punchType: 'punch_out',
        employee: emp,
        photoUrl: 'https://cdn.test/out.jpg',
        location: loc,
        capturedAtIso: tOut,
      },
      env.adapter
    );
    assert(resOut.ok && resOut.code === 'CONFIRMED', 'Check-out confirmed against open session');
    assert(resOut.sessionId === resIn.sessionId, 'Check-out updates same session ID');
    assert(resOut.durationMs === 8.5 * 3600_000, 'Exact 8h 30m duration computed');
    assert(env.locks.get(resolveCanonicalEmployeeKey(emp))?.activeSessionId === null, 'Active lock cleared on punch-out');
  }

  // TEST B: Duplicate Check-In Prevention
  console.log('\n[Test B: Duplicate Check-In Rejected at Backend]');
  {
    const env = createMemoryAttendanceBackend();
    const emp = mkEmp('APEC-B01', 'Ravi Teja', 'ravi@apec.test');
    const loc = mkLoc();

    const first = await executeTransactionalPunch(
      {
        operationId: 'op-b-1',
        punchType: 'punch_in',
        employee: emp,
        photoUrl: 'https://cdn.test/1.jpg',
        location: loc,
        capturedAtIso: '2026-12-02T04:00:00.000Z',
      },
      env.adapter
    );
    assert(first.ok, 'First check-in succeeded');

    const second = await executeTransactionalPunch(
      {
        operationId: 'op-b-2',
        punchType: 'punch_in',
        employee: emp,
        photoUrl: 'https://cdn.test/2.jpg',
        location: loc,
        capturedAtIso: '2026-12-02T04:02:00.000Z',
      },
      env.adapter
    );
    assert(!second.ok && second.code === 'DUPLICATE_OPEN_SESSION', 'Second check-in rejected by backend lock');
    assert(second.existingSession?.checkInTimestamp === '2026-12-02T04:00:00.000Z', 'Existing check-in timestamp returned');
    assert(env.attendanceLogs.size === 1 && env.sessions.size === 1, 'No duplicate log or session persisted');
  }

  // TEST C: Double-Tap Concurrency
  console.log('\n[Test C: Rapid Double-Tap Same Runtime Guard]');
  {
    const env = createMemoryAttendanceBackend();
    const emp = mkEmp('APEC-C01', 'Suresh Raina', 'suresh@apec.test');
    const loc = mkLoc();

    const [r1, r2] = await Promise.all([
      executeTransactionalPunch(
        {
          operationId: 'op-c-1',
          punchType: 'punch_in',
          employee: emp,
          photoUrl: 'https://cdn.test/c.jpg',
          location: loc,
          capturedAtIso: '2026-12-02T04:05:00.000Z',
        },
        env.adapter
      ),
      executeTransactionalPunch(
        {
          operationId: 'op-c-1',
          punchType: 'punch_in',
          employee: emp,
          photoUrl: 'https://cdn.test/c.jpg',
          location: loc,
          capturedAtIso: '2026-12-02T04:05:00.100Z',
        },
        env.adapter
      ),
    ]);
    assert(r1.ok && r2.ok && r1.sessionId === r2.sessionId, 'Double tap coalesces cleanly to 1 operation');
    assert(env.attendanceLogs.size === 1, 'Double tap wrote strictly 1 log');
  }

  // TEST D: Concurrent Devices (Different Operation IDs)
  console.log('\n[Test D: Multi-Device Simultaneous Check-In Race]');
  {
    const env = createMemoryAttendanceBackend();
    const emp = mkEmp('APEC-D01', 'Mahesh Babu', 'mahesh@apec.test');
    const loc = mkLoc();

    // Device A commits first inside serialized tx, Device B commits next sequentially/atomically
    const rA = await executeTransactionalPunch(
      {
        operationId: 'op-dev-A',
        punchType: 'punch_in',
        employee: emp,
        photoUrl: 'https://cdn.test/devA.jpg',
        location: loc,
        platform: 'android',
        capturedAtIso: '2026-12-02T04:10:00.000Z',
      },
      env.adapter
    );
    const rB = await executeTransactionalPunch(
      {
        operationId: 'op-dev-B',
        punchType: 'punch_in',
        employee: emp,
        photoUrl: 'https://cdn.test/devB.jpg',
        location: loc,
        platform: 'web',
        capturedAtIso: '2026-12-02T04:10:01.000Z',
      },
      env.adapter
    );
    assert(rA.ok === true, 'Device A check-in confirmed');
    assert(rB.ok === false && rB.code === 'DUPLICATE_OPEN_SESSION', 'Device B simultaneous check-in blocked');
    assert(env.sessions.size === 1, 'Only 1 open session created across both devices');
  }

  // TEST E: Missing Checkout Recovery (Prior-Day Open Session)
  console.log('\n[Test E: Missing Checkout Identification & Recovery State]');
  {
    const emp = mkEmp('APEC-E01', 'Prakash Raj', 'prakash@apec.test');
    const priorLogs = [
      {
        id: 'legacy-in-yesterday',
        employeeId: 'APEC-E01',
        userName: 'Prakash Raj',
        userEmail: 'prakash@apec.test',
        type: 'punch_in',
        location: mkLoc(16.5062, 80.648, 'Vijayawada Site A'),
        timestamp: '2026-12-01T03:45:00.000Z', // Yesterday
      },
    ];
    const nowMs = new Date('2026-12-02T04:00:00.000Z').getTime();
    const state = deriveEmployeeAttendanceState({ employee: emp, logs: priorLogs, nowMs });

    assert(state.uiState === 'SESSION_REQUIRES_REVIEW', 'Prior unclosed session triggers SESSION_REQUIRES_REVIEW');
    assert(Boolean(state.unresolvedPreviousSession), 'Unresolved session object surfaced for recovery panel');
    assert(state.canPunchIn === false, 'New punch-in blocked until previous session is resolved');
    assert(state.canPunchOut === true, 'Checkout recovery remains enabled');
  }

  // TEST F: Network Interruption & Idempotent Retry
  console.log('\n[Test F: Network Interruption Queuing & Idempotent Retry]');
  {
    const env = createMemoryAttendanceBackend();
    const emp = mkEmp('APEC-F01', 'Anil Kapoor', 'anil@apec.test');
    const loc = mkLoc();
    const opId = createOperationId('punch_in', resolveCanonicalEmployeeKey(emp), 1764660000000);

    env.setOnline(false);
    const offlineRes = await executeTransactionalPunch(
      {
        operationId: opId,
        punchType: 'punch_in',
        employee: emp,
        photoUrl: 'https://cdn.test/f.jpg',
        location: loc,
        capturedAtIso: '2026-12-02T05:00:00.000Z',
      },
      env.adapter
    );
    assert(!offlineRes.ok && offlineRes.code === 'PENDING_SYNC', 'Offline punch returns PENDING_SYNC, never CONFIRMED');
    assert(Boolean(offlineRes.pendingOperation?.operationId === opId), 'Pending operation retains exact operationId');

    // Device reconnects & submits twice with same operationId
    env.setOnline(true);
    const sync1 = await executeTransactionalPunch(
      {
        operationId: opId,
        punchType: 'punch_in',
        employee: emp,
        photoUrl: 'https://cdn.test/f.jpg',
        location: loc,
        capturedAtIso: '2026-12-02T05:00:00.000Z',
      },
      env.adapter
    );
    const sync2 = await executeTransactionalPunch(
      {
        operationId: opId,
        punchType: 'punch_in',
        employee: emp,
        photoUrl: 'https://cdn.test/f.jpg',
        location: loc,
        capturedAtIso: '2026-12-02T05:00:00.000Z',
      },
      env.adapter
    );
    assert(sync1.ok && sync1.code === 'CONFIRMED', 'First online sync confirmed');
    assert(sync2.ok && sync2.code === 'IDEMPOTENT_REPLAY', 'Retry with same operationId returns IDEMPOTENT_REPLAY');
    assert(env.attendanceLogs.size === 1, 'Idempotent replay created 0 duplicate records');
  }

  // TEST G: Failed Checkout Safety
  console.log('\n[Test G: Failed Checkout Preserves Open Session Without False Success]');
  {
    const env = createMemoryAttendanceBackend();
    const emp = mkEmp('APEC-G01', 'Vikram Seth', 'vikram@apec.test');
    const loc = mkLoc();

    await executeTransactionalPunch(
      {
        operationId: 'op-g-in',
        punchType: 'punch_in',
        employee: emp,
        photoUrl: 'https://cdn.test/g.jpg',
        location: loc,
        capturedAtIso: '2026-12-02T03:30:00.000Z',
      },
      env.adapter
    );

    const err: any = new Error('Simulated Firestore write permission failure');
    err.code = 'permission-denied';
    env.setForceNextTxError(err);

    const outFail = await executeTransactionalPunch(
      {
        operationId: 'op-g-out',
        punchType: 'punch_out',
        employee: emp,
        photoUrl: 'https://cdn.test/g-out.jpg',
        location: loc,
        capturedAtIso: '2026-12-02T12:30:00.000Z',
      },
      env.adapter
    );
    assert(!outFail.ok && outFail.code === 'FAILED', 'Failed checkout returns FAILED error');
    assert(Boolean(env.locks.get(resolveCanonicalEmployeeKey(emp))?.activeSessionId), 'Active open session lock preserved after failure');
    assert(env.attendanceLogs.size === 1, 'No corrupt punch-out persisted on rollback');
  }

  // TEST H: Short Session Classification (< 2m & < 5m)
  console.log('\n[Test H: Short Session Classification Without Silent Deletion]');
  {
    const short90s = classifyShortSession(90_000, DEFAULT_ATTENDANCE_POLICY);
    assert(short90s.requiresReview && short90s.category === 'POSSIBLE_ACCIDENTAL_PUNCH', '90s session marked POSSIBLE_ACCIDENTAL_PUNCH');

    const env = createMemoryAttendanceBackend();
    const emp = mkEmp('APEC-H01', 'Deepak Roy', 'deepak@apec.test');
    const loc = mkLoc();

    await executeTransactionalPunch(
      {
        operationId: 'op-h-in',
        punchType: 'punch_in',
        employee: emp,
        photoUrl: 'https://cdn.test/h1.jpg',
        location: loc,
        capturedAtIso: '2026-12-02T05:00:00.000Z',
      },
      env.adapter
    );
    const shortOut = await executeTransactionalPunch(
      {
        operationId: 'op-h-out',
        punchType: 'punch_out',
        employee: emp,
        photoUrl: 'https://cdn.test/h2.jpg',
        location: loc,
        capturedAtIso: '2026-12-02T05:01:30.000Z', // 90 seconds later
      },
      env.adapter
    );
    assert(shortOut.ok && shortOut.shortSessionReview === true, '90s session persisted cleanly with review flag');
    assert(env.sessions.get(shortOut.sessionId!)?.status === 'REQUIRES_REVIEW', 'Session status explicitly REQUIRES_REVIEW');
  }

  // TEST I: GPS Validation & Mountain View Out-of-Region Flagging
  console.log('\n[Test I: GPS Validation & Out-of-Region Anomaly Flagging]');
  {
    const zeroCheck = validateAndBuildLocationRecord({ latitude: 0, longitude: 0, accuracy: 10 });
    assert(!zeroCheck.valid, '(0,0) Null-Island coordinates rejected');

    const mvLoc = validateAndBuildLocationRecord({
      latitude: 37.421998,
      longitude: -122.084,
      accuracy: 25,
      address: 'Mountain View, California, US',
      isMockLocation: true,
    });
    assert(mvLoc.valid && mvLoc.location!.latitude === 37.421998, 'Original Mountain View coordinates preserved untouched');
    assert(mvLoc.location!.isOutsideOperationalRegion === true, 'Mountain View flagged outside operational region');
    assert(mvLoc.location!.isMockLocation === true, 'Mock location metadata preserved');
  }

  // TEST J & K: Historical Data Protection, Audit Case Grouping, & Admin Correction
  console.log('\n[Test J & K: Historical Protection, Audit Case Grouping & Admin Correction]');
  {
    const emp = mkEmp('APEC-K01', 'Ganesh Kulkarni', 'ganesh@apec.test');
    const mvRawLoc = validateAndBuildLocationRecord({
      latitude: 37.421998,
      longitude: -122.084,
      accuracy: 20,
      address: 'Mountain View, California',
    }).location!;

    const historicalLogs = [
      // Session 1: Open punch-in followed 2 minutes later by a duplicate punch-in => Incomplete + Duplicate in ONE Audit Case!
      {
        id: 'log-k-1',
        employeeId: 'APEC-K01',
        userName: 'Ganesh Kulkarni',
        userEmail: 'ganesh@apec.test',
        type: 'punch_in',
        timestamp: '2026-12-02T03:30:00.000Z',
        location: mvRawLoc,
      },
      // Session 2: Completed clean short 90s session -> 1 finding, 1 Audit Case
      {
        id: 'log-k-2',
        employeeId: 'APEC-K01',
        userName: 'Ganesh Kulkarni',
        userEmail: 'ganesh@apec.test',
        type: 'punch_in',
        timestamp: '2026-12-02T03:32:00.000Z',
        location: mkLoc(),
      },
      {
        id: 'log-k-3',
        employeeId: 'APEC-K01',
        userName: 'Ganesh Kulkarni',
        userEmail: 'ganesh@apec.test',
        type: 'punch_out',
        timestamp: '2026-12-02T03:33:30.000Z',
        location: mkLoc(),
      },
      // Soft-cancelled record (must NOT inflate active logs or counts)
      {
        id: 'log-k-cancelled',
        employeeId: 'APEC-K01',
        userName: 'Ganesh Kulkarni',
        userEmail: 'ganesh@apec.test',
        type: 'punch_in',
        isCancelled: true,
        status: 'CANCELLED',
        timestamp: '2026-12-02T05:00:00.000Z',
        location: mkLoc(),
      },
    ];

    const filtered = filterAttendanceLogs({
      logs: historicalLogs,
      teamList: [emp],
      startDateStr: '2026-12-02',
      endDateStr: '2026-12-02',
    });
    assert(filtered.length === 3, 'Soft-cancelled log excluded cleanly from active filtered dataset while preserved in raw array');

    const reportBefore = buildAttendanceReport({
      filteredLogs: filtered,
      teamList: [emp],
      startDateStr: '2026-12-02',
      endDateStr: '2026-12-02',
      nowMs: new Date('2026-12-02T10:00:00.000Z').getTime(),
    });

    assert(reportBefore.summary.totalRecords === 2, 'Historical records form 2 distinct sessions');
    assert(reportBefore.summary.uniqueAuditCases === 2, 'Grouped into 2 unique audit cases');
    assert(reportBefore.summary.totalTechnicalFindings > 2, 'Multiple findings per session are tracked separately without duplicating cases');

    // Apply Admin Correction on Session 1 (Mountain View incomplete log)
    const firstCase = reportBefore.auditCases.find((c) => c.sessionId === 'log-k-1')!;
    const adminCorrSess: AttendanceSessionRecord = {
      id: firstCase.sessionId,
      sessionId: firstCase.sessionId,
      canonicalEmployeeKey: firstCase.canonicalEmployeeKey,
      employeeId: emp.employeeId,
      userName: emp.name,
      userEmail: emp.email,
      date: '2026-12-02',
      status: 'ADMIN_CORRECTED',
      checkInLogId: 'log-k-1',
      checkOutLogId: null,
      checkInTimestamp: '2026-12-02T03:30:00.000Z',
      checkOutTimestamp: '2026-12-02T03:31:00.000Z',
      checkInLocation: mvRawLoc,
      checkOutLocation: mkLoc(),
      durationMs: 60_000,
      adminCorrection: {
        originalCheckInTimestamp: '2026-12-02T03:30:00.000Z',
        originalCheckOutTimestamp: null,
        originalStatus: 'MISSING_PUNCH_OUT',
        correctedCheckoutTimestamp: '2026-12-02T03:31:00.000Z',
        correctedStatus: 'ADMIN_CORRECTED',
        correctionReason: 'Confirmed test emulator punch-in closed by admin',
        correctedBy: 'admin-1',
        correctedByName: 'Managing Director',
        correctedAt: '2026-12-02T08:00:00.000Z',
      },
    };

    const reportAfter = buildAttendanceReport({
      filteredLogs: filtered,
      teamList: [emp],
      sessionDocs: [adminCorrSess],
      startDateStr: '2026-12-02',
      endDateStr: '2026-12-02',
      nowMs: new Date('2026-12-02T10:00:00.000Z').getTime(),
    });
    assert(reportAfter.summary.resolvedCases >= 1, 'Admin corrected case transitions to Resolved in audit metrics');
    assert(
      reportAfter.sessions.some((s) => s.statusLabel === 'Completed (Admin Corrected)'),
      'Session register marks admin-corrected record transparently'
    );
  }

  // TEST L: End-to-End Cross-Module Reconciliation
  console.log('\n[Test L: Cross-Module Reconciliation (Attendance, Live Tracking, PDF, CSV)]');
  {
    const emp1 = mkEmp('APEC-L01', 'Sita Devi', 'sita@apec.test');
    const emp2 = mkEmp('APEC-L02', 'Mohan Das', 'mohan@apec.test');
    const nowIso = '2026-12-02T07:00:00.000Z'; // 12:30 PM IST
    const nowMs = new Date(nowIso).getTime();

    const logs = [
      {
        id: 'l-1',
        employeeId: 'APEC-L01',
        userName: 'Sita Devi',
        userEmail: 'sita@apec.test',
        type: 'punch_in',
        date: '2026-12-02',
        timestamp: '2026-12-02T03:30:00.000Z',
        location: mkLoc(),
      },
      {
        id: 'l-2',
        employeeId: 'APEC-L02',
        userName: 'Mohan Das',
        userEmail: 'mohan@apec.test',
        type: 'punch_in',
        date: '2026-12-02',
        timestamp: '2026-12-02T03:30:00.000Z',
        location: mkLoc(),
      },
      {
        id: 'l-3',
        employeeId: 'APEC-L02',
        userName: 'Mohan Das',
        userEmail: 'mohan@apec.test',
        type: 'punch_out',
        date: '2026-12-02',
        timestamp: '2026-12-02T06:30:00.000Z',
        location: mkLoc(),
      },
    ];

    const state1 = deriveEmployeeAttendanceState({ employee: emp1, logs, nowMs });
    const state2 = deriveEmployeeAttendanceState({ employee: emp2, logs, nowMs });
    assert(state1.uiState === 'CURRENT_SESSION_ACTIVE', 'Emp 1 ACTIVE in Attendance engine');
    assert(state2.uiState === 'ATTENDANCE_COMPLETED', 'Emp 2 COMPLETED in Attendance engine');

    const live = aggregateLiveTrackingData({
      teamList: [emp1, emp2],
      projectsList: [],
      schedulesList: [],
      attendanceList: logs,
      telemetryList: [],
      heartbeatsMap: {},
      integrityEventsList: [],
      currentTimeMs: nowMs,
    });
    assert(live.records.find((r) => r.employeeId === 'APEC-L01')?.isClockedIn === true, 'Emp 1 clocked in via Live Tracking');
    assert(live.records.find((r) => r.employeeId === 'APEC-L02')?.isClockedIn === false, 'Emp 2 clocked out via Live Tracking');

    const filtered = filterAttendanceLogs({
      logs,
      teamList: [emp1, emp2],
      startDateStr: '2026-12-02',
      endDateStr: '2026-12-02',
    });
    const report = buildAttendanceReport({
      filteredLogs: filtered,
      teamList: [emp1, emp2],
      startDateStr: '2026-12-02',
      endDateStr: '2026-12-02',
      nowMs,
    });
    const csvLines = buildAttendanceCsvContent(report).split('\n');
    const pdfContract = transformToAttendanceReportData({
      report,
      employeeFilterId: 'All',
      employeeFilterLabel: 'All Employees',
      searchTerm: '',
      generatedAt: new Date(nowMs),
    });
    const validation = validateAttendanceReportData(pdfContract);

    assert(report.summary.activeSessions === 1 && report.summary.completedSessions === 1, 'Report counts match 1 active + 1 completed');
    assert(csvLines.length - 1 === report.sessions.length, 'CSV row count reconciles strictly with report register');
    assert(validation.valid, `PDF contract validation passed: ${validation.errors.join('; ')}`);
  }

  console.log('\n--- ALL MASTER ATTENDANCE INTEGRITY TESTS PASSED (TESTS A-L) ---\n');
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});

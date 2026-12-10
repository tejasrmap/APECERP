/**
 * APEC ERP — Authoritative Firestore Security Rules Automated Test Suite
 *
 * Launches the cached Cloud Firestore Emulator (`cloud-firestore-emulator-v1.20.4.jar`)
 * using `@firebase/rules-unit-testing` to verify least-privilege enforcement across
 * all Section 8 scenarios: authentication, ownership, anti-spoofing, attendance
 * lifecycle/immutability, tracking/audit separation, RBAC escalation prevention,
 * manager scoping, admin policies, unmatched collections/subcollections, and
 * realtime listener + transactional punch compatibility.
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import { spawn, ChildProcess } from 'node:child_process';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  AttendanceStoreAdapter,
  executeTransactionalPunch,
} from '../services/attendanceService';
import {
  buildPublicEmployeePassProjection,
  buildTeamDirectoryProjection,
  classifyErpError,
} from '../utils/firestoreQueryScope';
import { planUserAccessMigration } from '../utils/userAccessMigration';
import {
  hashPasswordScrypt,
  normalizeIndianPhoneCandidates,
  verifyPasswordScrypt,
  verifyStoredCredential,
} from '../../api/auth/phone-login';
import {
  findActivePhoneConflict,
  normalizeEmployeePhoneStorage,
} from '../services/teamSyncService';
import { matchesPushTargetToken } from '../../api/notifications/push';

function assert(cond: boolean, msg: string) {
  if (!cond) {
    throw new Error(`SECURITY TEST FAILED: ${msg}`);
  }
  console.log(`  ✓ ${msg}`);
}

function findJavaExecutable(): string {
  const candidates = [
    process.env.JAVA_HOME ? path.join(process.env.JAVA_HOME, 'bin', 'java.exe') : '',
    'C:\\Program Files\\Android\\Android Studio\\jbr\\bin\\java.exe',
    'java',
  ].filter(Boolean);

  for (const c of candidates) {
    if (c === 'java' || fs.existsSync(c)) return c;
  }
  return 'java';
}

function findEmulatorJar(): string {
  const cacheDir = path.join(os.homedir(), '.cache', 'firebase', 'emulators');
  if (fs.existsSync(cacheDir)) {
    const jars = fs
      .readdirSync(cacheDir)
      .filter((f) => f.startsWith('cloud-firestore-emulator') && f.endsWith('.jar'))
      .sort()
      .reverse();
    if (jars.length > 0) {
      return path.join(cacheDir, jars[0]);
    }
  }
  throw new Error(`Firestore emulator JAR not found in ${cacheDir}.`);
}

function waitForPort(host: string, port: number, timeoutMs = 20_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    const tryConnect = () => {
      const sock = net.createConnection({ host, port });
      sock.once('connect', () => {
        sock.destroy();
        resolve();
      });
      sock.once('error', () => {
        sock.destroy();
        if (Date.now() > deadline) {
          reject(new Error(`Timed out waiting for Firestore Emulator on ${host}:${port}`));
        } else {
          setTimeout(tryConnect, 200);
        }
      });
    };
    tryConnect();
  });
}

async function runSuite() {
  const host = '127.0.0.1';
  const port = 8089;
  const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
  const rulesText = fs.readFileSync(rulesPath, 'utf8');

  let emulatorProc: ChildProcess | null = null;
  const externalHost = process.env.FIRESTORE_EMULATOR_HOST;
  let activeHost = host;
  let activePort = port;

  if (externalHost) {
    const [h, p] = externalHost.split(':');
    activeHost = h || host;
    activePort = Number(p) || port;
  } else {
    const javaBin = findJavaExecutable();
    const jarPath = findEmulatorJar();
    emulatorProc = spawn(javaBin, ['-jar', jarPath, `--host=${host}`, `--port=${port}`], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    emulatorProc.stderr?.on('data', () => {
      // suppress verbose JVM info logs unless failure occurs
    });
    await waitForPort(host, port, 25_000);
  }

  let testEnv: RulesTestEnvironment | null = null;

  try {
    testEnv = await initializeTestEnvironment({
      projectId: 'apec-erp-rules-test',
      firestore: {
        host: activeHost,
        port: activePort,
        rules: rulesText,
      },
    });

    const uidAlice = 'uid_alice_001';
    const uidBob = 'uid_bob_002';
    const uidMgr = 'uid_mgr_003';
    const uidAdmin = 'uid_admin_004';
    const uidBypass = 'uid_bootstrap_md';

    // Seed authoritative fixtures bypassing rules (simulating trusted Firebase Admin SDK provisioning)
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();

      // Authoritative access documents
      await setDoc(doc(db, 'user_access', uidAlice), {
        role: 'EMPLOYEE',
        active: true,
        employeeId: 'APEC-1001',
        canonicalEmployeeKey: 'apec-1001',
        employeeEmail: 'alice@apecpowersolutions.com',
        teamDocId: 'team_doc_alice',
      });
      await setDoc(doc(db, 'user_access', uidBob), {
        role: 'EMPLOYEE',
        active: true,
        employeeId: 'APEC-1002',
        canonicalEmployeeKey: 'apec-1002',
        employeeEmail: 'bob@apecpowersolutions.com',
        teamDocId: 'team_doc_bob',
      });
      await setDoc(doc(db, 'user_access', uidMgr), {
        role: 'MANAGER',
        active: true,
        employeeId: 'APEC-0100',
        canonicalEmployeeKey: 'apec-0100',
        employeeEmail: 'manager@apecpowersolutions.com',
        teamDocId: 'team_doc_mgr',
        managedEmployeeIds: ['APEC-1001'],
        managedEmployeeKeys: ['apec-1001'],
        managedDepartments: ['Field'],
      });
      await setDoc(doc(db, 'user_access', uidAdmin), {
        role: 'ADMIN',
        active: true,
        employeeId: 'APEC-0001',
        canonicalEmployeeKey: 'apec-0001',
        employeeEmail: 'ops.admin@apecpowersolutions.com',
        teamDocId: 'team_doc_admin',
      });

      // Workforce profiles (note: team doc IDs are NOT equal to Firebase Auth UIDs)
      await setDoc(doc(db, 'team', 'team_doc_alice'), {
        name: 'Alice Field',
        employeeId: 'APEC-1001',
        email: 'alice@apecpowersolutions.com',
        department: 'Field',
        accessRole: 'User',
        aadharNumber: '1234-5678-9012',
        bankAccountNumber: '999988887777',
        phone: '+919000000001',
        emergencyPhone: '+919000000099',
        status: 'Active',
      });
      await setDoc(doc(db, 'team', 'team_doc_bob'), {
        name: 'Bob Sales',
        employeeId: 'APEC-1002',
        email: 'bob@apecpowersolutions.com',
        department: 'Sales',
        accessRole: 'User',
        aadharNumber: '4444-5555-6666',
        bankAccountNumber: '111122223333',
        phone: '+919000000002',
        status: 'Active',
      });

      await setDoc(doc(db, 'public_employee_passes', 'APEC-1001'), {
        name: 'Alice Field',
        employeeId: 'APEC-1001',
        role: 'Field Engineer',
        branch: 'Vijayawada',
        status: 'Active',
      });

      await setDoc(doc(db, 'roles', 'role_field'), {
        name: 'Field Engineer',
        permissions: { viewDashboard: true, viewReports: true },
      });

      await setDoc(doc(db, 'projects', 'proj_1'), {
        name: 'Hubli Substation',
        latitude: 15.3647,
        longitude: 75.124,
      });

      // Seed Bob attendance + prior-day session + alert for isolation & manager scoping tests
      await setDoc(doc(db, 'attendance', 'op_bob_in'), {
        employeeId: 'APEC-1002',
        userId: uidBob,
        authUid: uidBob,
        canonicalEmployeeKey: 'apec-1002',
        userEmail: 'bob@apecpowersolutions.com',
        department: 'Sales',
        type: 'punch_in',
        sessionId: 'sess_bob_1',
        operationId: 'op_bob_in',
        location: { latitude: 15.3647, longitude: 75.124, accuracy: 10 },
        timestamp: Timestamp.now(),
      });
      await setDoc(doc(db, 'attendance_sessions', 'sess_bob_1'), {
        id: 'sess_bob_1',
        sessionId: 'sess_bob_1',
        canonicalEmployeeKey: 'apec-1002',
        employeeId: 'APEC-1002',
        authUid: uidBob,
        userEmail: 'bob@apecpowersolutions.com',
        department: 'Sales',
        status: 'CLOCKED_IN',
        checkInLogId: 'op_bob_in',
        checkInTimestamp: '2026-12-02T03:30:00.000Z',
        checkOutTimestamp: null,
        operationIdIn: 'op_bob_in',
      });
      await setDoc(doc(db, 'attendance_active_locks', 'apec-1002'), {
        canonicalEmployeeKey: 'apec-1002',
        employeeId: 'APEC-1002',
        authUid: uidBob,
        userEmail: 'bob@apecpowersolutions.com',
        activeSessionId: 'sess_bob_1',
        status: 'CLOCKED_IN',
      });
      await setDoc(doc(db, 'attendance_operations', 'op_bob_in'), {
        operationId: 'op_bob_in',
        canonicalEmployeeKey: 'apec-1002',
        employeeId: 'APEC-1002',
        authUid: uidBob,
        punchType: 'punch_in',
        status: 'CONFIRMED',
        sessionId: 'sess_bob_1',
      });
      await setDoc(doc(db, 'attendance_correction_requests', 'corr_bob_1'), {
        sessionId: 'sess_bob_1',
        canonicalEmployeeKey: 'apec-1002',
        employeeId: 'APEC-1002',
        employeeEmail: 'bob@apecpowersolutions.com',
        department: 'Sales',
        status: 'PENDING_ADMIN_REVIEW',
        requestedBy: 'bob@apecpowersolutions.com',
        requestedAt: '2026-12-02T06:00:00.000Z',
        checkInTimestamp: '2026-12-02T03:30:00.000Z',
      });
      await setDoc(doc(db, 'admin_alerts', 'alert_alice_1'), {
        employeeId: 'APEC-1001',
        employeeEmail: 'alice@apecpowersolutions.com',
        department: 'Field',
        alertType: 'GPS_DISABLED',
        severity: 'CRITICAL',
        status: 'ACTIVE',
        createdAt: '2026-12-02T04:00:00.000Z',
      });
    });

    const unauthDb = testEnv.unauthenticatedContext().firestore();
    const aliceDb = testEnv.authenticatedContext(uidAlice, {
      email: 'alice@apecpowersolutions.com',
    }).firestore();
    const bobDb = testEnv.authenticatedContext(uidBob, {
      email: 'bob@apecpowersolutions.com',
    }).firestore();
    const mgrDb = testEnv.authenticatedContext(uidMgr, {
      email: 'manager@apecpowersolutions.com',
    }).firestore();
    const adminDb = testEnv.authenticatedContext(uidAdmin, {
      email: 'ops.admin@apecpowersolutions.com',
    }).firestore();
    const mdDb = testEnv.authenticatedContext(uidBypass, {
      email: 'managingdirector@apecpowersolutions.com',
    }).firestore();

    console.log('\n[1] Unauthenticated Access Denied');
    await assertFails(getDoc(doc(unauthDb, 'team', 'team_doc_alice')));
    assert(true, 'Unauthenticated read on team PII denied');
    await assertFails(getDocs(collection(unauthDb, 'team')));
    assert(true, 'Unauthenticated list on team denied');
    await assertFails(getDoc(doc(unauthDb, 'attendance', 'op_bob_in')));
    assert(true, 'Unauthenticated read on attendance denied');
    await assertFails(getDoc(doc(unauthDb, 'attendance_sessions', 'sess_bob_1')));
    assert(true, 'Unauthenticated read on attendance_sessions denied');
    await assertFails(getDoc(doc(unauthDb, 'roles', 'role_field')));
    assert(true, 'Unauthenticated read on roles denied');
    await assertSucceeds(getDoc(doc(unauthDb, 'public_employee_passes', 'APEC-1001')));
    assert(true, 'Unauthenticated read on non-sensitive public_employee_passes allowed');

    console.log('\n[2] Transactional Attendance Workflow & Own Subscriptions');
    const opInId = 'op_punch_in_alice_001';
    const sessAliceId = 'sess_alice_001';
    await assertSucceeds(
      runTransaction(aliceDb, async (tx) => {
        const opSnap = await tx.get(doc(aliceDb, 'attendance_operations', opInId));
        const lockSnap = await tx.get(doc(aliceDb, 'attendance_active_locks', 'apec-1001'));
        if (opSnap.exists() || lockSnap.exists()) throw new Error('Unexpected pre-existing docs');

        tx.set(doc(aliceDb, 'attendance', opInId), {
          employeeId: 'APEC-1001',
          authUid: uidAlice,
          userId: 'team_doc_alice',
          canonicalEmployeeKey: 'apec-1001',
          userEmail: 'alice@apecpowersolutions.com',
          department: 'Field',
          type: 'punch_in',
          sessionId: sessAliceId,
          operationId: opInId,
          location: { latitude: 15.3647, longitude: 75.124, accuracy: 12 },
          timestamp: Timestamp.now(),
        });
        tx.set(doc(aliceDb, 'attendance_sessions', sessAliceId), {
          id: sessAliceId,
          sessionId: sessAliceId,
          canonicalEmployeeKey: 'apec-1001',
          employeeId: 'APEC-1001',
          authUid: uidAlice,
          userEmail: 'alice@apecpowersolutions.com',
          department: 'Field',
          status: 'CLOCKED_IN',
          checkInLogId: opInId,
          checkInTimestamp: '2026-12-02T03:30:00.000Z',
          checkOutTimestamp: null,
          operationIdIn: opInId,
        });
        tx.set(doc(aliceDb, 'attendance_active_locks', 'apec-1001'), {
          canonicalEmployeeKey: 'apec-1001',
          employeeId: 'APEC-1001',
          authUid: uidAlice,
          userEmail: 'alice@apecpowersolutions.com',
          activeSessionId: sessAliceId,
          status: 'CLOCKED_IN',
        });
        tx.set(doc(aliceDb, 'attendance_operations', opInId), {
          operationId: opInId,
          canonicalEmployeeKey: 'apec-1001',
          employeeId: 'APEC-1001',
          authUid: uidAlice,
          userEmail: 'alice@apecpowersolutions.com',
          punchType: 'punch_in',
          status: 'CONFIRMED',
          sessionId: sessAliceId,
        });
      })
    );
    assert(true, 'Alice atomic punch_in transaction succeeds under strict rules');

    // Realtime scoped subscription for Alice
    const subCount = await new Promise<number>((resolve, reject) => {
      const q = query(
        collection(aliceDb, 'attendance_sessions'),
        where('userEmail', '==', 'alice@apecpowersolutions.com')
      );
      const unsub = onSnapshot(
        q,
        (snap) => {
          unsub();
          resolve(snap.size);
        },
        (err) => {
          unsub();
          reject(err);
        }
      );
    });
    assert(subCount === 1, 'Alice scoped realtime subscription works cleanly');

    // Atomic punch-out transaction for Alice
    const opOutId = 'op_punch_out_alice_001';
    await assertSucceeds(
      runTransaction(aliceDb, async (tx) => {
        await tx.get(doc(aliceDb, 'attendance_operations', opOutId));
        await tx.get(doc(aliceDb, 'attendance_active_locks', 'apec-1001'));
        await tx.get(doc(aliceDb, 'attendance_sessions', sessAliceId));

        tx.set(doc(aliceDb, 'attendance', opOutId), {
          employeeId: 'APEC-1001',
          authUid: uidAlice,
          canonicalEmployeeKey: 'apec-1001',
          userEmail: 'alice@apecpowersolutions.com',
          department: 'Field',
          type: 'punch_out',
          sessionId: sessAliceId,
          operationId: opOutId,
          location: { latitude: 15.3647, longitude: 75.124, accuracy: 12 },
          timestamp: Timestamp.now(),
        });
        tx.update(doc(aliceDb, 'attendance_sessions', sessAliceId), {
          status: 'COMPLETED',
          checkOutLogId: opOutId,
          checkOutTimestamp: '2026-12-02T12:00:00.000Z',
          operationIdOut: opOutId,
        });
        tx.update(doc(aliceDb, 'attendance_active_locks', 'apec-1001'), {
          activeSessionId: null,
          status: 'NOT_CLOCKED_IN',
        });
        tx.set(doc(aliceDb, 'attendance_operations', opOutId), {
          operationId: opOutId,
          canonicalEmployeeKey: 'apec-1001',
          employeeId: 'APEC-1001',
          authUid: uidAlice,
          userEmail: 'alice@apecpowersolutions.com',
          punchType: 'punch_out',
          status: 'CONFIRMED',
          sessionId: sessAliceId,
        });
      })
    );
    assert(true, 'Alice atomic punch_out transaction closes session & releases lock cleanly');

    console.log('\n[3] Cross-Employee Attendance & Lock Isolation');
    await assertFails(getDoc(doc(aliceDb, 'attendance', 'op_bob_in')));
    await assertFails(getDocs(collection(aliceDb, 'attendance')));
    await assertFails(getDoc(doc(aliceDb, 'attendance_sessions', 'sess_bob_1')));
    await assertFails(getDoc(doc(aliceDb, 'attendance_operations', 'op_bob_in')));
    await assertFails(getDoc(doc(aliceDb, 'attendance_active_locks', 'apec-1002')));
    await assertFails(
      setDoc(doc(aliceDb, 'attendance', 'op_spoof_1'), {
        employeeId: 'APEC-1002',
        authUid: uidAlice,
        canonicalEmployeeKey: 'apec-1002',
        userEmail: 'bob@apecpowersolutions.com',
        type: 'punch_in',
        sessionId: 'sess_spoof',
        operationId: 'op_spoof_1',
        location: { latitude: 15.3, longitude: 75.1, accuracy: 10 },
      })
    );
    assert(true, 'Cross-employee read and spoofed write on attendance/locks denied');

    console.log('\n[4] Immutability, Lock Deletion & Self-Approval Guards');
    await assertFails(
      updateDoc(doc(aliceDb, 'attendance_sessions', 'sess_bob_1'), { status: 'COMPLETED', checkOutTimestamp: '2026-12-02T10:00:00Z' })
    );
    await assertFails(
      updateDoc(doc(aliceDb, 'attendance_sessions', sessAliceId), {
        checkInTimestamp: '2026-12-02T00:00:00.000Z',
      })
    );
    await assertFails(deleteDoc(doc(aliceDb, 'attendance', opInId)));
    await assertFails(deleteDoc(doc(adminDb, 'attendance', opInId)));
    await assertFails(deleteDoc(doc(adminDb, 'attendance_sessions', sessAliceId)));
    await assertFails(updateDoc(doc(aliceDb, 'attendance_operations', opInId), { status: 'TAMPERED' }));
    await assertFails(deleteDoc(doc(adminDb, 'attendance_operations', opInId)));
    await assertFails(deleteDoc(doc(aliceDb, 'attendance_active_locks', 'apec-1001')));
    assert(true, 'Historical deletion, operation mutation, session tampering, and lock deletion denied');

    // Correction requests: submit own ALLOWED, self-approve DENIED, approve pre-approved DENIED
    await assertSucceeds(
      setDoc(doc(aliceDb, 'attendance_correction_requests', 'corr_alice_1'), {
        sessionId: sessAliceId,
        canonicalEmployeeKey: 'apec-1001',
        employeeId: 'APEC-1001',
        employeeEmail: 'alice@apecpowersolutions.com',
        department: 'Field',
        status: 'PENDING_ADMIN_REVIEW',
        requestedBy: 'alice@apecpowersolutions.com',
        requestedByUid: uidAlice,
        checkInTimestamp: '2026-12-02T03:30:00.000Z',
      })
    );
    await assertFails(
      updateDoc(doc(aliceDb, 'attendance_correction_requests', 'corr_alice_1'), { status: 'APPROVED' })
    );
    await assertFails(
      setDoc(doc(aliceDb, 'attendance_correction_requests', 'corr_alice_cheat'), {
        sessionId: sessAliceId,
        canonicalEmployeeKey: 'apec-1001',
        employeeId: 'APEC-1001',
        employeeEmail: 'alice@apecpowersolutions.com',
        status: 'APPROVED',
        requestedBy: 'alice@apecpowersolutions.com',
      })
    );
    assert(true, 'Correction request self-submission allowed; self-approval denied');

    console.log('\n[5] Role Escalation, Team PII & Profile Guards');
    await assertFails(setDoc(doc(aliceDb, 'roles', 'role_super'), { name: 'Admin', permissions: { viewSettings: true } }));
    await assertFails(setDoc(doc(aliceDb, 'user_access', uidAlice), { role: 'ADMIN', active: true }));
    await assertFails(updateDoc(doc(aliceDb, 'team', 'team_doc_alice'), { accessRole: 'Admin' }));
    await assertFails(getDoc(doc(aliceDb, 'team', 'team_doc_bob')));
    await assertSucceeds(getDoc(doc(aliceDb, 'team', 'team_doc_alice')));
    await assertSucceeds(updateDoc(doc(aliceDb, 'team', 'team_doc_alice'), { phone: '+919876543210' }));
    assert(true, 'Privilege escalation & cross-user PII read denied; own contact update allowed');

    console.log('\n[6] Manager Scoping vs Administrator Capabilities');
    // Manager reads & approves assigned Field employee Alice -> ALLOWED
    await assertSucceeds(getDoc(doc(mgrDb, 'attendance_sessions', sessAliceId)));
    await assertSucceeds(
      updateDoc(doc(mgrDb, 'attendance_correction_requests', 'corr_alice_1'), {
        status: 'APPROVED',
        reviewedBy: 'manager@apecpowersolutions.com',
      })
    );
    // Manager reads/approves unassigned Sales employee Bob -> DENIED
    await assertFails(getDoc(doc(mgrDb, 'attendance', 'op_bob_in')));
    await assertFails(getDoc(doc(mgrDb, 'attendance_sessions', 'sess_bob_1')));
    await assertFails(updateDoc(doc(mgrDb, 'attendance_correction_requests', 'corr_bob_1'), { status: 'APPROVED' }));
    // Manager modifying roles -> DENIED
    await assertFails(setDoc(doc(mgrDb, 'roles', 'role_mgr_hack'), { name: 'Hack' }));
    // Manager approving OWN correction request -> DENIED
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'attendance_correction_requests', 'corr_mgr_own'), {
        sessionId: 'sess_mgr_1',
        canonicalEmployeeKey: 'apec-0100',
        employeeId: 'APEC-0100',
        employeeEmail: 'manager@apecpowersolutions.com',
        department: 'Field',
        status: 'PENDING_ADMIN_REVIEW',
        requestedBy: 'manager@apecpowersolutions.com',
        requestedByUid: uidMgr,
        checkInTimestamp: '2026-12-02T03:00:00Z',
      });
    });
    await assertFails(updateDoc(doc(mgrDb, 'attendance_correction_requests', 'corr_mgr_own'), { status: 'APPROVED' }));
    assert(true, 'Manager scoped strictly to assigned employees & barred from self-approval/roles');

    // Admin allowed policy operations vs immutable audit checks
    await assertSucceeds(getDoc(doc(adminDb, 'team', 'team_doc_bob')));
    await assertSucceeds(setDoc(doc(mdDb, 'roles', 'role_lead'), { name: 'Site Lead', permissions: { viewReports: true } }));
    await assertSucceeds(
      updateDoc(doc(adminDb, 'attendance_sessions', 'sess_bob_1'), {
        status: 'ADMIN_CORRECTED',
        checkOutTimestamp: '2026-12-02T12:30:00.000Z',
        adminCorrection: {
          correctedStatus: 'ADMIN_CORRECTED',
          correctionReason: 'Forgot checkout',
          correctedBy: 'ops.admin@apecpowersolutions.com',
        },
      })
    );
    await assertSucceeds(
      updateDoc(doc(adminDb, 'attendance', 'op_bob_in'), {
        isCancelled: true,
        status: 'CANCELLED',
        cancelReason: 'Audit void',
      })
    );
    // Even Admin cannot silently rewrite original checkInTimestamp on existing attendance log
    await assertFails(updateDoc(doc(adminDb, 'attendance', 'op_bob_in'), { type: 'punch_out' }));
    assert(true, 'Admin role, soft-cancel & session correction allowed while protecting immutable fields');

    console.log('\n[7] Telemetry, Tracking Integrity & Alerts Separation');
    await assertSucceeds(
      setDoc(doc(aliceDb, 'telemetry', 'tel_alice_1'), {
        employeeId: 'APEC-1001',
        authUid: uidAlice,
        userEmail: 'alice@apecpowersolutions.com',
        type: 'telemetry',
        location: { latitude: 15.3647, longitude: 75.124 },
        timestamp: Timestamp.now(),
      })
    );
    await assertFails(
      setDoc(doc(aliceDb, 'telemetry', 'tel_bob_spoof'), {
        employeeId: 'APEC-1002',
        authUid: uidAlice,
        userEmail: 'bob@apecpowersolutions.com',
        type: 'telemetry',
        location: { latitude: 15.3647, longitude: 75.124 },
      })
    );
    await assertFails(deleteDoc(doc(aliceDb, 'telemetry', 'tel_alice_1')));
    await assertFails(getDoc(doc(aliceDb, 'admin_alerts', 'alert_alice_1')));
    await assertFails(updateDoc(doc(aliceDb, 'admin_alerts', 'alert_alice_1'), { status: 'RESOLVED' }));
    await assertSucceeds(updateDoc(doc(mgrDb, 'admin_alerts', 'alert_alice_1'), { status: 'RESOLVED' }));
    assert(true, 'Telemetry spoofing, deletion, and unauthorized alert tampering denied');

    console.log('\n[8] Unmatched Collections & Subcollections Denied (Wildcard Removed)');
    await assertFails(setDoc(doc(adminDb, 'unknown_rogue_collection', 'x'), { hello: true }));
    await assertFails(getDoc(doc(aliceDb, 'unknown_rogue_collection', 'x')));
    await assertFails(getDoc(doc(aliceDb, 'attendance', opInId, 'nested_secret', 'doc1')));
    await assertFails(setDoc(doc(adminDb, 'team', 'team_doc_alice', 'private_notes', 'n1'), { x: 1 }));
    assert(true, 'All unmatched top-level collections & nested subcollections strictly denied');

    console.log('\n[9] Real executeTransactionalPunch Workflow Against Emulator Rules');
    {
      const aliceAdapter: AttendanceStoreAdapter = {
        isConfigured: () => true,
        isOnline: () => true,
        async fetchRecentEmployeeLogs(employee) {
          const snap = await getDocs(
            query(collection(aliceDb, 'attendance'), where('userEmail', '==', employee.email))
          );
          return snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
        },
        async runAtomicPunch(fn) {
          return runTransaction(aliceDb, async (tx) => {
            return fn({
              async getOperation(opId) {
                const s = await tx.get(doc(aliceDb, 'attendance_operations', opId));
                return s.exists() ? s.data() : null;
              },
              async setOperation(opId, data) {
                tx.set(doc(aliceDb, 'attendance_operations', opId), {
                  ...data,
                  authUid: uidAlice,
                  userEmail: 'alice@apecpowersolutions.com',
                  serverTimestamp: serverTimestamp(),
                });
              },
              async getLock(key) {
                const s = await tx.get(doc(aliceDb, 'attendance_active_locks', key));
                return s.exists() ? s.data() : null;
              },
              async setLock(key, data) {
                tx.set(
                  doc(aliceDb, 'attendance_active_locks', key),
                  { ...data, authUid: uidAlice, updatedAt: serverTimestamp() },
                  { merge: true }
                );
              },
              async getSession(sid) {
                const s = await tx.get(doc(aliceDb, 'attendance_sessions', sid));
                return s.exists() ? { id: s.id, ...s.data() } : null;
              },
              async setSession(sid, data, merge = true) {
                tx.set(
                  doc(aliceDb, 'attendance_sessions', sid),
                  { ...data, authUid: uidAlice, updatedAt: serverTimestamp() },
                  { merge }
                );
              },
              async setAttendanceLog(logId, data) {
                tx.set(doc(aliceDb, 'attendance', logId), {
                  ...data,
                  authUid: uidAlice,
                  timestamp: Timestamp.fromDate(new Date(data.timestamp)),
                  serverTimestamp: serverTimestamp(),
                });
              },
            });
          });
        },
      };

      const empAlice = {
        id: 'team_doc_alice',
        userId: uidAlice,
        employeeId: 'APEC-1001',
        name: 'Alice Field',
        email: 'alice@apecpowersolutions.com',
        department: 'Field',
      };
      const locAlice = { latitude: 15.3647, longitude: 75.124, accuracy: 12, address: 'Hubli Site' };

      const txIn = await executeTransactionalPunch(
        {
          operationId: 'op_real_alice_in_2',
          punchType: 'punch_in',
          employee: empAlice,
          photoUrl: 'https://cdn.test/a2.jpg',
          location: locAlice,
          capturedAtIso: '2026-12-03T03:30:00.000Z',
        },
        aliceAdapter
      );
      assert(txIn.ok && txIn.code === 'CONFIRMED', `Real executeTransactionalPunch punch_in confirmed under Emulator rules (got: ${txIn.code} / ${txIn.message})`);

      const txDup = await executeTransactionalPunch(
        {
          operationId: 'op_real_alice_dup_2',
          punchType: 'punch_in',
          employee: empAlice,
          photoUrl: 'https://cdn.test/a2b.jpg',
          location: locAlice,
          capturedAtIso: '2026-12-03T03:35:00.000Z',
        },
        aliceAdapter
      );
      assert(!txDup.ok && txDup.code === 'DUPLICATE_OPEN_SESSION', 'Duplicate punch-in blocked cleanly under real Emulator rules');

      const txOut = await executeTransactionalPunch(
        {
          operationId: 'op_real_alice_out_2',
          punchType: 'punch_out',
          employee: empAlice,
          photoUrl: 'https://cdn.test/a2out.jpg',
          location: locAlice,
          capturedAtIso: '2026-12-03T12:00:00.000Z',
        },
        aliceAdapter
      );
      assert(txOut.ok && txOut.code === 'CONFIRMED', 'Real executeTransactionalPunch punch_out confirmed under Emulator rules');
    }

    // -------------------------------------------------------------------------
    // 10. Revoked Users, Directory Projections, Legacy Locks & Reconciled Modules
    // -------------------------------------------------------------------------
    console.log('[10] Revoked Users, Projections, Legacy Collections & Module Reconciliation');
    {
      const uidRevoked = 'uid_revoked_1';
      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(doc(db, 'user_access', uidRevoked), {
          uid: uidRevoked,
          role: 'EMPLOYEE',
          active: false,
          employeeId: 'APEC-9999',
          canonicalEmployeeKey: 'apec-9999',
          employeeEmail: 'revoked@apecpowersolutions.com',
          teamDocId: 'team_doc_revoked',
          managedEmployeeIds: [],
          managedEmployeeKeys: [],
          managedDepartments: [],
        });

        const dirProj = buildTeamDirectoryProjection(
          {
            name: 'Alice Field',
            email: 'alice@apecpowersolutions.com',
            employeeId: 'APEC-1001',
            branch: 'Field',
            password: 'secret-plaintext-password',
            aadharNumber: '1234-5678-9012',
            pan: 'ABCDE1234F',
            bankAccountNumber: '999988887777',
            medicalConditions: 'Sensitive Medical Info',
          },
          'team_doc_alice'
        );
        await setDoc(doc(db, 'team_directory', 'team_doc_alice'), dirProj);
      });

      const aliceDb = testEnv.authenticatedContext(uidAlice, { email: 'alice@apecpowersolutions.com' }).firestore();
      const bobDb = testEnv.authenticatedContext(uidBob, { email: 'bob@apecpowersolutions.com' }).firestore();
      const revokedDb = testEnv.authenticatedContext(uidRevoked, { email: 'revoked@apecpowersolutions.com' }).firestore();
      const adminDb = testEnv.authenticatedContext(uidAdmin, { email: 'admin@apecpowersolutions.com', admin: true }).firestore();

      // Revoked account cannot access or mutate any protected ERP collection
      await assertFails(getDocs(collection(revokedDb, 'projects')));
      await assertFails(getDocs(collection(revokedDb, 'team_directory')));
      await assertFails(getDoc(doc(revokedDb, 'team', 'team_doc_revoked')));
      await assertFails(getDocs(collection(revokedDb, 'attendance')));
      await assertFails(getDocs(collection(revokedDb, 'schedules')));
      await assertFails(
        setDoc(doc(revokedDb, 'telemetry', 'revoked_tel_1'), {
          employeeId: 'APEC-9999',
          userEmail: 'revoked@apecpowersolutions.com',
          authUid: uidRevoked,
          timestamp: serverTimestamp(),
        })
      );

      // Unprovisioned non-bootstrap Auth user (missing `user_access/{uid}`) must fail closed
      const unprovisionedDb = testEnv.authenticatedContext('uid_rogue_unlinked', { email: 'rogue@attack.com' }).firestore();
      await assertFails(getDocs(collection(unprovisionedDb, 'projects')));
      await assertFails(getDocs(collection(unprovisionedDb, 'team_directory')));
      await assertFails(getDoc(doc(unprovisionedDb, 'team', 'team_doc_alice')));
      await assertFails(
        setDoc(doc(unprovisionedDb, 'telemetry', 'rogue_tel_1'), {
          employeeId: 'ROGUE-1',
          userEmail: 'rogue@attack.com',
          authUid: 'uid_rogue_unlinked',
          timestamp: serverTimestamp(),
        })
      );

      // Active employee can read `team_directory` (contains zero PII), cannot write it
      const dirSnap = await assertSucceeds(getDoc(doc(aliceDb, 'team_directory', 'team_doc_alice')));
      const dirData = dirSnap.data() || {};
      assert(!('password' in dirData) && !('aadharNumber' in dirData) && !('pan' in dirData) && !('bankAccountNumber' in dirData),
        'team_directory contains zero sensitive PII or credentials');
      await assertFails(setDoc(doc(aliceDb, 'team_directory', 'tamper_dir'), { name: 'Tampered' }));

      // Reconciled leads, daily_reports, and Android TRACKING_RESTORED events
      await assertSucceeds(
        setDoc(doc(aliceDb, 'leads', 'lead_alice_1'), {
          companyName: 'Test Power Co',
          createdByEmail: 'alice@apecpowersolutions.com',
          userEmail: 'alice@apecpowersolutions.com',
          authUid: uidAlice,
          employeeId: 'APEC-1001',
        })
      );
      await assertFails(getDocs(query(collection(bobDb, 'leads'), where('createdByEmail', '==', 'alice@apecpowersolutions.com'))));

      await assertSucceeds(
        setDoc(doc(aliceDb, 'daily_reports', 'rep_alice_1'), {
          date: '2026-12-03',
          authorEmail: 'alice@apecpowersolutions.com',
          authorUid: uidAlice,
          userEmail: 'alice@apecpowersolutions.com',
          employeeId: 'APEC-1001',
        })
      );
      await assertFails(getDoc(doc(bobDb, 'daily_reports', 'rep_alice_1')));

      await assertSucceeds(
        setDoc(doc(aliceDb, 'tracking_integrity_events', 'evt_restored_alice_1'), {
          employeeId: 'APEC-1001',
          userEmail: 'alice@apecpowersolutions.com',
          authUid: uidAlice,
          eventType: 'TRACKING_RESTORED',
          status: 'CLOSED',
        })
      );

      // Legacy collections blocked for non-admins, permitted for Admins
      await assertFails(getDocs(collection(aliceDb, 'safety_permits')));
      await assertFails(getDocs(collection(aliceDb, 'asset_custody')));
      await assertFails(getDocs(collection(aliceDb, 'inventory')));
      await assertSucceeds(setDoc(doc(adminDb, 'safety_permits', 'sp_1'), { title: 'Permit 1' }));

      console.log('  ✓ Revoked isolation, PII-free directory, legacy locks, and reconciled queries verified');
    }

    // -------------------------------------------------------------------------
    // 11. Admin Migration Dry-Run, Password Hashing & Structured Diagnostics
    // -------------------------------------------------------------------------
    console.log('[11] Admin SDK Migration Dry-Run, Scrypt Auth & Diagnostic Classification');
    {
      // Project safety guard must reject non-apec-erp project IDs
      let threwOnWrongProject = false;
      try {
        planUserAccessMigration({
          projectId: 'wrong-dev-project',
          authUsers: [],
          teamDocs: [],
          roleDocs: [],
          existingUserAccess: {},
        });
      } catch {
        threwOnWrongProject = true;
      }
      assert(threwOnWrongProject, 'Migration aborts immediately if projectId !== "apec-erp"');

      const migSummary = planUserAccessMigration({
        projectId: 'apec-erp',
        authUsers: [
          { uid: 'u_admin', email: 'admin@apecpowersolutions.com', disabled: false },
          { uid: 'u_mgr', email: 'mgr@apecpowersolutions.com', disabled: false },
          { uid: 'u_emp', email: '919876543210@apec-erp.local', disabled: false },
          { uid: 'u_rev', email: 'rev@apecpowersolutions.com', disabled: false },
          { uid: 'u_ambig', email: 'dup@apecpowersolutions.com', disabled: false },
        ],
        teamDocs: [
          { id: 't_mgr', email: 'mgr@apecpowersolutions.com', employeeId: 'APEC-M1', accessRole: 'Manager', managedDepartments: ['Field'] },
          { id: 't_emp', phone: '+91 9876543210', email: 'emp@apecpowersolutions.com', employeeId: 'APEC-E1', accessRole: 'User' },
          { id: 't_rev', email: 'rev@apecpowersolutions.com', employeeId: 'APEC-R1', accessRevoked: true, status: 'Inactive' },
          { id: 't_dup1', email: 'dup@apecpowersolutions.com', employeeId: 'APEC-D1' },
          { id: 't_dup2', email: 'dup@apecpowersolutions.com', employeeId: 'APEC-D2' },
        ],
        roleDocs: [{ id: 'r1', name: 'Manager', permissions: { viewLiveTracking: true, viewReports: true } }],
        existingUserAccess: {},
      });

      assert(migSummary.totalAuthUsers === 5, 'Migration counts all Auth users');
      assert(migSummary.administratorAccounts === 1, 'Migration identifies 1 Admin account');
      assert(migSummary.managerAccounts === 1, 'Migration identifies 1 Manager account');
      assert(migSummary.employeeAccounts === 2, 'Migration counts active + revoked employees');
      assert(migSummary.revokedOrTerminatedAccounts === 1, 'Migration detects 1 revoked account');
      assert(migSummary.conflictingIdentities.length === 1, 'Migration flags ambiguous identity without promotion');
      assert(
        migSummary.actions.find((a) => a.uid === 'u_ambig')?.action === 'SKIP_AMBIGUOUS',
        'Ambiguous account skipped cleanly'
      );

      // Verify directory & public pass stripping
      const passProj = buildPublicEmployeePassProjection(
        { name: 'Bob', employeeId: 'APEC-2', aadharNumber: '1111', bankAccountNumber: '2222', email: 'b@x.com', phone: '999' },
        't2'
      );
      assert(!('aadharNumber' in passProj) && !('bankAccountNumber' in passProj) && !('email' in passProj) && !('phone' in passProj),
        'Public pass strips all private HR/contact fields');

      // Verify salted scrypt hashing, credential precedence & phone normalization
      const hash = hashPasswordScrypt('StrongPass!2026');
      assert(hash.startsWith('scrypt$'), 'Scrypt hash uses salted format');
      assert(verifyPasswordScrypt('StrongPass!2026', hash), 'Correct password verifies against scrypt hash');
      assert(!verifyPasswordScrypt('WrongPass', hash), 'Incorrect password rejected');
      const oldHash = hashPasswordScrypt('OldPass!2025');
      assert(
        verifyStoredCredential({ passwordHash: hash, password: 'OldPlainText' }, 'StrongPass!2026').matches &&
          !verifyStoredCredential({ passwordHash: hash, password: 'OldPlainText' }, 'OldPlainText').matches,
        'Valid scrypt hash wins over un-timestamped legacy plaintext password'
      );
      assert(
        verifyStoredCredential(
          {
            passwordHash: oldHash,
            passwordMigratedAt: '2026-12-01T10:00:00.000Z',
            password: 'NewAdminResetPassword',
            passwordUpdatedAt: '2026-12-10T10:00:00.000Z',
          },
          'NewAdminResetPassword'
        ).matches,
        'Newer admin passwordUpdatedAt takes precedence over older scrypt migration'
      );
      const phoneNorm = normalizeIndianPhoneCandidates('9876543210');
      assert(
        phoneNorm.cleanUserPhone === '919876543210' &&
          phoneNorm.candidates.includes('+919876543210') &&
          phoneNorm.candidates.includes('+91 98765 43210') &&
          phoneNorm.candidates.includes('98765 43210'),
        'Phone normalization generates canonical and spaced candidates'
      );
      assert(
        normalizeEmployeePhoneStorage('+91 98765-43210') === '9876543210',
        'Employee phone storage helper strips formatting to 10 canonical digits'
      );
      const mockRoster = [
        { id: 'emp1', name: 'Active One', phone: '+91 98765 43210', status: 'Active' },
        { id: 'emp2', name: 'Inactive One', phone: '9123456789', status: 'Inactive' },
      ];
      assert(
        findActivePhoneConflict(mockRoster, '9876543210')?.id === 'emp1',
        'Active phone conflict detects matching 10-digit Indian mobile'
      );
      assert(
        findActivePhoneConflict(mockRoster, '9876543210', 'emp1') === null &&
          findActivePhoneConflict(mockRoster, '9123456789') === null,
        'Phone conflict ignores self-edits and inactive records'
      );
      assert(
        matchesPushTargetToken(
          { authUid: 'uid_b', employeeId: 'APEC-2', userEmail: 'b@apec.com', profileEmail: 'b@apec.com', fcmToken: 'tok_b', enabled: true },
          { callerUid: 'uid_a', recipientEmployeeId: 'APEC-2' }
        ) &&
          !matchesPushTargetToken(
            { authUid: 'uid_a', employeeId: 'APEC-1', userEmail: 'a@apec.com', fcmToken: 'tok_a', enabled: true },
            { callerUid: 'uid_a', audience: 'GROUP' }
          ) &&
          !matchesPushTargetToken(
            { authUid: 'uid_b', employeeId: 'APEC-2', userEmail: 'b@apec.com', fcmToken: 'tok_b', enabled: false },
            { callerUid: 'uid_a', recipientEmail: 'b@apec.com' }
          ),
        'FCM token matcher excludes sender/disabled tokens and routes by employeeId & email'
      );

      // Admin must be able to probe non-existent legacy attendance_sessions docs without permission errors
      await assertSucceeds(getDoc(doc(adminDb, 'attendance_sessions', 'non_existent_legacy_session')));

      // Verify structured error classifier
      const permDiag = classifyErpError({ code: 'permission-denied', message: 'Missing permissions' }, 'Leaves', 'listener');
      assert(permDiag.category === 'PERMISSION_DENIED' && !permDiag.retryable, 'Permission denied classified non-retryable');
      const idxDiag = classifyErpError({ code: 'failed-precondition', message: 'The query requires an index' }, 'Reports', 'query');
      assert(idxDiag.category === 'MISSING_INDEX' && !idxDiag.retryable, 'Missing index classified accurately');

      console.log('  ✓ Migration planner, scrypt verification, PII projections & error diagnostics verified');
    }

    console.log('\n✅ ALL FIRESTORE EMULATOR SECURITY RULES TESTS PASSED!\n');
  } finally {
    if (testEnv) {
      await testEnv.cleanup();
    }
    if (emulatorProc && !emulatorProc.killed) {
      emulatorProc.kill();
    }
  }
}

runSuite().catch((err) => {
  console.error(err);
  process.exit(1);
});

/**
 * APEC ERP — Idempotent Firebase Admin SDK Migration for `user_access/{uid}`,
 * `team_directory/{memberId}`, and `public_employee_passes/{employeeId}`.
 *
 * USAGE:
 *   npx tsx scripts/migrate-user-access.ts --dry-run
 *   npx tsx scripts/migrate-user-access.ts --execute
 *
 * SECURITY CONSTRAINTS:
 *   - Enforces target Firebase project === "apec-erp"
 *   - Requires Firebase Admin credentials (GOOGLE_APPLICATION_CREDENTIALS or ADC)
 *   - Redacts personal employee emails, phone numbers, and tokens from stdout
 *   - Never promotes ambiguous / conflicting identities automatically
 */

import fs from 'node:fs';
import {
  EXPECTED_FIREBASE_PROJECT_ID,
  planUserAccessMigration,
  RoleDocInput,
  TeamDocInput,
} from '../src/utils/userAccessMigration';

function resolveProjectIdFromEnv(): string {
  const fromEnv =
    process.env.FIREBASE_PROJECT_ID ||
    process.env.GOOGLE_CLOUD_PROJECT ||
    process.env.GCLOUD_PROJECT ||
    process.env.VITE_FIREBASE_PROJECT_ID ||
    '';

  if (fromEnv) return fromEnv.replace(/"/g, '').trim();

  if (fs.existsSync('.env.local')) {
    const content = fs.readFileSync('.env.local', 'utf8');
    const match = content.match(/^VITE_FIREBASE_PROJECT_ID\s*=\s*"?([^"\r\n]+)"?/m);
    if (match?.[1]) return match[1].trim();
  }

  return '';
}

async function main() {
  const args = process.argv.slice(2);
  const execute = args.includes('--execute');
  const dryRun = !execute || args.includes('--dry-run');

  const detectedProjectId = resolveProjectIdFromEnv();
  if (detectedProjectId !== EXPECTED_FIREBASE_PROJECT_ID) {
    console.error(
      `[ABORT] Active project "${detectedProjectId || 'UNSET'}" does not match expected production project "${EXPECTED_FIREBASE_PROJECT_ID}".`
    );
    process.exit(1);
  }

  let adminAppMod: any;
  let adminAuthMod: any;
  let adminFirestoreMod: any;

  try {
    const req = new Function('m', 'return import(m)');
    adminAppMod = await req('firebase-admin/app');
    adminAuthMod = await req('firebase-admin/auth');
    adminFirestoreMod = await req('firebase-admin/firestore');
  } catch (err: any) {
    console.error('[BLOCKED] `firebase-admin` package is not installed in this environment.');
    console.error('Install `firebase-admin` in an authenticated online environment with Admin credentials for `apec-erp` and re-run:');
    console.error('  GOOGLE_APPLICATION_CREDENTIALS=/path/to/apec-erp-sa.json npx tsx scripts/migrate-user-access.ts --dry-run');
    process.exit(2);
  }

  if (!adminAppMod.getApps().length) {
    adminAppMod.initializeApp({
      credential: adminAppMod.applicationDefault(),
      projectId: EXPECTED_FIREBASE_PROJECT_ID,
    });
  }

  const app = adminAppMod.getApp();
  const resolvedAppProjectId = app.options?.projectId;
  if (resolvedAppProjectId !== EXPECTED_FIREBASE_PROJECT_ID) {
    console.error(`[ABORT] Admin App projectId mismatch: "${resolvedAppProjectId}"`);
    process.exit(1);
  }

  const adminAuth = adminAuthMod.getAuth(app);
  const adminDb = adminFirestoreMod.getFirestore(app);

  // 1. Paginate all Firebase Auth users
  const authUsers: any[] = [];
  let pageToken: string | undefined;
  do {
    const res = await adminAuth.listUsers(1000, pageToken);
    for (const u of res.users) {
      authUsers.push({
        uid: u.uid,
        email: u.email || null,
        phoneNumber: u.phoneNumber || null,
        disabled: Boolean(u.disabled),
        customClaims: u.customClaims || {},
      });
    }
    pageToken = res.pageToken;
  } while (pageToken);

  // 2. Load team, roles, and existing user_access via Admin privileges
  const [teamSnap, rolesSnap, accessSnap] = await Promise.all([
    adminDb.collection('team').get(),
    adminDb.collection('roles').get(),
    adminDb.collection('user_access').get(),
  ]);

  const teamDocs: TeamDocInput[] = teamSnap.docs.map((d: any) => ({ id: d.id, ...d.data() }));
  const roleDocs: RoleDocInput[] = rolesSnap.docs.map((d: any) => ({ id: d.id, ...d.data() }));
  const existingUserAccess: Record<string, any> = {};
  accessSnap.docs.forEach((d: any) => {
    existingUserAccess[d.id] = d.data();
  });

  // 3. Plan deterministic migration without PII exposure
  const summary = planUserAccessMigration({
    projectId: EXPECTED_FIREBASE_PROJECT_ID,
    authUsers,
    teamDocs,
    roleDocs,
    existingUserAccess,
  });

  console.log('\n=== APEC ERP USER_ACCESS MIGRATION REPORT ===');
  console.log(`Project Verified       : ${summary.projectId}`);
  console.log(`Mode                   : ${dryRun ? 'DRY RUN (No writes)' : 'EXECUTE (Live writes)'}`);
  console.log(`Total Auth Users       : ${summary.totalAuthUsers}`);
  console.log(`Matched Employees      : ${summary.matchedEmployeeAccounts}`);
  console.log(`Missing user_access    : ${summary.missingUserAccessRecords}`);
  console.log(`Existing Valid Access  : ${summary.existingValidUserAccessRecords}`);
  console.log(`Administrator Accounts : ${summary.administratorAccounts}`);
  console.log(`Manager Accounts       : ${summary.managerAccounts}`);
  console.log(`Employee Accounts      : ${summary.employeeAccounts}`);
  console.log(`Revoked / Terminated   : ${summary.revokedOrTerminatedAccounts}`);
  console.log(`Conflicting Identities : ${summary.conflictingIdentities.length}`);
  console.log(`Duplicate Accounts     : ${summary.duplicateAccounts.length}`);
  console.log(`Manual Review Required : ${summary.manualReviewRequired.length}`);

  if (summary.manualReviewRequired.length > 0) {
    console.log('\n[Manual Review Queue — Redacted]');
    summary.manualReviewRequired.forEach((item) => {
      console.log(` - UID ${item.uid}: ${item.reason}`);
    });
  }

  if (dryRun) {
    console.log('\nDry run finished cleanly. Pass --execute only after reviewing the report above.\n');
    return;
  }

  // 4. Execute idempotent batched writes
  const pendingWrites = summary.actions.filter(
    (a) => a.action === 'CREATE' || a.action === 'UPDATE' || a.action === 'DEACTIVATE'
  );

  const nowIso = new Date().toISOString();
  let batch = adminDb.batch();
  let ops = 0;

  for (const act of pendingWrites) {
    if (act.proposedAccess) {
      const ref = adminDb.collection('user_access').doc(act.uid);
      batch.set(
        ref,
        {
          ...act.proposedAccess,
          updatedAt: nowIso,
          ...(act.action === 'CREATE' ? { migratedAt: nowIso } : {}),
        },
        { merge: true }
      );
      ops++;
    }

    if (act.directoryProjection && act.matchedTeamDocId) {
      batch.set(
        adminDb.collection('team_directory').doc(act.matchedTeamDocId),
        act.directoryProjection,
        { merge: true }
      );
      ops++;
    }

    if (act.publicPassProjection) {
      batch.set(
        adminDb.collection('public_employee_passes').doc(act.publicPassProjection.employeeId),
        act.publicPassProjection,
        { merge: true }
      );
      ops++;
    }

    if (act.proposedAccess && !act.proposedAccess.active) {
      // Keep Firebase Auth disabled flag aligned for revoked/terminated accounts
      await adminAuth.updateUser(act.uid, { disabled: true }).catch(() => {});
    }

    if (ops >= 400) {
      await batch.commit();
      batch = adminDb.batch();
      ops = 0;
    }
  }

  // Also ensure every active/inactive team record has non-sensitive directory & public pass projections
  const { buildTeamDirectoryProjection, buildPublicEmployeePassProjection } = await import(
    '../src/utils/firestoreQueryScope'
  );
  for (const td of teamDocs) {
    batch.set(
      adminDb.collection('team_directory').doc(td.id),
      buildTeamDirectoryProjection(td, td.id),
      { merge: true }
    );
    ops++;
    const pass = buildPublicEmployeePassProjection(td, td.id);
    if (pass.employeeId) {
      batch.set(adminDb.collection('public_employee_passes').doc(pass.employeeId), pass, { merge: true });
      ops++;
    }
    if (ops >= 400) {
      await batch.commit();
      batch = adminDb.batch();
      ops = 0;
    }
  }

  if (ops > 0) {
    await batch.commit();
  }

  console.log(`\nExecuted ${pendingWrites.length} authoritative access/directory reconciliations.\n`);
}

main().catch((err) => {
  console.error('[FATAL] Migration error:', err?.message || err);
  process.exit(1);
});

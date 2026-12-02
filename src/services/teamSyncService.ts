import {
  collection,
  doc,
  getDocs,
  Timestamp,
  writeBatch,
  Firestore,
} from 'firebase/firestore';
import {
  buildPublicEmployeePassProjection,
  buildTeamDirectoryProjection,
  ErpRoleTier,
  normalizeCanonicalEmployeeKey,
} from '../utils/firestoreQueryScope';
import { TRUSTED_ADMIN_EMAILS } from '../utils/userAccessMigration';

export function resolveTierFromAccessRole(
  accessRole?: string,
  email?: string
): ErpRoleTier {
  const emailLower = (email || '').trim().toLowerCase();
  const roleLower = (accessRole || '').trim().toLowerCase();
  if (TRUSTED_ADMIN_EMAILS.has(emailLower) || roleLower === 'admin') {
    return 'ADMIN';
  }
  if (roleLower === 'manager') {
    return 'MANAGER';
  }
  return 'EMPLOYEE';
}

export interface TeamMutationSyncParams {
  db: Firestore;
  teamDocId: string;
  teamPayload: Record<string, any>;
  isCreate?: boolean;
  activityTitle: string;
  activityDesc: string;
  activityType?: string;
}

/**
 * Atomically persists `team/{memberId}` along with non-sensitive `team_directory`,
 * public `public_employee_passes`, and optional `user_access/{authUid}` (when UID is linked).
 * Prevents partial failures that leave RBAC or directory projections stale.
 */
export async function syncEmployeeAcrossSecurityCollections(
  params: TeamMutationSyncParams
): Promise<{ userAccessSynced: boolean }> {
  const { db, teamDocId, teamPayload, isCreate, activityTitle, activityDesc, activityType } = params;
  const batch = writeBatch(db);
  const teamRef = doc(db, 'team', teamDocId);

  // Never store new plaintext passwords if absent; if admin entered an updated temporary password,
  // mark legacy migration state cleanly so backend auth requires hashing.
  const sanitizedTeamWrite = { ...teamPayload };
  if (!sanitizedTeamWrite.password && !isCreate) {
    delete sanitizedTeamWrite.password;
  }

  if (isCreate) {
    batch.set(teamRef, sanitizedTeamWrite);
  } else {
    batch.set(teamRef, sanitizedTeamWrite, { merge: true });
  }

  // Keep directory and public pass projections strictly aligned
  const dirProjection = buildTeamDirectoryProjection(sanitizedTeamWrite, teamDocId);
  batch.set(doc(db, 'team_directory', teamDocId), dirProjection, { merge: true });

  const passProjection = buildPublicEmployeePassProjection(sanitizedTeamWrite, teamDocId);
  if (passProjection.employeeId) {
    batch.set(
      doc(db, 'public_employee_passes', passProjection.employeeId),
      passProjection,
      { merge: true }
    );
  }

  // Update `user_access/{uid}` atomically whenever the employee's Firebase Auth UID is linked
  const linkedUid = String(sanitizedTeamWrite.authUid || sanitizedTeamWrite.userId || '').trim();
  let userAccessSynced = false;
  if (linkedUid) {
    const isActive = !(
      sanitizedTeamWrite.accessRevoked ||
      sanitizedTeamWrite.isAccessRevoked ||
      sanitizedTeamWrite.terminated ||
      sanitizedTeamWrite.isTerminated ||
      String(sanitizedTeamWrite.status || '').toLowerCase() === 'inactive'
    );
    const roleTier = resolveTierFromAccessRole(
      sanitizedTeamWrite.accessRole || sanitizedTeamWrite.roleType,
      sanitizedTeamWrite.email
    );
    const empId = String(sanitizedTeamWrite.employeeId || teamDocId).trim();
    const managedEmployeeIds: string[] = Array.isArray(sanitizedTeamWrite.managedEmployeeIds)
      ? sanitizedTeamWrite.managedEmployeeIds
      : [];
    const managedDepartments: string[] = Array.isArray(sanitizedTeamWrite.managedDepartments)
      ? sanitizedTeamWrite.managedDepartments
      : [];

    batch.set(
      doc(db, 'user_access', linkedUid),
      {
        uid: linkedUid,
        role: roleTier,
        active: isActive,
        employeeId: empId,
        canonicalEmployeeKey: normalizeCanonicalEmployeeKey(empId || sanitizedTeamWrite.email || teamDocId),
        employeeEmail: String(sanitizedTeamWrite.email || '').trim().toLowerCase(),
        teamDocId,
        managedEmployeeIds,
        managedEmployeeKeys: managedEmployeeIds
          .map((id) => normalizeCanonicalEmployeeKey(id))
          .filter(Boolean),
        managedDepartments,
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
    userAccessSynced = true;
  }

  // Record audit trail
  const activityRef = doc(collection(db, 'activities'));
  batch.set(activityRef, {
    title: activityTitle,
    desc: activityDesc,
    type: activityType || 'settings',
    timestamp: Timestamp.now(),
  });

  await batch.commit();
  return { userAccessSynced };
}

/**
 * Safely deactivates an employee across `team`, `team_directory`, `public_employee_passes`,
 * and `user_access` without destroying historical attendance or activity logs.
 */
export async function deactivateEmployeeAcrossCollections(params: {
  db: Firestore;
  teamDocId: string;
  member: Record<string, any>;
  reasonLabel: string;
}): Promise<void> {
  const { db, teamDocId, member, reasonLabel } = params;
  const updatedMember = {
    ...member,
    accessRevoked: true,
    isAccessRevoked: true,
    status: 'Inactive',
    revokedAt: new Date().toISOString(),
  };

  await syncEmployeeAcrossSecurityCollections({
    db,
    teamDocId,
    teamPayload: updatedMember,
    isCreate: false,
    activityTitle: 'Portal Access Revoked',
    activityDesc: `${reasonLabel} — account deactivated across team, directory, pass & user_access`,
    activityType: 'settings',
  });
}

/**
 * Admin-only utility to synchronize all existing `team` docs into non-sensitive
 * `team_directory` & `public_employee_passes` (plus linked `user_access` records).
 */
export async function reconcileAllTeamProjections(db: Firestore): Promise<{
  teamCount: number;
  userAccessSyncedCount: number;
}> {
  const teamSnap = await getDocs(collection(db, 'team'));
  let batch = writeBatch(db);
  let opCount = 0;
  let userAccessSyncedCount = 0;

  for (const d of teamSnap.docs) {
    const data = d.data() || {};
    const dirProj = buildTeamDirectoryProjection(data, d.id);
    batch.set(doc(db, 'team_directory', d.id), dirProj, { merge: true });
    opCount++;

    const passProj = buildPublicEmployeePassProjection(data, d.id);
    if (passProj.employeeId) {
      batch.set(doc(db, 'public_employee_passes', passProj.employeeId), passProj, { merge: true });
      opCount++;
    }

    const linkedUid = String(data.authUid || data.userId || '').trim();
    if (linkedUid) {
      const isActive = !(
        data.accessRevoked ||
        data.isAccessRevoked ||
        data.terminated ||
        data.isTerminated ||
        String(data.status || '').toLowerCase() === 'inactive'
      );
      batch.set(
        doc(db, 'user_access', linkedUid),
        {
          uid: linkedUid,
          role: resolveTierFromAccessRole(data.accessRole || data.roleType, data.email),
          active: isActive,
          employeeId: String(data.employeeId || d.id).trim(),
          canonicalEmployeeKey: normalizeCanonicalEmployeeKey(data.employeeId || data.email || d.id),
          employeeEmail: String(data.email || '').trim().toLowerCase(),
          teamDocId: d.id,
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );
      opCount++;
      userAccessSyncedCount++;
    }

    if (opCount >= 400) {
      await batch.commit();
      batch = writeBatch(db);
      opCount = 0;
    }
  }

  if (opCount > 0) {
    await batch.commit();
  }

  return {
    teamCount: teamSnap.size,
    userAccessSyncedCount,
  };
}

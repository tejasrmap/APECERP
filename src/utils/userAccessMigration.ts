import {
  buildPublicEmployeePassProjection,
  buildTeamDirectoryProjection,
  ErpRoleTier,
  normalizeCanonicalEmployeeKey,
  UserAccessRecord,
} from './firestoreQueryScope';

export const EXPECTED_FIREBASE_PROJECT_ID = 'apec-erp';

export const TRUSTED_ADMIN_EMAILS = new Set([
  'admin@apecpowersolutions.com',
  'managingdirector@apecpowersolutions.com',
]);

export const TRUSTED_ADMIN_PHONE_LAST10 = new Set(['8499903275', '9999999999']);

export interface AuthUserInput {
  uid: string;
  email?: string | null;
  phoneNumber?: string | null;
  disabled?: boolean;
  displayName?: string | null;
  customClaims?: Record<string, any>;
}

export interface TeamDocInput {
  id: string;
  name?: string;
  email?: string;
  phone?: string;
  employeeId?: string;
  department?: string;
  branch?: string;
  role?: string;
  accessRole?: string;
  roleType?: string;
  status?: string;
  terminated?: boolean;
  isTerminated?: boolean;
  accessRevoked?: boolean;
  isAccessRevoked?: boolean;
  authUid?: string;
  managedDepartments?: string[];
  managedEmployeeIds?: string[];
  [key: string]: any;
}

export interface RoleDocInput {
  id: string;
  name: string;
  permissions?: Record<string, boolean>;
}

export interface PlannedUserAccessAction {
  uid: string;
  action: 'CREATE' | 'UPDATE' | 'UNCHANGED' | 'SKIP_AMBIGUOUS' | 'DEACTIVATE';
  reason: string;
  matchedTeamDocId?: string;
  proposedAccess?: UserAccessRecord;
  directoryProjection?: ReturnType<typeof buildTeamDirectoryProjection>;
  publicPassProjection?: ReturnType<typeof buildPublicEmployeePassProjection>;
}

export interface MigrationDryRunSummary {
  projectId: string;
  totalAuthUsers: number;
  matchedEmployeeAccounts: number;
  missingUserAccessRecords: number;
  existingValidUserAccessRecords: number;
  conflictingIdentities: Array<{ uid: string; reason: string }>;
  duplicateAccounts: Array<{ key: string; uids: string[] }>;
  administratorAccounts: number;
  managerAccounts: number;
  employeeAccounts: number;
  revokedOrTerminatedAccounts: number;
  manualReviewRequired: Array<{ uid: string; reason: string }>;
  actions: PlannedUserAccessAction[];
}

export function extractLast10Digits(raw?: string | null): string {
  if (!raw) return '';
  const digits = String(raw).replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : '';
}

export function parsePhoneFromVirtualEmail(email?: string | null): string {
  if (!email) return '';
  const lower = email.trim().toLowerCase();
  if (!lower.endsWith('@apec-erp.local')) return '';
  return extractLast10Digits(lower.split('@')[0]);
}

function stableArraysEqual(a: string[] = [], b: string[] = []): boolean {
  const sa = [...a].sort();
  const sb = [...b].sort();
  return sa.length === sb.length && sa.every((v, i) => v === sb[i]);
}

/**
 * Pure, deterministic planner for Firebase Admin SDK `user_access/{uid}` migration.
 * Enforces zero PII leakage in diagnostic summaries and never promotes ambiguous accounts.
 */
export function planUserAccessMigration(input: {
  projectId: string;
  authUsers: AuthUserInput[];
  teamDocs: TeamDocInput[];
  roleDocs: RoleDocInput[];
  existingUserAccess: Record<string, Partial<UserAccessRecord>>;
}): MigrationDryRunSummary {
  if (input.projectId !== EXPECTED_FIREBASE_PROJECT_ID) {
    throw new Error(
      `SAFETY ABORT: Expected Firebase project "${EXPECTED_FIREBASE_PROJECT_ID}", received "${input.projectId}".`
    );
  }

  const byDocId = new Map<string, TeamDocInput>();
  const byEmail = new Map<string, TeamDocInput[]>();
  const byPhone10 = new Map<string, TeamDocInput[]>();

  for (const doc of input.teamDocs) {
    byDocId.set(doc.id, doc);
    if (doc.email) {
      const e = doc.email.trim().toLowerCase();
      if (e && !e.endsWith('@apec-erp.local')) {
        byEmail.set(e, [...(byEmail.get(e) || []), doc]);
      }
    }
    const p10 = extractLast10Digits(doc.phone);
    if (p10) {
      byPhone10.set(p10, [...(byPhone10.get(p10) || []), doc]);
    }
  }

  const roleMap = new Map<string, RoleDocInput>();
  for (const r of input.roleDocs) {
    if (r.name) roleMap.set(r.name.trim().toLowerCase(), r);
  }

  const duplicateTracker = new Map<string, string[]>();
  const summary: MigrationDryRunSummary = {
    projectId: input.projectId,
    totalAuthUsers: input.authUsers.length,
    matchedEmployeeAccounts: 0,
    missingUserAccessRecords: 0,
    existingValidUserAccessRecords: 0,
    conflictingIdentities: [],
    duplicateAccounts: [],
    administratorAccounts: 0,
    managerAccounts: 0,
    employeeAccounts: 0,
    revokedOrTerminatedAccounts: 0,
    manualReviewRequired: [],
    actions: [],
  };

  for (const authUser of input.authUsers) {
    const emailLower = authUser.email ? authUser.email.trim().toLowerCase() : '';
    const virtualPhone10 = parsePhoneFromVirtualEmail(emailLower);
    const directPhone10 = extractLast10Digits(authUser.phoneNumber);
    const phone10 = virtualPhone10 || directPhone10;

    // Collect authoritative team matches by UID doc, corporate email, and phone
    const candidates = new Map<string, TeamDocInput>();
    const uidDoc = byDocId.get(authUser.uid);
    if (uidDoc) candidates.set(uidDoc.id, uidDoc);

    if (emailLower && !emailLower.endsWith('@apec-erp.local')) {
      for (const m of byEmail.get(emailLower) || []) candidates.set(m.id, m);
    }
    if (phone10) {
      for (const m of byPhone10.get(phone10) || []) candidates.set(m.id, m);
    }

    // Track if multiple Auth accounts map to the same real employee identifier
    const identityKey =
      (emailLower && !emailLower.endsWith('@apec-erp.local') ? `email:${emailLower}` : '') ||
      (phone10 ? `phone:${phone10}` : '');
    if (identityKey) {
      duplicateTracker.set(identityKey, [...(duplicateTracker.get(identityKey) || []), authUser.uid]);
    }

    const existing = input.existingUserAccess[authUser.uid];
    const isBootstrapAdmin =
      TRUSTED_ADMIN_EMAILS.has(emailLower) ||
      TRUSTED_ADMIN_PHONE_LAST10.has(phone10) ||
      authUser.customClaims?.admin === true ||
      String(authUser.customClaims?.role || '').toUpperCase() === 'ADMIN';

    // Handle ambiguous multi-match team profiles strictly without auto-promoting
    if (candidates.size > 1) {
      const reason = `Multiple team documents (${Array.from(candidates.keys()).join(', ')}) match UID ${authUser.uid}`;
      summary.conflictingIdentities.push({ uid: authUser.uid, reason });
      summary.manualReviewRequired.push({ uid: authUser.uid, reason });
      summary.actions.push({
        uid: authUser.uid,
        action: 'SKIP_AMBIGUOUS',
        reason,
      });
      continue;
    }

    const matchedTeam = candidates.size === 1 ? Array.from(candidates.values())[0] : undefined;

    if (!matchedTeam && !isBootstrapAdmin) {
      const reason = `No authoritative team profile found for Auth UID ${authUser.uid}`;
      summary.manualReviewRequired.push({ uid: authUser.uid, reason });
      if (!existing) summary.missingUserAccessRecords++;
      summary.actions.push({
        uid: authUser.uid,
        action: 'SKIP_AMBIGUOUS',
        reason,
      });
      continue;
    }

    if (matchedTeam) {
      summary.matchedEmployeeAccounts++;
    }

    // Resolve role safely using bootstrap list + custom claims + existing user_access + team admin assignment
    const teamAccessRole = String(matchedTeam?.accessRole || matchedTeam?.roleType || '').trim();
    const teamRoleDef = teamAccessRole ? roleMap.get(teamAccessRole.toLowerCase()) : undefined;
    const isExplicitTeamAdmin =
      teamAccessRole.toLowerCase() === 'admin' ||
      (matchedTeam?.email ? TRUSTED_ADMIN_EMAILS.has(matchedTeam.email.trim().toLowerCase()) : false);
    const isExplicitTeamManager =
      teamAccessRole.toLowerCase() === 'manager' ||
      teamRoleDef?.permissions?.viewLiveTracking === true &&
        teamRoleDef?.permissions?.viewReports === true &&
        (Array.isArray(matchedTeam?.managedDepartments) && matchedTeam.managedDepartments.length > 0 ||
          Array.isArray(matchedTeam?.managedEmployeeIds) && matchedTeam.managedEmployeeIds.length > 0);

    let role: ErpRoleTier = 'EMPLOYEE';
    if (isBootstrapAdmin || existing?.role === 'ADMIN' || isExplicitTeamAdmin) {
      role = 'ADMIN';
    } else if (
      existing?.role === 'MANAGER' ||
      String(authUser.customClaims?.role || '').toUpperCase() === 'MANAGER' ||
      isExplicitTeamManager
    ) {
      role = 'MANAGER';
    }

    // Check revocation/termination/disabled state
    const isRevokedOrTerminated = Boolean(
      authUser.disabled ||
        matchedTeam?.accessRevoked ||
        matchedTeam?.isAccessRevoked ||
        matchedTeam?.terminated ||
        matchedTeam?.isTerminated ||
        String(matchedTeam?.status || '').toLowerCase() === 'inactive' ||
        String(matchedTeam?.status || '').toLowerCase() === 'removed'
    );
    const active = !isRevokedOrTerminated;

    const empId = String(matchedTeam?.employeeId || existing?.employeeId || (isBootstrapAdmin ? 'APEC-ADMIN' : authUser.uid)).trim();
    const empEmail = String(
      matchedTeam?.email ||
        (emailLower && !emailLower.endsWith('@apec-erp.local') ? emailLower : existing?.employeeEmail) ||
        emailLower
    )
      .trim()
      .toLowerCase();

    const canonicalKey = normalizeCanonicalEmployeeKey(empId || empEmail || authUser.uid);

    // Preserve existing manager scope unless newly supplied on team doc
    const managedEmployeeIds = Array.from(
      new Set([...(existing?.managedEmployeeIds || []), ...(matchedTeam?.managedEmployeeIds || [])])
    ).filter(Boolean);
    const managedEmployeeKeys = Array.from(
      new Set([
        ...(existing?.managedEmployeeKeys || []),
        ...managedEmployeeIds.map((id) => normalizeCanonicalEmployeeKey(id)).filter(Boolean),
      ])
    );
    const managedDepartments = Array.from(
      new Set([...(existing?.managedDepartments || []), ...(matchedTeam?.managedDepartments || [])])
    ).filter(Boolean);

    const proposedAccess: UserAccessRecord = {
      uid: authUser.uid,
      role,
      active,
      employeeId: empId,
      canonicalEmployeeKey: canonicalKey,
      employeeEmail: empEmail,
      teamDocId: matchedTeam?.id || existing?.teamDocId || authUser.uid,
      managedEmployeeIds,
      managedEmployeeKeys,
      managedDepartments,
      migrationSource: 'admin-sdk-user-access-migration-v1',
    };

    if (!active) summary.revokedOrTerminatedAccounts++;
    if (role === 'ADMIN') summary.administratorAccounts++;
    else if (role === 'MANAGER') summary.managerAccounts++;
    else summary.employeeAccounts++;

    const directoryProjection = matchedTeam
      ? buildTeamDirectoryProjection(matchedTeam, matchedTeam.id)
      : undefined;
    const publicPassProjection = matchedTeam
      ? buildPublicEmployeePassProjection(matchedTeam, matchedTeam.id)
      : undefined;

    if (!existing) {
      summary.missingUserAccessRecords++;
      summary.actions.push({
        uid: authUser.uid,
        action: active ? 'CREATE' : 'DEACTIVATE',
        reason: active
          ? `Provision missing user_access (${role})`
          : `Provision inactive/revoked user_access (${role})`,
        matchedTeamDocId: matchedTeam?.id,
        proposedAccess,
        directoryProjection,
        publicPassProjection,
      });
    } else {
      const differs =
        existing.role !== proposedAccess.role ||
        existing.active !== proposedAccess.active ||
        (existing.employeeId || '') !== proposedAccess.employeeId ||
        (existing.canonicalEmployeeKey || '') !== proposedAccess.canonicalEmployeeKey ||
        (existing.employeeEmail || '').toLowerCase() !== proposedAccess.employeeEmail ||
        (existing.teamDocId || '') !== proposedAccess.teamDocId ||
        !stableArraysEqual(existing.managedEmployeeIds, proposedAccess.managedEmployeeIds) ||
        !stableArraysEqual(existing.managedDepartments, proposedAccess.managedDepartments);

      if (differs) {
        summary.actions.push({
          uid: authUser.uid,
          action: !active ? 'DEACTIVATE' : 'UPDATE',
          reason: `Reconcile user_access fields (${role}, active=${active})`,
          matchedTeamDocId: matchedTeam?.id,
          proposedAccess,
          directoryProjection,
          publicPassProjection,
        });
      } else {
        summary.existingValidUserAccessRecords++;
        summary.actions.push({
          uid: authUser.uid,
          action: 'UNCHANGED',
          reason: 'Existing user_access matches authoritative identity and role',
          matchedTeamDocId: matchedTeam?.id,
          proposedAccess,
          directoryProjection,
          publicPassProjection,
        });
      }
    }
  }

  for (const [k, uids] of duplicateTracker.entries()) {
    if (uids.length > 1) {
      summary.duplicateAccounts.push({ key: '[redacted-identifier]', uids });
      for (const uid of uids) {
        summary.manualReviewRequired.push({
          uid,
          reason: `Duplicate Auth accounts (${uids.join(', ')}) share normalized contact key (${k.split(':')[0]})`,
        });
      }
    }
  }

  return summary;
}

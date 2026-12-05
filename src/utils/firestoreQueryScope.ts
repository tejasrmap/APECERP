import {
  collection,
  CollectionReference,
  DocumentData,
  limit,
  query,
  Query,
  QueryConstraint,
  where,
} from 'firebase/firestore';

export type ErpRoleTier = 'ADMIN' | 'MANAGER' | 'EMPLOYEE';

const BLOCKED_EMPLOYEE_STATUSES = new Set([
  'inactive',
  'terminated',
  'removed',
  'blocked',
  'suspended',
]);

/**
 * Single authoritative check determining whether an employee/team/access record is blocked
 * (revoked, terminated, blocked, suspended, or marked inactive).
 */
export function isEmployeeBlockedRecord(record: Record<string, any> | null | undefined): boolean {
  if (!record) return false;
  if (
    record.active === false ||
    record.accessRevoked === true ||
    record.isAccessRevoked === true ||
    record.terminated === true ||
    record.isTerminated === true ||
    record.blocked === true ||
    record.isBlocked === true
  ) {
    return true;
  }
  const st = String(record.status || '').trim().toLowerCase();
  return BLOCKED_EMPLOYEE_STATUSES.has(st);
}

/**
 * Resolves the canonical error code (`ACCOUNT_REVOKED` vs `ACCOUNT_INACTIVE`) for a blocked employee record.
 */
export function getEmployeeBlockedCode(
  record: Record<string, any> | null | undefined
): 'ACCOUNT_REVOKED' | 'ACCOUNT_INACTIVE' {
  if (!record) return 'ACCOUNT_INACTIVE';
  if (
    record.accessRevoked === true ||
    record.isAccessRevoked === true ||
    record.terminated === true ||
    record.isTerminated === true ||
    record.blocked === true ||
    record.isBlocked === true
  ) {
    return 'ACCOUNT_REVOKED';
  }
  const st = String(record.status || '').trim().toLowerCase();
  if (st === 'terminated' || st === 'removed' || st === 'blocked' || st === 'suspended') {
    return 'ACCOUNT_REVOKED';
  }
  return 'ACCOUNT_INACTIVE';
}

/**
 * Masks sensitive HR/Identity/Bank fields when hidden by default in UI views.
 */
export function maskSensitiveValue(value: any): string {
  const str = String(value ?? '').trim();
  if (!str || str.toUpperCase() === 'N/A' || str === '-') return 'N/A';
  return '•'.repeat(Math.min(12, Math.max(8, str.length)));
}

export interface UserAccessRecord {
  uid: string;
  role: ErpRoleTier;
  active: boolean;
  employeeId: string;
  canonicalEmployeeKey: string;
  employeeEmail: string;
  teamDocId: string;
  managedEmployeeIds: string[];
  managedEmployeeKeys: string[];
  managedDepartments: string[];
  migratedAt?: string;
  updatedAt?: string;
  migrationSource?: string;
}

export type DiagnosticCategory =
  | 'PERMISSION_DENIED'
  | 'AUTH_EXPIRED'
  | 'ACCOUNT_INACTIVE'
  | 'ACCOUNT_REVOKED'
  | 'MISSING_USER_ACCESS'
  | 'IDENTITY_MISMATCH'
  | 'MISSING_DIRECTORY_PROJECTION'
  | 'MISSING_INDEX'
  | 'NETWORK_OFFLINE'
  | 'BACKEND_AUTH_FAILED'
  | 'UNKNOWN_ERROR';

export interface StructuredErpDiagnostic {
  category: DiagnosticCategory;
  module: string;
  operation: string;
  code: string;
  message: string;
  retryable: boolean;
  timestamp: string;
}

const DIAGNOSTIC_CACHE_KEY = 'apec_security_diagnostics_v1';

/**
 * Classifies Firestore, Auth, and API failures into privacy-safe structured categories.
 * Never logs passwords, phone numbers, tokens, or employee PII.
 */
export function classifyErpError(
  err: any,
  moduleName: string,
  operation: string
): StructuredErpDiagnostic {
  const rawCode = String(err?.code || err?.name || '').toLowerCase();
  const rawMsg = String(err?.message || '');
  const msgLower = rawMsg.toLowerCase();

  let category: DiagnosticCategory = 'UNKNOWN_ERROR';
  let retryable = false;
  let message = 'An unexpected error occurred while accessing ERP data.';

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    category = 'NETWORK_OFFLINE';
    retryable = true;
    message = 'Device is offline. Changes will sync when connectivity returns.';
  } else if (
    rawCode.includes('permission-denied') ||
    msgLower.includes('missing or insufficient permissions') ||
    msgLower.includes('permission_denied')
  ) {
    category = 'PERMISSION_DENIED';
    retryable = false;
    message = `Access denied in ${moduleName} (${operation}). Ensure your user_access role document and query scope are configured.`;
  } else if (
    rawCode.includes('unauthenticated') ||
    rawCode.includes('id-token-expired') ||
    rawCode.includes('user-token-expired') ||
    msgLower.includes('token expired')
  ) {
    category = 'AUTH_EXPIRED';
    retryable = false;
    message = 'Your Firebase session expired. Please sign in again.';
  } else if (rawCode.includes('failed-precondition') || msgLower.includes('requires an index')) {
    category = 'MISSING_INDEX';
    retryable = false;
    message = `Firestore query index required for ${moduleName} (${operation}).`;
  } else if (msgLower.includes('missing_user_access')) {
    category = 'MISSING_USER_ACCESS';
    retryable = false;
    message = 'Authoritative user_access/{uid} record is missing. Administrator provisioning required.';
  } else if (msgLower.includes('identity_mismatch')) {
    category = 'IDENTITY_MISMATCH';
    retryable = false;
    message = 'Employee identity mapping mismatch between Firebase Auth and workforce profile.';
  } else if (msgLower.includes('missing_directory_projection')) {
    category = 'MISSING_DIRECTORY_PROJECTION';
    retryable = false;
    message = 'Employee directory projection is missing or outdated. Admin sync required in Team Control.';
  } else if (rawCode.includes('account_revoked')) {
    category = 'ACCOUNT_REVOKED';
    retryable = false;
    message = 'Portal access has been revoked by an administrator.';
  } else if (rawCode.includes('account_inactive')) {
    category = 'ACCOUNT_INACTIVE';
    retryable = false;
    message = 'Account is currently inactive.';
  } else if (msgLower.includes('backend_auth') || msgLower.includes('phone-login')) {
    category = 'BACKEND_AUTH_FAILED';
    retryable = false;
    message = rawMsg || 'Backend phone authentication failed.';
  } else if (rawCode.includes('unavailable') || rawCode.includes('timeout')) {
    category = 'NETWORK_OFFLINE';
    retryable = true;
    message = 'Temporary backend connectivity interruption.';
  }

  return {
    category,
    module: moduleName,
    operation,
    code: String(err?.code || category),
    message,
    retryable,
    timestamp: new Date().toISOString(),
  };
}

/**
 * Persists a bounded privacy-safe ring buffer of recent permission/sync diagnostics for Admin review.
 */
export function recordStructuredDiagnostic(diag: StructuredErpDiagnostic): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const raw = localStorage.getItem(DIAGNOSTIC_CACHE_KEY);
    const list: StructuredErpDiagnostic[] = raw ? JSON.parse(raw) : [];
    const next = [diag, ...(Array.isArray(list) ? list : [])].slice(0, 30);
    localStorage.setItem(DIAGNOSTIC_CACHE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function getRecentDiagnostics(): StructuredErpDiagnostic[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(DIAGNOSTIC_CACHE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export interface ScopeResolutionInput {
  isAdmin: boolean;
  userAccess?: Partial<UserAccessRecord> | null;
  userProfile?: any | null;
  authUid?: string | null;
  authEmail?: string | null;
}

export function normalizeCanonicalEmployeeKey(raw?: string | null): string {
  if (!raw) return '';
  return String(raw).trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
}

export function resolveEffectiveEmail(input: ScopeResolutionInput): string {
  const fromAccess = input.userAccess?.employeeEmail
    ? String(input.userAccess.employeeEmail).trim().toLowerCase()
    : '';
  if (fromAccess) return fromAccess;

  const fromProfile = input.userProfile?.email
    ? String(input.userProfile.email).trim().toLowerCase()
    : '';
  if (fromProfile && !fromProfile.endsWith('@apec-erp.local')) return fromProfile;

  const fromAuth = input.authEmail ? String(input.authEmail).trim().toLowerCase() : '';
  return fromAuth;
}

export function resolveRoleTier(input: ScopeResolutionInput): ErpRoleTier {
  if (input.isAdmin || input.userAccess?.role === 'ADMIN') return 'ADMIN';
  if (input.userAccess?.role === 'MANAGER') return 'MANAGER';
  const roleStr = String(input.userProfile?.accessRole || input.userProfile?.roleType || '').toLowerCase();
  if (roleStr === 'manager') return 'MANAGER';
  return 'EMPLOYEE';
}

export interface ScopedQueryDescriptor {
  queries: Query<DocumentData>[];
  tier: ErpRoleTier;
}

/**
 * Builds Firestore-rule-compliant queries so every returned document is guaranteed authorized.
 * Remember: Firestore Security Rules are not filters; an unscoped collection query fails for non-admins.
 */
export function buildScopedQueries(
  colRef: CollectionReference<DocumentData>,
  input: ScopeResolutionInput,
  options: {
    emailField?: string;
    uidField?: string;
    employeeIdField?: string;
    extraConstraints?: QueryConstraint[];
    adminLimit?: number;
    scopedLimit?: number;
  } = {}
): ScopedQueryDescriptor {
  const tier = resolveRoleTier(input);
  const emailField = options.emailField || 'userEmail';
  const uidField = options.uidField || 'authUid';
  const employeeIdField = options.employeeIdField || 'employeeId';
  const extra = options.extraConstraints || [];
  const adminLim = options.adminLimit ?? 250;
  const scopedLim = options.scopedLimit ?? 100;

  if (tier === 'ADMIN') {
    return {
      tier,
      queries: [query(colRef, ...extra, limit(adminLim))],
    };
  }

  const queries: Query<DocumentData>[] = [];
  const email = resolveEffectiveEmail(input);
  const uid = input.authUid || '';
  const empId = input.userAccess?.employeeId || input.userProfile?.employeeId || '';

  if (tier === 'MANAGER' && input.userAccess) {
    const depts = (input.userAccess.managedDepartments || []).filter(Boolean).slice(0, 10);
    const empIds = (input.userAccess.managedEmployeeIds || []).filter(Boolean).slice(0, 10);
    const empKeys = (input.userAccess.managedEmployeeKeys || []).filter(Boolean).slice(0, 10);

    if (depts.length > 0) {
      queries.push(query(colRef, where('department', 'in', depts), ...extra, limit(scopedLim)));
    }
    if (empIds.length > 0) {
      queries.push(query(colRef, where(employeeIdField, 'in', empIds), ...extra, limit(scopedLim)));
    }
    if (empKeys.length > 0) {
      queries.push(query(colRef, where('canonicalEmployeeKey', 'in', empKeys), ...extra, limit(scopedLim)));
    }
  }

  // Always include own records (primary email, fallback UID/employeeId if no email)
  if (email && !email.endsWith('@apec-erp.local')) {
    queries.push(query(colRef, where(emailField, '==', email), ...extra, limit(scopedLim)));
  } else if (empId && empId !== 'APEC-MEMBER') {
    queries.push(query(colRef, where(employeeIdField, '==', empId), ...extra, limit(scopedLim)));
  } else if (uid) {
    queries.push(query(colRef, where(uidField, '==', uid), ...extra, limit(scopedLim)));
  }

  return { tier, queries };
}

/**
 * Strips all sensitive HR/PII/credential fields for `team_directory` projection.
 */
export function buildTeamDirectoryProjection(member: Record<string, any>, id: string) {
  const empId = String(member.employeeId || id || 'APEC-MEMBER').trim();
  return {
    id,
    employeeId: empId,
    canonicalEmployeeKey: normalizeCanonicalEmployeeKey(empId || member.email || id),
    name: String(member.name || member.fullName || 'Staff Member').trim(),
    email: String(member.email || '').trim().toLowerCase(),
    phone: member.phone && member.phone !== 'N/A' ? String(member.phone).trim() : '',
    role: String(member.role || 'Staff Member').trim(),
    accessRole: String(member.accessRole || 'User').trim(),
    department: String(member.department || member.branch || 'Operations').trim(),
    branch: String(member.branch || member.department || 'Vijayawada').trim(),
    status: isEmployeeBlockedRecord(member) ? 'Inactive' : String(member.status || 'Active'),
    terminated: Boolean(member.terminated || member.isTerminated),
    accessRevoked: Boolean(member.accessRevoked || member.isAccessRevoked || member.blocked || member.isBlocked),
    avatar: member.avatar || 'cyan',
    photoUrl: member.photoUrl || '',
    joinedDate: member.joinedDate || '',
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Strips all PII & contact data for `public_employee_passes` public QR/badge verification.
 */
export function buildPublicEmployeePassProjection(member: Record<string, any>, id: string) {
  const empId = String(member.employeeId || id || 'APEC-MEMBER').trim();
  return {
    id: empId,
    employeeId: empId,
    name: String(member.name || member.fullName || 'APEC Team Member').trim(),
    role: String(member.role || 'Staff Member').trim(),
    department: String(member.department || member.branch || 'Operations').trim(),
    branch: String(member.branch || 'Vijayawada').trim(),
    status: isEmployeeBlockedRecord(member) ? 'Inactive' : String(member.status || 'Active'),
    terminated: Boolean(member.terminated || member.isTerminated),
    accessRevoked: Boolean(member.accessRevoked || member.isAccessRevoked || member.blocked || member.isBlocked),
    avatar: member.avatar || 'cyan',
    photoUrl: member.photoUrl || '',
    joinedDate: member.joinedDate || '',
    updatedAt: new Date().toISOString(),
  };
}

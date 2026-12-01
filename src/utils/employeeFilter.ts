/**
 * Shared employee eligibility predicates for operational scheduling and dispatch.
 */

const EXCLUDED_STATUSES = new Set([
  'terminated',
  'removed',
  'deleted',
  'revoked',
  'inactive',
]);

/**
 * Returns true only when an employee record is active/schedulable
 * (not terminated, removed, soft-deleted, access-revoked, or marked inactive).
 */
export function isEmployeeActiveForScheduling(emp: any): boolean {
  if (!emp || typeof emp !== 'object') return false;

  if (
    emp.terminated === true ||
    emp.isTerminated === true ||
    emp.removed === true ||
    emp.isRemoved === true ||
    emp.deleted === true ||
    emp.isDeleted === true ||
    emp.accessRevoked === true ||
    emp.isAccessRevoked === true ||
    Boolean(emp.terminatedAt) ||
    Boolean(emp.terminationDate) ||
    Boolean(emp.removedAt) ||
    Boolean(emp.deletedAt)
  ) {
    return false;
  }

  const normalizedStatus = String(emp.status || '').trim().toLowerCase();
  if (EXCLUDED_STATUSES.has(normalizedStatus)) {
    return false;
  }

  return true;
}

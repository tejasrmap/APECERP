import {
  AttendanceReportData,
  AttendanceReportValidationResult,
} from '../types/attendanceReport.types';

/**
 * Verifies strict arithmetic reconciliation across Executive Summary,
 * Department/Site Analytics, Detailed Attendance Register, and Audit counts
 * prior to generating a PDF file.
 */
export function validateAttendanceReportData(
  data: AttendanceReportData
): AttendanceReportValidationResult {
  const errors: string[] = [];
  const { summary, attendanceRecords, employees, analytics, audit } = data;

  if (summary.totalRecords !== attendanceRecords.length) {
    errors.push(
      `Summary totalRecords (${summary.totalRecords}) does not match Detailed Register length (${attendanceRecords.length}).`
    );
  }

  const statusSum =
    summary.completedSessions +
    summary.activeSessions +
    summary.missingPunchOuts +
    summary.missingCheckIns;

  if (statusSum !== summary.totalRecords) {
    errors.push(
      `Status breakdown sum (${statusSum}) does not match totalRecords (${summary.totalRecords}).`
    );
  }

  if (summary.uniqueEmployees !== employees.length) {
    errors.push(
      `Summary uniqueEmployees (${summary.uniqueEmployees}) does not match resolved employee list (${employees.length}).`
    );
  }

  const deptSessionTotal = analytics.departments.reduce((acc, d) => acc + d.sessions, 0);
  if (deptSessionTotal !== summary.totalRecords) {
    errors.push(
      `Department session sum (${deptSessionTotal}) does not match totalRecords (${summary.totalRecords}).`
    );
  }

  const siteSessionTotal = analytics.sites.reduce((acc, s) => acc + s.sessions, 0);
  if (siteSessionTotal !== summary.totalRecords) {
    errors.push(
      `Site session sum (${siteSessionTotal}) does not match totalRecords (${summary.totalRecords}).`
    );
  }

  const deptExceptionTotal = analytics.departments.reduce((acc, d) => acc + d.exceptions, 0);
  const siteExceptionTotal = analytics.sites.reduce((acc, s) => acc + s.exceptions, 0);
  if (deptExceptionTotal !== summary.exceptions || siteExceptionTotal !== summary.exceptions) {
    errors.push(
      `Department/Site exception sums (${deptExceptionTotal}/${siteExceptionTotal}) do not reconcile with summary exceptions (${summary.exceptions}).`
    );
  }

  if (audit.flaggedRecordsCount !== summary.exceptions) {
    errors.push(
      `Audit flaggedRecordsCount (${audit.flaggedRecordsCount}) does not match summary exceptions (${summary.exceptions}).`
    );
  }

  if (audit.totalFlagsCount !== audit.items.length) {
    errors.push(
      `Audit totalFlagsCount (${audit.totalFlagsCount}) does not match audit item list (${audit.items.length}).`
    );
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

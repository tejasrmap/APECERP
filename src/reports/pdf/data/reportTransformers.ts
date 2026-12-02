import {
  AttendanceReportResult,
  AuditFlagCategory,
  formatReportDate,
  formatReportTime,
} from '../../../utils/attendanceReportEngine';
import {
  AttendanceReportData,
  AttendanceReportEmployeeSummary,
} from '../types/attendanceReport.types';

const AUDIT_CATEGORY_LABELS: Record<AuditFlagCategory, string> = {
  POTENTIAL_DUPLICATE: 'Potential Duplicate',
  OVERLAPPING_SESSION: 'Overlapping Session',
  UNUSUALLY_SHORT_SESSION: 'Unusually Short Session',
  INCOMPLETE_SESSION: 'Incomplete / Missing Punch',
  LOCATION_INCONSISTENCY: 'Location Inconsistency',
};

export interface TransformAttendanceReportOptions {
  report: AttendanceReportResult;
  employeeFilterId: string;
  employeeFilterLabel: string;
  searchTerm: string;
  generatedAt?: Date;
  logoSrc?: string;
}

/**
 * Transforms calculated `AttendanceReportResult` and UI filter context into the
 * standalone, immutable `AttendanceReportData` contract consumed by `@react-pdf/renderer`.
 */
export function transformToAttendanceReportData({
  report,
  employeeFilterId,
  employeeFilterLabel,
  searchTerm,
  generatedAt = new Date(),
  logoSrc,
}: TransformAttendanceReportOptions): AttendanceReportData {
  const { summary, durationAnalysis, departmentBreakdown, siteBreakdown, auditItems, sessions } =
    report;

  const generatedAtDisplay = `${formatReportDate(generatedAt, report.timezone)}, ${formatReportTime(
    generatedAt,
    report.timezone
  )}`;

  // Derive unique resolved employees present in this report
  const empMap = new Map<string, AttendanceReportEmployeeSummary>();
  sessions.forEach((s) => {
    const existing = empMap.get(s.canonicalEmployeeKey);
    if (!existing) {
      empMap.set(s.canonicalEmployeeKey, {
        canonicalKey: s.canonicalEmployeeKey,
        employeeName: s.employeeName,
        employeeId: s.employeeId,
        department: s.department,
        designation: s.designation,
        sessionCount: 1,
        completedCount: s.status === 'COMPLETED' ? 1 : 0,
        activeCount: s.status === 'ACTIVE' ? 1 : 0,
      });
    } else {
      existing.sessionCount += 1;
      if (s.status === 'COMPLETED') existing.completedCount += 1;
      if (s.status === 'ACTIVE') existing.activeCount += 1;
    }
  });

  const employees = Array.from(empMap.values()).sort((a, b) =>
    a.employeeName.localeCompare(b.employeeName)
  );

  const denom = Math.max(1, summary.totalRecords);
  const completedPct =
    summary.totalRecords > 0 ? Math.round((summary.completedSessions / denom) * 100) : 0;
  const activePct =
    summary.totalRecords > 0 ? Math.round((summary.activeSessions / denom) * 100) : 0;
  const incompleteOther = summary.missingPunchOuts + summary.missingCheckIns;
  const incompletePct =
    summary.totalRecords > 0 ? Math.max(0, 100 - completedPct - activePct) : 0;

  // Group audit category totals explicitly
  const categoryOrder: AuditFlagCategory[] = [
    'INCOMPLETE_SESSION',
    'POTENTIAL_DUPLICATE',
    'OVERLAPPING_SESSION',
    'UNUSUALLY_SHORT_SESSION',
    'LOCATION_INCONSISTENCY',
  ];
  const categoryCounts = new Map<AuditFlagCategory, number>();
  categoryOrder.forEach((cat) => categoryCounts.set(cat, 0));
  auditItems.forEach((item) => {
    categoryCounts.set(item.category, (categoryCounts.get(item.category) ?? 0) + 1);
  });

  const reviewCategories = categoryOrder.map((category) => ({
    category,
    label: AUDIT_CATEGORY_LABELS[category],
    count: categoryCounts.get(category) ?? 0,
  }));

  const deptLabel =
    departmentBreakdown.length === 0
      ? 'None'
      : departmentBreakdown.length <= 2
      ? departmentBreakdown.map((d) => d.department).join(', ')
      : `${departmentBreakdown[0].department}, ${departmentBreakdown[1].department} + ${
          departmentBreakdown.length - 2
        } more`;

  const siteLabel =
    siteBreakdown.length === 0
      ? 'None'
      : siteBreakdown.length <= 2
      ? siteBreakdown.map((s) => s.site).join(', ')
      : `${siteBreakdown[0].site} + ${siteBreakdown.length - 1} more`;

  const resolvedCasesCount = summary.resolvedCases ?? 0;
  const uniqueAuditCasesCount = summary.uniqueAuditCases ?? summary.attendanceExceptions;
  const hasHumanWorkflow =
    resolvedCasesCount > 0 || (report.auditCases?.some((c) => c.reviewStatus !== 'Pending Review') ?? false);

  return {
    metadata: {
      reportTitle: 'ATTENDANCE & OPERATIONS REPORT',
      reportSubtitle: 'Workforce Attendance Summary & Operational Compliance Register',
      companyName: 'APEC POWER SOLUTIONS PVT. LTD.',
      confidentialityLabel: 'CONFIDENTIAL / INTERNAL USE',
      startDateStr: report.startDateStr,
      endDateStr: report.endDateStr,
      reportingPeriodLabel:
        report.startDateStr === report.endDateStr
          ? report.startDateStr
          : `${report.startDateStr} to ${report.endDateStr}`,
      generatedAtIso: generatedAt.toISOString(),
      generatedAtDisplay,
      timezone: report.timezone,
      timezoneLabel: report.timezoneLabel,
      logoSrc,
      appliedFilters: {
        employeeFilterId,
        employeeFilterLabel,
        searchTerm: searchTerm.trim(),
        departmentFilterLabel: deptLabel,
        siteFilterLabel: siteLabel,
      },
    },
    employees,
    attendanceRecords: sessions,
    summary: {
      totalRecords: summary.totalRecords,
      rawLogCount: summary.rawLogCount,
      uniqueEmployees: summary.uniqueEmployees,
      completedSessions: summary.completedSessions,
      activeSessions: summary.activeSessions,
      missingPunchOuts: summary.missingPunchOuts,
      missingCheckIns: summary.missingCheckIns,
      exceptions: summary.attendanceExceptions,
      multipleSessionEmployees: summary.multipleSessionEmployees,
    },
    managementSummary: report.narrative,
    keyObservations: report.keyObservations,
    analytics: {
      departments: departmentBreakdown,
      sites: siteBreakdown,
      sessionDistribution: {
        completed: summary.completedSessions,
        completedPct,
        active: summary.activeSessions,
        activePct,
        missingPunchOuts: summary.missingPunchOuts,
        incompleteOther,
        incompletePct,
        flaggedExceptions: summary.attendanceExceptions,
      },
      workingDuration: durationAnalysis,
    },
    audit: {
      flaggedRecordsCount: summary.attendanceExceptions,
      uniqueAuditCasesCount,
      totalFlagsCount: auditItems.length,
      systemPendingCount: summary.pendingReviewCases ?? auditCasesCountFallback(uniqueAuditCasesCount, resolvedCasesCount),
      resolvedCasesCount,
      hasHumanWorkflow,
      classificationNote: hasHumanWorkflow
        ? 'Audit cases group multiple technical findings belonging to the same session. Administrative corrections and employee recovery requests are tracked non-destructively with original timestamps preserved.'
        : 'Flags below group technical findings per unique session case for management review. No separate human-reviewed resolution has been recorded on these items yet; multiple non-overlapping shifts per employee are preserved cleanly.',
      reviewCategories,
      items: auditItems.map((item) => ({
        ...item,
        timestamps: item.timestamps.replace(/→/g, 'to'),
        classificationType:
          item.reviewStatus === 'Resolved (Admin Corrected)' ? 'HUMAN VERIFIED FINDING' : 'SYSTEM FLAG',
        categoryLabel: AUDIT_CATEGORY_LABELS[item.category] ?? item.category,
      })),
    },
  };
}

function auditCasesCountFallback(totalCases: number, resolved: number): number {
  return Math.max(0, totalCases - resolved);
}

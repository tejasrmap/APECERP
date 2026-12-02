import {
  AuditFlagCategory,
  AuditReviewItem,
  AttendanceReportSession,
  DepartmentBreakdownRow,
  DurationAnalysis,
  SiteBreakdownRow,
} from '../../../utils/attendanceReportEngine';

export interface AttendanceReportAppliedFilters {
  employeeFilterId: string;
  employeeFilterLabel: string;
  searchTerm: string;
  departmentFilterLabel?: string;
  siteFilterLabel?: string;
}

export interface AttendanceReportMetadata {
  reportTitle: string;
  reportSubtitle: string;
  companyName: string;
  confidentialityLabel: string;
  startDateStr: string;
  endDateStr: string;
  reportingPeriodLabel: string;
  generatedAtIso: string;
  generatedAtDisplay: string;
  timezone: string;
  timezoneLabel: string;
  logoSrc?: string;
  appliedFilters: AttendanceReportAppliedFilters;
}

export interface AttendanceReportEmployeeSummary {
  canonicalKey: string;
  employeeName: string;
  employeeId: string;
  department: string;
  designation: string;
  sessionCount: number;
  completedCount: number;
  activeCount: number;
}

export interface AttendanceSessionDistributionMetrics {
  completed: number;
  completedPct: number;
  active: number;
  activePct: number;
  missingPunchOuts: number;
  incompleteOther: number;
  incompletePct: number;
  flaggedExceptions: number;
}

export interface AttendanceReportAuditCategorySummary {
  category: AuditFlagCategory;
  label: string;
  count: number;
}

export type AuditClassificationKind = 'SYSTEM FLAG' | 'HUMAN VERIFIED FINDING';

export interface AttendanceReportAuditSectionData {
  flaggedRecordsCount: number;
  uniqueAuditCasesCount: number;
  totalFlagsCount: number;
  systemPendingCount: number;
  resolvedCasesCount: number;
  hasHumanWorkflow: boolean;
  classificationNote: string;
  reviewCategories: AttendanceReportAuditCategorySummary[];
  items: ReadonlyArray<
    AuditReviewItem & {
      classificationType: AuditClassificationKind;
      categoryLabel: string;
    }
  >;
}

export type AttendanceReportExportMode = 'executive' | 'register_only';

export interface AttendanceReportData {
  metadata: AttendanceReportMetadata;
  employees: AttendanceReportEmployeeSummary[];
  attendanceRecords: AttendanceReportSession[];
  summary: {
    totalRecords: number;
    rawLogCount: number;
    uniqueEmployees: number;
    completedSessions: number;
    activeSessions: number;
    missingPunchOuts: number;
    missingCheckIns: number;
    exceptions: number;
    multipleSessionEmployees: number;
  };
  managementSummary: string;
  keyObservations: string[];
  analytics: {
    departments: DepartmentBreakdownRow[];
    sites: SiteBreakdownRow[];
    sessionDistribution: AttendanceSessionDistributionMetrics;
    workingDuration: DurationAnalysis;
  };
  audit: AttendanceReportAuditSectionData;
}

export interface AttendanceReportValidationResult {
  valid: boolean;
  errors: string[];
}

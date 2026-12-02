import {
  AttendanceCorrectionRequest,
  AttendancePolicyConfig,
  AttendanceSessionRecord,
} from '../types/attendance';
import { DEFAULT_ATTENDANCE_POLICY } from './attendanceSessionEngine';
import {
  calculateHaversineDistanceMeters,
  EmployeeProfile,
  isOperationalIndiaCoordinate,
  isValidCoordinate,
  parseTimestamp,
  resolveEmployeeIdentity,
} from './liveTrackingService';

export const DEFAULT_REPORT_TIMEZONE = 'Asia/Kolkata';

export interface AttendanceLogInput {
  id: string;
  employeeId?: string;
  userId?: string;
  canonicalEmployeeKey?: string;
  userName?: string;
  userEmail?: string;
  type?: 'punch_in' | 'punch_out' | string;
  sessionId?: string;
  operationId?: string;
  relatedCheckInId?: string;
  isCancelled?: boolean;
  status?: string;
  timestamp: any;
  date?: string;
  department?: string;
  designation?: string;
  role?: string;
  projectId?: string;
  projectName?: string;
  siteName?: string;
  location?: {
    latitude?: number;
    longitude?: number;
    accuracy?: number;
    address?: string;
    gpsCapturedAt?: string | null;
    locationSource?: string;
    isMockLocation?: boolean;
    isOutsideOperationalRegion?: boolean;
    locationIntegrityNote?: string | null;
  } | null;
  geofenceStatus?: {
    status?: string;
    assignedProjectName?: string;
    distanceMeters?: number;
  } | null;
}

export interface FormattedLocation {
  address: string | null;
  coordinates: string | null;
  latitude: number | null;
  longitude: number | null;
  mapUrl: string | null;
  coordinatesOnly: boolean;
}

export type SessionStatus =
  | 'COMPLETED'
  | 'ACTIVE'
  | 'MISSING_PUNCH_OUT'
  | 'MISSING_CHECK_IN';

export type AuditFlagCategory =
  | 'POTENTIAL_DUPLICATE'
  | 'OVERLAPPING_SESSION'
  | 'UNUSUALLY_SHORT_SESSION'
  | 'INCOMPLETE_SESSION'
  | 'LOCATION_INCONSISTENCY';

export interface AuditFlag {
  category: AuditFlagCategory;
  reason: string;
}

export interface AttendanceReportSession {
  id: string;
  canonicalEmployeeKey: string;
  employeeName: string;
  employeeId: string;
  email: string;
  department: string;
  designation: string;
  siteName: string;
  checkIn: AttendanceLogInput | null;
  checkOut: AttendanceLogInput | null;
  checkInIso: string | null;
  checkOutIso: string | null;
  checkInDateDisplay: string;
  checkInTimeDisplay: string;
  checkOutDateDisplay: string;
  checkOutTimeDisplay: string;
  checkInLocation: FormattedLocation;
  checkOutLocation: FormattedLocation;
  durationMs: number | null;
  durationDisplay: string;
  status: SessionStatus;
  statusLabel: string;
  statusSubLabel: string;
  auditFlags: AuditFlag[];
}

export type AuditReviewStatusLabel =
  | 'Pending Review'
  | 'Correction Requested'
  | 'Resolved (Admin Corrected)';

export interface AuditReviewItem {
  id: string;
  sessionId: string;
  employeeName: string;
  employeeId: string;
  category: AuditFlagCategory;
  timestamps: string;
  reason: string;
  reviewStatus: AuditReviewStatusLabel;
}

export interface AuditCase {
  caseId: string;
  sessionId: string;
  canonicalEmployeeKey: string;
  employeeName: string;
  employeeId: string;
  dateDisplay: string;
  timestamps: string;
  primaryIssue: string;
  findings: AuditFlag[];
  reviewStatus: AuditReviewStatusLabel;
  sessionRef: AttendanceReportSession;
  correctionRequest?: AttendanceCorrectionRequest | null;
}

export interface DepartmentBreakdownRow {
  department: string;
  uniqueEmployees: number;
  sessions: number;
  completed: number;
  active: number;
  missingPunchOuts: number;
  exceptions: number;
}

export interface SiteBreakdownRow {
  site: string;
  sessions: number;
  uniqueEmployees: number;
  active: number;
  completed: number;
  exceptions: number;
}

export interface DurationAnalysis {
  validCompletedCount: number;
  excludedCount: number;
  totalRecordedMs: number;
  totalRecordedDisplay: string;
  averageCompletedMs: number | null;
  averageCompletedDisplay: string;
  longestSessionMs: number | null;
  longestSessionDisplay: string;
  longestSessionEmployee: string | null;
  shortestValidSessionMs: number | null;
  shortestValidSessionDisplay: string;
  shortestValidSessionEmployee: string | null;
  calculationRule: string;
}

export interface AttendanceReportSummary {
  totalRecords: number;
  rawLogCount: number;
  uniqueEmployees: number;
  completedSessions: number;
  activeSessions: number;
  missingPunchOuts: number;
  missingCheckIns: number;
  attendanceExceptions: number;
  uniqueAuditCases: number;
  totalTechnicalFindings: number;
  pendingReviewCases: number;
  resolvedCases: number;
  cancelledRecordsCount: number;
  multipleSessionEmployees: number;
  totalCompletedDurationMs: number;
  averageCompletedDurationMs: number | null;
}

export interface AttendanceReportResult {
  timezone: string;
  timezoneLabel: string;
  startDateStr: string;
  endDateStr: string;
  sessions: AttendanceReportSession[];
  summary: AttendanceReportSummary;
  durationAnalysis: DurationAnalysis;
  departmentBreakdown: DepartmentBreakdownRow[];
  siteBreakdown: SiteBreakdownRow[];
  auditItems: AuditReviewItem[];
  auditCases: AuditCase[];
  narrative: string;
  keyObservations: string[];
}

const RAW_COORD_REGEX = /^\s*-?\d+(\.\d+)?\s*,\s*-?\d+(\.\d+)?\s*$/;

export function getTimezoneLabel(timeZone: string = DEFAULT_REPORT_TIMEZONE): string {
  if (timeZone === 'Asia/Kolkata') return 'IST (UTC+05:30)';
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      timeZoneName: 'short',
    }).formatToParts(new Date());
    const tzPart = parts.find((p) => p.type === 'timeZoneName')?.value;
    return tzPart ? `${tzPart} (${timeZone})` : timeZone;
  } catch {
    return timeZone;
  }
}

export function toReportDateKey(
  input: any,
  timeZone: string = DEFAULT_REPORT_TIMEZONE
): string {
  const date = parseTimestamp(input);
  if (!date) return '';
  try {
    return date.toLocaleDateString('en-CA', { timeZone });
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

export function formatReportDate(
  input: any,
  timeZone: string = DEFAULT_REPORT_TIMEZONE
): string {
  const date = parseTimestamp(input);
  if (!date) return '-';
  try {
    return date.toLocaleDateString('en-IN', {
      timeZone,
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return date.toDateString();
  }
}

export function formatReportTime(
  input: any,
  timeZone: string = DEFAULT_REPORT_TIMEZONE
): string {
  const date = parseTimestamp(input);
  if (!date) return '-';
  try {
    return date
      .toLocaleTimeString('en-US', {
        timeZone,
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      })
      .replace(/\s+/g, ' ')
      .trim();
  } catch {
    return '-';
  }
}

export function formatReportDuration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || isNaN(ms) || ms < 0) return '-';
  const totalMinutes = Math.floor(ms / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) {
    return `00h ${String(minutes).padStart(2, '0')}m`;
  }
  return `${String(hours).padStart(2, '0')}h ${String(minutes).padStart(2, '0')}m`;
}

export function formatLocationInfo(loc: any): FormattedLocation {
  if (!loc || typeof loc !== 'object') {
    return {
      address: null,
      coordinates: null,
      latitude: null,
      longitude: null,
      mapUrl: null,
      coordinatesOnly: false,
    };
  }

  const hasCoords = isValidCoordinate(loc.latitude, loc.longitude);
  const lat = hasCoords ? Number(loc.latitude) : null;
  const lng = hasCoords ? Number(loc.longitude) : null;
  const coordsStr =
    lat !== null && lng !== null ? `${lat.toFixed(6)}, ${lng.toFixed(6)}` : null;

  const rawAddress = typeof loc.address === 'string' ? loc.address.trim() : '';
  const isPureCoordsAddress = rawAddress ? RAW_COORD_REGEX.test(rawAddress) : false;
  const address =
    rawAddress && !isPureCoordsAddress ? rawAddress : null;

  return {
    address,
    coordinates: coordsStr,
    latitude: lat,
    longitude: lng,
    mapUrl:
      lat !== null && lng !== null
        ? `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`
        : null,
    coordinatesOnly: !address && coordsStr !== null,
  };
}

export interface FilterAttendanceOptions {
  logs: AttendanceLogInput[];
  teamList: EmployeeProfile[];
  startDateStr: string;
  endDateStr: string;
  employeeFilter?: string;
  searchTerm?: string;
  timeZone?: string;
}

export function filterAttendanceLogs({
  logs,
  teamList,
  startDateStr,
  endDateStr,
  employeeFilter = 'All',
  searchTerm = '',
  timeZone = DEFAULT_REPORT_TIMEZONE,
}: FilterAttendanceOptions): AttendanceLogInput[] {
  const searchLower = searchTerm.trim().toLowerCase();
  const selectedEmp =
    employeeFilter && employeeFilter !== 'All'
      ? teamList.find((t) => t.id === employeeFilter || t.employeeId === employeeFilter)
      : null;

  return (logs || [])
    .filter((log) => {
      if (!log || log.isCancelled || log.status === 'CANCELLED') return false;
      const parsed = parseTimestamp(log?.timestamp);
      if (!parsed) return false;

      const logDateKey = toReportDateKey(parsed, timeZone);
      if (!logDateKey || logDateKey < startDateStr || logDateKey > endDateStr) {
        return false;
      }

      const resolved = resolveEmployeeIdentity(log, teamList);

      if (employeeFilter && employeeFilter !== 'All') {
        if (!selectedEmp) return false;
        const empIdMatch =
          Boolean(selectedEmp.employeeId) &&
          (log.employeeId || '').trim().toLowerCase() ===
            selectedEmp.employeeId!.trim().toLowerCase();
        const emailMatch =
          Boolean(selectedEmp.email) &&
          (log.userEmail || '').trim().toLowerCase() ===
            selectedEmp.email!.trim().toLowerCase();
        const resolvedMatch = resolved?.id === selectedEmp.id;
        if (!empIdMatch && !emailMatch && !resolvedMatch) {
          return false;
        }
      }

      if (searchLower) {
        const haystacks = [
          log.userName,
          resolved?.name,
          log.userEmail,
          resolved?.email,
          log.employeeId,
          resolved?.employeeId,
          resolved?.department,
          resolved?.branch,
          log.location?.address,
          log.projectName,
          log.siteName,
        ]
          .filter(Boolean)
          .map((s) => String(s).toLowerCase());

        if (!haystacks.some((h) => h.includes(searchLower))) {
          return false;
        }
      }

      return true;
    })
    .sort((a, b) => {
      const tA = parseTimestamp(a.timestamp)?.getTime() || 0;
      const tB = parseTimestamp(b.timestamp)?.getTime() || 0;
      return tB - tA;
    });
}

export interface BuildReportOptions {
  filteredLogs: AttendanceLogInput[];
  teamList: EmployeeProfile[];
  schedulesList?: any[];
  sessionDocs?: AttendanceSessionRecord[];
  correctionRequests?: AttendanceCorrectionRequest[];
  policy?: Partial<AttendancePolicyConfig>;
  startDateStr: string;
  endDateStr: string;
  timeZone?: string;
  nowMs?: number;
}

export function buildAttendanceReport({
  filteredLogs,
  teamList,
  schedulesList = [],
  sessionDocs = [],
  correctionRequests = [],
  policy: policyOverride,
  startDateStr,
  endDateStr,
  timeZone = DEFAULT_REPORT_TIMEZONE,
  nowMs = Date.now(),
}: BuildReportOptions): AttendanceReportResult {
  const policy: AttendancePolicyConfig = {
    ...DEFAULT_ATTENDANCE_POLICY,
    ...(policyOverride || {}),
  };
  const DUPLICATE_THRESHOLD_MS = policy.duplicateWindowMs;
  const SHORT_SESSION_THRESHOLD_MS = policy.shortSessionThresholdMs;
  const MISSING_PUNCHOUT_AGE_MS = policy.staleOpenSessionHours * 3600_000;
  const LOCATION_DISPLACEMENT_METERS = policy.locationDisplacementMeters;
  const LOCATION_DISPLACEMENT_WINDOW_MS = policy.displacementWindowMs;

  const todayDateKey = toReportDateKey(new Date(nowMs), timeZone);
  const timezoneLabel = getTimezoneLabel(timeZone);

  // Track explicitly soft-cancelled records separately while excluding them from active pairing
  let cancelledRecordsCount = 0;
  const activeFilteredLogs = (filteredLogs || []).filter((log) => {
    if (!log || log.isCancelled || log.status === 'CANCELLED') {
      cancelledRecordsCount++;
      return false;
    }
    return true;
  });

  // Index authoritative sessionDocs and correctionRequests
  const sessionDocById = new Map<string, AttendanceSessionRecord>();
  (sessionDocs || []).forEach((s) => {
    if (s && (s.sessionId || s.id)) {
      sessionDocById.set(s.sessionId || s.id, s);
    }
  });
  const corrBySessionId = new Map<string, AttendanceCorrectionRequest>();
  (correctionRequests || []).forEach((c) => {
    if (!c?.sessionId) return;
    const prev = corrBySessionId.get(c.sessionId);
    if (!prev || (c.requestedAt || '') > (prev.requestedAt || '')) {
      corrBySessionId.set(c.sessionId, c);
    }
  });

  // Group filtered logs by canonical employee identity so pairing never drops records
  // when email is missing or casing differs.
  const groups = new Map<string, { emp: EmployeeProfile | null; logs: AttendanceLogInput[] }>();

  activeFilteredLogs.forEach((log) => {
    const emp = resolveEmployeeIdentity(log, teamList);
    const canonicalKey = (
      emp?.employeeId ||
      emp?.id ||
      log.employeeId ||
      emp?.email ||
      log.userEmail ||
      log.userName ||
      log.id ||
      'unknown'
    )
      .toString()
      .trim()
      .toLowerCase();

    if (!groups.has(canonicalKey)) {
      groups.set(canonicalKey, { emp, logs: [] });
    }
    groups.get(canonicalKey)!.logs.push(log);
  });

  const sessions: AttendanceReportSession[] = [];
  const auditItems: AuditReviewItem[] = [];
  const auditCases: AuditCase[] = [];
  let multipleSessionEmployees = 0;

  const resolveSiteForLog = (
    inLog: AttendanceLogInput | null,
    outLog: AttendanceLogInput | null,
    emp: EmployeeProfile | null,
    dateKey: string
  ): string => {
    const directSite =
      inLog?.geofenceStatus?.assignedProjectName ||
      inLog?.projectName ||
      inLog?.siteName ||
      outLog?.geofenceStatus?.assignedProjectName ||
      outLog?.projectName ||
      outLog?.siteName;
    if (directSite && String(directSite).trim()) {
      return String(directSite).trim();
    }

    if (schedulesList && schedulesList.length > 0 && dateKey) {
      const empIdL = (emp?.employeeId || inLog?.employeeId || outLog?.employeeId || '')
        .trim()
        .toLowerCase();
      const emailL = (emp?.email || inLog?.userEmail || outLog?.userEmail || '')
        .trim()
        .toLowerCase();
      const matchedShift = schedulesList.find((s: any) => {
        if (!s || s.date !== dateKey) return false;
        const sTechId = (s.technicianId || '').trim().toLowerCase();
        const sEmail = (s.technicianEmail || '').trim().toLowerCase();
        return (
          (emp?.id && s.technicianId === emp.id) ||
          (empIdL && sTechId === empIdL) ||
          (emailL && sEmail === emailL)
        );
      });
      if (matchedShift?.projectName) {
        return String(matchedShift.projectName).trim();
      }
    }

    return 'Field / Unspecified';
  };

  const makeSessionObject = (
    canonicalKey: string,
    emp: EmployeeProfile | null,
    checkIn: AttendanceLogInput | null,
    checkOut: AttendanceLogInput | null,
    extraFlags: AuditFlag[] = []
  ): AttendanceReportSession => {
    const primaryLog = checkIn || checkOut!;
    const explicitSid = checkIn?.sessionId || checkOut?.sessionId;
    const rawFallbackSid =
      checkIn && checkOut
        ? `${checkIn.id}--${checkOut.id}`
        : primaryLog.id || `${canonicalKey}-${toReportDateKey(parseTimestamp(primaryLog.timestamp), timeZone)}`;
    const sessionDoc =
      (explicitSid ? sessionDocById.get(explicitSid) : undefined) ||
      sessionDocById.get(rawFallbackSid);

    // Apply auditable admin correction overlay cleanly if present (preserving original checkIn & log metadata)
    const effectiveCheckOut =
      checkOut ||
      (sessionDoc?.adminCorrection?.correctedCheckoutTimestamp
        ? ({
            id: `${rawFallbackSid}-admin-out`,
            type: 'punch_out',
            timestamp: sessionDoc.adminCorrection.correctedCheckoutTimestamp,
            location: sessionDoc.checkOutLocation || checkIn?.location || null,
          } as AttendanceLogInput)
        : null);

    const inDate = checkIn ? parseTimestamp(checkIn.timestamp) : null;
    const outDate = effectiveCheckOut ? parseTimestamp(effectiveCheckOut.timestamp) : null;
    const refDateKey = toReportDateKey(inDate || outDate, timeZone);

    const employeeName =
      emp?.name || checkIn?.userName || effectiveCheckOut?.userName || 'Unknown Employee';
    const employeeId =
      emp?.employeeId || checkIn?.employeeId || effectiveCheckOut?.employeeId || 'N/A';
    const email = emp?.email || checkIn?.userEmail || effectiveCheckOut?.userEmail || '';
    const department =
      emp?.department || emp?.branch || primaryLog.department || 'Unassigned';
    const designation =
      emp?.designation || emp?.role || primaryLog.designation || primaryLog.role || '';
    const siteName = resolveSiteForLog(checkIn, effectiveCheckOut, emp, refDateKey);

    const checkInLocation = formatLocationInfo(checkIn?.location);
    const checkOutLocation = formatLocationInfo(effectiveCheckOut?.location);

    const flags: AuditFlag[] = [...extraFlags];
    let durationMs: number | null = null;
    let status: SessionStatus;
    let statusLabel: string;
    let statusSubLabel = '';

    // Flag anomalous out-of-region or OS-flagged mock coordinates for neutral review (never accuse fraud)
    if (
      (checkInLocation.latitude !== null &&
        checkInLocation.longitude !== null &&
        (!isOperationalIndiaCoordinate(checkInLocation.latitude, checkInLocation.longitude) ||
          Boolean(checkIn?.location?.isMockLocation))) ||
      (checkOutLocation.latitude !== null &&
        checkOutLocation.longitude !== null &&
        (!isOperationalIndiaCoordinate(checkOutLocation.latitude, checkOutLocation.longitude) ||
          Boolean(effectiveCheckOut?.location?.isMockLocation)))
    ) {
      flags.push({
        category: 'LOCATION_INCONSISTENCY',
        reason:
          'Recorded coordinates fall outside operational region or reported by test/mock provider (preserved for location review).',
      });
    }

    if (checkIn && effectiveCheckOut && inDate && outDate) {
      durationMs = outDate.getTime() - inDate.getTime();
      if (durationMs < 0) {
        status = 'COMPLETED';
        statusLabel = 'Completed (Time Check)';
        flags.push({
          category: 'INCOMPLETE_SESSION',
          reason: 'Check-out timestamp precedes check-in timestamp.',
        });
      } else {
        status = 'COMPLETED';
        statusLabel = sessionDoc?.adminCorrection ? 'Completed (Admin Corrected)' : 'Completed';
        if (sessionDoc?.adminCorrection?.correctionReason) {
          statusSubLabel = `Corrected by ${sessionDoc.adminCorrection.correctedByName}: ${sessionDoc.adminCorrection.correctionReason}`;
        }
        if (durationMs < SHORT_SESSION_THRESHOLD_MS) {
          flags.push({
            category: 'UNUSUALLY_SHORT_SESSION',
            reason: `Short session duration (${formatReportDuration(durationMs)}) below ${Math.round(SHORT_SESSION_THRESHOLD_MS / 60_000)}m policy threshold.`,
          });
        }
      }

      // Check location displacement only when both coordinates exist & within short travel window
      if (
        checkInLocation.latitude !== null &&
        checkInLocation.longitude !== null &&
        checkOutLocation.latitude !== null &&
        checkOutLocation.longitude !== null &&
        durationMs >= 0 &&
        durationMs <= LOCATION_DISPLACEMENT_WINDOW_MS
      ) {
        const distMeters = calculateHaversineDistanceMeters(
          checkInLocation.latitude,
          checkInLocation.longitude,
          checkOutLocation.latitude,
          checkOutLocation.longitude
        );
        if (distMeters > LOCATION_DISPLACEMENT_METERS) {
          flags.push({
            category: 'LOCATION_INCONSISTENCY',
            reason: `Check-in and check-out differ by ${(distMeters / 1000).toFixed(1)} km within ${Math.max(1, Math.round(durationMs / 60_000))} mins (requires review).`,
          });
        }
      }
    } else if (checkIn && inDate) {
      const elapsed = nowMs - inDate.getTime();
      const isCurrentDayOpen =
        refDateKey === todayDateKey && elapsed >= 0 && elapsed < MISSING_PUNCHOUT_AGE_MS;

      if (isCurrentDayOpen && extraFlags.length === 0) {
        status = 'ACTIVE';
        statusLabel = 'ACTIVE SESSION';
        statusSubLabel = 'Punch Out Pending';
      } else {
        status = 'MISSING_PUNCH_OUT';
        statusLabel = 'Missing Punch-Out';
        statusSubLabel =
          refDateKey !== todayDateKey
            ? 'Prior shift open without check-out'
            : 'Open > 16h or superseded by next check-in';
        flags.push({
          category: 'INCOMPLETE_SESSION',
          reason: statusSubLabel,
        });
      }
    } else {
      status = 'MISSING_CHECK_IN';
      statusLabel = 'Missing Check-In';
      statusSubLabel = 'Check-out recorded without prior check-in';
      flags.push({
        category: 'INCOMPLETE_SESSION',
        reason: statusSubLabel,
      });
    }

    const sessionId = explicitSid || rawFallbackSid;

    return {
      id: sessionId,
      canonicalEmployeeKey: canonicalKey,
      employeeName,
      employeeId,
      email,
      department,
      designation,
      siteName,
      checkIn,
      checkOut: effectiveCheckOut,
      checkInIso: inDate ? inDate.toISOString() : null,
      checkOutIso: outDate ? outDate.toISOString() : null,
      checkInDateDisplay: inDate ? formatReportDate(inDate, timeZone) : '-',
      checkInTimeDisplay: inDate ? formatReportTime(inDate, timeZone) : '-',
      checkOutDateDisplay: outDate ? formatReportDate(outDate, timeZone) : '-',
      checkOutTimeDisplay: outDate ? formatReportTime(outDate, timeZone) : '-',
      checkInLocation,
      checkOutLocation,
      durationMs,
      durationDisplay:
        status === 'ACTIVE'
          ? 'In Progress'
          : durationMs !== null && durationMs >= 0
          ? formatReportDuration(durationMs)
          : '-',
      status,
      statusLabel,
      statusSubLabel,
      auditFlags: flags,
    };
  };

  groups.forEach(({ emp, logs }, canonicalKey) => {
    const chronological = [...logs].sort((a, b) => {
      const tA = parseTimestamp(a.timestamp)?.getTime() || 0;
      const tB = parseTimestamp(b.timestamp)?.getTime() || 0;
      return tA - tB;
    });

    const empSessions: AttendanceReportSession[] = [];
    let activeIn: AttendanceLogInput | null = null;
    let lastCompletedOutMs: number | null = null;
    let lastPunchInMs: number | null = null;
    let lastPunchOutMs: number | null = null;

    chronological.forEach((log) => {
      const logMs = parseTimestamp(log.timestamp)?.getTime() || 0;

      if (log.type === 'punch_in') {
        const flagsForNext: AuditFlag[] = [];
        if (lastPunchInMs !== null && Math.abs(logMs - lastPunchInMs) <= DUPLICATE_THRESHOLD_MS) {
          flagsForNext.push({
            category: 'POTENTIAL_DUPLICATE',
            reason: 'Repeated check-in submitted within 5 minutes of previous check-in.',
          });
        }
        if (lastCompletedOutMs !== null && logMs < lastCompletedOutMs) {
          flagsForNext.push({
            category: 'OVERLAPPING_SESSION',
            reason: 'Check-in timestamp overlaps prior completed session.',
          });
        }
        if (activeIn) {
          const prevFlags: AuditFlag[] = [];
          const prevInMs = parseTimestamp(activeIn.timestamp)?.getTime() || 0;
          if (Math.abs(logMs - prevInMs) <= DUPLICATE_THRESHOLD_MS) {
            prevFlags.push({
              category: 'POTENTIAL_DUPLICATE',
              reason: 'Followed immediately by another check-in within 5 minutes.',
            });
          } else {
            prevFlags.push({
              category: 'INCOMPLETE_SESSION',
              reason: 'New check-in started before closing previous check-in.',
            });
          }
          empSessions.push(makeSessionObject(canonicalKey, emp, activeIn, null, prevFlags));
        }
        activeIn = log;
        lastPunchInMs = logMs;
        if (flagsForNext.length > 0 && activeIn) {
          (activeIn as any).__pendingFlags = flagsForNext;
        }
      } else if (log.type === 'punch_out') {
        if (activeIn) {
          const pendingFlags: AuditFlag[] = (activeIn as any).__pendingFlags || [];
          delete (activeIn as any).__pendingFlags;
          const session = makeSessionObject(canonicalKey, emp, activeIn, log, pendingFlags);
          empSessions.push(session);
          lastCompletedOutMs = logMs;
          lastPunchOutMs = logMs;
          activeIn = null;
        } else {
          const extra: AuditFlag[] = [];
          if (lastPunchOutMs !== null && Math.abs(logMs - lastPunchOutMs) <= DUPLICATE_THRESHOLD_MS) {
            extra.push({
              category: 'POTENTIAL_DUPLICATE',
              reason: 'Repeated check-out submitted within 5 minutes without check-in.',
            });
          }
          empSessions.push(makeSessionObject(canonicalKey, emp, null, log, extra));
          lastPunchOutMs = logMs;
        }
      }
    });

    if (activeIn) {
      const pendingFlags: AuditFlag[] = (activeIn as any).__pendingFlags || [];
      delete (activeIn as any).__pendingFlags;
      empSessions.push(makeSessionObject(canonicalKey, emp, activeIn, null, pendingFlags));
    }

    const completedOrActiveCount = empSessions.filter(
      (s) => s.status === 'COMPLETED' || s.status === 'ACTIVE'
    ).length;
    if (completedOrActiveCount > 1 && empSessions.every((s) => s.auditFlags.length === 0)) {
      multipleSessionEmployees++;
    }

    empSessions.forEach((sess) => {
      sessions.push(sess);
      if (sess.auditFlags.length === 0) return;

      const tsSummary =
        sess.checkInIso && sess.checkOutIso
          ? `${sess.checkInDateDisplay} ${sess.checkInTimeDisplay} → ${sess.checkOutTimeDisplay}`
          : sess.checkInIso
          ? `In: ${sess.checkInDateDisplay} ${sess.checkInTimeDisplay}`
          : `Out: ${sess.checkOutDateDisplay} ${sess.checkOutTimeDisplay}`;

      const matchedSessDoc = sessionDocById.get(sess.id);
      const matchedCorr = corrBySessionId.get(sess.id) || null;
      const reviewStatus: AuditReviewStatusLabel = matchedSessDoc?.adminCorrection
        ? 'Resolved (Admin Corrected)'
        : matchedCorr?.status === 'PENDING_ADMIN_REVIEW'
        ? 'Correction Requested'
        : 'Pending Review';

      const primaryCategory = sess.auditFlags[0].category;
      const primaryIssueMap: Record<AuditFlagCategory, string> = {
        INCOMPLETE_SESSION: 'Incomplete Session / Missing Checkout',
        POTENTIAL_DUPLICATE: 'Potential Duplicate Punch Sequence',
        OVERLAPPING_SESSION: 'Overlapping Session Timestamps',
        UNUSUALLY_SHORT_SESSION: 'Short Attendance Session Review',
        LOCATION_INCONSISTENCY: 'Location Integrity Review',
      };

      auditCases.push({
        caseId: `case-${sess.id}`,
        sessionId: sess.id,
        canonicalEmployeeKey: sess.canonicalEmployeeKey,
        employeeName: sess.employeeName,
        employeeId: sess.employeeId,
        dateDisplay: sess.checkInDateDisplay !== '-' ? sess.checkInDateDisplay : sess.checkOutDateDisplay,
        timestamps: tsSummary,
        primaryIssue: primaryIssueMap[primaryCategory] || 'Session Review',
        findings: [...sess.auditFlags],
        reviewStatus,
        sessionRef: sess,
        correctionRequest: matchedCorr,
      });

      sess.auditFlags.forEach((flag, idx) => {
        auditItems.push({
          id: `${sess.id}-audit-${idx}`,
          sessionId: sess.id,
          employeeName: sess.employeeName,
          employeeId: sess.employeeId,
          category: flag.category,
          timestamps: tsSummary,
          reason: flag.reason,
          reviewStatus,
        });
      });
    });
  });

  // Sort most recent sessions first consistently across on-screen, PDF, and CSV
  sessions.sort((a, b) => {
    const tA = a.checkInIso || a.checkOutIso || '';
    const tB = b.checkInIso || b.checkOutIso || '';
    return tB.localeCompare(tA);
  });

  // Calculate strict reconciled KPIs directly from `sessions`
  const uniqueEmpSet = new Set<string>();
  let completedSessions = 0;
  let activeSessions = 0;
  let missingPunchOuts = 0;
  let missingCheckIns = 0;
  let attendanceExceptions = 0;
  let totalCompletedDurationMs = 0;
  let validCompletedForAvg = 0;

  const deptMap = new Map<
    string,
    {
      empSet: Set<string>;
      sessions: number;
      completed: number;
      active: number;
      missingPunchOuts: number;
      exceptions: number;
    }
  >();
  const siteMap = new Map<
    string,
    { empSet: Set<string>; sessions: number; active: number; completed: number; exceptions: number }
  >();

  let longestSessionMs: number | null = null;
  let longestSessionEmployee: string | null = null;
  let shortestValidSessionMs: number | null = null;
  let shortestValidSessionEmployee: string | null = null;

  sessions.forEach((s) => {
    uniqueEmpSet.add(s.canonicalEmployeeKey);
    if (s.status === 'COMPLETED') {
      completedSessions++;
      if (s.durationMs !== null && s.durationMs >= 0) {
        totalCompletedDurationMs += s.durationMs;
        validCompletedForAvg++;
        if (longestSessionMs === null || s.durationMs > longestSessionMs) {
          longestSessionMs = s.durationMs;
          longestSessionEmployee = s.employeeName;
        }
        if (shortestValidSessionMs === null || s.durationMs < shortestValidSessionMs) {
          shortestValidSessionMs = s.durationMs;
          shortestValidSessionEmployee = s.employeeName;
        }
      }
    } else if (s.status === 'ACTIVE') {
      activeSessions++;
    } else if (s.status === 'MISSING_PUNCH_OUT') {
      missingPunchOuts++;
    } else if (s.status === 'MISSING_CHECK_IN') {
      missingCheckIns++;
    }

    const hasException = s.auditFlags.length > 0;
    if (hasException) {
      attendanceExceptions++;
    }

    if (!deptMap.has(s.department)) {
      deptMap.set(s.department, {
        empSet: new Set(),
        sessions: 0,
        completed: 0,
        active: 0,
        missingPunchOuts: 0,
        exceptions: 0,
      });
    }
    const dEntry = deptMap.get(s.department)!;
    dEntry.empSet.add(s.canonicalEmployeeKey);
    dEntry.sessions++;
    if (s.status === 'COMPLETED') dEntry.completed++;
    if (s.status === 'ACTIVE') dEntry.active++;
    if (s.status === 'MISSING_PUNCH_OUT') dEntry.missingPunchOuts++;
    if (hasException) dEntry.exceptions++;

    if (!siteMap.has(s.siteName)) {
      siteMap.set(s.siteName, {
        empSet: new Set(),
        sessions: 0,
        active: 0,
        completed: 0,
        exceptions: 0,
      });
    }
    const sEntry = siteMap.get(s.siteName)!;
    sEntry.empSet.add(s.canonicalEmployeeKey);
    sEntry.sessions++;
    if (s.status === 'ACTIVE') sEntry.active++;
    if (s.status === 'COMPLETED') sEntry.completed++;
    if (hasException) sEntry.exceptions++;
  });

  const departmentBreakdown: DepartmentBreakdownRow[] = Array.from(deptMap.entries())
    .map(([department, d]) => ({
      department,
      uniqueEmployees: d.empSet.size,
      sessions: d.sessions,
      completed: d.completed,
      active: d.active,
      missingPunchOuts: d.missingPunchOuts,
      exceptions: d.exceptions,
    }))
    .sort((a, b) => b.sessions - a.sessions);

  const siteBreakdown: SiteBreakdownRow[] = Array.from(siteMap.entries())
    .map(([site, st]) => ({
      site,
      sessions: st.sessions,
      uniqueEmployees: st.empSet.size,
      active: st.active,
      completed: st.completed,
      exceptions: st.exceptions,
    }))
    .sort((a, b) => b.sessions - a.sessions);

  const averageCompletedDurationMs =
    validCompletedForAvg > 0
      ? Math.round(totalCompletedDurationMs / validCompletedForAvg)
      : null;

  const excludedDurationCount = sessions.length - validCompletedForAvg;
  const durationAnalysis: DurationAnalysis = {
    validCompletedCount: validCompletedForAvg,
    excludedCount: excludedDurationCount,
    totalRecordedMs: totalCompletedDurationMs,
    totalRecordedDisplay:
      validCompletedForAvg > 0 ? formatReportDuration(totalCompletedDurationMs) : '-',
    averageCompletedMs: averageCompletedDurationMs,
    averageCompletedDisplay:
      averageCompletedDurationMs !== null ? formatReportDuration(averageCompletedDurationMs) : '-',
    longestSessionMs,
    longestSessionDisplay:
      longestSessionMs !== null ? formatReportDuration(longestSessionMs) : '-',
    longestSessionEmployee,
    shortestValidSessionMs,
    shortestValidSessionDisplay:
      shortestValidSessionMs !== null ? formatReportDuration(shortestValidSessionMs) : '-',
    shortestValidSessionEmployee,
    calculationRule:
      validCompletedForAvg > 0
        ? `Calculated strictly from ${validCompletedForAvg} verified completed session(s) with non-negative duration. ${excludedDurationCount} active, missing punch-out, or incomplete record(s) excluded.`
        : 'No verified completed sessions with valid duration exist in this dataset. Active and incomplete records are excluded.',
  };

  const resolvedCasesCount = auditCases.filter((c) => c.reviewStatus === 'Resolved (Admin Corrected)').length;
  const pendingReviewCasesCount = auditCases.length - resolvedCasesCount;

  const summary: AttendanceReportSummary = {
    totalRecords: sessions.length,
    rawLogCount: activeFilteredLogs.length,
    uniqueEmployees: uniqueEmpSet.size,
    completedSessions,
    activeSessions,
    missingPunchOuts,
    missingCheckIns,
    attendanceExceptions,
    uniqueAuditCases: auditCases.length,
    totalTechnicalFindings: auditItems.length,
    pendingReviewCases: pendingReviewCasesCount,
    resolvedCases: resolvedCasesCount,
    cancelledRecordsCount,
    multipleSessionEmployees,
    totalCompletedDurationMs,
    averageCompletedDurationMs,
  };

  let narrative: string;
  const keyObservations: string[] = [];

  if (summary.totalRecords === 0) {
    narrative = `No attendance records matched the selected reporting period (${startDateStr} to ${endDateStr}) and active filters.`;
  } else {
    const exceptionSentence =
      summary.attendanceExceptions === 0
        ? 'No data-quality or attendance policy exceptions were detected.'
        : `${summary.attendanceExceptions} record${summary.attendanceExceptions === 1 ? '' : 's'} require${summary.attendanceExceptions === 1 ? 's' : ''} review (${auditItems.length} audit item${auditItems.length === 1 ? '' : 's'}).`;
    const missingPart =
      summary.missingPunchOuts > 0
        ? `, and ${summary.missingPunchOuts} session${summary.missingPunchOuts === 1 ? ' has' : 's have'} a missing punch-out`
        : '';
    narrative = `The report contains ${summary.totalRecords} attendance record${summary.totalRecords === 1 ? '' : 's'} across ${summary.uniqueEmployees} unique employee${summary.uniqueEmployees === 1 ? '' : 's'}. ${summary.completedSessions} session${summary.completedSessions === 1 ? ' has' : 's have'} been completed, while ${summary.activeSessions} session${summary.activeSessions === 1 ? ' remains' : 's remain'} active${missingPart}. ${exceptionSentence}`;

    if (siteBreakdown.length > 0) {
      const topSite = siteBreakdown[0];
      const topPct = Math.round((topSite.sessions / summary.totalRecords) * 100);
      keyObservations.push(
        `Highest site activity occurred at ${topSite.site} with ${topSite.sessions} attendance record(s) (${topPct}% of total) across ${topSite.uniqueEmployees} employee(s).`
      );
    }
    if (departmentBreakdown.length > 1) {
      const topDept = departmentBreakdown[0];
      keyObservations.push(
        `${topDept.department} recorded the largest departmental share with ${topDept.sessions} session(s) across ${topDept.uniqueEmployees} employee(s).`
      );
    }
    if (summary.activeSessions > 0) {
      keyObservations.push(
        `${summary.activeSessions} session(s) remain active with punch-out pending as of report generation.`
      );
    }
    if (summary.missingPunchOuts > 0) {
      keyObservations.push(
        `${summary.missingPunchOuts} session(s) from prior shifts or exceeding 16 hours lack a recorded punch-out and are excluded from completed duration totals.`
      );
    }
    if (summary.multipleSessionEmployees > 0) {
      keyObservations.push(
        `${summary.multipleSessionEmployees} employee(s) recorded multiple legitimate non-overlapping work sessions during this period.`
      );
    }
    if (validCompletedForAvg > 0) {
      keyObservations.push(
        `Verified completed work totals ${durationAnalysis.totalRecordedDisplay} across ${validCompletedForAvg} session(s), averaging ${durationAnalysis.averageCompletedDisplay} per completed session.`
      );
    }
    keyObservations.push(exceptionSentence);
  }

  return {
    timezone: timeZone,
    timezoneLabel,
    startDateStr,
    endDateStr,
    sessions,
    summary,
    durationAnalysis,
    departmentBreakdown,
    siteBreakdown,
    auditItems,
    auditCases,
    narrative,
    keyObservations,
  };
}

function escapeCsvField(val: string): string {
  const safe = String(val ?? '').replace(/"/g, '""');
  return `"${safe}"`;
}

export function buildAttendanceCsvContent(report: AttendanceReportResult): string {
  const headers = [
    'Employee',
    'Employee ID',
    'Email',
    'Department',
    'Designation',
    'Site',
    'Check-In Date',
    'Check-In Time',
    'Check-In Location',
    'Check-In Coordinates',
    'Check-Out Date',
    'Check-Out Time',
    'Check-Out Location',
    'Check-Out Coordinates',
    'Duration',
    'Session Status',
    'Timezone',
    'Review Flags',
  ];

  const rows = report.sessions.map((s) => {
    const checkInLocText =
      s.checkInLocation.address ||
      (s.checkInLocation.coordinates ? `Coordinates: ${s.checkInLocation.coordinates}` : '-');
    const checkOutLocText =
      s.checkOutLocation.address ||
      (s.checkOutLocation.coordinates ? `Coordinates: ${s.checkOutLocation.coordinates}` : '-');
    const statusText = s.statusSubLabel
      ? `${s.statusLabel} (${s.statusSubLabel})`
      : s.statusLabel;
    const flagsText = s.auditFlags.map((f) => f.reason).join('; ');

    return [
      escapeCsvField(s.employeeName),
      escapeCsvField(s.employeeId),
      escapeCsvField(s.email),
      escapeCsvField(s.department),
      escapeCsvField(s.designation || '-'),
      escapeCsvField(s.siteName),
      escapeCsvField(s.checkInDateDisplay),
      escapeCsvField(s.checkInTimeDisplay),
      escapeCsvField(checkInLocText),
      escapeCsvField(s.checkInLocation.coordinates || '-'),
      escapeCsvField(s.checkOut ? s.checkOutDateDisplay : s.checkIn ? 'ACTIVE SESSION' : '-'),
      escapeCsvField(s.checkOut ? s.checkOutTimeDisplay : s.checkIn ? 'Punch Out Pending' : '-'),
      escapeCsvField(checkOutLocText),
      escapeCsvField(s.checkOutLocation.coordinates || '-'),
      escapeCsvField(s.durationDisplay),
      escapeCsvField(statusText),
      escapeCsvField(report.timezoneLabel),
      escapeCsvField(flagsText),
    ].join(',');
  });

  return [headers.join(','), ...rows].join('\n');
}

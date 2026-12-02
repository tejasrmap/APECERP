/**
 * APEC ERP — Authoritative Attendance Calendar Engine
 *
 * Derives daily and monthly attendance calendar cells strictly from authoritative
 * attendance logs, attendance_sessions, correction requests, leaves, schedules,
 * holidays, and pending sync operations. Never duplicates or invents data.
 */

import {
  AttendanceCorrectionRequest,
  AttendanceHoliday,
  AttendanceSessionRecord,
  AttendanceSource,
  CalendarDayRecord,
  CalendarDayStatus,
  CalendarMonthSummary,
  PendingAttendanceOperation,
} from '../types/attendance';
import {
  buildEmployeeSessions,
  BUSINESS_TIMEZONE,
  resolveCanonicalEmployeeKey,
  toBusinessDateKey,
} from './attendanceSessionEngine';
import { formatReportDuration } from './attendanceReportEngine';
import { parseTimestamp } from './liveTrackingService';

export function formatCalendarDurationAccurate(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '00h 00m';
  const totalSeconds = Math.floor(ms / 1000);
  if (totalSeconds > 0 && totalSeconds < 60) {
    return `${totalSeconds}s`;
  }
  return formatReportDuration(ms);
}

/**
 * Generates all YYYY-MM-DD strings across a full calendar month grid (including leading/trailing week days).
 */
export function getMonthCalendarDates(year: number, monthIndex0: number): Array<{
  date: string;
  dayOfMonth: number;
  isCurrentMonth: boolean;
}> {
  const firstOfMonth = new Date(Date.UTC(year, monthIndex0, 1));
  const startDow = firstOfMonth.getUTCDay(); // 0=Sun..6=Sat
  const daysInMonth = new Date(Date.UTC(year, monthIndex0 + 1, 0)).getUTCDate();

  const cells: Array<{ date: string; dayOfMonth: number; isCurrentMonth: boolean }> = [];
  const startCell = new Date(Date.UTC(year, monthIndex0, 1 - startDow));

  const totalCells = Math.ceil((startDow + daysInMonth) / 7) * 7;
  for (let i = 0; i < totalCells; i++) {
    const d = new Date(startCell.getTime() + i * 86_400_000);
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, '0');
    const day = d.getUTCDate();
    cells.push({
      date: `${y}-${m}-${day.toString().padStart(2, '0')}`,
      dayOfMonth: day,
      isCurrentMonth: d.getUTCFullYear() === year && d.getUTCMonth() === monthIndex0,
    });
  }
  return cells;
}

export interface BuildEmployeeCalendarInput {
  employee: any;
  year: number;
  monthIndex0: number;
  logs: any[];
  sessionDocs?: AttendanceSessionRecord[];
  correctionRequests?: AttendanceCorrectionRequest[];
  leaves?: any[];
  schedules?: any[];
  holidays?: AttendanceHoliday[];
  pendingOperations?: PendingAttendanceOperation[];
  nowMs?: number;
  timeZone?: string;
  lateGraceMinutes?: number;
  halfDayThresholdMinutes?: number;
  weeklyOffDays?: number[]; // e.g. [0] = Sunday
}

export function buildEmployeeMonthlyCalendar(input: BuildEmployeeCalendarInput): {
  days: CalendarDayRecord[];
  summary: CalendarMonthSummary;
  weeklySummaries: Array<{
    weekLabel: string;
    workedDisplay: string;
    workedMs: number;
    presentCount: number;
    issueCount: number;
  }>;
} {
  const {
    employee,
    year,
    monthIndex0,
    logs,
    sessionDocs = [],
    correctionRequests = [],
    leaves = [],
    schedules = [],
    holidays = [],
    pendingOperations = [],
    nowMs = Date.now(),
    timeZone = BUSINESS_TIMEZONE,
    lateGraceMinutes = 15,
    halfDayThresholdMinutes = 240, // < 4 hours counts as HALF_DAY on completed full workday
    weeklyOffDays = [0],
  } = input;

  const todayKey = toBusinessDateKey(new Date(nowMs), timeZone);
  const canonicalKey = resolveCanonicalEmployeeKey(employee);
  const empIdL = String(employee?.employeeId || '').trim().toLowerCase();
  const empEmailL = String(employee?.email || employee?.userEmail || '').trim().toLowerCase();

  // Build authoritative sessions cleanly (overnight sessions belong to their checkIn date!)
  const sessions = buildEmployeeSessions({
    employee,
    logs,
    sessionDocs,
    correctionRequests,
    nowMs,
    timeZone,
  });

  const sessionsByDate = new Map<string, AttendanceSessionRecord[]>();
  sessions.forEach((s) => {
    if (s.status === 'CANCELLED') return;
    const dKey = s.date || toBusinessDateKey(s.checkInTimestamp || s.checkOutTimestamp, timeZone);
    if (!dKey) return;
    if (!sessionsByDate.has(dKey)) sessionsByDate.set(dKey, []);
    sessionsByDate.get(dKey)!.push(s);
  });

  const pendingByDate = new Map<string, PendingAttendanceOperation[]>();
  pendingOperations.forEach((op) => {
    if (op.status !== 'PENDING_SYNC' && op.status !== 'SYNCING') return;
    if (op.canonicalEmployeeKey !== canonicalKey) return;
    const dKey = op.date || toBusinessDateKey(op.capturedAtIso, timeZone);
    if (!pendingByDate.has(dKey)) pendingByDate.set(dKey, []);
    pendingByDate.get(dKey)!.push(op);
  });

  const holidayMap = new Map<string, AttendanceHoliday>();
  holidays.forEach((h) => {
    if (h?.date) holidayMap.set(h.date, h);
  });

  const corrSessionSet = new Set<string>(
    correctionRequests.map((c) => c.sessionId).filter(Boolean)
  );

  const gridCells = getMonthCalendarDates(year, monthIndex0);
  const monthKey = `${year}-${String(monthIndex0 + 1).padStart(2, '0')}`;

  const summary: CalendarMonthSummary = {
    monthKey,
    presentDays: 0,
    lateDays: 0,
    halfDays: 0,
    absentDays: 0,
    leaveDays: 0,
    holidayDays: 0,
    weeklyOffDays: 0,
    incompleteDays: 0,
    reviewDays: 0,
    pendingSyncDays: 0,
    totalWorkedMs: 0,
    totalWorkedDisplay: '00h 00m',
  };

  const days: CalendarDayRecord[] = gridCells.map((cell) => {
    const dateKey = cell.date;
    const dow = new Date(`${dateKey}T12:00:00Z`).getUTCDay();
    const daySessions = (sessionsByDate.get(dateKey) || []).sort((a, b) =>
      (a.checkInTimestamp || '').localeCompare(b.checkInTimestamp || '')
    );
    const dayPending = pendingByDate.get(dateKey) || [];
    const holiday = holidayMap.get(dateKey) || null;

    // Match schedule for day
    const daySchedule = schedules.find(
      (sh) =>
        sh?.date === dateKey &&
        ((employee?.id && sh.technicianId === employee.id) ||
          (empIdL && String(sh.technicianId || '').toLowerCase() === empIdL) ||
          (empEmailL && String(sh.technicianEmail || '').toLowerCase() === empEmailL))
    );

    // Match approved leave overlapping day
    const dayLeave = leaves.find((lv) => {
      if (!lv || lv.status !== 'Approved') return false;
      const matchEmp =
        (empIdL &&
          (String(lv.employeeId || '').toLowerCase() === empIdL ||
            String(lv.employeeCode || '').toLowerCase() === empIdL)) ||
        (empEmailL && String(lv.employeeEmail || '').toLowerCase() === empEmailL);
      if (!matchEmp) return false;
      const startKey = String(lv.startDate || '').slice(0, 10);
      const endKey = String(lv.endDate || '').slice(0, 10);
      return startKey && endKey && dateKey >= startKey && dateKey <= endKey;
    });

    const firstIn = daySessions.find((s) => s.checkInTimestamp)?.checkInTimestamp || null;
    const lastOut =
      [...daySessions].reverse().find((s) => s.checkOutTimestamp)?.checkOutTimestamp || null;

    // Accurate duration summing all completed / admin-corrected sessions (never round 1m to 0!)
    const totalDurationMs = daySessions.reduce((acc, s) => {
      if (s.durationMs !== null && s.durationMs > 0) return acc + s.durationMs;
      if (s.status === 'CLOCKED_IN' && s.checkInTimestamp && dateKey === todayKey) {
        return acc + Math.max(0, nowMs - (parseTimestamp(s.checkInTimestamp)?.getTime() || nowMs));
      }
      return acc;
    }, 0);

    const hasPendingSync = dayPending.length > 0;
    const hasIncomplete = daySessions.some(
      (s) =>
        s.status === 'CHECKOUT_PENDING' ||
        s.status === 'INTERRUPTED' ||
        (Boolean(s.checkInTimestamp) && !s.checkOutTimestamp && dateKey < todayKey)
    );
    const hasReview = daySessions.some((s) => s.status === 'REQUIRES_REVIEW' || s.requiresReview);
    const hasCorrection = daySessions.some(
      (s) => Boolean(s.adminCorrection) || corrSessionSet.has(s.sessionId)
    );

    // Determine authoritative day status
    let status: CalendarDayStatus = 'ABSENT';
    if (hasPendingSync && daySessions.length === 0) {
      status = 'PENDING_SYNC';
    } else if (daySessions.length > 0) {
      if (hasIncomplete) {
        status = 'INCOMPLETE';
      } else if (hasReview) {
        status = 'REQUIRES_REVIEW';
      } else {
        // Check late arrival if assigned shift start is known
        let isLate = false;
        if (daySchedule?.time && firstIn) {
          const startPart = daySchedule.time.split('-')[0]?.trim() || '09:00';
          const [h = '09', m = '00'] = startPart.split(':');
          const scheduledStartMs = new Date(
            `${dateKey}T${h.padStart(2, '0')}:${m.padStart(2, '0')}:00+05:30`
          ).getTime();
          const inMs = parseTimestamp(firstIn)?.getTime() || 0;
          if (scheduledStartMs && inMs > scheduledStartMs + lateGraceMinutes * 60_000) {
            isLate = true;
          }
        }

        const isActiveNow = daySessions.some((s) => s.status === 'CLOCKED_IN' && dateKey === todayKey);
        const totalMins = totalDurationMs / 60_000;

        if (!isActiveNow && totalDurationMs > 0 && totalMins < halfDayThresholdMinutes && lastOut) {
          status = 'HALF_DAY';
        } else if (isLate) {
          status = 'LATE';
        } else {
          status = 'PRESENT';
        }
      }
    } else if (dayLeave) {
      status = 'ON_LEAVE';
    } else if (holiday) {
      status = 'HOLIDAY';
    } else if (weeklyOffDays.includes(dow)) {
      status = 'WEEKLY_OFF';
    } else if (dateKey > todayKey) {
      status = 'UPCOMING';
    } else {
      status = 'ABSENT';
    }

    const labelMap: Record<CalendarDayStatus, string> = {
      PRESENT: 'Present',
      LATE: 'Late Arrival',
      HALF_DAY: 'Half Day',
      ABSENT: 'Absent',
      ON_LEAVE: `On Leave (${dayLeave?.leaveType || 'Approved'})`,
      HOLIDAY: holiday?.name || 'Company Holiday',
      WEEKLY_OFF: 'Weekly Off',
      PENDING_SYNC: 'Pending Sync',
      INCOMPLETE: 'Incomplete / Missing Punch-Out',
      REQUIRES_REVIEW: 'Requires Review',
      UPCOMING: 'Scheduled / Upcoming',
    };

    if (cell.isCurrentMonth) {
      summary.totalWorkedMs += totalDurationMs;
      switch (status) {
        case 'PRESENT':
          summary.presentDays++;
          break;
        case 'LATE':
          summary.lateDays++;
          break;
        case 'HALF_DAY':
          summary.halfDays++;
          break;
        case 'ABSENT':
          summary.absentDays++;
          break;
        case 'ON_LEAVE':
          summary.leaveDays++;
          break;
        case 'HOLIDAY':
          summary.holidayDays++;
          break;
        case 'WEEKLY_OFF':
          summary.weeklyOffDays++;
          break;
        case 'INCOMPLETE':
          summary.incompleteDays++;
          break;
        case 'REQUIRES_REVIEW':
          summary.reviewDays++;
          break;
        case 'PENDING_SYNC':
          summary.pendingSyncDays++;
          break;
      }
    }

    const firstSess = daySessions[0];
    const primarySource: AttendanceSource | null = firstSess?.attendanceSource || (firstSess ? 'MANUAL' : null);
    const gpsSummary = firstSess?.checkInLocation
      ? firstSess.checkInLocation.isOutsideOperationalRegion
        ? 'Outside Operational Region (Flagged)'
        : `${firstSess.checkInLocation.latitude.toFixed(4)}, ${firstSess.checkInLocation.longitude.toFixed(4)}`
      : null;
    const faceStatusSummary = firstSess?.faceVerification
      ? firstSess.faceVerification.method === 'BIOMETRIC_FACE_LIVENESS'
        ? `Biometric Liveness Passed (${Math.round((firstSess.faceVerification.confidence || 0) * 100)}%)`
        : `Authorized Alternative (${firstSess.faceVerification.fallbackReason || 'Fallback'})`
      : null;
    const qrSummary = firstSess?.qrVerification
      ? `Verified QR: ${firstSess.qrVerification.locationName || firstSess.qrVerification.siteName}`
      : null;

    return {
      date: dateKey,
      dayOfMonth: cell.dayOfMonth,
      isCurrentMonth: cell.isCurrentMonth,
      status,
      statusLabel: labelMap[status],
      assignedShiftText: daySchedule?.time || null,
      assignedProjectName: daySchedule?.projectName || firstSess?.geofenceStatus?.assignedProjectName || null,
      firstPunchInIso: firstIn,
      lastPunchOutIso: lastOut,
      totalDurationMs,
      durationDisplay: totalDurationMs > 0 ? formatCalendarDurationAccurate(totalDurationMs) : '-',
      sessions: daySessions,
      leaveInfo: dayLeave ? { leaveType: dayLeave.leaveType, status: dayLeave.status } : null,
      holidayName: holiday?.name || null,
      hasCorrection,
      hasPendingSync,
      primarySource,
      gpsSummary,
      faceStatusSummary,
      qrSummary,
    };
  });

  summary.totalWorkedDisplay = formatCalendarDurationAccurate(summary.totalWorkedMs);

  // Weekly summaries for month grid rows
  const weeklySummaries: Array<{
    weekLabel: string;
    workedDisplay: string;
    workedMs: number;
    presentCount: number;
    issueCount: number;
  }> = [];

  for (let i = 0; i < days.length; i += 7) {
    const slice = days.slice(i, i + 7).filter((d) => d.isCurrentMonth);
    if (slice.length === 0) continue;
    const weekNum = weeklySummaries.length + 1;
    const workedMs = slice.reduce((acc, d) => acc + d.totalDurationMs, 0);
    const presentCount = slice.filter(
      (d) => d.status === 'PRESENT' || d.status === 'LATE' || d.status === 'HALF_DAY'
    ).length;
    const issueCount = slice.filter(
      (d) =>
        d.status === 'INCOMPLETE' ||
        d.status === 'REQUIRES_REVIEW' ||
        d.status === 'PENDING_SYNC'
    ).length;
    weeklySummaries.push({
      weekLabel: `Week ${weekNum}`,
      workedMs,
      workedDisplay: formatCalendarDurationAccurate(workedMs),
      presentCount,
      issueCount,
    });
  }

  return { days, summary, weeklySummaries };
}

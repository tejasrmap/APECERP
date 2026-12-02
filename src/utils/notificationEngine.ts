/**
 * APEC ERP — Attendance Notifications & Smart Reminder Engine
 *
 * Pure deterministic logic for reminder timing (including night shifts & configurable
 * business timezones), notification deduplication keys, quiet hours, and role filtering.
 */

import {
  AttendanceNotification,
  AttendanceSessionRecord,
  EmployeeNotificationPreferences,
  ShiftReminderConfig,
} from '../types/attendance';
import { BUSINESS_TIMEZONE, resolveCanonicalEmployeeKey, toBusinessDateKey } from './attendanceSessionEngine';

export const DEFAULT_REMINDER_CONFIG: ShiftReminderConfig = {
  beforeShiftMinutes: 15,
  lateGraceMinutes: 15,
  beforeEndMinutes: 15,
  missedPunchOutMinutes: 20,
  managerEscalationMinutes: 45,
  businessTimezone: BUSINESS_TIMEZONE,
};

export function createDefaultNotificationPreferences(
  canonicalEmployeeKey: string,
  employeeEmail: string
): EmployeeNotificationPreferences {
  return {
    canonicalEmployeeKey,
    employeeEmail,
    pushEnabled: true,
    inAppEnabled: true,
    emailEnabled: false,
    remindBeforeShiftMinutes: 15,
    remindBeforeShiftEndMinutes: 15,
    quietHoursEnabled: false,
    quietHoursStart: '22:00',
    quietHoursEnd: '06:00',
    enabledCategories: {
      SHIFT_REMINDER: true,
      PUNCH_IN: true,
      PUNCH_OUT: true,
      EXCEPTION: true,
    },
  };
}

export function buildNotificationDedupKey(params: {
  recipientKey: string;
  category: string;
  contextId: string;
}): string {
  const safeEmp = params.recipientKey.replace(/[^a-z0-9_-]/gi, '_');
  const safeCtx = params.contextId.replace(/[^a-z0-9_-]/gi, '_');
  return `${safeEmp}__${params.category}__${safeCtx}`.toLowerCase();
}

/**
 * Evaluates quiet hours (including midnight wrap-around e.g. 22:00 to 06:00).
 * CRITICAL attendance policy notifications bypass quiet hours cleanly.
 */
export function isWithinQuietHours(
  nowDate: Date,
  prefs: EmployeeNotificationPreferences | null | undefined,
  timeZone: string = BUSINESS_TIMEZONE
): boolean {
  if (!prefs || !prefs.quietHoursEnabled) return false;

  const hhmm = nowDate
    .toLocaleTimeString('en-GB', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    })
    .slice(0, 5);

  const toMin = (s: string) => {
    const [h, m] = s.split(':').map(Number);
    return (h || 0) * 60 + (m || 0);
  };

  const cur = toMin(hhmm);
  const start = toMin(prefs.quietHoursStart || '22:00');
  const end = toMin(prefs.quietHoursEnd || '06:00');

  if (start <= end) {
    return cur >= start && cur < end;
  }
  return cur >= start || cur < end;
}

export function shouldDeliverPushForPreferences(params: {
  priority: 'INFO' | 'IMPORTANT' | 'CRITICAL';
  category: string;
  prefs: EmployeeNotificationPreferences | null | undefined;
  nowDate?: Date;
  timeZone?: string;
}): { deliverPush: boolean; deliverInApp: boolean; reason: string } {
  const { priority, category, prefs, nowDate = new Date(), timeZone = BUSINESS_TIMEZONE } = params;

  // Company operational policy: CRITICAL notifications cannot be silenced
  if (priority === 'CRITICAL') {
    return {
      deliverPush: true,
      deliverInApp: true,
      reason: 'CRITICAL policy notification bypasses mute/quiet hours.',
    };
  }

  if (!prefs) {
    return { deliverPush: true, deliverInApp: true, reason: 'Default preferences active.' };
  }

  const catKey = category as keyof EmployeeNotificationPreferences['enabledCategories'];
  if (catKey in prefs.enabledCategories && prefs.enabledCategories[catKey] === false) {
    return {
      deliverPush: false,
      deliverInApp: prefs.inAppEnabled,
      reason: 'Category disabled in user preferences.',
    };
  }

  if (isWithinQuietHours(nowDate, prefs, timeZone)) {
    return {
      deliverPush: false,
      deliverInApp: prefs.inAppEnabled,
      reason: 'Suppressed push delivery during employee quiet hours.',
    };
  }

  return {
    deliverPush: prefs.pushEnabled,
    deliverInApp: prefs.inAppEnabled,
    reason: 'Delivered per employee preferences.',
  };
}

/**
 * Parses a shift date (`YYYY-MM-DD`) and time range (`"09:00 - 18:00"` or night shift `"22:00 - 06:00"`)
 * into exact epoch timestamps in the configured timezone offset (+05:30 default for IST).
 */
export function parseShiftWindowMs(
  dateStr: string,
  timeRangeStr: string,
  timeZone: string = BUSINESS_TIMEZONE
): { startMs: number; endMs: number; isOvernight: boolean } | null {
  if (!dateStr || !timeRangeStr) return null;
  const parts = timeRangeStr.split('-').map((p) => p.trim());
  if (parts.length !== 2) return null;

  const padTime = (t: string) => {
    const [h = '09', m = '00'] = t.split(':');
    return `${String(Number(h) || 0).padStart(2, '0')}:${String(Number(m) || 0).padStart(2, '0')}`;
  };

  const tzOffset = timeZone === 'Asia/Kolkata' ? '+05:30' : 'Z';
  const startMs = new Date(`${dateStr}T${padTime(parts[0])}:00${tzOffset}`).getTime();
  let endMs = new Date(`${dateStr}T${padTime(parts[1])}:00${tzOffset}`).getTime();
  if (isNaN(startMs) || isNaN(endMs)) return null;

  let isOvernight = false;
  if (endMs <= startMs) {
    endMs += 24 * 3600_000;
    isOvernight = true;
  }
  return { startMs, endMs, isOvernight };
}

export interface EvaluatedReminderEvent {
  dedupKey: string;
  recipientKey: string;
  recipientEmail: string;
  employeeName: string;
  targetRole: 'EMPLOYEE' | 'MANAGER';
  category: 'SHIFT_REMINDER' | 'PUNCH_OUT' | 'EXCEPTION' | 'MANAGER_ESCALATION';
  priority: 'INFO' | 'IMPORTANT' | 'CRITICAL';
  title: string;
  message: string;
  deepLink: string;
  shiftDate: string;
  sessionId?: string | null;
}

/**
 * Evaluates smart shift reminders & manager escalations accurately across daytime & overnight shifts.
 */
export function evaluateShiftReminders(params: {
  shifts: any[];
  sessions: AttendanceSessionRecord[];
  nowMs?: number;
  config?: ShiftReminderConfig;
}): EvaluatedReminderEvent[] {
  const { shifts, sessions, nowMs = Date.now(), config = DEFAULT_REMINDER_CONFIG } = params;
  const events: EvaluatedReminderEvent[] = [];

  for (const sh of shifts || []) {
    if (!sh || !sh.date) continue;
    const win = parseShiftWindowMs(sh.date, sh.time || '09:00 - 18:00', config.businessTimezone);
    if (!win) continue;

    const empKey = resolveCanonicalEmployeeKey({
      employeeId: sh.technicianEmployeeId,
      email: sh.technicianEmail,
      id: sh.technicianId,
    });
    const empEmail = String(sh.technicianEmail || '').toLowerCase();
    const empName = sh.technicianName || 'Employee';

    const matchedSession = sessions.find(
      (s) =>
        s.status !== 'CANCELLED' &&
        (s.date === sh.date || toBusinessDateKey(s.checkInTimestamp, config.businessTimezone) === sh.date) &&
        (s.canonicalEmployeeKey === empKey ||
          (empEmail && s.userEmail?.toLowerCase() === empEmail))
    );

    const minsUntilStart = (win.startMs - nowMs) / 60_000;
    const minsAfterStart = (nowMs - win.startMs) / 60_000;
    const minsUntilEnd = (win.endMs - nowMs) / 60_000;
    const minsAfterEnd = (nowMs - win.endMs) / 60_000;

    if (!matchedSession) {
      if (minsUntilStart > 0 && minsUntilStart <= config.beforeShiftMinutes) {
        events.push({
          dedupKey: buildNotificationDedupKey({
            recipientKey: empKey,
            category: 'UPCOMING_SHIFT',
            contextId: sh.id || sh.date,
          }),
          recipientKey: empKey,
          recipientEmail: empEmail,
          employeeName: empName,
          targetRole: 'EMPLOYEE',
          category: 'SHIFT_REMINDER',
          priority: 'INFO',
          title: 'Upcoming Shift Reminder',
          message: `Your shift at ${sh.projectName || 'assigned site'} starts soon (${sh.time}).`,
          deepLink: '/dashboard/attendance',
          shiftDate: sh.date,
        });
      } else if (minsAfterStart >= config.lateGraceMinutes && nowMs < win.endMs) {
        events.push({
          dedupKey: buildNotificationDedupKey({
            recipientKey: empKey,
            category: 'LATE_NO_PUNCH_IN',
            contextId: sh.id || sh.date,
          }),
          recipientKey: empKey,
          recipientEmail: empEmail,
          employeeName: empName,
          targetRole: 'EMPLOYEE',
          category: 'EXCEPTION',
          priority: 'CRITICAL',
          title: 'Shift Started — No Check-In Recorded',
          message: `Your shift (${sh.time}) at ${sh.projectName || 'site'} began over ${config.lateGraceMinutes}m ago without a check-in.`,
          deepLink: '/dashboard/attendance',
          shiftDate: sh.date,
        });
      }

      if (minsAfterStart >= config.managerEscalationMinutes && nowMs < win.endMs) {
        events.push({
          dedupKey: buildNotificationDedupKey({
            recipientKey: 'managers',
            category: 'MANAGER_NO_CHECKIN',
            contextId: `${empKey}_${sh.date}`,
          }),
          recipientKey: 'managers',
          recipientEmail: '',
          employeeName: empName,
          targetRole: 'MANAGER',
          category: 'MANAGER_ESCALATION',
          priority: 'IMPORTANT',
          title: `Missing Check-In: ${empName}`,
          message: `${empName} has not checked in for ${sh.projectName || 'scheduled shift'} (${sh.time}) after grace window.`,
          deepLink: '/dashboard/attendance-calendar',
          shiftDate: sh.date,
        });
      }
    } else if (!matchedSession.checkOutTimestamp) {
      if (minsUntilEnd > 0 && minsUntilEnd <= config.beforeEndMinutes) {
        events.push({
          dedupKey: buildNotificationDedupKey({
            recipientKey: empKey,
            category: 'SHIFT_ENDING_SOON',
            contextId: matchedSession.sessionId,
          }),
          recipientKey: empKey,
          recipientEmail: empEmail,
          employeeName: empName,
          targetRole: 'EMPLOYEE',
          category: 'PUNCH_OUT',
          priority: 'IMPORTANT',
          title: 'Shift Ending Soon — Remember to Punch Out',
          message: `Your shift ends soon (${sh.time}). Complete checkout before leaving site.`,
          deepLink: '/dashboard/attendance',
          shiftDate: sh.date,
          sessionId: matchedSession.sessionId,
        });
      } else if (minsAfterEnd >= config.missedPunchOutMinutes) {
        events.push({
          dedupKey: buildNotificationDedupKey({
            recipientKey: empKey,
            category: 'MISSED_PUNCH_OUT',
            contextId: matchedSession.sessionId,
          }),
          recipientKey: empKey,
          recipientEmail: empEmail,
          employeeName: empName,
          targetRole: 'EMPLOYEE',
          category: 'EXCEPTION',
          priority: 'CRITICAL',
          title: 'Missing Punch-Out Alert',
          message: `Shift ended without checkout recorded. Please punch out or submit a recovery request.`,
          deepLink: '/dashboard/attendance',
          shiftDate: sh.date,
          sessionId: matchedSession.sessionId,
        });
      }
    }
  }

  return events;
}

export function filterNotificationsForUser(params: {
  notifications: AttendanceNotification[];
  canonicalKey: string;
  userEmail: string;
  isManagerOrAdmin: boolean;
}): AttendanceNotification[] {
  const { notifications, canonicalKey, userEmail, isManagerOrAdmin } = params;
  const emailL = userEmail.toLowerCase();

  return (notifications || [])
    .filter((n) => {
      if (n.targetRole === 'MANAGER' || n.targetRole === 'ADMIN') {
        return isManagerOrAdmin;
      }
      return (
        n.recipientKey === canonicalKey ||
        (emailL && n.recipientEmail?.toLowerCase() === emailL)
      );
    })
    .sort((a, b) => (b.createdAtIso || '').localeCompare(a.createdAtIso || ''));
}

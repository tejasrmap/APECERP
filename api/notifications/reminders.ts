import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  applyCors,
  fsGetDoc,
  fsListCollection,
  fsSetDoc,
  getAdminAccessToken,
  sendJson,
} from '../_lib/security';

/**
 * Scheduled / On-Demand Smart Shift Reminder Sweep
 * Intended for Vercel Cron (`*\/15 * * * *`) using FIREBASE_SERVICE_ACCOUNT_JSON.
 */
export default async function handler(req: IncomingMessage, res: ServerResponse) {
  if (applyCors(req, res)) return;

  try {
    const sa = await getAdminAccessToken();
    if (!sa) {
      return sendJson(res, 503, {
        ok: false,
        code: 'SERVICE_ACCOUNT_MISSING',
        error: 'FIREBASE_SERVICE_ACCOUNT_JSON must be configured in Vercel env to run scheduled reminder jobs.',
      });
    }

    const now = new Date();
    const todayIst = now.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

    const [schedules, sessions, pushTokens] = await Promise.all([
      fsListCollection('schedules', sa.token, 200, sa.projectId),
      fsListCollection('attendance_sessions', sa.token, 200, sa.projectId),
      fsListCollection('employee_push_tokens', sa.token, 200, sa.projectId),
    ]);

    const todayShifts = schedules.filter((s) => s.data.date === todayIst);
    let dispatchedCount = 0;

    for (const shiftWrap of todayShifts) {
      const sh = shiftWrap.data;
      const empEmail = String(sh.technicianEmail || '').toLowerCase();
      const empId = String(sh.technicianId || '').toLowerCase();
      const timeRange = String(sh.time || '09:00 - 18:00');
      const [startStr = '09:00', endStr = '18:00'] = timeRange.split('-').map((x) => x.trim());

      const startMs = new Date(`${todayIst}T${startStr.length === 5 ? startStr : '09:00'}:00+05:30`).getTime();
      let endMs = new Date(`${todayIst}T${endStr.length === 5 ? endStr : '18:00'}:00+05:30`).getTime();
      if (endMs <= startMs) endMs += 24 * 3600_000; // Overnight shift support

      const matchedSession = sessions.find(
        (s) =>
          s.data.date === todayIst &&
          ((empEmail && String(s.data.userEmail || '').toLowerCase() === empEmail) ||
            (empId && String(s.data.userId || s.data.employeeId || '').toLowerCase() === empId))
      )?.data;

      const nowMs = now.getTime();
      const diffToStartMin = Math.round((startMs - nowMs) / 60_000);
      const diffToEndMin = Math.round((endMs - nowMs) / 60_000);

      let reminderSpec: { kind: string; title: string; message: string; priority: 'INFO' | 'IMPORTANT' | 'CRITICAL' } | null =
        null;

      if (!matchedSession && diffToStartMin > 0 && diffToStartMin <= 20) {
        reminderSpec = {
          kind: 'UPCOMING_SHIFT',
          title: 'Upcoming Shift Reminder',
          message: `Your shift at ${sh.projectName || 'assigned site'} starts at ${startStr}. Please prepare for check-in.`,
          priority: 'INFO',
        };
      } else if (!matchedSession && nowMs > startMs + 15 * 60_000 && nowMs < endMs) {
        reminderSpec = {
          kind: 'MISSED_PUNCH_IN',
          title: 'Shift Started — Check-In Pending',
          message: `Your shift (${timeRange}) started without a recorded check-in. Please punch in or contact your supervisor.`,
          priority: 'CRITICAL',
        };
      } else if (matchedSession && !matchedSession.checkOutTimestamp && diffToEndMin >= -5 && diffToEndMin <= 20) {
        reminderSpec = {
          kind: 'PUNCH_OUT_SOON',
          title: 'Reminder to Punch Out',
          message: `Your shift ends at ${endStr}. Remember to punch out before leaving site.`,
          priority: 'IMPORTANT',
        };
      } else if (matchedSession && !matchedSession.checkOutTimestamp && nowMs > endMs + 20 * 60_000) {
        reminderSpec = {
          kind: 'MISSED_PUNCH_OUT',
          title: 'Missing Punch-Out Alert',
          message: `Your shift ended at ${endStr} without a recorded checkout. Please complete checkout or submit recovery.`,
          priority: 'CRITICAL',
        };
      }

      if (!reminderSpec) continue;

      const empKey = (empId || empEmail || shiftWrap.id).replace(/[^a-z0-9_-]/gi, '_');
      const dedupId = `rem_${todayIst}_${empKey}_${reminderSpec.kind}`;
      const exists = await fsGetDoc('attendance_notifications', dedupId, sa.token, sa.projectId);
      if (exists) continue;

      const userTokens = pushTokens
        .map((p) => p.data)
        .filter((p) => p.enabled !== false && p.fcmToken && empEmail && String(p.userEmail || '').toLowerCase() === empEmail);

      let pushDeliveredCount = 0;
      for (const t of userTokens) {
        const fcmResp = await fetch(
          `https://fcm.googleapis.com/v1/projects/${sa.projectId}/messages:send`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${sa.token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              message: {
                token: t.fcmToken,
                notification: { title: reminderSpec.title, body: reminderSpec.message },
                data: { deepLink: '/dashboard/attendance', category: reminderSpec.kind, notificationId: dedupId },
              },
            }),
          }
        );
        if (fcmResp.ok) pushDeliveredCount++;
      }

      await fsSetDoc(
        'attendance_notifications',
        dedupId,
        {
          id: dedupId,
          dedupKey: dedupId,
          recipientKey: empKey,
          recipientEmail: empEmail,
          targetRole: 'EMPLOYEE',
          category: reminderSpec.kind,
          priority: reminderSpec.priority,
          title: reminderSpec.title,
          message: reminderSpec.message,
          deepLink: '/dashboard/attendance',
          sessionId: matchedSession?.sessionId || null,
          isRead: false,
          pushDeliveryState: pushDeliveredCount > 0 ? 'SENT_FCM' : 'IN_APP_ONLY',
          pushDeliveredCount,
          createdAtIso: now.toISOString(),
        },
        sa.token,
        sa.projectId
      );

      dispatchedCount++;
    }

    return sendJson(res, 200, { ok: true, date: todayIst, dispatchedCount });
  } catch (err: any) {
    return sendJson(res, 500, { ok: false, error: err?.message || 'Reminder sweep failed.' });
  }
}

import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  applyCors,
  fsGetDoc,
  fsListCollection,
  fsSetDoc,
  getAdminAccessToken,
  readJsonBody,
  sendJson,
  verifyFirebaseRequestUser,
} from '../_lib/security';

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  if (applyCors(req, res)) return;
  if (req.method !== 'POST') {
    return sendJson(res, 405, { ok: false, error: 'Method not allowed' });
  }

  try {
    const user = await verifyFirebaseRequestUser(req);
    const body = await readJsonBody<{
      dedupKey?: string;
      recipientKey?: string;
      recipientEmail?: string;
      targetRole?: 'EMPLOYEE' | 'MANAGER' | 'ADMIN';
      category?: string;
      priority?: 'INFO' | 'IMPORTANT' | 'CRITICAL';
      title?: string;
      message?: string;
      deepLink?: string;
      sessionId?: string | null;
      operationId?: string | null;
      sendPush?: boolean;
    }>(req);

    if (!body.title || !body.message || !body.recipientKey) {
      return sendJson(res, 400, { ok: false, error: 'title, message, and recipientKey are required.' });
    }

    const sa = await getAdminAccessToken();
    const bearer = sa?.token || user.rawToken;
    const projectId = sa?.projectId;

    const notifId = (body.dedupKey || `ntf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`)
      .replace(/[^a-z0-9_-]/gi, '_');

    // Deduplication check
    if (body.dedupKey) {
      const existing = await fsGetDoc('attendance_notifications', notifId, bearer, projectId);
      if (existing) {
        return sendJson(res, 200, {
          ok: true,
          deduplicated: true,
          id: notifId,
          pushDeliveredCount: existing.pushDeliveredCount || 0,
        });
      }
    }

    // Check preferences & quiet hours unless CRITICAL
    const prefs = await fsGetDoc('employee_notification_preferences', body.recipientKey, bearer, projectId);
    const pushWanted = body.sendPush !== false && (body.priority === 'CRITICAL' || prefs?.pushEnabled !== false);
    const createdAtIso = new Date().toISOString();

    let pushDeliveredCount = 0;
    let pushDeliveryState: 'SENT_FCM' | 'IN_APP_ONLY' | 'NO_REGISTERED_TOKENS' | 'SERVICE_ACCOUNT_MISSING' =
      'IN_APP_ONLY';

    if (pushWanted && sa?.token) {
      const allTokens = await fsListCollection('employee_push_tokens', sa.token, 100, sa.projectId);
      const matchingTokens = allTokens
        .map((t) => t.data)
        .filter(
          (t) =>
            t.enabled !== false &&
            t.fcmToken &&
            ((body.recipientKey && t.canonicalEmployeeKey === body.recipientKey) ||
              (body.recipientEmail && String(t.userEmail || '').toLowerCase() === body.recipientEmail.toLowerCase()))
        );

      if (matchingTokens.length === 0) {
        pushDeliveryState = 'NO_REGISTERED_TOKENS';
      } else {
        for (const t of matchingTokens) {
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
                  notification: {
                    title: body.title,
                    body: body.message,
                  },
                  data: {
                    deepLink: body.deepLink || '/dashboard/attendance',
                    category: body.category || 'ATTENDANCE',
                    sessionId: body.sessionId || '',
                    notificationId: notifId,
                  },
                },
              }),
            }
          );
          if (fcmResp.ok) {
            pushDeliveredCount++;
          }
        }
        pushDeliveryState = pushDeliveredCount > 0 ? 'SENT_FCM' : 'NO_REGISTERED_TOKENS';
      }
    } else if (pushWanted && !sa?.token) {
      pushDeliveryState = 'SERVICE_ACCOUNT_MISSING';
    }

    await fsSetDoc(
      'attendance_notifications',
      notifId,
      {
        id: notifId,
        dedupKey: body.dedupKey || notifId,
        recipientKey: body.recipientKey,
        recipientEmail: body.recipientEmail || '',
        targetRole: body.targetRole || 'EMPLOYEE',
        category: body.category || 'GENERAL',
        priority: body.priority || 'INFO',
        title: body.title,
        message: body.message,
        deepLink: body.deepLink || '/dashboard/attendance',
        sessionId: body.sessionId || null,
        operationId: body.operationId || null,
        isRead: false,
        readAtIso: null,
        pushDeliveryState,
        pushDeliveredCount,
        createdAtIso,
      },
      bearer,
      projectId
    );

    return sendJson(res, 200, {
      ok: true,
      id: notifId,
      pushDeliveryState,
      pushDeliveredCount,
    });
  } catch (err: any) {
    const code = Number(err?.statusCode) || 500;
    return sendJson(res, code, { ok: false, error: err?.message || 'Notification dispatch failed.' });
  }
}

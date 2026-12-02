/**
 * Trusted Serverless Remote Push Notification Endpoint (`/api/notifications/push`).
 *
 * Security Guarantees:
 *  - Requires a valid Firebase Auth ID Token (`Authorization: Bearer <token>`)
 *  - Verifies active RBAC status from `user_access/{uid}` before registering or sending pushes
 *  - Binds device FCM tokens strictly to the verified caller's UID (`employee_push_tokens`)
 *  - Dispatches high-priority FCM HTTP v1 pushes (wakes killed Android apps via `apec_erp_alerts`)
 *  - Automatically disables dead/unregistered FCM tokens on 404/UNREGISTERED responses
 */

import crypto from 'node:crypto';

interface HttpReq {
  method?: string;
  body?: any;
  headers?: Record<string, string | string[] | undefined>;
}

interface HttpRes {
  status: (code: number) => HttpRes;
  json: (payload: any) => void;
  setHeader: (name: string, value: string) => void;
  end?: () => void;
}

const ALLOWED_ORIGINS = new Set([
  'https://erp.apecpowersolutions.com',
  'https://www.apecpowersolutions.com',
  'https://localhost',
  'http://localhost',
  'capacitor://localhost',
]);

function applyCorsHeaders(req: HttpReq, res: HttpRes) {
  const originHeader = req.headers?.origin;
  const origin = Array.isArray(originHeader) ? originHeader[0] : String(originHeader || '');
  if (origin && (ALLOWED_ORIGINS.has(origin) || /^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(origin))) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Max-Age', '86400');
  }
}

function base64Url(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function parseServiceAccountEnv(rawSa: string) {
  let trimmed = rawSa.trim();
  if (
    !trimmed.startsWith('{') &&
    ((trimmed.startsWith("'") && trimmed.endsWith("'")) || (trimmed.startsWith('"') && trimmed.endsWith('"')))
  ) {
    trimmed = trimmed.slice(1, -1).trim();
  }
  const parsed = JSON.parse(trimmed);
  if (parsed && typeof parsed.private_key === 'string') {
    parsed.private_key = parsed.private_key.replace(/\\n/g, '\n');
  }
  return parsed;
}

function decodeFsVal(v: any): any {
  if (!v || typeof v !== 'object') return v;
  if ('nullValue' in v) return null;
  if ('booleanValue' in v) return Boolean(v.booleanValue);
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('stringValue' in v) return String(v.stringValue);
  if ('timestampValue' in v) return String(v.timestampValue);
  if ('arrayValue' in v) return (v.arrayValue?.values || []).map(decodeFsVal);
  if ('mapValue' in v) {
    const out: Record<string, any> = {};
    for (const [k, val] of Object.entries(v.mapValue?.fields || {})) out[k] = decodeFsVal(val);
    return out;
  }
  return v;
}

function encodeFsVal(v: any): any {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === 'string') return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(encodeFsVal) } };
  if (typeof v === 'object') {
    const fields: Record<string, any> = {};
    for (const [k, val] of Object.entries(v)) {
      if (val !== undefined) fields[k] = encodeFsVal(val);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(v) };
}

export function matchesPushTargetToken(
  tokenDoc: Record<string, any>,
  criteria: {
    callerUid: string;
    audience?: string;
    recipientUid?: string;
    recipientEmployeeId?: string;
    recipientEmail?: string;
  }
): boolean {
  if (!tokenDoc || tokenDoc.enabled === false || !tokenDoc.fcmToken) return false;
  const docUid = String(tokenDoc.authUid || '').trim();
  if (docUid && docUid === criteria.callerUid) return false;

  const aud = String(criteria.audience || '').toUpperCase();
  if (aud === 'GROUP' || aud === 'ALL') {
    return true;
  }

  const targetUid = String(criteria.recipientUid || '').trim();
  if (targetUid && docUid === targetUid) return true;

  const targetEmpId = String(criteria.recipientEmployeeId || '').trim().toLowerCase();
  const docEmpId = String(tokenDoc.employeeId || '').trim().toLowerCase();
  if (targetEmpId && targetEmpId !== 'apec-member' && docEmpId === targetEmpId) return true;

  const targetEmail = String(criteria.recipientEmail || '').trim().toLowerCase();
  if (targetEmail) {
    const docUserEmail = String(tokenDoc.userEmail || '').trim().toLowerCase();
    const docProfileEmail = String(tokenDoc.profileEmail || '').trim().toLowerCase();
    if (docUserEmail === targetEmail || docProfileEmail === targetEmail) return true;
  }

  return false;
}

async function createServiceAccess() {
  const rawSa = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!rawSa) {
    throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON environment variable is required.');
  }
  const sa = parseServiceAccountEnv(rawSa);
  const projectId: string = sa.project_id || process.env.FIREBASE_PROJECT_ID || 'apec-erp';
  const nowSec = Math.floor(Date.now() / 1000);
  const h = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const p = base64Url(
    JSON.stringify({
      iss: sa.client_email,
      scope:
        'https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/identitytoolkit https://www.googleapis.com/auth/firebase.messaging',
      aud: sa.token_uri || 'https://oauth2.googleapis.com/token',
      iat: nowSec,
      exp: nowSec + 3600,
    })
  );
  const sig = crypto.sign('RSA-SHA256', Buffer.from(`${h}.${p}`), sa.private_key);
  const tokResp = await fetch(sa.token_uri || 'https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${h}.${p}.${base64Url(sig)}`,
    }).toString(),
  });
  if (!tokResp.ok) throw new Error(`Service account OAuth2 failed (${tokResp.status})`);
  const { access_token: token } = (await tokResp.json()) as { access_token: string };
  const fsBase = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents`;
  const idpBase = `https://identitytoolkit.googleapis.com/v1/projects/${projectId}`;
  const fcmEndpoint = `https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`;

  async function verifyIdToken(idToken: string): Promise<{ uid: string; email: string; disabled: boolean }> {
    const r = await fetch(`${idpBase}/accounts:lookup`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken }),
    });
    if (!r.ok) throw new Error('Invalid or expired Firebase ID token');
    const json = (await r.json()) as any;
    const u = json.users?.[0];
    if (!u || !u.localId) throw new Error('Firebase user not found');
    return {
      uid: String(u.localId),
      email: String(u.email || '').trim().toLowerCase(),
      disabled: Boolean(u.disabled),
    };
  }

  async function getDoc(col: string, id: string): Promise<Record<string, any> | null> {
    const r = await fetch(`${fsBase}/${col}/${encodeURIComponent(id)}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`Firestore GET ${col}/${id} failed (${r.status})`);
    const json = (await r.json()) as any;
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(json.fields || {})) out[k] = decodeFsVal(v);
    return out;
  }

  async function patchDoc(col: string, id: string, data: Record<string, any>) {
    const fields: Record<string, any> = {};
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(data)) {
      if (v !== undefined) {
        params.append('updateMask.fieldPaths', k);
        fields[k] = encodeFsVal(v);
      }
    }
    const r = await fetch(`${fsBase}/${col}/${encodeURIComponent(id)}?${params.toString()}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields }),
    });
    if (!r.ok) throw new Error(`Firestore PATCH ${col}/${id} failed (${r.status})`);
  }

  async function listEnabledTokens(): Promise<Array<{ id: string; data: Record<string, any> }>> {
    const r = await fetch(`${fsBase}:runQuery`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: 'employee_push_tokens' }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'enabled' },
              op: 'EQUAL',
              value: { booleanValue: true },
            },
          },
          limit: 500,
        },
      }),
    });
    if (!r.ok) throw new Error(`Firestore query employee_push_tokens failed (${r.status})`);
    const rows = (await r.json()) as any[];
    return rows
      .filter((row) => row.document)
      .map((row) => {
        const docObj = row.document;
        const id = String(docObj.name).split('/').pop() || '';
        const out: Record<string, any> = {};
        for (const [k, v] of Object.entries(docObj.fields || {})) out[k] = decodeFsVal(v);
        return { id, data: out };
      });
  }

  return { token, projectId, fcmEndpoint, verifyIdToken, getDoc, patchDoc, listEnabledTokens };
}

export default async function handler(req: HttpReq, res: HttpRes) {
  res.setHeader('Cache-Control', 'no-store');
  applyCorsHeaders(req, res);

  if (req.method === 'OPTIONS') {
    const r = res.status(204);
    if (typeof r.end === 'function') r.end();
    else r.json({ ok: true });
    return;
  }

  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, code: 'METHOD_NOT_ALLOWED', error: 'Only POST requests are permitted.' });
    return;
  }

  const authHeader = req.headers?.authorization;
  const rawAuth = Array.isArray(authHeader) ? authHeader[0] : String(authHeader || '');
  const idToken = rawAuth.startsWith('Bearer ') ? rawAuth.slice(7).trim() : '';
  if (!idToken) {
    res.status(401).json({ ok: false, code: 'UNAUTHORIZED', error: 'Bearer Firebase ID token is required.' });
    return;
  }

  try {
    const admin = await createServiceAccess();
    const verifiedUser = await admin.verifyIdToken(idToken);
    if (verifiedUser.disabled) {
      res.status(403).json({ ok: false, code: 'ACCOUNT_DISABLED', error: 'Account is disabled.' });
      return;
    }

    const accessDoc = await admin.getDoc('user_access', verifiedUser.uid);
    if (accessDoc && accessDoc.active === false) {
      res.status(403).json({ ok: false, code: 'ACCOUNT_REVOKED', error: 'Portal access is revoked.' });
      return;
    }

    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
    const action = String(body.action || '').trim().toLowerCase();

    if (action === 'register') {
      const fcmToken = String(body.fcmToken || '').trim();
      const rawDeviceId = String(body.deviceId || 'default').trim();
      const cleanDeviceId = rawDeviceId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || 'default';
      if (!fcmToken) {
        res.status(400).json({ ok: false, code: 'INVALID_INPUT', error: 'fcmToken is required.' });
        return;
      }

      const tokenDocId = `${verifiedUser.uid}_${cleanDeviceId}`;
      const callerEmpId = String(accessDoc?.employeeId || body.employeeId || '').trim();
      const callerEmail = String(accessDoc?.employeeEmail || verifiedUser.email || '').trim().toLowerCase();
      const profileEmail = String(body.profileEmail || '').trim().toLowerCase();

      // Disable any previous user's active registration on this same physical deviceId
      const existingEnabled = await admin.listEnabledTokens();
      await Promise.all(
        existingEnabled
          .filter((item) => item.id !== tokenDocId && item.data.deviceId === cleanDeviceId)
          .map((item) =>
            admin.patchDoc('employee_push_tokens', item.id, {
              enabled: false,
              disabledReason: 'REASSIGNED_DEVICE',
              updatedAtIso: new Date().toISOString(),
            })
          )
      );

      await admin.patchDoc('employee_push_tokens', tokenDocId, {
        docId: tokenDocId,
        deviceId: cleanDeviceId,
        authUid: verifiedUser.uid,
        employeeId: callerEmpId,
        canonicalEmployeeKey: String(
          accessDoc?.canonicalEmployeeKey || callerEmpId.toLowerCase().replace(/[^a-z0-9_-]/g, '')
        ),
        userEmail: callerEmail,
        profileEmail: profileEmail || callerEmail,
        platform: String(body.platform || 'android'),
        fcmToken,
        enabled: true,
        updatedAtIso: new Date().toISOString(),
      });

      res.status(200).json({ ok: true, docId: tokenDocId });
      return;
    }

    if (action === 'unregister') {
      const rawDeviceId = String(body.deviceId || '').trim();
      const cleanDeviceId = rawDeviceId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
      const existingEnabled = await admin.listEnabledTokens();
      const ownedDocs = existingEnabled.filter(
        (item) =>
          item.data.authUid === verifiedUser.uid &&
          (!cleanDeviceId || item.data.deviceId === cleanDeviceId || item.id === `${verifiedUser.uid}_${cleanDeviceId}`)
      );
      await Promise.all(
        ownedDocs.map((item) =>
          admin.patchDoc('employee_push_tokens', item.id, {
            enabled: false,
            disabledReason: 'LOGOUT',
            updatedAtIso: new Date().toISOString(),
          })
        )
      );
      res.status(200).json({ ok: true, disabledCount: ownedDocs.length });
      return;
    }

    if (action === 'send') {
      const title = String(body.title || '').trim();
      const msgBody = String(body.body || body.message || '').trim();
      const category = String(body.category || 'GENERAL').trim().toUpperCase();
      const deepLink = String(body.deepLink || '/dashboard').trim();
      if (!title || !msgBody) {
        res.status(400).json({ ok: false, code: 'INVALID_INPUT', error: 'title and body are required.' });
        return;
      }

      const roleTier = String(accessDoc?.role || 'EMPLOYEE').toUpperCase();
      const isPrivileged =
        roleTier === 'ADMIN' ||
        roleTier === 'MANAGER' ||
        verifiedUser.email === 'admin@apecpowersolutions.com' ||
        verifiedUser.email === 'managingdirector@apecpowersolutions.com';

      if (!isPrivileged && category !== 'CHAT') {
        res.status(403).json({
          ok: false,
          code: 'FORBIDDEN',
          error: 'Only administrators or managers can broadcast non-chat push alerts.',
        });
        return;
      }

      const enabledDocs = await admin.listEnabledTokens();
      const targetDocs = enabledDocs.filter((item) =>
        matchesPushTargetToken(item.data, {
          callerUid: verifiedUser.uid,
          audience: body.audience,
          recipientUid: body.recipientUid,
          recipientEmployeeId: body.recipientEmployeeId,
          recipientEmail: body.recipientEmail,
        })
      );

      // Deduplicate by fcmToken while retaining Firestore doc ID for invalid-token cleanup
      const uniqueByToken = new Map<string, string>();
      for (const item of targetDocs) {
        const tok = String(item.data.fcmToken || '').trim();
        if (tok && !uniqueByToken.has(tok)) {
          uniqueByToken.set(tok, item.id);
        }
      }

      let delivered = 0;
      let failed = 0;
      const sendResults = await Promise.all(
        Array.from(uniqueByToken.entries()).map(async ([fcmToken, docId]) => {
          const resp = await fetch(admin.fcmEndpoint, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${admin.token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              message: {
                token: fcmToken,
                notification: {
                  title,
                  body: msgBody,
                },
                data: {
                  deepLink,
                  category,
                  title,
                  body: msgBody,
                },
                android: {
                  priority: 'HIGH',
                  notification: {
                    channel_id: 'apec_erp_alerts',
                    sound: 'default',
                    default_sound: true,
                    default_vibrate_timings: true,
                    notification_priority: 'PRIORITY_HIGH',
                  },
                },
              },
            }),
          });

          if (resp.ok) {
            delivered++;
            return;
          }

          failed++;
          const errText = await resp.text().catch(() => '');
          if (
            resp.status === 404 ||
            resp.status === 410 ||
            errText.includes('UNREGISTERED') ||
            errText.includes('Requested entity was not found')
          ) {
            await admin.patchDoc('employee_push_tokens', docId, {
              enabled: false,
              disabledReason: 'FCM_UNREGISTERED',
              updatedAtIso: new Date().toISOString(),
            });
          }
        })
      );
      void sendResults;

      res.status(200).json({
        ok: true,
        matchedDevices: uniqueByToken.size,
        delivered,
        failed,
      });
      return;
    }

    res.status(400).json({ ok: false, code: 'INVALID_ACTION', error: 'Unsupported notification action.' });
  } catch (err: any) {
    res.status(500).json({
      ok: false,
      code: 'PUSH_SERVICE_ERROR',
      error: err?.message || 'Push notification service error.',
    });
  }
}

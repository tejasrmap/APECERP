import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  applyCors,
  fsGetDoc,
  fsSetDoc,
  getAdminAccessToken,
  readJsonBody,
  sendJson,
  signQrTokenPayload,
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
      locationId?: string;
      action?: 'punch_in' | 'punch_out' | 'BOTH';
      ttlSeconds?: number;
    }>(req);

    const locationId = String(body.locationId || '').trim();
    if (!locationId) {
      return sendJson(res, 400, { ok: false, error: 'locationId is required.' });
    }

    const ttlSec = Math.min(60, Math.max(30, Number(body.ttlSeconds) || 45));
    const sa = await getAdminAccessToken();
    const bearer = sa?.token || user.rawToken;
    const projectId = sa?.projectId;

    const location = await fsGetDoc('attendance_qr_locations', locationId, bearer, projectId);
    if (!location || location.isActive === false) {
      return sendJson(res, 403, { ok: false, error: 'QR location not found or inactive.' });
    }

    const tid = `qrt_${Date.now().toString(36)}_${crypto.randomBytes(6).toString('hex')}`;
    const iat = Math.floor(Date.now() / 1000);
    const exp = iat + ttlSec;
    const n = crypto.randomBytes(8).toString('hex');
    const act = body.action || location.allowedActions || 'BOTH';

    const sig = signQrTokenPayload({ tid, lid: locationId, act, iat, exp, n });

    await fsSetDoc(
      'attendance_qr_tokens',
      tid,
      {
        tokenId: tid,
        locationId,
        locationName: location.locationName || '',
        siteName: location.siteName || '',
        allowedAction: act,
        issuedAtSec: iat,
        expiresAtSec: exp,
        issuedAtIso: new Date(iat * 1000).toISOString(),
        expiresAtIso: new Date(exp * 1000).toISOString(),
        issuedByUid: user.uid,
        issuedByEmail: user.email,
        nonce: n,
        status: 'ACTIVE',
        scanCount: 0,
      },
      bearer,
      projectId
    );

    const payloadObject = { v: 1, tid, lid: locationId, act, iat, exp, n, sig };
    return sendJson(res, 200, {
      ok: true,
      tokenId: tid,
      locationId,
      locationName: location.locationName || '',
      siteName: location.siteName || '',
      allowedAction: act,
      issuedAtSec: iat,
      expiresAtSec: exp,
      ttlSeconds: ttlSec,
      qrPayloadString: JSON.stringify(payloadObject),
    });
  } catch (err: any) {
    const code = Number(err?.statusCode) || 500;
    return sendJson(res, code, { ok: false, error: err?.message || 'Unable to issue dynamic QR token.' });
  }
}

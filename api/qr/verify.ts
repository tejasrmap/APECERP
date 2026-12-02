import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  applyCors,
  fsGetDoc,
  fsSetDoc,
  getAdminAccessToken,
  readJsonBody,
  sendJson,
  verifyFirebaseRequestUser,
  verifyQrTokenSignature,
} from '../_lib/security';

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  if (applyCors(req, res)) return;
  if (req.method !== 'POST') {
    return sendJson(res, 405, { ok: false, error: 'Method not allowed' });
  }

  try {
    const user = await verifyFirebaseRequestUser(req);
    const body = await readJsonBody<{
      qrPayload?: string | Record<string, any>;
      employeeId?: string;
      employeeEmail?: string;
      employeeDepartment?: string;
      requestedAction?: 'punch_in' | 'punch_out';
    }>(req);

    if (!body.qrPayload) {
      return sendJson(res, 400, { ok: false, code: 'MALFORMED_QR', error: 'QR payload missing.' });
    }

    const parsed =
      typeof body.qrPayload === 'string' ? JSON.parse(body.qrPayload) : body.qrPayload;

    const tid = String(parsed.tid || '');
    const lid = String(parsed.lid || '');
    const act = String(parsed.act || 'BOTH');
    const iat = Number(parsed.iat || 0);
    const exp = Number(parsed.exp || 0);
    const n = String(parsed.n || '');
    const sig = String(parsed.sig || '');

    if (!tid || !lid || !iat || !exp || !n || !sig) {
      return sendJson(res, 400, {
        ok: false,
        code: 'MALFORMED_QR',
        error: 'Scanned QR is not a valid APEC Attendance token.',
      });
    }

    // 1. Cryptographic signature verification (constant-time HMAC-SHA256)
    const sigOk = verifyQrTokenSignature({ tid, lid, act, iat, exp, n, sig });
    if (!sigOk) {
      return sendJson(res, 403, {
        ok: false,
        code: 'INVALID_SIGNATURE',
        error: 'QR token signature verification failed.',
      });
    }

    // 2. Server-side clock expiry check
    const nowSec = Math.floor(Date.now() / 1000);
    if (nowSec > exp) {
      return sendJson(res, 403, {
        ok: false,
        code: 'EXPIRED_TOKEN',
        error: 'QR code has expired. Scan the newly rotated code on site.',
      });
    }

    const sa = await getAdminAccessToken();
    const bearer = sa?.token || user.rawToken;
    const projectId = sa?.projectId;

    const [tokenDoc, locationDoc] = await Promise.all([
      fsGetDoc('attendance_qr_tokens', tid, bearer, projectId),
      fsGetDoc('attendance_qr_locations', lid, bearer, projectId),
    ]);

    if (!tokenDoc) {
      return sendJson(res, 404, {
        ok: false,
        code: 'UNKNOWN_TOKEN',
        error: 'QR token was not found in server registry.',
      });
    }

    if (tokenDoc.status === 'REVOKED') {
      return sendJson(res, 403, {
        ok: false,
        code: 'REVOKED_TOKEN',
        error: 'This QR token was revoked by administration.',
      });
    }

    if (tokenDoc.nonce !== n || tokenDoc.locationId !== lid) {
      return sendJson(res, 403, {
        ok: false,
        code: 'TOKEN_MISMATCH',
        error: 'QR token metadata mismatch.',
      });
    }

    if (!locationDoc || locationDoc.isActive === false) {
      return sendJson(res, 403, {
        ok: false,
        code: 'INACTIVE_LOCATION',
        error: 'This QR attendance location is currently deactivated.',
      });
    }

    // 3. Action authorization check
    const requestedAction = body.requestedAction || 'punch_in';
    if (act !== 'BOTH' && act !== requestedAction) {
      return sendJson(res, 403, {
        ok: false,
        code: 'ACTION_NOT_ALLOWED',
        error: `This QR only authorizes ${act.replace('_', ' ')}.`,
      });
    }

    // 4. Employee & Department authorization check
    const empIdL = String(body.employeeId || '').trim().toLowerCase();
    const empDeptL = String(body.employeeDepartment || '').trim().toLowerCase();
    const allowedEmps: string[] = Array.isArray(locationDoc.allowedEmployeeIds)
      ? locationDoc.allowedEmployeeIds.map((x: any) => String(x).trim().toLowerCase()).filter(Boolean)
      : [];
    const allowedDepts: string[] = Array.isArray(locationDoc.allowedDepartments)
      ? locationDoc.allowedDepartments.map((x: any) => String(x).trim().toLowerCase()).filter(Boolean)
      : [];

    if (allowedEmps.length > 0 && (!empIdL || !allowedEmps.includes(empIdL))) {
      return sendJson(res, 403, {
        ok: false,
        code: 'UNAUTHORIZED_EMPLOYEE',
        error: 'Employee is not authorized to punch at this QR location.',
      });
    }
    if (allowedDepts.length > 0 && (!empDeptL || !allowedDepts.includes(empDeptL))) {
      return sendJson(res, 403, {
        ok: false,
        code: 'UNAUTHORIZED_DEPARTMENT',
        error: 'Department is not authorized for this QR location.',
      });
    }

    // 5. Replay & duplicate scan guard per employee + token
    const scanReplayKey = `${tid}_${(empIdL || user.uid).replace(/[^a-z0-9_-]/gi, '_')}`;
    const existingScan = await fsGetDoc('attendance_qr_scans', scanReplayKey, bearer, projectId);
    if (existingScan) {
      return sendJson(res, 409, {
        ok: false,
        code: 'REPLAYED_TOKEN',
        error: 'Duplicate scan detected: this QR token has already been redeemed for your session.',
      });
    }

    // Record verified scan audit atomically & bump token scan counter
    const verifiedAtIso = new Date().toISOString();
    await fsSetDoc(
      'attendance_qr_scans',
      scanReplayKey,
      {
        scanId: scanReplayKey,
        tokenId: tid,
        locationId: lid,
        locationName: locationDoc.locationName || '',
        siteName: locationDoc.siteName || '',
        employeeId: body.employeeId || '',
        employeeEmail: body.employeeEmail || user.email,
        uid: user.uid,
        action: requestedAction,
        status: 'VERIFIED',
        scannedAtIso: verifiedAtIso,
      },
      bearer,
      projectId
    );

    await fsSetDoc(
      'attendance_qr_tokens',
      tid,
      {
        ...tokenDoc,
        scanCount: Number(tokenDoc.scanCount || 0) + 1,
        lastScannedAtIso: verifiedAtIso,
      },
      bearer,
      projectId
    );

    return sendJson(res, 200, {
      ok: true,
      code: 'QR_VERIFIED',
      tokenId: tid,
      locationId: lid,
      locationName: locationDoc.locationName || '',
      siteName: locationDoc.siteName || '',
      projectId: locationDoc.projectId || null,
      requireFaceVerification: locationDoc.requireFaceVerification !== false,
      allowedAction: act,
      verifiedAtIso,
      attendanceSource: 'QR_CODE',
    });
  } catch (err: any) {
    const code = Number(err?.statusCode) || 500;
    return sendJson(res, code, { ok: false, code: 'SERVER_ERROR', error: err?.message || 'QR verification failed.' });
  }
}

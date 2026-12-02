/**
 * APEC ERP — QR Attendance Client Service
 *
 * Bridges Admin QR location configuration, token issuance/revocation, scan rate limiting,
 * and trusted backend QR verification (`/api/qr/issue` & `/api/qr/verify`).
 */

import {
  addDoc,
  collection,
  doc,
  setDoc,
  updateDoc,
  serverTimestamp,
} from 'firebase/firestore';
import { auth, db } from '../firebase';
import {
  QrDynamicPayload,
  QrLocationConfig,
  QrVerificationMetadata,
} from '../types/attendance';
import {
  checkScanRateLimit,
  getApiBaseUrl,
  isQrTokenExpired,
  parseQrPayload,
} from '../utils/qrAttendanceEngine';

const scanTimestampsByUser = new Map<string, number[]>();

async function getIdTokenOrThrow(): Promise<string> {
  const user = auth?.currentUser;
  if (!user) {
    throw new Error('Authentication required. Please sign in before using QR Attendance.');
  }
  return user.getIdToken(false);
}

export async function saveQrLocation(
  config: Omit<QrLocationConfig, 'id'> & { id?: string }
): Promise<{ ok: boolean; id?: string; error?: string }> {
  if (!db) return { ok: false, error: 'Database unavailable' };
  const nowIso = new Date().toISOString();
  const payload = {
    locationName: config.locationName.trim(),
    siteName: config.siteName.trim(),
    projectId: config.projectId || null,
    allowedDepartments: config.allowedDepartments || [],
    allowedEmployeeIds: config.allowedEmployeeIds || [],
    allowedActions: config.allowedActions || 'BOTH',
    tokenLifetimeSeconds: Math.min(60, Math.max(30, Number(config.tokenLifetimeSeconds) || 45)),
    requireFaceVerification: config.requireFaceVerification !== false,
    isActive: config.isActive !== false,
    validFrom: config.validFrom || null,
    validUntil: config.validUntil || null,
    createdBy: config.createdBy || '',
    updatedAtIso: nowIso,
    updatedAt: serverTimestamp(),
  };

  try {
    if (config.id) {
      await setDoc(doc(db, 'attendance_qr_locations', config.id), payload, { merge: true });
      return { ok: true, id: config.id };
    }
    const created = await addDoc(collection(db, 'attendance_qr_locations'), {
      ...payload,
      createdAtIso: nowIso,
      createdAt: serverTimestamp(),
    });
    return { ok: true, id: created.id };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Failed to save QR location.' };
  }
}

export async function toggleQrLocationActive(
  locationId: string,
  isActive: boolean
): Promise<void> {
  if (!db) return;
  await updateDoc(doc(db, 'attendance_qr_locations', locationId), {
    isActive,
    updatedAtIso: new Date().toISOString(),
    updatedAt: serverTimestamp(),
  });
}

export async function revokeQrToken(tokenId: string, revokedBy: string): Promise<void> {
  if (!db || !tokenId) return;
  await setDoc(
    doc(db, 'attendance_qr_tokens', tokenId),
    {
      status: 'REVOKED',
      revokedBy,
      revokedAtIso: new Date().toISOString(),
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
}

export async function requestDynamicQrToken(params: {
  locationId: string;
  action?: 'punch_in' | 'punch_out' | 'BOTH';
  ttlSeconds?: number;
}): Promise<{
  ok: boolean;
  qrPayloadString?: string;
  tokenId?: string;
  expiresAtSec?: number;
  error?: string;
}> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { ok: false, error: 'Internet connection is required to issue signed dynamic QR codes.' };
  }

  try {
    const idToken = await getIdTokenOrThrow();
    const resp = await fetch(`${getApiBaseUrl()}/api/qr/issue`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(params),
    });

    const data: any = await resp.json().catch(() => ({}));
    if (!resp.ok || !data.ok) {
      return { ok: false, error: data.error || `Server rejected QR generation (HTTP ${resp.status}).` };
    }

    return {
      ok: true,
      qrPayloadString: data.qrPayloadString,
      tokenId: data.tokenId,
      expiresAtSec: data.expiresAtSec,
    };
  } catch (err: any) {
    return {
      ok: false,
      error: err?.message || 'Network error reaching QR signing server endpoint.',
    };
  }
}

export async function verifyScannedQrToken(params: {
  rawQrText: string;
  employee: {
    employeeId?: string;
    email?: string;
    department?: string;
  };
  requestedAction: 'punch_in' | 'punch_out';
}): Promise<{
  ok: boolean;
  code?: string;
  verification?: QrVerificationMetadata;
  parsed?: QrDynamicPayload;
  error?: string;
}> {
  const rateKey = (params.employee.employeeId || params.employee.email || 'anon').toLowerCase();
  const prevScans = scanTimestampsByUser.get(rateKey) || [];
  const rateRes = checkScanRateLimit(prevScans, Date.now(), 6);
  if (!rateRes.allowed) {
    return {
      ok: false,
      code: 'RATE_LIMITED',
      error: `Too many QR scan attempts. Wait ${rateRes.retryAfterSeconds}s and try again.`,
    };
  }
  scanTimestampsByUser.set(rateKey, [...prevScans.slice(-5), Date.now()]);

  // Parse format cleanly before hitting server
  const parsedRes = parseQrPayload(params.rawQrText);
  if (!parsedRes.validFormat || !parsedRes.payload) {
    return { ok: false, code: 'MALFORMED_QR', error: parsedRes.error };
  }

  // Strictly disallow offline acceptance of dynamic QR codes
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      ok: false,
      code: 'OFFLINE_QR_REJECTED',
      error:
        'Dynamic QR validation requires an active internet connection for cryptographic server verification.',
    };
  }

  if (isQrTokenExpired(parsedRes.payload, Date.now())) {
    return {
      ok: false,
      code: 'EXPIRED_TOKEN',
      error: 'QR code has expired (> 45s window). Scan the fresh QR code displayed at site.',
    };
  }

  try {
    const idToken = await getIdTokenOrThrow();
    const resp = await fetch(`${getApiBaseUrl()}/api/qr/verify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        qrPayload: parsedRes.payload,
        employeeId: params.employee.employeeId || '',
        employeeEmail: params.employee.email || '',
        employeeDepartment: params.employee.department || '',
        requestedAction: params.requestedAction,
      }),
    });

    const data: any = await resp.json().catch(() => ({}));
    if (!resp.ok || !data.ok) {
      return {
        ok: false,
        code: data.code || 'VERIFICATION_FAILED',
        error: data.error || `Server rejected QR token (HTTP ${resp.status}).`,
      };
    }

    return {
      ok: true,
      code: 'QR_VERIFIED',
      parsed: parsedRes.payload,
      verification: {
        verified: true,
        tokenId: data.tokenId,
        locationId: data.locationId,
        locationName: data.locationName || '',
        siteName: data.siteName || '',
        allowedAction: data.allowedAction || 'BOTH',
        verifiedAtIso: data.verifiedAtIso || new Date().toISOString(),
      },
    };
  } catch (err: any) {
    return {
      ok: false,
      code: 'SERVER_UNREACHABLE',
      error: err?.message || 'Unable to contact server QR verification endpoint.',
    };
  }
}

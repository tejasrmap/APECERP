/**
 * APEC ERP — QR Attendance Domain Engine
 *
 * Parses and pre-validates dynamic signed QR tokens, enforces authorization rules,
 * prevents client replay / scan flooding, and enforces online-first validation policy.
 */

import { QrDynamicPayload, QrLocationConfig } from '../types/attendance';

export function getApiBaseUrl(): string {
  const custom =
    typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_API_BASE_URL
      ? String((import.meta as any).env.VITE_API_BASE_URL).trim()
      : '';
  if (custom) return custom.replace(/\/$/, '');

  if (typeof window !== 'undefined') {
    const origin = window.location.origin || '';
    // Capacitor Android WebView runs on https://localhost or capacitor://localhost
    if (
      origin.startsWith('capacitor://') ||
      origin === 'https://localhost' ||
      origin === 'http://localhost'
    ) {
      return 'https://erp.apecpowersolutions.com';
    }
  }
  return '';
}

export function parseQrPayload(raw: string): {
  validFormat: boolean;
  payload?: QrDynamicPayload;
  error?: string;
} {
  const trimmed = String(raw || '').trim();
  if (!trimmed) {
    return { validFormat: false, error: 'Empty QR code scanned.' };
  }

  try {
    const obj = JSON.parse(trimmed);
    const v = Number(obj.v || 0);
    const tid = String(obj.tid || '').trim();
    const lid = String(obj.lid || '').trim();
    const act = String(obj.act || '').trim();
    const iat = Number(obj.iat || 0);
    const exp = Number(obj.exp || 0);
    const n = String(obj.n || '').trim();
    const sig = String(obj.sig || '').trim();

    if (v !== 1 || !tid || !lid || !iat || !exp || !n || !sig) {
      return {
        validFormat: false,
        error: 'Unrecognized QR format. Please scan an official rotating APEC site QR code.',
      };
    }

    if (act !== 'BOTH' && act !== 'punch_in' && act !== 'punch_out') {
      return { validFormat: false, error: 'Invalid attendance action inside QR token.' };
    }

    return {
      validFormat: true,
      payload: { v, tid, lid, act, iat, exp, n, sig },
    };
  } catch {
    return {
      validFormat: false,
      error: 'Scanned QR is not a valid APEC Attendance JSON token.',
    };
  }
}

export function isQrTokenExpired(payload: QrDynamicPayload, nowMs: number = Date.now()): boolean {
  const nowSec = Math.floor(nowMs / 1000);
  return nowSec > payload.exp;
}

export function validateLocationAuthorization(params: {
  location: QrLocationConfig;
  employeeId?: string;
  department?: string;
  requestedAction: 'punch_in' | 'punch_out';
  nowMs?: number;
}): { allowed: boolean; code?: string; reason?: string } {
  const { location, employeeId, department, requestedAction, nowMs = Date.now() } = params;

  if (!location.isActive) {
    return { allowed: false, code: 'INACTIVE_LOCATION', reason: 'QR location is currently disabled.' };
  }

  if (location.validFrom && new Date(location.validFrom).getTime() > nowMs) {
    return { allowed: false, code: 'NOT_YET_VALID', reason: 'QR location validity window has not started yet.' };
  }
  if (location.validUntil && new Date(location.validUntil).getTime() < nowMs) {
    return { allowed: false, code: 'LOCATION_EXPIRED', reason: 'QR location validity period has expired.' };
  }

  if (location.allowedActions !== 'BOTH' && location.allowedActions !== requestedAction) {
    return {
      allowed: false,
      code: 'ACTION_NOT_ALLOWED',
      reason: `Location only permits ${location.allowedActions.replace('_', ' ')}.`,
    };
  }

  const empIdL = String(employeeId || '').trim().toLowerCase();
  const allowedEmps = (location.allowedEmployeeIds || []).map((e) => e.trim().toLowerCase()).filter(Boolean);
  if (allowedEmps.length > 0 && (!empIdL || !allowedEmps.includes(empIdL))) {
    return {
      allowed: false,
      code: 'UNAUTHORIZED_EMPLOYEE',
      reason: 'You are not assigned to this QR attendance location.',
    };
  }

  const deptL = String(department || '').trim().toLowerCase();
  const allowedDepts = (location.allowedDepartments || []).map((d) => d.trim().toLowerCase()).filter(Boolean);
  if (allowedDepts.length > 0 && (!deptL || !allowedDepts.includes(deptL))) {
    return {
      allowed: false,
      code: 'UNAUTHORIZED_DEPARTMENT',
      reason: 'Your department is not authorized for this QR attendance location.',
    };
  }

  return { allowed: true };
}

/**
 * Prevents scan flooding and duplicate submissions within a sliding window.
 */
export function checkScanRateLimit(
  recentScansMs: number[],
  nowMs: number = Date.now(),
  maxScansPerMinute: number = 6
): { allowed: boolean; retryAfterSeconds?: number } {
  const windowStart = nowMs - 60_000;
  const active = recentScansMs.filter((t) => t > windowStart).sort((a, b) => a - b);
  if (active.length >= maxScansPerMinute) {
    const waitMs = Math.max(1000, active[0] + 60_000 - nowMs);
    return { allowed: false, retryAfterSeconds: Math.ceil(waitMs / 1000) };
  }
  return { allowed: true };
}

/**
 * Trusted Serverless Phone Portal Authentication Endpoint (`/api/auth/phone-login`).
 *
 * Security Guarantees:
 *  - Replaces insecure pre-auth client-side `team` queries & plaintext comparisons
 *  - Verifies salted `scrypt` password hashes with constant-time comparison
 *  - Applies IP + normalized phone rate limiting (max 5 failed attempts / 15 min)
 *  - Checks revocation, termination, and `user_access/{uid}.active`
 *  - Issues short-lived Firebase Custom Auth Tokens (`createCustomToken`)
 *  - Never returns passwords, hashes, Aadhaar, PAN, or bank PII
 */

import crypto from 'node:crypto';

interface HttpReq {
  method?: string;
  body?: any;
  headers?: Record<string, string | string[] | undefined>;
  socket?: { remoteAddress?: string };
}

interface HttpRes {
  status: (code: number) => HttpRes;
  json: (payload: any) => void;
  setHeader: (name: string, value: string) => void;
}

const TRUSTED_ADMIN_EMAILS = new Set([
  'admin@apecpowersolutions.com',
  'managingdirector@apecpowersolutions.com',
]);

const RATE_LIMIT_MAX_ATTEMPTS = 5;
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const memoryRateLimits = new Map<string, { count: number; resetAt: number }>();

export function normalizeIndianPhoneCandidates(rawPhone: string): {
  cleanUserPhone: string;
  last10: string;
  candidates: string[];
} {
  const trimmed = String(rawPhone || '').trim();
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');

  let cleanUserPhone = digits;
  if (!hasPlus) {
    if (digits.length === 10) {
      cleanUserPhone = `91${digits}`;
    } else if (digits.length === 12 && digits.startsWith('91')) {
      cleanUserPhone = digits;
    }
  }

  const last10 = cleanUserPhone.slice(-10);
  const candidates = Array.from(
    new Set([cleanUserPhone, `+${cleanUserPhone}`, last10, `+91${last10}`, `91${last10}`])
  ).filter((p) => p.length >= 10);

  return { cleanUserPhone, last10, candidates };
}

export function hashPasswordScrypt(plain: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plain, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPasswordScrypt(plain: string, storedHash: string): boolean {
  const parts = String(storedHash || '').split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hexDigest] = parts;
  if (!salt || !hexDigest) return false;
  const expectedBuf = Buffer.from(hexDigest, 'hex');
  const actualBuf = crypto.scryptSync(plain, salt, 64);
  if (expectedBuf.length !== actualBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

function constantTimeEquals(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

async function getFirebaseAdmin() {
  const req = new Function('m', 'return import(m)');
  const adminApp = await req('firebase-admin/app');
  const adminAuth = await req('firebase-admin/auth');
  const adminFirestore = await req('firebase-admin/firestore');

  if (!adminApp.getApps().length) {
    const rawSa = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    if (rawSa) {
      const parsed = JSON.parse(rawSa);
      adminApp.initializeApp({
        credential: adminApp.credential.cert(parsed),
        projectId: parsed.project_id || 'apec-erp',
      });
    } else {
      adminApp.initializeApp({
        credential: adminApp.applicationDefault(),
        projectId: process.env.FIREBASE_PROJECT_ID || 'apec-erp',
      });
    }
  }

  const app = adminApp.getApp();
  return {
    adminAuth: adminAuth.getAuth(app),
    adminDb: adminFirestore.getFirestore(app),
    FieldValue: adminFirestore.FieldValue,
  };
}

async function checkAndIncrementRateLimit(
  adminDb: any,
  key: string,
  incrementFailure: boolean
): Promise<{ blocked: boolean; retryAfterSec: number }> {
  const now = Date.now();
  const mem = memoryRateLimits.get(key);
  if (mem && now < mem.resetAt && mem.count >= RATE_LIMIT_MAX_ATTEMPTS) {
    return { blocked: true, retryAfterSec: Math.ceil((mem.resetAt - now) / 1000) };
  }

  try {
    const ref = adminDb.collection('auth_rate_limits').doc(key);
    const snap = await ref.get();
    const data = snap.exists ? snap.data() : null;
    const resetAt = data?.resetAtMs && now < data.resetAtMs ? data.resetAtMs : now + RATE_LIMIT_WINDOW_MS;
    const currentCount = data?.resetAtMs && now < data.resetAtMs ? Number(data.count || 0) : 0;

    if (currentCount >= RATE_LIMIT_MAX_ATTEMPTS) {
      memoryRateLimits.set(key, { count: currentCount, resetAt });
      return { blocked: true, retryAfterSec: Math.ceil((resetAt - now) / 1000) };
    }

    if (incrementFailure) {
      const nextCount = currentCount + 1;
      memoryRateLimits.set(key, { count: nextCount, resetAt });
      await ref.set(
        { count: nextCount, resetAtMs: resetAt, updatedAt: new Date(now).toISOString() },
        { merge: true }
      );
    }
  } catch {
    // Fall back to in-memory limiter if Firestore rate limit write fails
    if (incrementFailure) {
      const prev = mem && now < mem.resetAt ? mem : { count: 0, resetAt: now + RATE_LIMIT_WINDOW_MS };
      memoryRateLimits.set(key, { count: prev.count + 1, resetAt: prev.resetAt });
    }
  }

  return { blocked: false, retryAfterSec: 0 };
}

export default async function handler(req: HttpReq, res: HttpRes) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    res.status(405).json({ code: 'METHOD_NOT_ALLOWED', error: 'Only POST requests are permitted.' });
    return;
  }

  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
  const rawPhone = String(body.phone || '');
  const password = String(body.password || '').trim();

  const { cleanUserPhone, candidates } = normalizeIndianPhoneCandidates(rawPhone);
  if (cleanUserPhone.length < 10 || !password) {
    res.status(400).json({
      code: 'INVALID_INPUT',
      error: 'A valid 10-digit mobile number and password are required.',
    });
    return;
  }

  const forwarded = req.headers?.['x-forwarded-for'];
  const clientIp = Array.isArray(forwarded)
    ? forwarded[0]
    : String(forwarded || req.socket?.remoteAddress || 'unknown').split(',')[0].trim();
  const rateLimitKey = crypto
    .createHash('sha256')
    .update(`${cleanUserPhone}:${clientIp}`)
    .digest('hex')
    .slice(0, 32);

  try {
    const { adminAuth, adminDb, FieldValue } = await getFirebaseAdmin();

    const preCheck = await checkAndIncrementRateLimit(adminDb, rateLimitKey, false);
    if (preCheck.blocked) {
      res.setHeader('Retry-After', String(preCheck.retryAfterSec));
      res.status(429).json({
        code: 'RATE_LIMITED',
        error: 'Too many failed login attempts. Please wait 15 minutes before retrying.',
      });
      return;
    }

    // Retrieve employee doc with backend Admin privileges
    const teamSnap = await adminDb
      .collection('team')
      .where('phone', 'in', candidates)
      .limit(1)
      .get();

    if (teamSnap.empty) {
      await checkAndIncrementRateLimit(adminDb, rateLimitKey, true);
      res.status(401).json({
        code: 'INVALID_CREDENTIALS',
        error: 'Invalid mobile number or portal password.',
      });
      return;
    }

    const teamDoc = teamSnap.docs[0];
    const empData = teamDoc.data() || {};

    if (
      empData.accessRevoked ||
      empData.isAccessRevoked ||
      empData.terminated ||
      empData.isTerminated
    ) {
      res.status(403).json({
        code: 'ACCOUNT_REVOKED',
        error: 'Portal access has been revoked by administration.',
      });
      return;
    }

    if (String(empData.status || '').toLowerCase() === 'inactive') {
      res.status(403).json({
        code: 'ACCOUNT_INACTIVE',
        error: 'Your employee account is currently inactive.',
      });
      return;
    }

    // Verify salted scrypt hash first; seamlessly upgrade legacy plaintext only if present
    let passwordMatches = false;
    let credentialRotationRecommended = false;

    if (typeof empData.passwordHash === 'string' && empData.passwordHash.startsWith('scrypt$')) {
      passwordMatches = verifyPasswordScrypt(password, empData.passwordHash);
    } else if (typeof empData.password === 'string' && empData.password.trim()) {
      passwordMatches = constantTimeEquals(password, empData.password.trim());
      if (passwordMatches) {
        // Migrate verified legacy credential into salted scrypt hash and remove plaintext password
        credentialRotationRecommended = true;
        await adminDb.collection('team').doc(teamDoc.id).update({
          passwordHash: hashPasswordScrypt(password),
          password: FieldValue.delete(),
          passwordMigratedAt: new Date().toISOString(),
        });
      }
    }

    if (!passwordMatches) {
      await checkAndIncrementRateLimit(adminDb, rateLimitKey, true);
      res.status(401).json({
        code: 'INVALID_CREDENTIALS',
        error: 'Invalid mobile number or portal password.',
      });
      return;
    }

    // Resolve or provision authoritative Firebase Auth UID
    const virtualEmail = `${cleanUserPhone}@apec-erp.local`;
    const realEmail = typeof empData.email === 'string' ? empData.email.trim().toLowerCase() : '';
    let uid = String(empData.authUid || empData.userId || '').trim();

    if (!uid && realEmail) {
      try {
        const userByEmail = await adminAuth.getUserByEmail(realEmail);
        uid = userByEmail.uid;
      } catch {}
    }
    if (!uid) {
      try {
        const userByVirtual = await adminAuth.getUserByEmail(virtualEmail);
        uid = userByVirtual.uid;
      } catch {}
    }
    if (!uid) {
      const created = await adminAuth.createUser({
        email: virtualEmail,
        displayName: String(empData.name || empData.fullName || 'APEC Employee'),
        disabled: false,
      });
      uid = created.uid;
    }

    // Verify authoritative user_access record
    const accessRef = adminDb.collection('user_access').doc(uid);
    const accessSnap = await accessRef.get();
    const accessData = accessSnap.exists ? accessSnap.data() : null;
    if (accessData && accessData.active === false) {
      res.status(403).json({
        code: 'ACCOUNT_REVOKED',
        error: 'User access permissions are marked inactive.',
      });
      return;
    }

    const empEmail = realEmail || virtualEmail;
    const isAdminFlag =
      accessData?.role === 'ADMIN' ||
      TRUSTED_ADMIN_EMAILS.has(realEmail) ||
      String(empData.accessRole || empData.roleType || '').toLowerCase() === 'admin';
    const roleTier = isAdminFlag
      ? 'ADMIN'
      : accessData?.role === 'MANAGER' ||
        String(empData.accessRole || empData.roleType || '').toLowerCase() === 'manager'
      ? 'MANAGER'
      : 'EMPLOYEE';

    // Link authUid back onto team & user_access if absent so future self-reads are O(1)
    if (!accessSnap.exists) {
      const empId = String(empData.employeeId || teamDoc.id).trim();
      await accessRef.set(
        {
          uid,
          role: roleTier,
          active: true,
          employeeId: empId,
          canonicalEmployeeKey: empId.toLowerCase().replace(/[^a-z0-9_-]/g, ''),
          employeeEmail: empEmail,
          teamDocId: teamDoc.id,
          managedEmployeeIds: Array.isArray(empData.managedEmployeeIds) ? empData.managedEmployeeIds : [],
          managedEmployeeKeys: [],
          managedDepartments: Array.isArray(empData.managedDepartments) ? empData.managedDepartments : [],
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );
    }

    if (empData.authUid !== uid) {
      await adminDb.collection('team').doc(teamDoc.id).update({ authUid: uid }).catch(() => {});
    }

    // Reset rate limit counter upon verified login
    memoryRateLimits.delete(rateLimitKey);

    const customToken = await adminAuth.createCustomToken(uid, {
      role: roleTier,
      admin: roleTier === 'ADMIN',
      phoneAuth: true,
    });

    res.status(200).json({
      customToken,
      uid,
      role: roleTier,
      isAdmin: roleTier === 'ADMIN',
      credentialRotationRecommended,
    });
  } catch (err: any) {
    res.status(500).json({
      code: 'BACKEND_AUTH_FAILED',
      error: err?.message || 'Phone authentication backend error.',
    });
  }
}

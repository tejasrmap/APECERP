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
import {
  applyPortalCorsHeaders,
  getFirebaseAdmin,
  HttpReq,
  HttpRes,
  normalizeIndianPhoneCandidates,
} from './_admin';

export { normalizeIndianPhoneCandidates };

const RATE_LIMIT_MAX_ATTEMPTS = 5;
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const memoryRateLimits = new Map<string, { count: number; resetAt: number }>();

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

const BLOCKED_STATUSES = new Set(['inactive', 'terminated', 'removed', 'blocked', 'suspended']);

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

function verifyStoredCredential(empData: Record<string, any>, password: string): {
  matches: boolean;
  needsMigration: boolean;
} {
  // Prefer the current scrypt credential whenever one is present. A stale legacy
  // plaintext field must never shadow a valid passwordHash and block sign-in.
  if (typeof empData.passwordHash === 'string' && empData.passwordHash.startsWith('scrypt

export default async function handler(req: HttpReq, res: HttpRes) {
  res.setHeader('Cache-Control', 'no-store');
  applyPortalCorsHeaders(req, res);

  if (req.method === 'OPTIONS') {
    const r = res.status(204);
    if (typeof r.end === 'function') {
      r.end();
    } else {
      r.json({ ok: true });
    }
    return;
  }

  if (req.method !== 'POST') {
    res.status(405).json({ code: 'METHOD_NOT_ALLOWED', error: 'Only POST requests are permitted.' });
    return;
  }

  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
  const rawPhone = String(body.phone || '').trim();
  const rawInputEmail = String(body.email || '').trim();
  const cleanInputEmail = rawInputEmail.toLowerCase();
  const password = String(body.password || '').trim();
  const isEmailMode = Boolean(cleanInputEmail && !rawPhone);

  const { cleanUserPhone, candidates } = normalizeIndianPhoneCandidates(rawPhone);
  if (isEmailMode) {
    if (!cleanInputEmail.includes('@') || !password) {
      res.status(400).json({
        code: 'INVALID_INPUT',
        error: 'A valid corporate email address and password are required.',
      });
      return;
    }
  } else if (cleanUserPhone.length < 10 || !password) {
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
  const rateLimitIdentity = isEmailMode ? `email:${cleanInputEmail}` : cleanUserPhone;
  const rateLimitKey = crypto
    .createHash('sha256')
    .update(`${rateLimitIdentity}:${clientIp}`)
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

    const emailQueryVariants = Array.from(new Set([cleanInputEmail, rawInputEmail]));
    const teamSnap = isEmailMode
      ? await adminDb.collection('team').where('email', 'in', emailQueryVariants).limit(10).get()
      : await adminDb.collection('team').where('phone', 'in', candidates).limit(10).get();

    if (teamSnap.empty) {
      await checkAndIncrementRateLimit(adminDb, rateLimitKey, true);
      if (isEmailMode) {
        res.status(404).json({
          code: 'TEAM_NOT_FOUND',
          canFallbackFirebaseAuth: true,
          error: 'No team profile found for this email.',
        });
      } else {
        res.status(401).json({
          code: 'INVALID_CREDENTIALS',
          error: 'Invalid mobile number or portal password.',
        });
      }
      return;
    }

    const isRevokedOrInactive = (d: Record<string, any>) =>
      Boolean(
        d.accessRevoked ||
          d.isAccessRevoked ||
          d.terminated ||
          d.isTerminated ||
          d.blocked ||
          d.isBlocked ||
          BLOCKED_STATUSES.has(String(d.status || '').trim().toLowerCase())
      );

    const activeDocs = teamSnap.docs.filter((docSnap: any) => !isRevokedOrInactive(docSnap.data() || {}));

    if (activeDocs.length === 0) {
      const blockedData = teamSnap.docs[0].data() || {};
      const stLower = String(blockedData.status || '').trim().toLowerCase();
      if (
        blockedData.accessRevoked ||
        blockedData.isAccessRevoked ||
        blockedData.terminated ||
        blockedData.isTerminated ||
        blockedData.blocked ||
        blockedData.isBlocked ||
        stLower === 'terminated' ||
        stLower === 'removed' ||
        stLower === 'blocked' ||
        stLower === 'suspended'
      ) {
        res.status(403).json({
          code: 'ACCOUNT_REVOKED',
          error: 'Portal access has been revoked by administration.',
        });
      } else {
        res.status(403).json({
          code: 'ACCOUNT_INACTIVE',
          error: 'Your employee account is currently inactive.',
        });
      }
      return;
    }

    let teamDoc: any;
    let empData: Record<string, any>;
    let credentialRotationRecommended = false;

    if (!isEmailMode) {
      if (activeDocs.length > 1) {
        res.status(403).json({
          code: 'IDENTITY_CONFLICT',
          error: 'Multiple active employee records share this phone number. Contact administration for identity resolution.',
        });
        return;
      }
      teamDoc = activeDocs[0];
      empData = teamDoc.data() || {};
      const check = verifyStoredCredential(empData, password);
      if (!check.matches) {
        await checkAndIncrementRateLimit(adminDb, rateLimitKey, true);
        res.status(401).json({
          code: 'INVALID_CREDENTIALS',
          error: 'Invalid mobile number or portal password.',
        });
        return;
      }
      credentialRotationRecommended = check.needsMigration;
    } else {
      const verifiedMatches = activeDocs
        .map((docSnap: any) => ({
          docSnap,
          data: docSnap.data() || {},
          check: verifyStoredCredential(docSnap.data() || {}, password),
        }))
        .filter((entry: any) => entry.check.matches);

      if (verifiedMatches.length === 0) {
        await checkAndIncrementRateLimit(adminDb, rateLimitKey, true);
        res.status(401).json({
          code: 'INVALID_CREDENTIALS',
          canFallbackFirebaseAuth: true,
          error: 'Email or password is incorrect. Please verify your credentials.',
        });
        return;
      }

      if (verifiedMatches.length > 1) {
        res.status(403).json({
          code: 'IDENTITY_CONFLICT',
          error: 'Multiple active accounts share this email and password. Please sign in using your unique Mobile Number.',
        });
        return;
      }

      teamDoc = verifiedMatches[0].docSnap;
      empData = verifiedMatches[0].data;
      credentialRotationRecommended = verifiedMatches[0].check.needsMigration;
    }

    if (credentialRotationRecommended) {
      await adminDb.collection('team').doc(teamDoc.id).update({
        passwordHash: hashPasswordScrypt(password),
        password: FieldValue.delete(),
        passwordMigratedAt: new Date().toISOString(),
      });
    }

    // Resolve or provision authoritative, per-employee Firebase Auth UID (prevent shared-email UID hijacking)
    const docPhoneDigits = String(empData.phone || '').replace(/\D/g, '').slice(-10);
    const virtualIdentity =
      cleanUserPhone.length >= 10
        ? cleanUserPhone
        : docPhoneDigits.length >= 10
        ? `91${docPhoneDigits}`
        : teamDoc.id.toLowerCase();
    const virtualEmail = `${virtualIdentity}@apec-erp.local`;
    const rawEmpEmail = typeof empData.email === 'string' ? empData.email.trim() : '';
    const realEmail = rawEmpEmail.toLowerCase();
    let isRealEmailExclusive = false;
    if (realEmail && realEmail.includes('@') && !realEmail.endsWith('@apec-erp.local')) {
      try {
        const emailVariants = Array.from(new Set([realEmail, rawEmpEmail]));
        const emailTeamSnap = await adminDb
          .collection('team')
          .where('email', 'in', emailVariants)
          .limit(2)
          .get();
        isRealEmailExclusive =
          emailTeamSnap.docs.length === 0 ||
          (emailTeamSnap.docs.length === 1 && emailTeamSnap.docs[0].id === teamDoc.id);
      } catch {
        isRealEmailExclusive = false;
      }
    }

    let uid = String(empData.authUid || empData.userId || '').trim();
    if (uid) {
      try {
        const linkedAccessSnap = await adminDb.collection('user_access').doc(uid).get();
        const linkedTeamDocId = linkedAccessSnap.exists ? linkedAccessSnap.data()?.teamDocId : '';
        if (linkedTeamDocId && linkedTeamDocId !== teamDoc.id) {
          uid = '';
        }
      } catch {}
    }

    if (!uid && isRealEmailExclusive && realEmail) {
      try {
        const userByEmail = await adminAuth.getUserByEmail(realEmail);
        const candidateAccessSnap = await adminDb.collection('user_access').doc(userByEmail.uid).get();
        const candidateTeamDocId = candidateAccessSnap.exists ? candidateAccessSnap.data()?.teamDocId : '';
        if (!candidateTeamDocId || candidateTeamDocId === teamDoc.id) {
          uid = userByEmail.uid;
        }
      } catch {}
    }
    if (!uid) {
      try {
        const userByVirtual = await adminAuth.getUserByEmail(virtualEmail);
        uid = userByVirtual.uid;
      } catch {}
    }
    if (!uid) {
      const targetCreateEmail = isRealEmailExclusive && realEmail ? realEmail : virtualEmail;
      try {
        const created = await adminAuth.createUser({
          email: targetCreateEmail,
          displayName: String(empData.name || empData.fullName || 'APEC Employee'),
          disabled: false,
        });
        uid = created.uid;
      } catch {
        const createdFallback = await adminAuth.createUser({
          email: virtualEmail,
          displayName: String(empData.name || empData.fullName || 'APEC Employee'),
          disabled: false,
        });
        uid = createdFallback.uid;
      }
    }

    // Verify authoritative Firebase Auth disabled state & user_access record
    try {
      const authUserRec = await adminAuth.getUser(uid);
      if (authUserRec?.disabled) {
        await adminDb
          .collection('user_access')
          .doc(uid)
          .set({ active: false, updatedAt: new Date().toISOString() }, { merge: true })
          .catch(() => {});
        res.status(403).json({
          code: 'ACCOUNT_REVOKED',
          error: 'Your employee account has been disabled or revoked by administration.',
        });
        return;
      }
    } catch {}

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

    const empEmail = isRealEmailExclusive && realEmail ? realEmail : virtualEmail;
    const isAdminFlag =
      accessData?.role === 'ADMIN' ||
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
      phoneAuth: !isEmailMode,
      emailAuth: isEmailMode,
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
      error: err?.message || 'Portal authentication backend error.',
    });
  }
}
)) {
    return {
      matches: verifyPasswordScrypt(password, empData.passwordHash),
      needsMigration: false,
    };
  }

  // Support one-time migration for records that have not yet received a scrypt hash.
  if (typeof empData.password === 'string' && empData.password.trim()) {
    return {
      matches: constantTimeEquals(password, empData.password.trim()),
      needsMigration: true,
    };
  }

  return { matches: false, needsMigration: false };
}

export default async function handler(req: HttpReq, res: HttpRes) {
  res.setHeader('Cache-Control', 'no-store');
  applyPortalCorsHeaders(req, res);

  if (req.method === 'OPTIONS') {
    const r = res.status(204);
    if (typeof r.end === 'function') {
      r.end();
    } else {
      r.json({ ok: true });
    }
    return;
  }

  if (req.method !== 'POST') {
    res.status(405).json({ code: 'METHOD_NOT_ALLOWED', error: 'Only POST requests are permitted.' });
    return;
  }

  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
  const rawPhone = String(body.phone || '').trim();
  const rawInputEmail = String(body.email || '').trim();
  const cleanInputEmail = rawInputEmail.toLowerCase();
  const password = String(body.password || '').trim();
  const isEmailMode = Boolean(cleanInputEmail && !rawPhone);

  const { cleanUserPhone, candidates } = normalizeIndianPhoneCandidates(rawPhone);
  if (isEmailMode) {
    if (!cleanInputEmail.includes('@') || !password) {
      res.status(400).json({
        code: 'INVALID_INPUT',
        error: 'A valid corporate email address and password are required.',
      });
      return;
    }
  } else if (cleanUserPhone.length < 10 || !password) {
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
  const rateLimitIdentity = isEmailMode ? `email:${cleanInputEmail}` : cleanUserPhone;
  const rateLimitKey = crypto
    .createHash('sha256')
    .update(`${rateLimitIdentity}:${clientIp}`)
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

    const emailQueryVariants = Array.from(new Set([cleanInputEmail, rawInputEmail]));
    const teamSnap = isEmailMode
      ? await adminDb.collection('team').where('email', 'in', emailQueryVariants).limit(10).get()
      : await adminDb.collection('team').where('phone', 'in', candidates).limit(10).get();

    if (teamSnap.empty) {
      await checkAndIncrementRateLimit(adminDb, rateLimitKey, true);
      if (isEmailMode) {
        res.status(404).json({
          code: 'TEAM_NOT_FOUND',
          canFallbackFirebaseAuth: true,
          error: 'No team profile found for this email.',
        });
      } else {
        res.status(401).json({
          code: 'INVALID_CREDENTIALS',
          error: 'Invalid mobile number or portal password.',
        });
      }
      return;
    }

    const isRevokedOrInactive = (d: Record<string, any>) =>
      Boolean(
        d.accessRevoked ||
          d.isAccessRevoked ||
          d.terminated ||
          d.isTerminated ||
          d.blocked ||
          d.isBlocked ||
          BLOCKED_STATUSES.has(String(d.status || '').trim().toLowerCase())
      );

    const activeDocs = teamSnap.docs.filter((docSnap: any) => !isRevokedOrInactive(docSnap.data() || {}));

    if (activeDocs.length === 0) {
      const blockedData = teamSnap.docs[0].data() || {};
      const stLower = String(blockedData.status || '').trim().toLowerCase();
      if (
        blockedData.accessRevoked ||
        blockedData.isAccessRevoked ||
        blockedData.terminated ||
        blockedData.isTerminated ||
        blockedData.blocked ||
        blockedData.isBlocked ||
        stLower === 'terminated' ||
        stLower === 'removed' ||
        stLower === 'blocked' ||
        stLower === 'suspended'
      ) {
        res.status(403).json({
          code: 'ACCOUNT_REVOKED',
          error: 'Portal access has been revoked by administration.',
        });
      } else {
        res.status(403).json({
          code: 'ACCOUNT_INACTIVE',
          error: 'Your employee account is currently inactive.',
        });
      }
      return;
    }

    let teamDoc: any;
    let empData: Record<string, any>;
    let credentialRotationRecommended = false;

    if (!isEmailMode) {
      if (activeDocs.length > 1) {
        res.status(403).json({
          code: 'IDENTITY_CONFLICT',
          error: 'Multiple active employee records share this phone number. Contact administration for identity resolution.',
        });
        return;
      }
      teamDoc = activeDocs[0];
      empData = teamDoc.data() || {};
      const check = verifyStoredCredential(empData, password);
      if (!check.matches) {
        await checkAndIncrementRateLimit(adminDb, rateLimitKey, true);
        res.status(401).json({
          code: 'INVALID_CREDENTIALS',
          error: 'Invalid mobile number or portal password.',
        });
        return;
      }
      credentialRotationRecommended = check.needsMigration;
    } else {
      const verifiedMatches = activeDocs
        .map((docSnap: any) => ({
          docSnap,
          data: docSnap.data() || {},
          check: verifyStoredCredential(docSnap.data() || {}, password),
        }))
        .filter((entry: any) => entry.check.matches);

      if (verifiedMatches.length === 0) {
        await checkAndIncrementRateLimit(adminDb, rateLimitKey, true);
        res.status(401).json({
          code: 'INVALID_CREDENTIALS',
          canFallbackFirebaseAuth: true,
          error: 'Email or password is incorrect. Please verify your credentials.',
        });
        return;
      }

      if (verifiedMatches.length > 1) {
        res.status(403).json({
          code: 'IDENTITY_CONFLICT',
          error: 'Multiple active accounts share this email and password. Please sign in using your unique Mobile Number.',
        });
        return;
      }

      teamDoc = verifiedMatches[0].docSnap;
      empData = verifiedMatches[0].data;
      credentialRotationRecommended = verifiedMatches[0].check.needsMigration;
    }

    if (credentialRotationRecommended) {
      await adminDb.collection('team').doc(teamDoc.id).update({
        passwordHash: hashPasswordScrypt(password),
        password: FieldValue.delete(),
        passwordMigratedAt: new Date().toISOString(),
      });
    }

    // Resolve or provision authoritative, per-employee Firebase Auth UID (prevent shared-email UID hijacking)
    const docPhoneDigits = String(empData.phone || '').replace(/\D/g, '').slice(-10);
    const virtualIdentity =
      cleanUserPhone.length >= 10
        ? cleanUserPhone
        : docPhoneDigits.length >= 10
        ? `91${docPhoneDigits}`
        : teamDoc.id.toLowerCase();
    const virtualEmail = `${virtualIdentity}@apec-erp.local`;
    const rawEmpEmail = typeof empData.email === 'string' ? empData.email.trim() : '';
    const realEmail = rawEmpEmail.toLowerCase();
    let isRealEmailExclusive = false;
    if (realEmail && realEmail.includes('@') && !realEmail.endsWith('@apec-erp.local')) {
      try {
        const emailVariants = Array.from(new Set([realEmail, rawEmpEmail]));
        const emailTeamSnap = await adminDb
          .collection('team')
          .where('email', 'in', emailVariants)
          .limit(2)
          .get();
        isRealEmailExclusive =
          emailTeamSnap.docs.length === 0 ||
          (emailTeamSnap.docs.length === 1 && emailTeamSnap.docs[0].id === teamDoc.id);
      } catch {
        isRealEmailExclusive = false;
      }
    }

    let uid = String(empData.authUid || empData.userId || '').trim();
    if (uid) {
      try {
        const linkedAccessSnap = await adminDb.collection('user_access').doc(uid).get();
        const linkedTeamDocId = linkedAccessSnap.exists ? linkedAccessSnap.data()?.teamDocId : '';
        if (linkedTeamDocId && linkedTeamDocId !== teamDoc.id) {
          uid = '';
        }
      } catch {}
    }

    if (!uid && isRealEmailExclusive && realEmail) {
      try {
        const userByEmail = await adminAuth.getUserByEmail(realEmail);
        const candidateAccessSnap = await adminDb.collection('user_access').doc(userByEmail.uid).get();
        const candidateTeamDocId = candidateAccessSnap.exists ? candidateAccessSnap.data()?.teamDocId : '';
        if (!candidateTeamDocId || candidateTeamDocId === teamDoc.id) {
          uid = userByEmail.uid;
        }
      } catch {}
    }
    if (!uid) {
      try {
        const userByVirtual = await adminAuth.getUserByEmail(virtualEmail);
        uid = userByVirtual.uid;
      } catch {}
    }
    if (!uid) {
      const targetCreateEmail = isRealEmailExclusive && realEmail ? realEmail : virtualEmail;
      try {
        const created = await adminAuth.createUser({
          email: targetCreateEmail,
          displayName: String(empData.name || empData.fullName || 'APEC Employee'),
          disabled: false,
        });
        uid = created.uid;
      } catch {
        const createdFallback = await adminAuth.createUser({
          email: virtualEmail,
          displayName: String(empData.name || empData.fullName || 'APEC Employee'),
          disabled: false,
        });
        uid = createdFallback.uid;
      }
    }

    // Verify authoritative Firebase Auth disabled state & user_access record
    try {
      const authUserRec = await adminAuth.getUser(uid);
      if (authUserRec?.disabled) {
        await adminDb
          .collection('user_access')
          .doc(uid)
          .set({ active: false, updatedAt: new Date().toISOString() }, { merge: true })
          .catch(() => {});
        res.status(403).json({
          code: 'ACCOUNT_REVOKED',
          error: 'Your employee account has been disabled or revoked by administration.',
        });
        return;
      }
    } catch {}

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

    const empEmail = isRealEmailExclusive && realEmail ? realEmail : virtualEmail;
    const isAdminFlag =
      accessData?.role === 'ADMIN' ||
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
      phoneAuth: !isEmailMode,
      emailAuth: isEmailMode,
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
      error: err?.message || 'Portal authentication backend error.',
    });
  }
}

/**
 * Trusted Serverless Phone Portal Authentication Endpoint (`/api/auth/phone-login`).
 *
 * Security Guarantees:
 *  - Replaces insecure pre-auth client-side `team` queries & plaintext comparisons
 *  - Verifies salted `scrypt` password hashes with constant-time comparison
 *  - Checks revocation, termination, and `user_access/{uid}.active`
 *  - Issues short-lived Firebase Custom Auth Tokens (`createCustomToken`)
 *  - Never returns passwords, hashes, Aadhaar, PAN, or bank PII
 */

import crypto from 'node:crypto';
import {
  applyPortalCorsHeaders,
  getFirebaseAdmin,
  normalizeIndianPhoneCandidates,
} from './_admin.js';
import type { HttpReq, HttpRes } from './_admin.js';

export { normalizeIndianPhoneCandidates };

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

export function verifyStoredCredential(empData: Record<string, any>, password: string): {
  matches: boolean;
  needsMigration: boolean;
} {
  const hasHash = typeof empData.passwordHash === 'string' && empData.passwordHash.startsWith('scrypt$');
  const hasPlain = typeof empData.password === 'string' && empData.password.trim().length > 0;
  const updatedMs = empData.passwordUpdatedAt ? Date.parse(String(empData.passwordUpdatedAt)) : NaN;
  const migratedMs = empData.passwordMigratedAt ? Date.parse(String(empData.passwordMigratedAt)) : NaN;
  const plainIsNewer =
    hasPlain &&
    !Number.isNaN(updatedMs) &&
    (Number.isNaN(migratedMs) || updatedMs > migratedMs);

  // If Admin explicitly rotated the plaintext password more recently than the last scrypt migration,
  // verify and re-migrate that newer password instead of shadowing it with an obsolete hash.
  if (plainIsNewer) {
    return {
      matches: constantTimeEquals(password, empData.password.trim()),
      needsMigration: true,
    };
  }

  // Otherwise prefer the current scrypt credential so stale un-deleted plaintext never shadows a valid hash.
  if (hasHash) {
    const matches = verifyPasswordScrypt(password, empData.passwordHash);
    return {
      matches,
      needsMigration: matches && hasPlain,
    };
  }

  // Support one-time migration for records that have not yet received a scrypt hash.
  if (hasPlain) {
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

  const { cleanUserPhone, last10, candidates } = normalizeIndianPhoneCandidates(rawPhone);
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

  try {
    const { adminAuth, adminDb, FieldValue } = await getFirebaseAdmin();

    const emailQueryVariants = Array.from(new Set([cleanInputEmail, rawInputEmail]));
    let teamSnap = isEmailMode
      ? await adminDb.collection('team').where('email', 'in', emailQueryVariants).limit(10).get()
      : await adminDb.collection('team').where('phone', 'in', candidates).limit(10).get();

    // Fallback scan for hyphenated, space-padded, numeric, or alternate-field phone values in `team`
    if (!isEmailMode && teamSnap.empty && last10.length === 10) {
      const rosterSnap = await adminDb.collection('team').limit(250).get();
      const matchedDocs = rosterSnap.docs.filter((docSnap: any) => {
        const d = docSnap.data() || {};
        return [d.phone, d.mobile, d.phoneNumber].some((val) => {
          const digits = String(val ?? '').replace(/\D/g, '');
          return digits.length >= 10 && digits.slice(-10) === last10;
        });
      });
      teamSnap = { empty: matchedDocs.length === 0, size: matchedDocs.length, docs: matchedDocs };
    }

    if (teamSnap.empty) {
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

    // Link authUid back onto team & keep user_access identity fields synchronized so self-writes match rules
    const empId = String(empData.employeeId || teamDoc.id).trim();
    const canonicalEmployeeKey = empId.toLowerCase().replace(/[^a-z0-9_-]/g, '');
    const needsAccessSync =
      !accessSnap.exists ||
      accessData?.employeeId !== empId ||
      accessData?.canonicalEmployeeKey !== canonicalEmployeeKey ||
      accessData?.employeeEmail !== empEmail ||
      accessData?.teamDocId !== teamDoc.id;

    if (needsAccessSync) {
      await accessRef.set(
        {
          uid,
          role: roleTier,
          active: true,
          employeeId: empId,
          canonicalEmployeeKey,
          employeeEmail: empEmail,
          teamDocId: teamDoc.id,
          managedEmployeeIds: Array.isArray(empData.managedEmployeeIds) ? empData.managedEmployeeIds : [],
          managedEmployeeKeys: Array.isArray(accessData?.managedEmployeeKeys) ? accessData.managedEmployeeKeys : [],
          managedDepartments: Array.isArray(empData.managedDepartments) ? empData.managedDepartments : [],
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );
    }

    if (empData.authUid !== uid) {
      await adminDb.collection('team').doc(teamDoc.id).update({ authUid: uid }).catch(() => {});
    }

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

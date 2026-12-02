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
  end?: () => void;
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
  const spaced10 = last10.length === 10 ? `${last10.slice(0, 5)} ${last10.slice(5)}` : last10;
  const candidates = Array.from(
    new Set([
      cleanUserPhone,
      `+${cleanUserPhone}`,
      last10,
      `+91${last10}`,
      `91${last10}`,
      `0${last10}`,
      `+91 ${last10}`,
      spaced10,
      `+91 ${spaced10}`,
    ])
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

const DELETE_SENTINEL = { __deleteField: true };

function base64Url(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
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
      if (val !== undefined && val !== DELETE_SENTINEL) fields[k] = encodeFsVal(val);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(v) };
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

async function createRestAdminBridge() {
  const rawSa = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!rawSa) {
    throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON environment variable is required when firebase-admin is unavailable.');
  }
  const sa = parseServiceAccountEnv(rawSa);
  const projectId: string = sa.project_id || process.env.FIREBASE_PROJECT_ID || 'apec-erp';
  const nowSec = Math.floor(Date.now() / 1000);
  const h = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const p = base64Url(JSON.stringify({
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/cloud-platform https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/identitytoolkit https://www.googleapis.com/auth/firebase',
    aud: sa.token_uri || 'https://oauth2.googleapis.com/token',
    iat: nowSec,
    exp: nowSec + 3600,
  }));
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

  const docHandle = (col: string, id: string) => ({
    async get() {
      const r = await fetch(`${fsBase}/${col}/${encodeURIComponent(id)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (r.status === 404) return { exists: false, id, data: () => undefined };
      if (!r.ok) throw new Error(`Firestore GET failed (${r.status})`);
      const json = (await r.json()) as any;
      const out: Record<string, any> = {};
      for (const [k, v] of Object.entries(json.fields || {})) out[k] = decodeFsVal(v);
      return { exists: true, id, data: () => out };
    },
    async set(data: Record<string, any>, opts?: { merge?: boolean }) {
      return this.patch(data, opts?.merge !== false);
    },
    async update(data: Record<string, any>) {
      return this.patch(data, true);
    },
    async patch(data: Record<string, any>, merge = true) {
      const fields: Record<string, any> = {};
      const params = new URLSearchParams();
      for (const [k, v] of Object.entries(data)) {
        if (merge) params.append('updateMask.fieldPaths', k);
        if (v !== DELETE_SENTINEL && v !== undefined) fields[k] = encodeFsVal(v);
      }
      const qStr = params.toString();
      const r = await fetch(`${fsBase}/${col}/${encodeURIComponent(id)}${qStr ? `?${qStr}` : ''}`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields }),
      });
      if (!r.ok) throw new Error(`Firestore PATCH failed (${r.status})`);
    },
  });

  const adminDb = {
    collection(col: string) {
      return {
        doc: (id: string) => docHandle(col, id),
        where(fieldPath: string, _op: string, values: string[]) {
          return {
            limit(lim: number) {
              return {
                async get() {
                  const r = await fetch(`${fsBase}:runQuery`, {
                    method: 'POST',
                    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                      structuredQuery: {
                        from: [{ collectionId: col }],
                        where: {
                          fieldFilter: {
                            field: { fieldPath },
                            op: 'IN',
                            value: { arrayValue: { values: values.map((s) => ({ stringValue: s })) } },
                          },
                        },
                        limit: lim,
                      },
                    }),
                  });
                  if (!r.ok) throw new Error(`Firestore runQuery failed (${r.status})`);
                  const rows = (await r.json()) as any[];
                  const docs = rows
                    .filter((row) => row.document)
                    .map((row) => {
                      const docObj = row.document;
                      const id = String(docObj.name).split('/').pop() || '';
                      const out: Record<string, any> = {};
                      for (const [k, v] of Object.entries(docObj.fields || {})) out[k] = decodeFsVal(v);
                      return { id, data: () => out };
                    });
                  return { empty: docs.length === 0, size: docs.length, docs };
                },
              };
            },
          };
        },
      };
    },
  };

  const adminAuth = {
    async getUserByEmail(email: string) {
      const r = await fetch(`${idpBase}/accounts:lookup`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: [email] }),
      });
      if (!r.ok) throw new Error('User lookup failed');
      const json = (await r.json()) as any;
      const u = json.users?.[0];
      if (!u) throw new Error('User not found');
      return { uid: u.localId, disabled: Boolean(u.disabled) };
    },
    async createUser(params: { email: string; displayName?: string; disabled?: boolean }) {
      const r = await fetch(`${idpBase}/accounts`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: params.email,
          displayName: params.displayName,
          disabled: Boolean(params.disabled),
        }),
      });
      if (!r.ok) throw new Error(`createUser failed (${r.status})`);
      const json = (await r.json()) as any;
      return { uid: json.localId };
    },
    async createCustomToken(uid: string, developerClaims?: Record<string, any>) {
      const iat = Math.floor(Date.now() / 1000);
      const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
      const payload = base64Url(JSON.stringify({
        iss: sa.client_email,
        sub: sa.client_email,
        aud: 'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit',
        iat,
        exp: iat + 3600,
        uid,
        claims: developerClaims || {},
      }));
      const sigToken = crypto.sign('RSA-SHA256', Buffer.from(`${header}.${payload}`), sa.private_key);
      return `${header}.${payload}.${base64Url(sigToken)}`;
    },
  };

  return { adminAuth, adminDb, FieldValue: { delete: () => DELETE_SENTINEL } };
}

async function getFirebaseAdmin() {
  try {
    const req = new Function('m', 'return import(m)');
    const adminApp = await req('firebase-admin/app');
    const adminAuth = await req('firebase-admin/auth');
    const adminFirestore = await req('firebase-admin/firestore');

    if (!adminApp.getApps().length) {
      const rawSa = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
      if (rawSa) {
        const parsed = parseServiceAccountEnv(rawSa);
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
  } catch {
    return createRestAdminBridge();
  }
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

function verifyStoredCredential(empData: Record<string, any>, password: string): {
  matches: boolean;
  needsMigration: boolean;
} {
  if (typeof empData.password === 'string' && empData.password.trim()) {
    return {
      matches: constantTimeEquals(password, empData.password.trim()),
      needsMigration: true,
    };
  }
  if (typeof empData.passwordHash === 'string' && empData.passwordHash.startsWith('scrypt$')) {
    return {
      matches: verifyPasswordScrypt(password, empData.passwordHash),
      needsMigration: false,
    };
  }
  return { matches: false, needsMigration: false };
}

const ALLOWED_PORTAL_ORIGINS = new Set([
  'https://erp.apecpowersolutions.com',
  'https://www.apecpowersolutions.com',
  'https://localhost',
  'http://localhost',
  'capacitor://localhost',
]);

function applyPortalCorsHeaders(req: HttpReq, res: HttpRes) {
  const originHeader = req.headers?.origin;
  const origin = Array.isArray(originHeader) ? originHeader[0] : String(originHeader || '');
  if (origin && (ALLOWED_PORTAL_ORIGINS.has(origin) || /^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(origin))) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Max-Age', '86400');
  }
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
          String(d.status || '').toLowerCase() === 'inactive'
      );

    const activeDocs = teamSnap.docs.filter((docSnap: any) => !isRevokedOrInactive(docSnap.data() || {}));

    if (activeDocs.length === 0) {
      const blockedData = teamSnap.docs[0].data() || {};
      if (
        blockedData.accessRevoked ||
        blockedData.isAccessRevoked ||
        blockedData.terminated ||
        blockedData.isTerminated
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

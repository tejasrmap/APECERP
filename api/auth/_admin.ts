import crypto from 'node:crypto';

export interface HttpReq {
  method?: string;
  body?: any;
  headers?: Record<string, string | string[] | undefined>;
  socket?: { remoteAddress?: string };
}

export interface HttpRes {
  status: (code: number) => HttpRes;
  json: (payload: any) => void;
  setHeader: (name: string, value: string) => void;
  end?: () => void;
}

export const TRUSTED_ADMIN_EMAILS = new Set([
  'admin@apecpowersolutions.com',
  'managingdirector@apecpowersolutions.com',
]);

const ALLOWED_PORTAL_ORIGINS = new Set([
  'https://erp.apecpowersolutions.com',
  'https://www.apecpowersolutions.com',
  'https://localhost',
  'http://localhost',
  'capacitor://localhost',
]);

export function applyPortalCorsHeaders(req: HttpReq, res: HttpRes) {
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

export function parseServiceAccountEnv(rawSa: string) {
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

export async function createRestAdminBridge() {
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

  const executeQuery = async (
    col: string,
    fieldPath: string | null,
    op: 'IN' | 'EQUAL' | null,
    val: any,
    lim: number
  ) => {
    const structuredQuery: Record<string, any> = {
      from: [{ collectionId: col }],
      limit: lim,
    };
    if (fieldPath && op) {
      structuredQuery.where = {
        fieldFilter: {
          field: { fieldPath },
          op,
          value:
            op === 'IN'
              ? { arrayValue: { values: (val as string[]).map((s) => ({ stringValue: s })) } }
              : encodeFsVal(val),
        },
      };
    }
    const r = await fetch(`${fsBase}:runQuery`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ structuredQuery }),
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
  };

  const adminDb = {
    collection(col: string) {
      return {
        doc: (id: string) => docHandle(col, id),
        limit: (lim: number) => ({
          get: () => executeQuery(col, null, null, null, lim),
        }),
        get: () => executeQuery(col, null, null, null, 250),
        where(fieldPath: string, opStr: string, val: any) {
          const op = opStr === 'in' ? 'IN' : 'EQUAL';
          return {
            limit: (lim: number) => ({
              get: () => executeQuery(col, fieldPath, op, val, lim),
            }),
            get: () => executeQuery(col, fieldPath, op, val, 100),
          };
        },
      };
    },
  };

  const adminAuth = {
    async verifyIdToken(idToken: string) {
      const r = await fetch(`${idpBase}/accounts:lookup`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      });
      if (!r.ok) throw new Error('Invalid or expired Firebase ID token');
      const json = (await r.json()) as any;
      const u = json.users?.[0];
      if (!u || !u.localId) throw new Error('Firebase user not found');
      let claims: Record<string, any> = {};
      if (u.customAttributes) {
        try { claims = JSON.parse(u.customAttributes); } catch {}
      }
      return {
        uid: String(u.localId),
        email: String(u.email || '').trim().toLowerCase(),
        disabled: Boolean(u.disabled),
        ...claims,
      };
    },
    async getUser(uid: string) {
      const r = await fetch(`${idpBase}/accounts:lookup`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ localId: [uid] }),
      });
      if (!r.ok) throw new Error('User lookup failed');
      const json = (await r.json()) as any;
      const u = json.users?.[0];
      if (!u) throw new Error('User not found');
      return { uid: String(u.localId), email: u.email || null, disabled: Boolean(u.disabled) };
    },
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
      return { uid: String(u.localId), email: u.email || null, disabled: Boolean(u.disabled) };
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
    async updateUser(uid: string, params: { disabled?: boolean; validSince?: number }) {
      const body: Record<string, any> = { localId: uid };
      if (typeof params.disabled === 'boolean') body.disableUser = params.disabled;
      if (typeof params.validSince === 'number') body.validSince = String(params.validSince);
      const r = await fetch(`${idpBase}/accounts:update`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!r.ok) throw new Error(`updateUser failed (${r.status})`);
      return { uid };
    },
    async revokeRefreshTokens(uid: string) {
      const validSince = Math.floor(Date.now() / 1000);
      await this.updateUser(uid, { validSince });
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

export async function getFirebaseAdmin() {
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

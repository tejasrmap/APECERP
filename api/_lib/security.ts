import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

const DEFAULT_PROJECT_ID = process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID || 'apec-erp';
const ALLOWED_ORIGINS = new Set([
  'https://erp.apecpowersolutions.com',
  'https://localhost',
  'http://localhost',
  'http://localhost:3000',
  'http://127.0.0.1:4173',
  'capacitor://localhost',
]);

export function applyCors(req: IncomingMessage, res: ServerResponse): boolean {
  const origin = String(req.headers.origin || '');
  if (origin && (ALLOWED_ORIGINS.has(origin) || origin.endsWith('.vercel.app'))) {
    res.setHeader('Access-Control-Allow-Origin', origin);
  } else {
    res.setHeader('Access-Control-Allow-Origin', 'https://erp.apecpowersolutions.com');
  }
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Max-Age', '86400');

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return true;
  }
  return false;
}

export function sendJson(res: ServerResponse, status: number, body: Record<string, any>): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(body));
}

export async function readJsonBody<T = Record<string, any>>(req: IncomingMessage): Promise<T> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {} as T;
  return JSON.parse(raw) as T;
}

// Cache Google SecureToken JWKS keys
let cachedJwks: { keys: any[]; expiresAt: number } | null = null;

async function getGoogleJwks(): Promise<any[]> {
  if (cachedJwks && Date.now() < cachedJwks.expiresAt) {
    return cachedJwks.keys;
  }
  const resp = await fetch(
    'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'
  );
  if (!resp.ok) {
    throw new Error('Failed to retrieve Google JWKS public keys for token verification.');
  }
  const json: any = await resp.json();
  cachedJwks = {
    keys: Array.isArray(json.keys) ? json.keys : [],
    expiresAt: Date.now() + 3600_000,
  };
  return cachedJwks.keys;
}

export interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  rawToken: string;
  claims: Record<string, any>;
}

/**
 * Cryptographically verifies a Firebase Auth RS256 ID token against Google's JWKS keys.
 */
export async function verifyFirebaseRequestUser(req: IncomingMessage): Promise<VerifiedFirebaseUser> {
  const authHeader = String(req.headers.authorization || '');
  if (!authHeader.startsWith('Bearer ')) {
    throw Object.assign(new Error('Missing Firebase Authorization Bearer token.'), { statusCode: 401 });
  }
  const token = authHeader.slice(7).trim();
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw Object.assign(new Error('Malformed JWT token.'), { statusCode: 401 });
  }

  const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
  const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));

  if (header.alg !== 'RS256' || !header.kid) {
    throw Object.assign(new Error('Unsupported token signature algorithm.'), { statusCode: 401 });
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw Object.assign(new Error('Firebase ID token expired.'), { statusCode: 401 });
  }
  if (payload.aud !== DEFAULT_PROJECT_ID) {
    throw Object.assign(new Error('Token audience mismatch.'), { statusCode: 401 });
  }
  if (payload.iss !== `https://securetoken.google.com/${DEFAULT_PROJECT_ID}`) {
    throw Object.assign(new Error('Token issuer mismatch.'), { statusCode: 401 });
  }

  const keys = await getGoogleJwks();
  const jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) {
    throw Object.assign(new Error('Signing key ID not found in Google JWKS.'), { statusCode: 401 });
  }

  const keyObj = crypto.createPublicKey({ key: jwk, format: 'jwk' });
  const signingInput = Buffer.from(`${parts[0]}.${parts[1]}`);
  const signature = Buffer.from(parts[2], 'base64url');
  const valid = crypto.verify('RSA-SHA256', signingInput, keyObj, signature);

  if (!valid) {
    throw Object.assign(new Error('Invalid Firebase ID token signature.'), { statusCode: 401 });
  }

  return {
    uid: String(payload.sub || payload.user_id || ''),
    email: String(payload.email || '').toLowerCase(),
    rawToken: token,
    claims: payload,
  };
}

export function getQrSigningSecret(): string {
  const secret = process.env.QR_SIGNING_SECRET || '';
  if (!secret || secret.length < 16) {
    throw Object.assign(
      new Error('Server QR_SIGNING_SECRET environment variable is not configured.'),
      { statusCode: 503 }
    );
  }
  return secret;
}

export function getFaceEncryptionKey(): Buffer {
  const raw = process.env.FACE_TEMPLATE_SECRET || process.env.QR_SIGNING_SECRET || '';
  if (!raw || raw.length < 16) {
    throw Object.assign(
      new Error('Server FACE_TEMPLATE_SECRET environment variable is not configured.'),
      { statusCode: 503 }
    );
  }
  return crypto.createHash('sha256').update(raw, 'utf8').digest();
}

export function signQrTokenPayload(fields: {
  tid: string;
  lid: string;
  act: string;
  iat: number;
  exp: number;
  n: string;
}): string {
  const secret = getQrSigningSecret();
  const canonical = `${fields.tid}|${fields.lid}|${fields.act}|${fields.iat}|${fields.exp}|${fields.n}`;
  return crypto.createHmac('sha256', secret).update(canonical).digest('base64url');
}

export function verifyQrTokenSignature(
  fields: { tid: string; lid: string; act: string; iat: number; exp: number; n: string; sig: string }
): boolean {
  const expected = signQrTokenPayload(fields);
  const a = Buffer.from(expected);
  const b = Buffer.from(String(fields.sig || ''));
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function encryptEmbeddingVector(embedding: number[]): { iv: string; tag: string; ct: string } {
  const key = getFaceEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const pt = Buffer.from(JSON.stringify(embedding), 'utf8');
  const ct = Buffer.concat([cipher.update(pt), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    ct: ct.toString('base64'),
  };
}

export function decryptEmbeddingVector(payload: { iv: string; tag: string; ct: string }): number[] {
  const key = getFaceEncryptionKey();
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    key,
    Buffer.from(payload.iv, 'base64')
  );
  decipher.setAuthTag(Buffer.from(payload.tag, 'base64'));
  const pt = Buffer.concat([
    decipher.update(Buffer.from(payload.ct, 'base64')),
    decipher.final(),
  ]);
  return JSON.parse(pt.toString('utf8'));
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom > 0 ? dot / denom : 0;
}

// Service account access token cache for Firestore Admin REST + FCM v1 API
let cachedSaToken: { token: string; expiresAt: number } | null = null;

export async function getAdminAccessToken(): Promise<{ token: string; projectId: string } | null> {
  const saRaw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!saRaw) return null;
  const sa = JSON.parse(saRaw);
  const projectId = sa.project_id || DEFAULT_PROJECT_ID;

  if (cachedSaToken && Date.now() < cachedSaToken.expiresAt) {
    return { token: cachedSaToken.token, projectId };
  }

  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
  const claim = Buffer.from(
    JSON.stringify({
      iss: sa.client_email,
      scope:
        'https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/firebase.messaging',
      aud: 'https://oauth2.googleapis.com/token',
      iat: now,
      exp: now + 3600,
    })
  ).toString('base64url');

  const signer = crypto.createSign('RSA-SHA256');
  signer.update(`${header}.${claim}`);
  const sig = signer.sign(sa.private_key, 'base64url');
  const assertion = `${header}.${claim}.${sig}`;

  const tokenResp = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });
  if (!tokenResp.ok) {
    throw new Error(`Service account OAuth error: HTTP ${tokenResp.status}`);
  }
  const tokenJson: any = await tokenResp.json();
  cachedSaToken = {
    token: tokenJson.access_token,
    expiresAt: Date.now() + 50 * 60_000,
  };
  return { token: cachedSaToken.token, projectId };
}

export function getFirestoreBaseUrl(projectId: string = DEFAULT_PROJECT_ID): string {
  return `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents`;
}

// Convert JS primitives to Firestore REST `fields` values cleanly
export function toFsValue(val: any): any {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (typeof val === 'string') return { stringValue: val };
  if (Array.isArray(val)) return { arrayValue: { values: val.map(toFsValue) } };
  if (typeof val === 'object') {
    const fields: Record<string, any> = {};
    Object.entries(val).forEach(([k, v]) => {
      if (v !== undefined) fields[k] = toFsValue(v);
    });
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

export function fromFsFields(fields: Record<string, any> | undefined): Record<string, any> {
  if (!fields) return {};
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(fields)) {
    out[k] = fromFsValue(v);
  }
  return out;
}

export function fromFsValue(val: any): any {
  if (!val || typeof val !== 'object') return null;
  if ('nullValue' in val) return null;
  if ('booleanValue' in val) return val.booleanValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('stringValue' in val) return val.stringValue;
  if ('timestampValue' in val) return val.timestampValue;
  if ('arrayValue' in val) return (val.arrayValue?.values || []).map(fromFsValue);
  if ('mapValue' in val) return fromFsFields(val.mapValue?.fields);
  return null;
}

export async function fsGetDoc(
  collectionPath: string,
  docId: string,
  bearerToken: string,
  projectId: string = DEFAULT_PROJECT_ID
): Promise<Record<string, any> | null> {
  const url = `${getFirestoreBaseUrl(projectId)}/${collectionPath}/${encodeURIComponent(docId)}`;
  const resp = await fetch(url, {
    headers: { Authorization: `Bearer ${bearerToken}` },
  });
  if (resp.status === 404) return null;
  if (!resp.ok) {
    throw new Error(`Firestore GET ${collectionPath}/${docId} failed (${resp.status})`);
  }
  const json: any = await resp.json();
  return fromFsFields(json.fields);
}

export async function fsSetDoc(
  collectionPath: string,
  docId: string,
  data: Record<string, any>,
  bearerToken: string,
  projectId: string = DEFAULT_PROJECT_ID
): Promise<void> {
  const url = `${getFirestoreBaseUrl(projectId)}/${collectionPath}/${encodeURIComponent(docId)}`;
  const fields: Record<string, any> = {};
  Object.entries(data).forEach(([k, v]) => {
    if (v !== undefined) fields[k] = toFsValue(v);
  });
  const resp = await fetch(url, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${bearerToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ fields }),
  });
  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`Firestore PATCH ${collectionPath}/${docId} failed (${resp.status}): ${errText}`);
  }
}

export async function fsListCollection(
  collectionPath: string,
  bearerToken: string,
  pageSize: number = 100,
  projectId: string = DEFAULT_PROJECT_ID
): Promise<Array<{ id: string; data: Record<string, any> }>> {
  const url = `${getFirestoreBaseUrl(projectId)}/${collectionPath}?pageSize=${pageSize}`;
  const resp = await fetch(url, {
    headers: { Authorization: `Bearer ${bearerToken}` },
  });
  if (!resp.ok) {
    throw new Error(`Firestore LIST ${collectionPath} failed (${resp.status})`);
  }
  const json: any = await resp.json();
  const docs = Array.isArray(json.documents) ? json.documents : [];
  return docs.map((d: any) => ({
    id: String(d.name || '').split('/').pop() || '',
    data: fromFsFields(d.fields),
  }));
}

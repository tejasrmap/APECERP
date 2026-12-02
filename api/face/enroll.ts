import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  applyCors,
  encryptEmbeddingVector,
  fsGetDoc,
  fsSetDoc,
  getAdminAccessToken,
  readJsonBody,
  sendJson,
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
      canonicalEmployeeKey?: string;
      employeeId?: string;
      employeeName?: string;
      employeeEmail?: string;
      embedding?: number[];
      modelVersion?: string;
      livenessVerified?: boolean;
      qualityScore?: number;
      consentAcceptedAt?: string;
      allowReenroll?: boolean;
    }>(req);

    const key = String(body.canonicalEmployeeKey || '').trim().toLowerCase();
    const embedding = Array.isArray(body.embedding) ? body.embedding.map(Number) : [];

    if (!key) {
      return sendJson(res, 400, { ok: false, error: 'canonicalEmployeeKey is required.' });
    }
    if (embedding.length < 64 || embedding.some((n) => !Number.isFinite(n))) {
      return sendJson(res, 400, { ok: false, error: 'Valid biometric feature embedding vector is required.' });
    }
    if (!body.consentAcceptedAt) {
      return sendJson(res, 400, { ok: false, error: 'Explicit employee biometric consent timestamp is required.' });
    }
    if (!body.livenessVerified) {
      return sendJson(res, 400, { ok: false, error: 'Liveness check must pass before enrollment.' });
    }

    const sa = await getAdminAccessToken();
    const bearer = sa?.token || user.rawToken;
    const projectId = sa?.projectId;

    const existing = await fsGetDoc('employee_face_enrollments', key, bearer, projectId);
    if (existing && existing.status === 'ACTIVE' && !body.allowReenroll) {
      return sendJson(res, 409, {
        ok: false,
        code: 'ALREADY_ENROLLED',
        error: 'Face template is already enrolled for this employee. Use Re-Enroll or Admin Reset.',
      });
    }

    const encrypted = encryptEmbeddingVector(embedding);
    const enrolledAtIso = new Date().toISOString();

    await fsSetDoc(
      'employee_face_enrollments',
      key,
      {
        canonicalEmployeeKey: key,
        employeeId: body.employeeId || '',
        employeeName: body.employeeName || '',
        employeeEmail: body.employeeEmail || user.email,
        enrolledByUid: user.uid,
        status: 'ACTIVE',
        modelVersion: body.modelVersion || '@vladmandic/human-faceres-3.3.6',
        vectorDim: embedding.length,
        qualityScore: Number(body.qualityScore || 0),
        consentAcceptedAt: body.consentAcceptedAt,
        enrolledAtIso,
        reEnrollCount: Number(existing?.reEnrollCount || 0) + (existing ? 1 : 0),
        // Encrypted biometric template — zero raw photographs stored
        encryptedTemplate: encrypted,
      },
      bearer,
      projectId
    );

    return sendJson(res, 200, {
      ok: true,
      canonicalEmployeeKey: key,
      status: 'ACTIVE',
      modelVersion: body.modelVersion || '@vladmandic/human-faceres-3.3.6',
      enrolledAtIso,
      qualityScore: Number(body.qualityScore || 0),
    });
  } catch (err: any) {
    const code = Number(err?.statusCode) || 500;
    return sendJson(res, code, { ok: false, error: err?.message || 'Face enrollment failed.' });
  }
}

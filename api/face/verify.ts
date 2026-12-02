import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  applyCors,
  cosineSimilarity,
  decryptEmbeddingVector,
  fsGetDoc,
  getAdminAccessToken,
  readJsonBody,
  sendJson,
  verifyFirebaseRequestUser,
} from '../_lib/security';

const MIN_SIMILARITY_THRESHOLD = 0.54;
const MIN_ANTISPOOF_THRESHOLD = 0.45;

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  if (applyCors(req, res)) return;
  if (req.method !== 'POST') {
    return sendJson(res, 405, { ok: false, error: 'Method not allowed' });
  }

  try {
    const user = await verifyFirebaseRequestUser(req);
    const body = await readJsonBody<{
      canonicalEmployeeKey?: string;
      embedding?: number[];
      liveness?: {
        blinkDetected?: boolean;
        headChallengePassed?: boolean;
        challengeType?: string;
        antiSpoofScore?: number;
        faceCount?: number;
      };
      modelVersion?: string;
    }>(req);

    const key = String(body.canonicalEmployeeKey || '').trim().toLowerCase();
    const liveVec = Array.isArray(body.embedding) ? body.embedding.map(Number) : [];
    const liveness = body.liveness || {};

    if (!key) {
      return sendJson(res, 400, { ok: false, code: 'INVALID_REQUEST', error: 'canonicalEmployeeKey is required.' });
    }
    if (liveness.faceCount !== undefined && liveness.faceCount !== 1) {
      return sendJson(res, 400, {
        ok: false,
        code: liveness.faceCount === 0 ? 'NO_FACE' : 'MULTIPLE_FACES',
        error: liveness.faceCount === 0 ? 'No face detected.' : 'Multiple faces detected in frame.',
      });
    }
    if (!liveness.blinkDetected || !liveness.headChallengePassed) {
      return sendJson(res, 403, {
        ok: false,
        code: 'LIVENESS_FAILED',
        error: 'Liveness challenge (blink + head movement) was not completed.',
      });
    }
    if (typeof liveness.antiSpoofScore === 'number' && liveness.antiSpoofScore < MIN_ANTISPOOF_THRESHOLD) {
      return sendJson(res, 403, {
        ok: false,
        code: 'ANTISPOOF_FAILED',
        error: 'Frame did not meet anti-spoofing confidence threshold.',
      });
    }
    if (liveVec.length < 64 || liveVec.some((n) => !Number.isFinite(n))) {
      return sendJson(res, 400, { ok: false, code: 'INVALID_VECTOR', error: 'Invalid biometric feature vector.' });
    }

    const sa = await getAdminAccessToken();
    const bearer = sa?.token || user.rawToken;
    const projectId = sa?.projectId;

    const enrollment = await fsGetDoc('employee_face_enrollments', key, bearer, projectId);
    if (!enrollment || enrollment.status !== 'ACTIVE' || !enrollment.encryptedTemplate) {
      return sendJson(res, 404, {
        ok: false,
        code: 'NOT_ENROLLED',
        error: 'No active biometric enrollment found for employee.',
      });
    }

    const enrolledVec = decryptEmbeddingVector(enrollment.encryptedTemplate);
    const similarity = cosineSimilarity(liveVec, enrolledVec);
    const verifiedAtIso = new Date().toISOString();

    if (similarity < MIN_SIMILARITY_THRESHOLD) {
      return sendJson(res, 403, {
        ok: false,
        code: 'IDENTITY_MISMATCH',
        verified: false,
        confidence: Number(similarity.toFixed(4)),
        livenessResult: 'PASSED',
        modelVersion: body.modelVersion || enrollment.modelVersion,
        verifiedAtIso,
        error: `Face did not match enrolled identity template (score ${(similarity * 100).toFixed(1)}%).`,
      });
    }

    const proofId = `fv_${crypto.randomBytes(8).toString('hex')}`;
    return sendJson(res, 200, {
      ok: true,
      code: 'VERIFIED',
      verified: true,
      proofId,
      method: 'BIOMETRIC_FACE_LIVENESS',
      confidence: Number(similarity.toFixed(4)),
      livenessResult: 'PASSED',
      antiSpoofScore: liveness.antiSpoofScore ?? null,
      challengeType: liveness.challengeType || 'BLINK_AND_HEAD_TURN',
      modelVersion: body.modelVersion || enrollment.modelVersion || '@vladmandic/human-faceres-3.3.6',
      verifiedAtIso,
    });
  } catch (err: any) {
    const code = Number(err?.statusCode) || 500;
    return sendJson(res, code, { ok: false, code: 'SERVER_ERROR', error: err?.message || 'Face verification failed.' });
  }
}

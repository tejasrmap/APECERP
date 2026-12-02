/**
 * APEC ERP — Face Verification & Anti-Spoofing Liveness Service
 *
 * Strictly lazy-loads `@vladmandic/human` only when biometric UI opens, computes
 * local face mesh / eye-blink / head orientation / antispoof + 1024-d neural descriptor,
 * immediately discards raw video frames, and communicates only vectors over HTTPS to
 * server-side AES-256-GCM endpoints (`/api/face/enroll` & `/api/face/verify`).
 */

import { doc, setDoc, serverTimestamp } from 'firebase/firestore';
import { auth, db } from '../firebase';
import {
  FaceVerificationMetadata,
  LivenessChallengeType,
} from '../types/attendance';
import { getApiBaseUrl } from '../utils/qrAttendanceEngine';
import { buildVerificationMetadata, FaceFrameSignal } from '../utils/faceLivenessEngine';

let cachedHumanPromise: Promise<any> | null = null;

export async function loadHumanVisionEngine(): Promise<any> {
  if (!cachedHumanPromise) {
    cachedHumanPromise = (async () => {
      const mod: any = await import('@vladmandic/human');
      const HumanCtor = mod.Human || mod.default;
      const instance = new HumanCtor({
        modelBasePath: '/models/human/',
        debug: false,
        async: true,
        warmup: 'none',
        cacheModels: true,
        filter: { enabled: true, equalization: false },
        face: {
          enabled: true,
          detector: { rotation: true, maxDetected: 2, return: false },
          mesh: { enabled: true },
          iris: { enabled: true },
          description: { enabled: true },
          antispoof: { enabled: true },
          liveness: { enabled: true },
          emotion: { enabled: false },
        },
        body: { enabled: false },
        hand: { enabled: false },
        object: { enabled: false },
        gesture: { enabled: true },
      });
      await instance.load();
      return instance;
    })().catch((err) => {
      cachedHumanPromise = null;
      throw err;
    });
  }
  return cachedHumanPromise;
}

export interface ExtractedLiveFaceFrame {
  signal: FaceFrameSignal;
  embedding: number[] | null;
}

/**
 * Estimates mean brightness cleanly from a small 64x48 downsampled canvas without storing images.
 */
function sampleFrameBrightness(videoEl: HTMLVideoElement, scratchCanvas: HTMLCanvasElement): number {
  scratchCanvas.width = 64;
  scratchCanvas.height = 48;
  const ctx = scratchCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return 128;
  ctx.drawImage(videoEl, 0, 0, 64, 48);
  const data = ctx.getImageData(0, 0, 64, 48).data;
  let sum = 0;
  for (let i = 0; i < data.length; i += 4) {
    sum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  }
  return sum / (data.length / 4);
}

export async function detectFaceAndLivenessFromVideo(
  human: any,
  videoEl: HTMLVideoElement,
  scratchCanvas: HTMLCanvasElement
): Promise<ExtractedLiveFaceFrame> {
  const res = await human.detect(videoEl);
  const faces = Array.isArray(res?.face) ? res.face : [];
  const brightness = sampleFrameBrightness(videoEl, scratchCanvas);

  if (faces.length === 0) {
    return {
      signal: { faceCount: 0, boxScore: 0, faceWidthRatio: 0, meanBrightness: brightness },
      embedding: null,
    };
  }
  if (faces.length > 1) {
    return {
      signal: { faceCount: faces.length, boxScore: faces[0].boxScore || 0, faceWidthRatio: 0.25, meanBrightness: brightness },
      embedding: null,
    };
  }

  const f = faces[0];
  const videoWidth = videoEl.videoWidth || 640;
  const boxWidth = Array.isArray(f.box) ? Number(f.box[2] || 0) : 0;
  const faceWidthRatio = videoWidth > 0 ? boxWidth / videoWidth : 0.25;

  // Compute eye closure heuristic from Human iris/mesh gestures or blink score
  const gestures: string[] = Array.isArray(res?.gesture)
    ? res.gesture.map((g: any) => String(g.gesture || '').toLowerCase())
    : [];
  const isBlinking = gestures.some((g) => g.includes('blink'));

  const yawRad = f.rotation?.angle?.yaw ?? 0;
  const pitchRad = f.rotation?.angle?.pitch ?? 0;
  const yawDegrees = (Number(yawRad) * 180) / Math.PI;
  const pitchDegrees = (Number(pitchRad) * 180) / Math.PI;

  const antiSpoofScore =
    typeof f.real === 'number'
      ? f.real
      : typeof f.live === 'number'
      ? f.live
      : undefined;

  const embedding = Array.isArray(f.embedding) && f.embedding.length > 0 ? Array.from(f.embedding as number[]) : null;

  return {
    signal: {
      faceCount: 1,
      boxScore: Number(f.boxScore || f.score || 0),
      faceWidthRatio,
      meanBrightness: brightness,
      eyeBlinkScore: isBlinking ? 0.85 : 0.15,
      yawDegrees,
      pitchDegrees,
      antiSpoofScore,
    },
    embedding,
  };
}

async function getBearerToken(): Promise<string> {
  const user = auth?.currentUser;
  if (!user) throw new Error('Authentication required for biometric verification.');
  return user.getIdToken(false);
}

export async function enrollEmployeeFaceTemplate(params: {
  canonicalEmployeeKey: string;
  employeeId: string;
  employeeName: string;
  employeeEmail: string;
  embedding: number[];
  qualityScore: number;
  allowReenroll?: boolean;
}): Promise<{ ok: boolean; error?: string; enrolledAtIso?: string }> {
  try {
    const idToken = await getBearerToken();
    const resp = await fetch(`${getApiBaseUrl()}/api/face/enroll`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        canonicalEmployeeKey: params.canonicalEmployeeKey,
        employeeId: params.employeeId,
        employeeName: params.employeeName,
        employeeEmail: params.employeeEmail,
        embedding: params.embedding,
        modelVersion: '@vladmandic/human-faceres-3.3.6',
        livenessVerified: true,
        qualityScore: params.qualityScore,
        consentAcceptedAt: new Date().toISOString(),
        allowReenroll: Boolean(params.allowReenroll),
      }),
    });
    const data: any = await resp.json().catch(() => ({}));
    if (!resp.ok || !data.ok) {
      return { ok: false, error: data.error || `Face enrollment rejected (HTTP ${resp.status}).` };
    }
    return { ok: true, enrolledAtIso: data.enrolledAtIso };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Network error during biometric enrollment.' };
  }
}

export async function verifyFaceAgainstServer(params: {
  canonicalEmployeeKey: string;
  embedding: number[];
  challengeType: LivenessChallengeType;
  blinkDetected: boolean;
  headChallengePassed: boolean;
  antiSpoofScore?: number;
  faceCount: number;
}): Promise<{
  ok: boolean;
  code?: string;
  metadata?: FaceVerificationMetadata;
  error?: string;
}> {
  try {
    const idToken = await getBearerToken();
    const resp = await fetch(`${getApiBaseUrl()}/api/face/verify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        canonicalEmployeeKey: params.canonicalEmployeeKey,
        embedding: params.embedding,
        liveness: {
          blinkDetected: params.blinkDetected,
          headChallengePassed: params.headChallengePassed,
          challengeType: params.challengeType,
          antiSpoofScore: params.antiSpoofScore,
          faceCount: params.faceCount,
        },
        modelVersion: '@vladmandic/human-faceres-3.3.6',
      }),
    });

    const data: any = await resp.json().catch(() => ({}));
    if (!resp.ok || !data.ok) {
      return {
        ok: false,
        code: data.code || 'VERIFICATION_FAILED',
        error: data.error || `Face verification failed (HTTP ${resp.status}).`,
        metadata: buildVerificationMetadata({
          verified: false,
          method: 'BIOMETRIC_FACE_LIVENESS',
          confidence: data.confidence ?? null,
          livenessResult: data.livenessResult === 'PASSED' ? 'PASSED' : 'FAILED',
          challengeType: params.challengeType,
          failureReason: data.error || data.code,
        }),
      };
    }

    return {
      ok: true,
      code: 'VERIFIED',
      metadata: buildVerificationMetadata({
        verified: true,
        method: 'BIOMETRIC_FACE_LIVENESS',
        confidence: data.confidence ?? null,
        livenessResult: 'PASSED',
        challengeType: params.challengeType,
        antiSpoofScore: data.antiSpoofScore ?? null,
        modelVersion: data.modelVersion,
        verifiedAtIso: data.verifiedAtIso,
        proofId: data.proofId,
      }),
    };
  } catch (err: any) {
    return {
      ok: false,
      code: 'SERVER_UNREACHABLE',
      error: err?.message || 'Unable to verify face against server.',
    };
  }
}

export async function adminResetFaceEnrollment(
  canonicalEmployeeKey: string,
  adminActor: string
): Promise<{ ok: boolean; error?: string }> {
  if (!db) return { ok: false, error: 'Database unavailable' };
  try {
    await setDoc(
      doc(db, 'employee_face_enrollments', canonicalEmployeeKey),
      {
        status: 'RESET',
        encryptedTemplate: null,
        resetBy: adminActor,
        resetAtIso: new Date().toISOString(),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Failed to reset enrollment.' };
  }
}

export async function optOutToAlternativeWorkflow(params: {
  canonicalEmployeeKey: string;
  employeeId: string;
  employeeName: string;
  employeeEmail: string;
  reason: string;
}): Promise<{ ok: boolean; error?: string }> {
  if (!db) return { ok: false, error: 'Database unavailable' };
  try {
    await setDoc(
      doc(db, 'employee_face_enrollments', params.canonicalEmployeeKey),
      {
        canonicalEmployeeKey: params.canonicalEmployeeKey,
        employeeId: params.employeeId,
        employeeName: params.employeeName,
        employeeEmail: params.employeeEmail,
        status: 'OPTED_OUT_ALTERNATIVE',
        encryptedTemplate: null,
        alternativeReason: params.reason.trim() || 'Employee selected non-biometric policy alternative',
        updatedAtIso: new Date().toISOString(),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Failed to save alternative preference.' };
  }
}

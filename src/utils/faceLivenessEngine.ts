/**
 * APEC ERP — Face Verification & Liveness Evaluation Engine
 *
 * Pure deterministic quality, liveness transition, orientation, and vector matching
 * functions designed around @vladmandic/human face mesh + antispoof + descriptors.
 * Raw frames are never persisted or included in verification metadata.
 */

import {
  FaceVerificationMethod,
  FaceVerificationMetadata,
  LivenessChallengeType,
} from '../types/attendance';

export const FACE_SIMILARITY_THRESHOLD = 0.54;
export const FACE_MIN_QUALITY_SCORE = 0.45;
export const FACE_MIN_ANTISPOOF_SCORE = 0.45;

export interface FaceFrameSignal {
  faceCount: number;
  boxScore: number;
  faceWidthRatio: number; // faceBoxWidth / videoWidth
  meanBrightness?: number; // 0-255 optional luminance estimate
  eyeBlinkScore?: number;  // 0-1 (higher = eyes closed)
  yawDegrees?: number;     // -45..+45 head horizontal turn
  pitchDegrees?: number;   // -45..+45 head vertical nod
  antiSpoofScore?: number; // 0-1 from anti-spoofing classifier
}

export interface FrameQualityResult {
  acceptable: boolean;
  code:
    | 'OK'
    | 'NO_FACE'
    | 'MULTIPLE_FACES'
    | 'LOW_CONFIDENCE'
    | 'FACE_TOO_SMALL'
    | 'POOR_LIGHTING';
  message: string;
  qualityScore: number;
}

export function pickRandomizedLivenessChallenge(): LivenessChallengeType {
  const options: LivenessChallengeType[] = ['BLINK_TWICE', 'TURN_LEFT', 'TURN_RIGHT'];
  return options[Math.floor(Math.random() * options.length)];
}

export function getChallengeInstruction(challenge: LivenessChallengeType): string {
  switch (challenge) {
    case 'BLINK_TWICE':
      return 'Blink naturally once or twice while looking at the camera';
    case 'TURN_LEFT':
      return 'Slowly turn your head slightly to the LEFT and back to center';
    case 'TURN_RIGHT':
      return 'Slowly turn your head slightly to the RIGHT and back to center';
    case 'NOD_DOWN':
      return 'Gently nod your head down slightly and back up';
  }
}

export function evaluateFaceFrameQuality(sig: FaceFrameSignal): FrameQualityResult {
  if (sig.faceCount <= 0) {
    return {
      acceptable: false,
      code: 'NO_FACE',
      message: 'No face detected. Center your face clearly inside the oval guide.',
      qualityScore: 0,
    };
  }
  if (sig.faceCount > 1) {
    return {
      acceptable: false,
      code: 'MULTIPLE_FACES',
      message: 'Multiple faces detected. Ensure only you appear in the camera frame.',
      qualityScore: 0,
    };
  }
  if (sig.boxScore < FACE_MIN_QUALITY_SCORE) {
    return {
      acceptable: false,
      code: 'LOW_CONFIDENCE',
      message: 'Face outline unclear. Hold still and look directly toward the camera.',
      qualityScore: sig.boxScore,
    };
  }
  if (sig.faceWidthRatio < 0.16) {
    return {
      acceptable: false,
      code: 'FACE_TOO_SMALL',
      message: 'Move slightly closer to the front camera.',
      qualityScore: sig.boxScore * 0.6,
    };
  }
  if (typeof sig.meanBrightness === 'number' && sig.meanBrightness < 38) {
    return {
      acceptable: false,
      code: 'POOR_LIGHTING',
      message: 'Lighting is too dark. Move to a brighter area before capturing.',
      qualityScore: 0.25,
    };
  }

  return {
    acceptable: true,
    code: 'OK',
    message: 'Face positioned cleanly.',
    qualityScore: Math.min(1, Number((sig.boxScore * 0.7 + Math.min(sig.faceWidthRatio, 0.5) * 0.6).toFixed(3))),
  };
}

/**
 * Evaluates a genuine blink sequence from temporal eye-closure scores (open -> closed -> open),
 * ensuring a static printed photo cannot pass blink detection.
 */
export function detectBlinkSequence(blinkScores: number[], closedThreshold: number = 0.55): boolean {
  if (blinkScores.length < 3) return false;
  let sawOpen = false;
  let sawClosedAfterOpen = false;
  for (const s of blinkScores) {
    if (!sawOpen && s < 0.35) {
      sawOpen = true;
    } else if (sawOpen && !sawClosedAfterOpen && s >= closedThreshold) {
      sawClosedAfterOpen = true;
    } else if (sawOpen && sawClosedAfterOpen && s < 0.4) {
      return true;
    }
  }
  return false;
}

/**
 * Evaluates whether live head pose deltas satisfy the randomized challenge.
 */
export function evaluateHeadChallenge(
  challenge: LivenessChallengeType,
  yawHistory: number[],
  pitchHistory: number[],
  blinkHistory: number[]
): boolean {
  if (challenge === 'BLINK_TWICE') {
    return detectBlinkSequence(blinkHistory);
  }
  if (challenge === 'TURN_LEFT') {
    return yawHistory.some((y) => y <= -10) && yawHistory.some((y) => Math.abs(y) <= 8);
  }
  if (challenge === 'TURN_RIGHT') {
    return yawHistory.some((y) => y >= 10) && yawHistory.some((y) => Math.abs(y) <= 8);
  }
  if (challenge === 'NOD_DOWN') {
    return pitchHistory.some((p) => p >= 10) && pitchHistory.some((p) => Math.abs(p) <= 8);
  }
  return false;
}

export function computeEmbeddingSimilarity(a: number[], b: number[]): number {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length === 0 || a.length !== b.length) {
    return 0;
  }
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

/**
 * Builds minimal non-sensitive metadata safe for Firestore session & audit logs
 * (zero raw images or raw embedding vectors).
 */
export function buildVerificationMetadata(params: {
  verified: boolean;
  method: FaceVerificationMethod;
  confidence?: number | null;
  livenessResult: 'PASSED' | 'FAILED' | 'NOT_APPLICABLE_FALLBACK';
  challengeType?: LivenessChallengeType | string;
  antiSpoofScore?: number | null;
  modelVersion?: string;
  verifiedAtIso?: string;
  proofId?: string | null;
  failureReason?: string | null;
  fallbackReason?: string | null;
}): FaceVerificationMetadata {
  return {
    verified: params.verified,
    method: params.method,
    confidence: params.confidence ?? null,
    livenessResult: params.livenessResult,
    challengeType: params.challengeType,
    antiSpoofScore: params.antiSpoofScore ?? null,
    modelVersion: params.modelVersion || '@vladmandic/human-3.3.6',
    verifiedAtIso: params.verifiedAtIso || new Date().toISOString(),
    proofId: params.proofId || null,
    failureReason: params.failureReason || null,
    fallbackReason: params.fallbackReason || null,
  };
}

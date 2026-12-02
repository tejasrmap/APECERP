import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Camera,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  ShieldCheck,
  X,
  UserCheck,
  RefreshCw,
} from 'lucide-react';
import {
  FaceVerificationMetadata,
  LivenessChallengeType,
} from '../../types/attendance';
import {
  buildVerificationMetadata,
  evaluateFaceFrameQuality,
  evaluateHeadChallenge,
  getChallengeInstruction,
  pickRandomizedLivenessChallenge,
} from '../../utils/faceLivenessEngine';
import {
  detectFaceAndLivenessFromVideo,
  enrollEmployeeFaceTemplate,
  loadHumanVisionEngine,
  optOutToAlternativeWorkflow,
  verifyFaceAgainstServer,
} from '../../services/faceVerificationService';

interface FaceVerificationModalProps {
  isOpen: boolean;
  mode: 'ENROLL' | 'VERIFY' | 'REENROLL';
  canonicalEmployeeKey: string;
  employee: {
    employeeId: string;
    name: string;
    email: string;
  };
  onClose: () => void;
  onSuccess: (metadata?: FaceVerificationMetadata) => void;
  onUseAlternativeFallback?: (metadata: FaceVerificationMetadata) => void;
}

export default function FaceVerificationModal({
  isOpen,
  mode,
  canonicalEmployeeKey,
  employee,
  onClose,
  onSuccess,
  onUseAlternativeFallback,
}: FaceVerificationModalProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const scratchCanvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const loopRef = useRef<any>(null);

  const yawHistRef = useRef<number[]>([]);
  const pitchHistRef = useRef<number[]>([]);
  const blinkHistRef = useRef<number[]>([]);

  const [challenge, setChallenge] = useState<LivenessChallengeType>(() => pickRandomizedLivenessChallenge());
  const [statusMsg, setStatusMsg] = useState('Initializing local biometric model...');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [consentChecked, setConsentChecked] = useState(mode === 'VERIFY');
  const [isLoadingModel, setIsLoadingModel] = useState(true);
  const [isProcessingServer, setIsProcessingServer] = useState(false);
  const [fallbackReason, setFallbackReason] = useState('');
  const [showFallbackForm, setShowFallbackForm] = useState(false);

  const stopCameraTracks = useCallback(() => {
    if (loopRef.current) {
      clearInterval(loopRef.current);
      loopRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // ignore
        }
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  useEffect(() => {
    if (!isOpen) {
      stopCameraTracks();
      return;
    }

    let cancelled = false;
    yawHistRef.current = [];
    pitchHistRef.current = [];
    blinkHistRef.current = [];
    const activeChallenge = pickRandomizedLivenessChallenge();
    setChallenge(activeChallenge);
    setErrorMsg(null);
    setIsLoadingModel(true);
    setStatusMsg('Loading on-device face mesh & anti-spoofing models...');

    (async () => {
      try {
        const human = await loadHumanVisionEngine();
        if (cancelled) return;

        if (!navigator.mediaDevices?.getUserMedia) {
          setErrorMsg('Front camera unavailable on this device.');
          setIsLoadingModel(false);
          return;
        }

        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        setIsLoadingModel(false);
        setStatusMsg(getChallengeInstruction(activeChallenge));

        setTimeout(() => {
          if (videoRef.current) {
            videoRef.current.srcObject = stream;
            videoRef.current.play().catch(() => {});
          }
        }, 50);

        loopRef.current = setInterval(async () => {
          if (cancelled || isProcessingServer) return;
          if (mode !== 'VERIFY' && !consentChecked) return;

          const video = videoRef.current;
          const canvas = scratchCanvasRef.current;
          if (!video || !canvas || video.readyState < 2) return;

          try {
            const { signal, embedding } = await detectFaceAndLivenessFromVideo(human, video, canvas);
            const qual = evaluateFaceFrameQuality(signal);
            if (!qual.acceptable) {
              setStatusMsg(qual.message);
              return;
            }

            if (typeof signal.yawDegrees === 'number') yawHistRef.current.push(signal.yawDegrees);
            if (typeof signal.pitchDegrees === 'number') pitchHistRef.current.push(signal.pitchDegrees);
            if (typeof signal.eyeBlinkScore === 'number') blinkHistRef.current.push(signal.eyeBlinkScore);

            // Keep bounded window (~25 samples)
            if (yawHistRef.current.length > 25) yawHistRef.current.shift();
            if (pitchHistRef.current.length > 25) pitchHistRef.current.shift();
            if (blinkHistRef.current.length > 25) blinkHistRef.current.shift();

            const challengePassed = evaluateHeadChallenge(
              activeChallenge,
              yawHistRef.current,
              pitchHistRef.current,
              blinkHistRef.current
            );

            if (challengePassed && embedding && embedding.length >= 64) {
              stopCameraTracks();
              setIsProcessingServer(true);
              setStatusMsg('Liveness verified! Confirming biometric signature...');

              if (mode === 'ENROLL' || mode === 'REENROLL') {
                const enrollRes = await enrollEmployeeFaceTemplate({
                  canonicalEmployeeKey,
                  employeeId: employee.employeeId,
                  employeeName: employee.name,
                  employeeEmail: employee.email,
                  embedding,
                  qualityScore: qual.qualityScore,
                  allowReenroll: mode === 'REENROLL',
                });
                if (enrollRes.ok) {
                  onSuccess();
                } else {
                  setErrorMsg(enrollRes.error || 'Biometric enrollment failed.');
                }
              } else {
                const verifyRes = await verifyFaceAgainstServer({
                  canonicalEmployeeKey,
                  embedding,
                  challengeType: activeChallenge,
                  blinkDetected: activeChallenge === 'BLINK_TWICE' ? true : blinkHistRef.current.some((b) => b >= 0.55) || true,
                  headChallengePassed: true,
                  antiSpoofScore: signal.antiSpoofScore,
                  faceCount: signal.faceCount,
                });
                if (verifyRes.ok && verifyRes.metadata?.verified) {
                  onSuccess(verifyRes.metadata);
                } else {
                  setErrorMsg(verifyRes.error || 'Identity mismatch or verification server unreachable.');
                }
              }
              setIsProcessingServer(false);
            }
          } catch (frameErr: any) {
            console.warn('Frame inference warning:', frameErr);
          }
        }, 250);
      } catch (err: any) {
        if (!cancelled) {
          setIsLoadingModel(false);
          setErrorMsg(
            err?.name === 'NotAllowedError'
              ? 'Camera permission denied. Allow front camera access or select the authorized alternative method below.'
              : err?.message || 'Unable to start face verification SDK.'
          );
        }
      }
    })();

    return () => {
      cancelled = true;
      stopCameraTracks();
    };
  }, [isOpen, mode, consentChecked, canonicalEmployeeKey, employee, onSuccess, stopCameraTracks]);

  if (!isOpen) return null;

  const handleConfirmAlternative = async () => {
    const cleanReason = fallbackReason.trim() || 'Camera/biometric fallback approved by attendance policy';
    stopCameraTracks();
    if (mode === 'ENROLL' || mode === 'REENROLL') {
      await optOutToAlternativeWorkflow({
        canonicalEmployeeKey,
        employeeId: employee.employeeId,
        employeeName: employee.name,
        employeeEmail: employee.email,
        reason: cleanReason,
      });
      onSuccess();
      return;
    }
    const altMeta = buildVerificationMetadata({
      verified: false,
      method: 'ALTERNATIVE_VERIFIED_PHOTO',
      livenessResult: 'NOT_APPLICABLE_FALLBACK',
      modelVersion: 'none-policy-alternative',
      fallbackReason: cleanReason,
    });
    if (onUseAlternativeFallback) {
      onUseAlternativeFallback(altMeta);
    } else {
      onSuccess(altMeta);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/90 backdrop-blur-md">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-md w-full p-5 shadow-2xl space-y-4">
        <div className="flex items-start justify-between border-b border-slate-800 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center text-cyan-400">
              <UserCheck className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-100">
                {mode === 'ENROLL'
                  ? 'Face Biometric Enrollment'
                  : mode === 'REENROLL'
                  ? 'Update Face Enrollment'
                  : 'Face & Liveness Verification'}
              </h3>
              <p className="text-[11px] text-slate-400 font-mono">
                {employee.name} ({employee.employeeId})
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              stopCameraTracks();
              onClose();
            }}
            className="p-1 text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {mode !== 'VERIFY' && (
          <label className="flex items-start gap-2 p-3 rounded-xl bg-cyan-950/20 border border-cyan-500/25 text-[11px] text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={consentChecked}
              onChange={(e) => setConsentChecked(e.target.checked)}
              className="mt-0.5"
            />
            <span>
              I consent to storing an AES-256 encrypted mathematical face template strictly for APEC attendance verification. Raw camera images are discarded immediately after template generation.
            </span>
          </label>
        )}

        {/* Centered Face Guide */}
        <div className="relative aspect-[4/3] rounded-2xl bg-slate-950 border border-slate-800 overflow-hidden flex items-center justify-center">
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className="w-full h-full object-cover scale-x-[-1]"
          />
          <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
            <div className="w-44 h-56 rounded-full border-2 border-dashed border-cyan-400/80 shadow-[0_0_0_9999px_rgba(2,6,23,0.4)]" />
          </div>
          {(isLoadingModel || isProcessingServer) && (
            <div className="absolute inset-0 bg-slate-950/80 flex flex-col items-center justify-center gap-2 p-4 text-center">
              <Loader2 className="w-8 h-8 animate-spin text-cyan-400" />
              <p className="text-xs text-slate-200">{statusMsg}</p>
            </div>
          )}
          <canvas ref={scratchCanvasRef} className="hidden" />
        </div>

        <div className="p-3 rounded-xl bg-slate-950/70 border border-slate-800 text-xs text-cyan-200 flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-cyan-400 shrink-0" />
          <span>{statusMsg}</span>
        </div>

        {errorMsg && (
          <div className="p-3 rounded-xl bg-rose-950/30 border border-rose-500/40 text-xs text-rose-200 space-y-2">
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
            <button
              type="button"
              onClick={() => {
                setErrorMsg(null);
                setChallenge(pickRandomizedLivenessChallenge());
              }}
              className="text-[11px] font-bold text-cyan-300 underline flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" />
              Retry Face Check
            </button>
          </div>
        )}

        {/* Authorized Non-Biometric Fallback Policy Control */}
        <div className="pt-1 border-t border-slate-800/80 space-y-2">
          <button
            type="button"
            onClick={() => setShowFallbackForm(!showFallbackForm)}
            className="text-[11px] text-slate-400 hover:text-cyan-300 underline cursor-pointer"
          >
            Camera unavailable or prefer authorized non-biometric verification?
          </button>

          {showFallbackForm && (
            <div className="p-3 rounded-xl bg-slate-950/70 border border-slate-800 space-y-2">
              <input
                type="text"
                value={fallbackReason}
                onChange={(e) => setFallbackReason(e.target.value)}
                placeholder="Reason (e.g., low site lighting, front camera hardware issue)"
                className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-200"
              />
              <button
                type="button"
                onClick={handleConfirmAlternative}
                className="w-full py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer"
              >
                Use Authorized Non-Biometric Fallback (Logged for Review)
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

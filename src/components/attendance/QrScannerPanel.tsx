import React, { useState, useEffect, useRef, useCallback } from 'react';
import jsQR from 'jsqr';
import {
  QrCode,
  Camera,
  VideoOff,
  Flashlight,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  MapPin,
  ShieldCheck,
  RefreshCw,
} from 'lucide-react';
import { QrVerificationMetadata } from '../../types/attendance';
import { verifyScannedQrToken } from '../../services/qrAttendanceService';

interface QrScannerPanelProps {
  selectedUser: any;
  canPunchIn: boolean;
  canPunchOut: boolean;
  punchInBlockReason: string | null;
  coords: {
    latitude: number;
    longitude: number;
    accuracy: number;
  } | null;
  address: string;
  isLocationLoading: boolean;
  onRequestGps: () => void;
  onCompleteQrPunch: (params: {
    punchType: 'punch_in' | 'punch_out';
    qrVerification: QrVerificationMetadata;
    requireFaceVerification: boolean;
  }) => Promise<void>;
}

export default function QrScannerPanel({
  selectedUser,
  canPunchIn,
  canPunchOut,
  punchInBlockReason,
  coords,
  address,
  isLocationLoading,
  onRequestGps,
  onCompleteQrPunch,
}: QrScannerPanelProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanIntervalRef = useRef<any>(null);

  const [isScanning, setIsScanning] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [scannerError, setScannerError] = useState<string | null>(null);
  const [isVerifyingServer, setIsVerifyingServer] = useState(false);
  const [requestedAction, setRequestedAction] = useState<'punch_in' | 'punch_out'>(
    canPunchIn ? 'punch_in' : 'punch_out'
  );
  const [verifiedQr, setVerifiedQr] = useState<{
    verification: QrVerificationMetadata;
    requireFaceVerification: boolean;
    scanTime: Date;
  } | null>(null);
  const [isSubmittingPunch, setIsSubmittingPunch] = useState(false);

  const stopCameraImmediate = useCallback(() => {
    if (scanIntervalRef.current) {
      clearInterval(scanIntervalRef.current);
      scanIntervalRef.current = null;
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
    setIsScanning(false);
    setTorchOn(false);
    setTorchSupported(false);
  }, []);

  useEffect(() => {
    return () => {
      stopCameraImmediate();
    };
  }, [stopCameraImmediate]);

  useEffect(() => {
    if (!canPunchIn && canPunchOut) {
      setRequestedAction('punch_out');
    } else if (canPunchIn) {
      setRequestedAction('punch_in');
    }
  }, [canPunchIn, canPunchOut]);

  const handleQrTextDetected = async (rawText: string) => {
    // Release camera immediately on scan per performance & Nord 2 guidelines
    stopCameraImmediate();
    setScannerError(null);
    setIsVerifyingServer(true);

    try {
      const res = await verifyScannedQrToken({
        rawQrText: rawText,
        employee: {
          employeeId: selectedUser?.employeeId || '',
          email: selectedUser?.email || '',
          department: selectedUser?.department || '',
        },
        requestedAction,
      });

      if (!res.ok || !res.verification) {
        setScannerError(res.error || 'QR token verification rejected.');
        return;
      }

      setVerifiedQr({
        verification: res.verification,
        requireFaceVerification: true,
        scanTime: new Date(),
      });
      if (!coords) {
        onRequestGps();
      }
    } finally {
      setIsVerifyingServer(false);
    }
  };

  const startScanner = async () => {
    setScannerError(null);
    setVerifiedQr(null);

    if (!navigator.mediaDevices?.getUserMedia) {
      setScannerError('Camera access is not supported on this device or requires HTTPS.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      streamRef.current = stream;

      const track = stream.getVideoTracks()[0];
      const caps: any = typeof track?.getCapabilities === 'function' ? track.getCapabilities() : {};
      setTorchSupported(Boolean(caps?.torch));

      setIsScanning(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      }, 60);

      const hasNativeDetector = typeof (window as any).BarcodeDetector === 'function';
      const detector = hasNativeDetector
        ? new (window as any).BarcodeDetector({ formats: ['qr_code'] })
        : null;

      // Throttled 220ms loop prevents CPU saturation on mid-range Android devices
      scanIntervalRef.current = setInterval(async () => {
        const video = videoRef.current;
        if (!video || video.readyState < 2 || video.videoWidth === 0) return;

        try {
          if (detector) {
            const barcodes = await detector.detect(video);
            if (Array.isArray(barcodes) && barcodes.length > 0 && barcodes[0].rawValue) {
              await handleQrTextDetected(barcodes[0].rawValue);
              return;
            }
          }

          const canvas = canvasRef.current;
          if (!canvas) return;
          canvas.width = Math.min(640, video.videoWidth);
          canvas.height = Math.round((canvas.width * video.videoHeight) / video.videoWidth);
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          if (!ctx) return;
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const code = jsQR(imgData.data, imgData.width, imgData.height, {
            inversionAttempts: 'dontInvert',
          });
          if (code && code.data) {
            await handleQrTextDetected(code.data);
          }
        } catch {
          // Continue next frame safely
        }
      }, 220);
    } catch (err: any) {
      setScannerError(
        err?.name === 'NotAllowedError'
          ? 'Camera permission denied. Enable camera access to scan QR codes.'
          : 'Unable to start rear camera for QR scanning.'
      );
      stopCameraImmediate();
    }
  };

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()?.[0];
    if (!track || !torchSupported) return;
    try {
      const next = !torchOn;
      await track.applyConstraints({ advanced: [{ torch: next }] as any });
      setTorchOn(next);
    } catch {
      setTorchSupported(false);
    }
  };

  const handleConfirmQrAttendance = async () => {
    if (!verifiedQr) return;
    if (requestedAction === 'punch_in' && !canPunchIn) {
      setScannerError(punchInBlockReason || 'Duplicate check-in blocked.');
      return;
    }
    if (requestedAction === 'punch_out' && !canPunchOut) {
      setScannerError('No open session exists to punch out.');
      return;
    }
    setIsSubmittingPunch(true);
    try {
      await onCompleteQrPunch({
        punchType: requestedAction,
        qrVerification: verifiedQr.verification,
        requireFaceVerification: verifiedQr.requireFaceVerification,
      });
    } finally {
      setIsSubmittingPunch(false);
    }
  };

  return (
    <div className="glass-card rounded-2xl border border-white/10 p-5 space-y-5 shadow-xl">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 pb-3">
        <div>
          <h3 className="text-sm font-extrabold uppercase tracking-widest text-slate-100 flex items-center gap-2">
            <QrCode className="w-4 h-4 text-cyan-400" />
            Secure QR Attendance Scanner
          </h3>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Scan rotating dynamic site QR → Server verify → Liveness &amp; Atomic Commit
          </p>
        </div>

        <div className="flex items-center gap-1.5 bg-slate-950 border border-slate-800 rounded-xl p-1">
          <button
            type="button"
            onClick={() => setRequestedAction('punch_in')}
            disabled={!canPunchIn}
            className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-35 ${
              requestedAction === 'punch_in'
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Punch In
          </button>
          <button
            type="button"
            onClick={() => setRequestedAction('punch_out')}
            disabled={!canPunchOut}
            className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-35 ${
              requestedAction === 'punch_out'
                ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Punch Out
          </button>
        </div>
      </div>

      {!canPunchIn && requestedAction === 'punch_in' && punchInBlockReason && (
        <div className="p-3 rounded-xl bg-amber-950/30 border border-amber-500/35 text-xs text-amber-200">
          {punchInBlockReason}
        </div>
      )}

      {/* Large Camera Scanning Viewport */}
      <div className="relative aspect-[4/3] sm:aspect-video rounded-2xl bg-slate-950 border border-slate-800 overflow-hidden flex items-center justify-center">
        {isScanning ? (
          <>
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
              <div className="w-52 h-52 sm:w-64 sm:h-64 rounded-2xl border-2 border-cyan-400/80 shadow-[0_0_0_9999px_rgba(2,6,23,0.45)] flex items-end justify-center pb-2">
                <span className="text-[10px] font-mono bg-slate-950/80 px-2 py-0.5 rounded text-cyan-300">
                  Align APEC QR inside frame
                </span>
              </div>
            </div>
            {torchSupported && (
              <button
                type="button"
                onClick={toggleTorch}
                className={`absolute top-3 right-3 p-2.5 rounded-xl border text-xs font-bold flex items-center gap-1 cursor-pointer ${
                  torchOn
                    ? 'bg-amber-400 text-slate-950 border-amber-300'
                    : 'bg-slate-950/80 text-slate-200 border-slate-700'
                }`}
              >
                <Flashlight className="w-4 h-4" />
                {torchOn ? 'Light On' : 'Flash'}
              </button>
            )}
          </>
        ) : isVerifyingServer ? (
          <div className="text-center space-y-2 p-6">
            <Loader2 className="w-9 h-9 animate-spin text-cyan-400 mx-auto" />
            <p className="text-xs font-semibold text-slate-200">
              Validating cryptographic QR token with server...
            </p>
          </div>
        ) : verifiedQr ? (
          <div className="p-5 text-center space-y-2 max-w-md">
            <div className="w-12 h-12 rounded-full bg-emerald-500/15 border border-emerald-500/35 flex items-center justify-center text-emerald-400 mx-auto">
              <CheckCircle2 className="w-7 h-7" />
            </div>
            <h4 className="text-sm font-bold text-emerald-300">Dynamic QR Verified by Server</h4>
            <p className="text-xs text-slate-200 font-semibold">
              {verifiedQr.verification.locationName} ({verifiedQr.verification.siteName})
            </p>
            <p className="text-[11px] text-slate-400 font-mono">
              Token {verifiedQr.verification.tokenId} • Scanned {verifiedQr.scanTime.toLocaleTimeString()}
            </p>
          </div>
        ) : (
          <div className="text-center p-6 space-y-2">
            <VideoOff className="w-9 h-9 text-slate-700 mx-auto" />
            <p className="text-xs font-semibold text-slate-400">
              Rear camera idle to preserve battery
            </p>
            <p className="text-[10.5px] text-slate-500 max-w-xs mx-auto">
              Tap Start QR Scan when standing near the active site QR display.
            </p>
          </div>
        )}
        <canvas ref={canvasRef} className="hidden" />
      </div>

      {scannerError && (
        <div className="p-3 rounded-xl bg-rose-950/30 border border-rose-500/40 text-xs text-rose-200 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          <span>{scannerError}</span>
        </div>
      )}

      {/* Scanned QR Context & GPS Readiness */}
      {verifiedQr && (
        <div className="p-3.5 rounded-xl bg-slate-950/70 border border-slate-800 space-y-2 text-xs font-mono">
          <div className="flex justify-between">
            <span className="text-slate-500">Employee:</span>
            <span className="text-slate-100 font-bold">{selectedUser?.name} ({selectedUser?.employeeId})</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">Action:</span>
            <span className="text-cyan-300 font-bold uppercase">{requestedAction.replace('_', ' ')}</span>
          </div>
          <div className="flex justify-between items-center pt-1 border-t border-slate-800/80">
            <span className="text-slate-500 flex items-center gap-1">
              <MapPin className="w-3.5 h-3.5 text-cyan-400" /> GPS Fix:
            </span>
            {coords ? (
              <span className="text-emerald-300">
                {coords.latitude.toFixed(5)}, {coords.longitude.toFixed(5)}
                {address ? ` • ${address.slice(0, 30)}...` : ''}
              </span>
            ) : (
              <button
                type="button"
                onClick={onRequestGps}
                disabled={isLocationLoading}
                className="text-cyan-400 underline cursor-pointer"
              >
                {isLocationLoading ? 'Fetching GPS...' : 'Capture GPS Coordinates'}
              </button>
            )}
          </div>
        </div>
      )}

      <div className="flex flex-wrap gap-2.5">
        {!isScanning && !verifiedQr && (
          <button
            type="button"
            onClick={startScanner}
            className="flex-1 py-3 rounded-xl bg-gradient-to-r from-cyan-500 to-cyan-400 hover:from-cyan-400 hover:to-cyan-300 text-slate-950 font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer"
          >
            <Camera className="w-4 h-4" />
            Start QR Scan
          </button>
        )}

        {isScanning && (
          <button
            type="button"
            onClick={stopCameraImmediate}
            className="flex-1 py-3 rounded-xl bg-slate-900 border border-slate-700 text-slate-200 font-bold text-xs uppercase tracking-wider cursor-pointer"
          >
            Stop Camera
          </button>
        )}

        {verifiedQr && (
          <>
            <button
              type="button"
              onClick={handleConfirmQrAttendance}
              disabled={isSubmittingPunch || !coords}
              className="flex-1 py-3 rounded-xl bg-gradient-to-r from-emerald-600 to-emerald-500 hover:from-emerald-500 hover:to-emerald-400 text-white font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {isSubmittingPunch ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
              Proceed to Face Verify &amp; Submit
            </button>
            <button
              type="button"
              onClick={startScanner}
              className="px-3.5 py-3 rounded-xl bg-slate-900 border border-slate-700 text-slate-300 text-xs font-semibold flex items-center gap-1 cursor-pointer"
              title="Rescan QR"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          </>
        )}
      </div>
    </div>
  );
}

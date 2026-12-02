import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Camera,
  MapPin,
  Clock,
  Shield,
  Download,
  Search,
  Loader2,
  AlertCircle,
  CheckCircle2,
  Map as MapIcon,
  Video,
  VideoOff,
  RefreshCw,
  Eye,
  Calendar,
  ChevronDown,
  Trash2,
  AlertTriangle,
  WifiOff,
  Play,
  FileEdit,
  HelpCircle,
  Ban,
  QrCode,
  UserCheck,
  Bell,
  CalendarDays
} from 'lucide-react';
import { collection, doc, onSnapshot, addDoc, Timestamp, query, where, limit, orderBy } from 'firebase/firestore';
import { useOutletContext, useNavigate } from 'react-router-dom';
import app, { db, auth } from '../firebase';
import { supabase } from '../supabase';
import ImageViewerModal from './ImageViewerModal';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { BackgroundGeolocationPlugin } from '@capacitor-community/background-geolocation';
import { triggerPunchInConfetti, triggerPunchOutConfetti } from '../utils/confetti';
import { useChristmas } from './christmas';
import SearchBar from './common/SearchBar';
import ErrorBoundary from './common/ErrorBoundary';
import TrackingStatusBanner from './common/TrackingStatusBanner';
import { closeTrackingInterruption } from '../utils/trackingIntegrityEngine';
import {
  AttendanceCorrectionRequest,
  AttendanceLocationRecord,
  AttendanceSessionRecord,
  AttendanceSource,
  AttendanceUiState,
  EmployeeAttendanceState,
  FaceEnrollmentMetadata,
  FaceVerificationMetadata,
  LocationCaptureSource,
  PendingAttendanceOperation,
  QrVerificationMetadata
} from '../types/attendance';
import {
  BUSINESS_TIMEZONE,
  createOperationId,
  deriveEmployeeAttendanceState,
  validateAndBuildLocationRecord
} from '../utils/attendanceSessionEngine';
import {
  createFirestoreAttendanceAdapter,
  executeTransactionalPunch,
  flushPendingAttendanceOperations,
  loadPendingOperations,
  softCancelAttendanceLog,
  submitCorrectionRequest
} from '../services/attendanceService';
import QrScannerPanel from './attendance/QrScannerPanel';
import AdminQrManagementPanel from './attendance/AdminQrManagementPanel';
import FaceVerificationModal from './attendance/FaceVerificationModal';
import { adminResetFaceEnrollment } from '../services/faceVerificationService';
import { dispatchAttendanceNotification } from '../services/notificationService';

const safeToDate = (ts: any): Date => {
  if (!ts) return new Date();
  if (ts instanceof Date) return isNaN(ts.getTime()) ? new Date() : ts;
  if (typeof ts === 'string' || typeof ts === 'number') {
    const d = new Date(ts);
    return isNaN(d.getTime()) ? new Date() : d;
  }
  if (typeof ts === 'object') {
    if (typeof ts.toDate === 'function') {
      try {
        const d = ts.toDate();
        return isNaN(d.getTime()) ? new Date() : d;
      } catch {
        return new Date();
      }
    }
    if (ts.seconds !== undefined) {
      return new Date(ts.seconds * 1000);
    }
  }
  return new Date();
};

const safeDateToISO = (ts: any): string => {
  if (!ts) return new Date().toISOString();
  if (typeof ts === 'string') {
    const d = new Date(ts);
    return !isNaN(d.getTime()) ? d.toISOString() : new Date().toISOString();
  }
  const d = safeToDate(ts);
  return !isNaN(d.getTime()) ? d.toISOString() : new Date().toISOString();
};

const safeFormatDateOnly = (ts: any): string => {
  if (!ts) return '';
  if (typeof ts === 'string') {
    return ts.split('T')[0] || '';
  }
  const d = safeToDate(ts);
  return !isNaN(d.getTime()) ? d.toISOString().split('T')[0] : '';
};

const BackgroundGeolocation = registerPlugin<BackgroundGeolocationPlugin>('BackgroundGeolocation');
const NativeTracking = registerPlugin<any>('NativeTracking');
const BatteryOpt = registerPlugin<any>('BatteryOpt');

const getHaversineDistance = (lat1: number, lon1: number, lat2: number, lon2: number): number => {
  const R = 6371e3; // Earth radius in meters
  const phi1 = (lat1 * Math.PI) / 180;
  const phi2 = (lat2 * Math.PI) / 180;
  const deltaPhi = ((lat2 - lat1) * Math.PI) / 180;
  const deltaLambda = ((lon2 - lon1) * Math.PI) / 180;

  const a =
    Math.sin(deltaPhi / 2) * Math.sin(deltaPhi / 2) +
    Math.cos(phi1) * Math.cos(phi2) * Math.sin(deltaLambda / 2) * Math.sin(deltaLambda / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  return R * c; // Distance in meters
};

const getDefaultCoordinates = (siteName: string) => {
  const name = siteName.toLowerCase();
  if (name.includes('hubli')) {
    return { latitude: 15.3647, longitude: 75.1240 };
  }
  if (name.includes('koppal')) {
    return { latitude: 15.3533, longitude: 76.1554 };
  }
  if (name.includes('dharwad')) {
    return { latitude: 15.4589, longitude: 75.0078 };
  }
  if (name.includes('vijayawada') || name.includes('vja') || name.includes('vga')) {
    return { latitude: 16.5062, longitude: 80.6480 };
  }
  if (name.includes('gudivada') || name.includes('gdv')) {
    return { latitude: 16.4419, longitude: 80.9928 };
  }
  if (name.includes('hyderabad') || name.includes('hyd')) {
    return { latitude: 17.3850, longitude: 78.4867 };
  }
  if (name.includes('karimnagar')) {
    return { latitude: 18.4386, longitude: 79.1288 };
  }
  if (name.includes('visakhapatnam') || name.includes('vizag')) {
    return { latitude: 17.6868, longitude: 83.2185 };
  }
  if (name.includes('tirupati')) {
    return { latitude: 13.6288, longitude: 79.4192 };
  }
  // Default to Vijayawada center coordinates as regional default fallback
  return { latitude: 16.5062, longitude: 80.6480 };
};

const getLocalDateString = () => {
  const today = new Date();
  const y = today.getFullYear();
  const m = String(today.getMonth() + 1).padStart(2, '0');
  const d = String(today.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const WorkSessionWidget = React.memo(function WorkSessionWidget({
  logs,
  selectedUser,
  attendanceState
}: {
  logs: any[];
  selectedUser: any;
  attendanceState: EmployeeAttendanceState;
}) {
  const [currentTime, setCurrentTime] = useState(new Date());

  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Recompute shift timeline strictly from authoritative completed sessions + current open session
  const workSessionBase = React.useMemo(() => {
    const fallback = { isWorking: false, completedMs: 0, currentSessionStartMs: null as number | null };
    try {
      if (!selectedUser) return fallback;
      const todayKey = new Date().toLocaleDateString('en-CA', { timeZone: BUSINESS_TIMEZONE });
      const activeSess = attendanceState.currentActiveSession;
      const isWorking = Boolean(activeSess && activeSess.checkInTimestamp && !activeSess.checkOutTimestamp);
      const currentSessionStartMs =
        isWorking && activeSess?.checkInTimestamp
          ? safeToDate(activeSess.checkInTimestamp).getTime()
          : null;

      // Completed duration today (excluding ongoing open session)
      const totalElapsedToday = attendanceState.todayCompletedMs || 0;
      const activeElapsedNow =
        isWorking && currentSessionStartMs ? Math.max(0, Date.now() - currentSessionStartMs) : 0;
      const completedMs = Math.max(0, totalElapsedToday - activeElapsedNow);

      // Keep reference to today's logs if zero session docs existed yet
      void logs;
      void todayKey;

      return { isWorking, completedMs, currentSessionStartMs };
    } catch (err) {
      console.error('WorkSession calculation error:', err);
      return fallback;
    }
  }, [logs, selectedUser, attendanceState]);

  const nowMs = currentTime.getTime();
  const totalMs =
    workSessionBase.completedMs +
    (workSessionBase.isWorking && workSessionBase.currentSessionStartMs
      ? Math.max(0, nowMs - workSessionBase.currentSessionStartMs)
      : 0);
  const totalSeconds = Math.max(0, Math.floor(totalMs / 1000));
  const hrs = Math.floor(totalSeconds / 3600).toString().padStart(2, '0');
  const mins = Math.floor((totalSeconds % 3600) / 60).toString().padStart(2, '0');
  const secs = Math.floor(totalSeconds % 60).toString().padStart(2, '0');
  const rawProgress = Math.min(Math.round((totalMs / 32400000) * 100), 100);
  const workSessionData = {
    isWorking: workSessionBase.isWorking,
    durationStr: `${hrs}:${mins}:${secs}`,
    progressPercent: isNaN(rawProgress) ? 0 : rawProgress
  };

  return (
    <div className="mt-4 p-4 rounded-xl border border-slate-800/60 bg-slate-950/20 shadow-inner relative overflow-hidden">
      <div className="flex justify-between items-center mb-3 border-b border-slate-800/80 pb-3">
        <h3 className="text-sm font-bold text-slate-100 flex items-center gap-1.5">
          <Clock className="w-4 h-4 text-cyan-400" />
          Employee Work Session
        </h3>
        {workSessionData.isWorking ? (
          <span className="px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-[10px] font-bold text-emerald-400 flex items-center gap-1.5 shadow-[0_0_8px_rgba(16,185,129,0.15)]">
            <Clock className="w-3 h-3" />
            Working
          </span>
        ) : (
          <span className="px-2.5 py-1 rounded-full bg-slate-500/10 border border-slate-500/20 text-[10px] font-bold text-slate-400 flex items-center gap-1.5">
            Offline
          </span>
        )}
      </div>

      <div className="text-center py-2 mb-2">
        <div className="text-3xl font-black text-slate-100 tracking-wide font-mono drop-shadow-md">
          {currentTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
        </div>
        <div className="text-xs text-slate-400 mt-1.5 font-medium">
          {currentTime.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}
        </div>
      </div>

      <div className="mb-5 px-1">
        <div className="flex justify-between text-[10px] text-slate-400 font-bold mb-1.5">
          <span>Work Progress</span>
          <span className="text-cyan-400">{workSessionData.progressPercent}%</span>
        </div>
        <div className="w-full h-2 bg-slate-900 rounded-full overflow-hidden border border-slate-800 shadow-inner">
          <div
            className="h-full bg-gradient-to-r from-emerald-500 to-cyan-400 rounded-full transition-[width] duration-300 relative"
            style={{ width: `${workSessionData.progressPercent}%` }}
          />
        </div>
        <div className="flex justify-between text-[9px] text-slate-500 mt-1.5 font-medium">
          <span>0 hrs</span>
          <span>9 hrs Goal</span>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="bg-slate-900/80 border border-slate-800/80 rounded-xl p-3.5 text-center flex flex-col items-center justify-center shadow-sm">
          <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">Work Duration</span>
          <span className="text-xl font-bold text-slate-100 mt-1 tracking-wider font-mono">
            {workSessionData.isWorking ? workSessionData.durationStr : "00:00:00"}
          </span>
        </div>
        <div className="bg-orange-950/10 border border-orange-900/20 rounded-xl p-3.5 text-center flex flex-col items-center justify-center shadow-sm">
          <span className="text-[10px] text-orange-400/80 font-bold uppercase tracking-wider">End Work Duration</span>
          <span className="text-xl font-bold text-orange-400/90 mt-1 tracking-wider font-mono opacity-80">
            {!workSessionData.isWorking && workSessionData.progressPercent > 0 ? workSessionData.durationStr : "00:00:00"}
          </span>
        </div>
      </div>
    </div>
  );
});

export default function Attendance() {
  const { triggerPunchCelebration, isFestiveSeason } = useChristmas();
  const navigate = useNavigate();
  const outletCtx = useOutletContext<any>() || {};
  const setFirestoreError = outletCtx.setFirestoreError || (() => { });
  const isDbActionLoading = outletCtx.isDbActionLoading || false;
  const setIsDbActionLoading = outletCtx.setIsDbActionLoading || (() => { });
  const isAdmin = Boolean(outletCtx.isAdmin);
  const userProfile = outletCtx.userProfile || null;

  const activeEmail = userProfile?.email || auth?.currentUser?.email || 'admin@apecpowersolutions.com';
  const isUserAdmin = isAdmin ||
    activeEmail.toLowerCase() === 'admin@apecpowersolutions.com' ||
    activeEmail.toLowerCase() === 'managingdirector@apecpowersolutions.com';

  // Camera & Capture states
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const bgWatcherIdRef = useRef<string | null>(null);
  const bgTimerRef = useRef<any>(null);
  const trackingRestoredForEmpRef = useRef<string | null>(null);
  const isPunchSubmittingRef = useRef<boolean>(false);
  const activeOperationIdRef = useRef<string | null>(null);
  const captureGenRef = useRef<number>(0);

  const [isCameraActive, setIsCameraActive] = useState(false);
  const [capturedPhoto, setCapturedPhoto] = useState<string | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);

  // Geolocation states (preserving raw coordinates + capture metadata)
  const [coords, setCoords] = useState<{
    latitude: number;
    longitude: number;
    accuracy: number;
    gpsCapturedAtMs?: number;
    locationSource?: LocationCaptureSource;
    isMockLocation?: boolean;
  } | null>(null);
  const [address, setAddress] = useState<string>('');
  const [isLocationLoading, setIsLocationLoading] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [isGeocoding, setIsGeocoding] = useState(false);

  // Punch actions & lifecycle states
  const [punchSuccess, setPunchSuccess] = useState<{ type: string; time: Date; duration?: string } | null>(null);
  const [punchNotice, setPunchNotice] = useState<{
    type: 'blocked' | 'pending_sync' | 'checkout_failed' | 'info' | 'warning';
    title: string;
    message: string;
    existingSession?: AttendanceSessionRecord | null;
  } | null>(null);
  const [lastCheckoutFailed, setLastCheckoutFailed] = useState(false);
  const [isSyncingPending, setIsSyncingPending] = useState(false);
  const [pendingConsentType, setPendingConsentType] = useState<'punch_in' | 'punch_out'>('punch_in');
  const [teamList, setTeamList] = useState<any[]>([]);
  const [selectedUser, setSelectedUser] = useState<any>(null);
  const [isSimulatedTechDropdownOpen, setIsSimulatedTechDropdownOpen] = useState(false);

  // History, authoritative sessions, corrections & pending offline queue
  const [logs, setLogs] = useState<any[]>([]);
  const [sessionDocs, setSessionDocs] = useState<AttendanceSessionRecord[]>([]);
  const [correctionRequests, setCorrectionRequests] = useState<AttendanceCorrectionRequest[]>([]);
  const [activeIntegrityEvents, setActiveIntegrityEvents] = useState<any[]>([]);
  const [pendingOps, setPendingOps] = useState<PendingAttendanceOperation[]>(() => loadPendingOperations());
  const [isLogsLoading, setIsLogsLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'punch_in' | 'punch_out'>('all');
  const [dateFilter, setDateFilter] = useState('');

  // Checkout correction / assistance recovery modal
  const [showCorrectionModal, setShowCorrectionModal] = useState(false);
  const [correctionOutDate, setCorrectionOutDate] = useState('');
  const [correctionOutTime, setCorrectionOutTime] = useState('');
  const [correctionReason, setCorrectionReason] = useState('');
  const [correctionMode, setCorrectionMode] = useState<'CHECKOUT_CORRECTION' | 'ADMIN_ASSISTANCE'>('CHECKOUT_CORRECTION');
  const [isSubmittingCorrection, setIsSubmittingCorrection] = useState(false);

  // Photo viewer modal state
  const [viewerPhoto, setViewerPhoto] = useState<{ url: string; name: string } | null>(null);

  // v1.0.33 Mode Tabs, Face Enrollment & Liveness Verification Modal
  const [attendanceTab, setAttendanceTab] = useState<'DESK' | 'QR_SCAN' | 'FACE_SETUP' | 'ADMIN_QR'>('DESK');
  const [faceEnrollment, setFaceEnrollment] = useState<FaceEnrollmentMetadata | null>(null);
  const [faceModalState, setFaceModalState] = useState<{
    isOpen: boolean;
    mode: 'ENROLL' | 'VERIFY' | 'REENROLL';
    onVerified?: (meta?: FaceVerificationMetadata) => void;
    onAlternative?: (meta: FaceVerificationMetadata) => void;
  } | null>(null);
  const [resetFaceStatusMsg, setResetFaceStatusMsg] = useState<string | null>(null);

  // Admin Delete log modal states
  const [deletingLog, setDeletingLog] = useState<any | null>(null);
  const [deleteReason, setDeleteReason] = useState<string>('');
  const [isDeletingLog, setIsDeletingLog] = useState<boolean>(false);

  // Fallback indicator
  const [isFallbackMode, setIsFallbackMode] = useState(false);

  // Android background location optimization guide modal state
  const [showAndroidOptimizationsModal, setShowAndroidOptimizationsModal] = useState(false);

  // Google Play prominent location disclosure modal state
  const [showProminentDisclosure, setShowProminentDisclosure] = useState(false);
  const [expandedLocationLogId, setExpandedLocationLogId] = useState<string | null>(null);

  // Geofencing related states and memo hooks
  const [projectsList, setProjectsList] = useState<any[]>([]);
  const [schedules, setSchedules] = useState<any[]>([]);
  const [leavesList, setLeavesList] = useState<any[]>([]);



  const activeShift = React.useMemo(() => {
    if (!selectedUser) return null;
    const todayStr = getLocalDateString();
    return schedules.find(s => {
      const isDateMatch = s.date === todayStr;
      if (!isDateMatch) return false;

      const isIdMatch = s.technicianId === selectedUser.id;
      const isEmailMatch = s.technicianEmail?.toLowerCase() === selectedUser.email?.toLowerCase();
      const isNameMatch = s.technicianName?.toLowerCase() === selectedUser.name?.toLowerCase();

      return isIdMatch || isEmailMatch || isNameMatch;
    });
  }, [selectedUser, schedules]);

  const activeLeave = React.useMemo(() => {
    if (!selectedUser || !Array.isArray(leavesList) || leavesList.length === 0) return null;
    const todayStr = getLocalDateString();
    return leavesList.find(l => {
      if (!l || l.status !== 'Approved') return false;
      const start = safeToDate(l.startDate);
      const end = safeToDate(l.endDate);
      const check = safeToDate(todayStr);
      if (isNaN(start.getTime()) || isNaN(end.getTime())) return false;
      start.setHours(0, 0, 0, 0);
      end.setHours(23, 59, 59, 999);
      check.setHours(0, 0, 0, 0);

      const isIdMatch = l.employeeId === (selectedUser.employeeId || 'APEC-MEMBER');
      const isEmailMatch = l.employeeEmail?.toLowerCase() === selectedUser.email?.toLowerCase();

      return (isIdMatch || isEmailMatch) && check >= start && check <= end;
    });
  }, [selectedUser, leavesList]);

  const activeProject = React.useMemo(() => {
    if (!activeShift) return null;
    return projectsList.find(p => p.id === activeShift.projectId);
  }, [activeShift, projectsList]);

  const resolvedCoordinates = React.useMemo(() => {
    if (!activeProject) return null;
    let lat = Number(activeProject.latitude);
    let lng = Number(activeProject.longitude);
    if (isNaN(lat) || isNaN(lng) || activeProject.latitude === undefined || activeProject.longitude === undefined) {
      const defaults = getDefaultCoordinates(activeProject.site || activeProject.name || '');
      lat = defaults.latitude;
      lng = defaults.longitude;
    }
    return { latitude: lat, longitude: lng };
  }, [activeProject]);

  const activeEmployeeHasInterruption = React.useMemo(() => {
    if (!selectedUser || activeIntegrityEvents.length === 0) return false;
    const empIdL = (selectedUser.employeeId || '').toLowerCase();
    const emailL = (selectedUser.email || '').toLowerCase();
    return activeIntegrityEvents.some((ev) => {
      if (ev.status !== 'OPEN') return false;
      const eId = (ev.employeeId || '').toLowerCase();
      const eEmail = (ev.userEmail || '').toLowerCase();
      return (empIdL && eId === empIdL) || (emailL && eEmail === emailL) || (selectedUser.id && ev.userId === selectedUser.id);
    });
  }, [selectedUser, activeIntegrityEvents]);

  // Single authoritative session lifecycle state for the active user
  const attendanceState: EmployeeAttendanceState = React.useMemo(() => {
    return deriveEmployeeAttendanceState({
      employee: selectedUser || {
        email: activeEmail,
        name: userProfile?.name || 'Member',
        employeeId: userProfile?.employeeId || 'APEC-MEMBER'
      },
      logs,
      sessionDocs,
      correctionRequests,
      pendingOperations: pendingOps,
      hasActiveInterruption: activeEmployeeHasInterruption,
      lastCheckoutFailed,
      timeZone: BUSINESS_TIMEZONE
    });
  }, [
    selectedUser,
    activeEmail,
    userProfile,
    logs,
    sessionDocs,
    correctionRequests,
    pendingOps,
    activeEmployeeHasInterruption,
    lastCheckoutFailed
  ]);

  // Subscribe to employee face enrollment metadata (zero raw frames/vectors held in UI state)
  useEffect(() => {
    if (!db || !attendanceState.canonicalEmployeeKey) {
      setFaceEnrollment(null);
      return;
    }
    const unsubFace = onSnapshot(
      doc(db, 'employee_face_enrollments', attendanceState.canonicalEmployeeKey),
      (snap) => {
        if (!snap.exists()) {
          setFaceEnrollment(null);
        } else {
          const data = snap.data() as any;
          setFaceEnrollment({
            canonicalEmployeeKey: attendanceState.canonicalEmployeeKey,
            employeeId: data.employeeId || selectedUser?.employeeId || 'APEC-MEMBER',
            employeeName: data.employeeName || selectedUser?.name || 'Member',
            employeeEmail: data.employeeEmail || activeEmail,
            status: data.status || 'RESET',
            consentAcceptedAt: data.consentAcceptedAt || data.updatedAtIso || '',
            enrolledAtIso: data.enrolledAtIso || '',
            modelVersion: data.modelVersion || '@vladmandic/human-3.3.6',
            vectorDim: Number(data.vectorDim || 1024),
            qualityScore: Number(data.qualityScore || 0),
            reEnrollCount: Number(data.reEnrollCount || 0)
          });
        }
      },
      (err) => {
        console.warn('Face enrollment listener error:', err?.message || err);
      }
    );
    return () => unsubFace();
  }, [attendanceState.canonicalEmployeeKey, activeEmail, selectedUser?.employeeId, selectedUser?.name]);

  const handleRequestGpsOnly = () => {
    setLocationError(null);
    if (!navigator.geolocation) {
      setLocationError('Geolocation is not supported by your browser.');
      return;
    }
    const captureGen = ++captureGenRef.current;
    setIsLocationLoading(true);
    const activeSource: LocationCaptureSource = Capacitor.isNativePlatform()
      ? 'capacitor-native'
      : 'gps-high-accuracy';
    navigator.geolocation.getCurrentPosition(
      async (position) => {
        if (captureGen !== captureGenRef.current) return;
        const lat = position.coords.latitude;
        const lon = position.coords.longitude;
        const acc = position.coords.accuracy;
        const gpsCapturedAtMs = position.timestamp || Date.now();
        let isMockLocation = false;
        if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') {
          try {
            const st: any = await NativeTracking.getTrackingIntegrityStatus?.();
            if (st?.isMockLocation) isMockLocation = true;
          } catch {
            // non-fatal
          }
        }
        setCoords({
          latitude: lat,
          longitude: lon,
          accuracy: acc,
          gpsCapturedAtMs,
          locationSource: activeSource,
          isMockLocation
        });
        setIsLocationLoading(false);
        try {
          const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lon}`, {
            headers: { 'User-Agent': 'APECERP-Attendance/1.0' }
          });
          if (captureGen !== captureGenRef.current) return;
          if (res.ok) {
            const data = await res.json();
            if (data?.display_name) setAddress(data.display_name);
          }
        } catch {
          // Non-fatal
        }
      },
      (err) => {
        if (captureGen !== captureGenRef.current) return;
        setIsLocationLoading(false);
        setLocationError(err?.message || 'Unable to acquire GPS coordinates.');
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  };

  const handleSwitchAttendanceTab = (tab: 'DESK' | 'QR_SCAN' | 'FACE_SETUP' | 'ADMIN_QR') => {
    if (tab !== 'DESK') {
      stopCamera();
    }
    setAttendanceTab(tab);
  };

  const handleCompleteQrPunch = async (params: {
    punchType: 'punch_in' | 'punch_out';
    qrVerification: QrVerificationMetadata;
    requireFaceVerification: boolean;
  }) => {
    if (!selectedUser) return;
    if (!coords) {
      setPunchNotice({
        type: 'warning',
        title: 'GPS Required',
        message: 'Please capture fresh GPS coordinates before submitting QR attendance.'
      });
      return;
    }

    if (params.requireFaceVerification && faceEnrollment?.status !== 'OPTED_OUT_ALTERNATIVE') {
      const mode: 'ENROLL' | 'VERIFY' =
        faceEnrollment?.status === 'ACTIVE' ? 'VERIFY' : 'ENROLL';
      setFaceModalState({
        isOpen: true,
        mode,
        onVerified: async (faceMeta) => {
          setFaceModalState(null);
          if (mode === 'ENROLL') {
            setFaceModalState({
              isOpen: true,
              mode: 'VERIFY',
              onVerified: async (verifiedMeta) => {
                setFaceModalState(null);
                await executePunch(params.punchType, {
                  attendanceSource: 'QR_CODE',
                  qrVerification: params.qrVerification,
                  faceVerification: verifiedMeta
                });
              },
              onAlternative: async (altMeta) => {
                setFaceModalState(null);
                await executePunch(params.punchType, {
                  attendanceSource: 'QR_CODE',
                  qrVerification: params.qrVerification,
                  faceVerification: altMeta
                });
              }
            });
            return;
          }
          await executePunch(params.punchType, {
            attendanceSource: 'QR_CODE',
            qrVerification: params.qrVerification,
            faceVerification: faceMeta
          });
        },
        onAlternative: async (altMeta) => {
          setFaceModalState(null);
          await executePunch(params.punchType, {
            attendanceSource: 'QR_CODE',
            qrVerification: params.qrVerification,
            faceVerification: altMeta
          });
        }
      });
      return;
    }

    const optOutMeta: FaceVerificationMetadata | undefined =
      faceEnrollment?.status === 'OPTED_OUT_ALTERNATIVE'
        ? {
            verified: false,
            method: 'ALTERNATIVE_VERIFIED_PHOTO',
            confidence: null,
            livenessResult: 'NOT_APPLICABLE_FALLBACK',
            modelVersion: 'policy-alternative',
            verifiedAtIso: new Date().toISOString(),
            fallbackReason: 'Employee selected organizational non-biometric policy alternative'
          }
        : undefined;

    await executePunch(params.punchType, {
      attendanceSource: 'QR_CODE',
      qrVerification: params.qrVerification,
      faceVerification: optOutMeta
    });
  };

  const isPunchedInToday = React.useMemo(() => {
    return Boolean(attendanceState.currentActiveSession);
  }, [attendanceState]);

  // Start video stream
  const startCamera = async () => {
    setCameraError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError('Camera access is not supported in this browser environment or requires an HTTPS connection.');
      return;
    }
    try {
      const constraints = {
        video: {
          width: { ideal: 640 },
          height: { ideal: 480 },
          facingMode: 'user'
        }
      };
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      streamRef.current = stream;
      setIsCameraActive(true);
    } catch (err: any) {
      console.error('Error accessing camera:', err);
      setCameraError(
        err.name === 'NotAllowedError'
          ? 'Camera permission denied. Please allow camera access in your browser settings.'
          : 'Could not access camera. Please verify it is not in use by another program.'
      );
    }
  };

  // Synchronize stream with video element once it is mounted in the DOM
  useEffect(() => {
    if (isCameraActive && streamRef.current && videoRef.current) {
      videoRef.current.srcObject = streamRef.current;
    }
  }, [isCameraActive]);

  // Stop video stream
  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setIsCameraActive(false);
  };

  // Capture Photo & Geolocation info
  const captureInfo = () => {
    setCameraError(null);
    setLocationError(null);
    setPunchNotice(null);
    const captureGen = ++captureGenRef.current;

    // 1. Capture snapshot from video
    const video = videoRef.current;
    if (video && isCameraActive) {
      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d');
      if (context) {
        canvas.width = 400;
        canvas.height = 300;

        // Draw the frame.
        context.drawImage(video, 0, 0, 400, 300);

        // Compress & convert to JPEG base64 URL (~25-35KB)
        const photoData = canvas.toDataURL('image/jpeg', 0.85);
        setCapturedPhoto(photoData);
        stopCamera();
      }
    } else if (!capturedPhoto) {
      setCameraError('Please start the camera and stand in the viewport.');
      return;
    }

    // 2. Fetch Geolocation coordinates with explicit loading state & fresh timestamp
    if (!navigator.geolocation) {
      setLocationError('Geolocation is not supported by your browser.');
      return;
    }

    setIsLocationLoading(true);
    let activeSource: LocationCaptureSource = Capacitor.isNativePlatform()
      ? 'capacitor-native'
      : 'gps-high-accuracy';

    const geoOptions = {
      enableHighAccuracy: true,
      timeout: 10000,
      maximumAge: 0
    };

    const handleGeoSuccess = async (position: GeolocationPosition) => {
      if (captureGen !== captureGenRef.current) return; // Ignore stale callback after Reset

      const lat = position.coords.latitude;
      const lon = position.coords.longitude;
      const acc = position.coords.accuracy;
      const gpsCapturedAtMs = position.timestamp || Date.now();

      let isMockLocation = false;
      if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') {
        try {
          const st: any = await NativeTracking.getTrackingIntegrityStatus?.();
          if (st?.isMockLocation) isMockLocation = true;
        } catch {
          // non-fatal
        }
      }

      if (captureGen !== captureGenRef.current) return;

      setCoords({
        latitude: lat,
        longitude: lon,
        accuracy: acc,
        gpsCapturedAtMs,
        locationSource: activeSource,
        isMockLocation
      });
      setIsLocationLoading(false);

      // Reverse geocode via Nominatim API (OpenStreetMap) without overwriting raw coords
      setIsGeocoding(true);
      try {
        const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lon}`, {
          headers: {
            'User-Agent': 'APECERP-Attendance/1.0'
          }
        });
        if (captureGen !== captureGenRef.current) return;
        if (res.ok) {
          const data = await res.json();
          if (data && data.display_name) {
            setAddress(data.display_name);
          } else {
            setAddress(`Coordinates: ${lat.toFixed(6)}, ${lon.toFixed(6)}`);
          }
        } else {
          setAddress(`Coordinates: ${lat.toFixed(6)}, ${lon.toFixed(6)}`);
        }
      } catch (geocodeErr) {
        console.error('Geocoding failed:', geocodeErr);
        if (captureGen === captureGenRef.current) {
          setAddress(`Coordinates: ${lat.toFixed(6)}, ${lon.toFixed(6)}`);
        }
      } finally {
        if (captureGen === captureGenRef.current) {
          setIsGeocoding(false);
        }
      }
    };

    const handleGeoError = (err: GeolocationPositionError) => {
      if (captureGen !== captureGenRef.current) return;
      if (geoOptions.enableHighAccuracy) {
        console.warn('High-accuracy GPS request failed/timed out. Retrying with coarse/recent fix...', err);
        activeSource = 'gps-coarse-fallback';
        geoOptions.enableHighAccuracy = false;
        geoOptions.timeout = 15000;
        geoOptions.maximumAge = 30000;
        navigator.geolocation.getCurrentPosition(handleGeoSuccess, (fallbackErr) => {
          if (captureGen !== captureGenRef.current) return;
          console.error('Fallback location also failed:', fallbackErr);
          setIsLocationLoading(false);
          let errorMsg = 'Could not retrieve coordinates.';
          if (fallbackErr.code === fallbackErr.PERMISSION_DENIED) {
            errorMsg = 'GPS location access denied. Please enable location permissions.';
          } else if (fallbackErr.code === fallbackErr.POSITION_UNAVAILABLE) {
            errorMsg = 'Location information is unavailable. Verify GPS is enabled.';
          } else if (fallbackErr.code === fallbackErr.TIMEOUT) {
            errorMsg = 'Location request timed out. Try moving near a window or outdoors.';
          }
          setLocationError(errorMsg);
        }, geoOptions);
      } else {
        console.error('Location error:', err);
        setIsLocationLoading(false);
        let errorMsg = 'Could not retrieve coordinates.';
        if (err.code === err.PERMISSION_DENIED) {
          errorMsg = 'GPS location access denied. Please enable location permissions.';
        } else if (err.code === err.POSITION_UNAVAILABLE) {
          errorMsg = 'Location information is unavailable. Verify GPS is enabled.';
        } else if (err.code === err.TIMEOUT) {
          errorMsg = 'Location request timed out. Try moving near a window or outdoors.';
        }
        setLocationError(errorMsg);
      }
    };

    navigator.geolocation.getCurrentPosition(handleGeoSuccess, handleGeoError, geoOptions);
  };

  // Reset captured state
  const handleReset = () => {
    captureGenRef.current++;
    activeOperationIdRef.current = null;
    setCapturedPhoto(null);
    setCoords(null);
    setAddress('');
    setLocationError(null);
    setCameraError(null);
    setIsLocationLoading(false);
    setIsGeocoding(false);
    startCamera();
  };

  // Admin Non-Destructive Audit Void Handler (Preserves Original Historical Data)
  const handleDeleteAttendanceLog = async () => {
    if (!deletingLog || !isUserAdmin) return;
    setIsDeletingLog(true);
    try {
      if (db) {
        const res = await softCancelAttendanceLog({
          log: deletingLog,
          adminId: userProfile?.id || activeEmail,
          adminName: userProfile?.name || activeEmail,
          reason: deleteReason.trim() || 'Administrative audit cancellation'
        });
        if (!res.ok) {
          alert(res.error || 'Failed to void attendance record.');
          return;
        }
      } else {
        const updated = logs.map((l) =>
          l.id === deletingLog.id
            ? {
                ...l,
                status: 'CANCELLED',
                isCancelled: true,
                cancelledAt: new Date().toISOString(),
                cancelReason: deleteReason.trim() || 'Administrative audit cancellation'
              }
            : l
        );
        setLogs(updated);
        localStorage.setItem('apec_attendance_logs', JSON.stringify(updated));
      }
      setDeletingLog(null);
      setDeleteReason('');
    } catch (err) {
      console.error('Failed to void attendance log:', err);
      alert('Failed to void attendance record. Please try again.');
    } finally {
      setIsDeletingLog(false);
    }
  };

  // Upload Photo helper - skips network upload cleanly when offline and bounds timeout
  const uploadPhoto = async (base64Photo: string, empId: string): Promise<string> => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return base64Photo;
    }
    if (supabase && base64Photo.startsWith('data:')) {
      try {
        const response = await fetch(base64Photo);
        const blob = await response.blob();
        const file = new File([blob], `attendance-${empId}-${Date.now()}.jpg`, { type: 'image/jpeg' });

        const path = `attendance-photos/${empId}/${Date.now()}.jpg`;
        const uploadPromise = supabase.storage
          .from('APECERP')
          .upload(path, file, { cacheControl: '3600', upsert: true });

        const result: any = await Promise.race([
          uploadPromise,
          new Promise((_, rej) => setTimeout(() => rej(new Error('Photo upload timeout')), 8000))
        ]);

        if (!result?.error) {
          const { data } = supabase.storage.from('APECERP').getPublicUrl(path);
          return data.publicUrl;
        } else {
          console.warn('Supabase storage upload failed, retaining compressed payload:', result.error);
        }
      } catch (err) {
        console.warn('Photo upload skipped/timed out, retaining compressed image payload:', err);
      }
    }
    return base64Photo;
  };

  // Load list of registered team members
  useEffect(() => {
    if (!db) {
      // Offline fallback lists
      const localTeam = JSON.parse(localStorage.getItem('apec_team_members') || '[]');
      if (localTeam.length > 0) {
        setTeamList(localTeam);
      } else {
        // Fallback default mockup team list
        const fallbackTeam = [
          { id: 'admin-1', name: 'Admin User', email: 'admin@apecpowersolutions.com', employeeId: 'APEC-0001', branch: 'Vijayawada', role: 'System Administrator' },
          { id: 'md-1', name: 'Managing Director', email: 'managingdirector@apecpowersolutions.com', employeeId: 'APEC-0002', branch: 'Vijayawada', role: 'Managing Director' },
          { id: 'tech-1', name: 'Rahul Sharma', email: 'rahul@apecpowersolutions.com', employeeId: 'APEC-1002', branch: 'Karimnagar', role: 'Lead Field Engineer' }
        ];
        setTeamList(fallbackTeam);
        localStorage.setItem('apec_team_members', JSON.stringify(fallbackTeam));
      }
      return;
    }

    const q = collection(db, 'team');
    const unsub = onSnapshot(q, (snap) => {
      const list = snap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      setTeamList(list);
    }, (err) => {
      console.error('Error loading team members:', err);
      setFirestoreError(err.code);
    });

    return () => unsub();
  }, [setFirestoreError]);

  // Handle current user matching
  useEffect(() => {
    const activeEmail = userProfile?.email || auth?.currentUser?.email || 'admin@apecpowersolutions.com';
    const activeName = userProfile?.name || auth?.currentUser?.displayName || 'Admin User';
    const activeEmpId = userProfile?.employeeId || 'APEC-0001';

    // Find in loaded teamList
    const matched = teamList.find(t => t.email?.toLowerCase() === activeEmail.toLowerCase());
    if (matched) {
      setSelectedUser(matched);
    } else if (teamList.length > 0) {
      // Default to first match or create custom matching
      setSelectedUser({
        id: 'current',
        name: activeName,
        email: activeEmail,
        employeeId: activeEmpId,
        branch: userProfile?.branch || userProfile?.department || 'Vijayawada',
        role: userProfile?.role || 'Staff Member'
      });
    }
  }, [teamList, userProfile]);

  // Load schedules and projects
  useEffect(() => {
    if (!db) {
      // Offline fallback mock data
      setProjectsList([
        { id: '1', name: 'Grid Substation Hubli', site: 'Hubli Substation', latitude: 15.3647, longitude: 75.1240 },
        { id: '2', name: 'Koppal Wind Farm', site: 'Koppal Wind Farm', latitude: 15.3533, longitude: 76.1554 },
        { id: '3', name: 'Dharwad Solar Hub', site: 'Dharwad Solar Hub', latitude: 15.4589, longitude: 75.0078 }
      ]);
      setSchedules([
        { id: '1', technicianId: 'tech-1', technicianName: 'Rahul Sharma', projectId: '1', projectName: 'Grid Substation Hubli', date: getLocalDateString(), time: '08:00 - 17:00', status: 'Scheduled' }
      ]);
      return;
    }

    const unsubProjects = onSnapshot(query(collection(db, 'projects'), limit(100)), (snapshot) => {
      setProjectsList(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
    }, (err) => {
      console.error('Projects subscription error in Attendance:', err);
    });

    const unsubSchedules = onSnapshot(query(collection(db, 'schedules'), limit(120)), (snapshot) => {
      setSchedules(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
    }, (err) => {
      console.error('Schedules subscription error in Attendance:', err);
    });

    const unsubLeaves = onSnapshot(query(collection(db, 'leaves'), limit(100)), (snapshot) => {
      setLeavesList(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
    }, (err) => {
      console.error('Leaves subscription error in Attendance:', err);
    });

    return () => {
      unsubProjects();
      unsubSchedules();
      unsubLeaves();
    };
  }, []);
  useEffect(() => {
    if (!db) {
      setIsFallbackMode(true);
      const localLogs = JSON.parse(localStorage.getItem('apec_attendance_logs') || '[]');
      setLogs(localLogs);
      setIsLogsLoading(false);
      return;
    }

    setIsFallbackMode(false);

    // Safety timeout to prevent infinite loading state
    const fallbackTimer = setTimeout(() => {
      setIsLogsLoading(false);
    }, 5000);

    // Non-admin users query their own logs with higher ceiling so today's & prior open shifts are never missed
    const attendanceRef = collection(db, 'attendance');
    let q: any;
    try {
      q = (!isUserAdmin && activeEmail)
        ? query(attendanceRef, where('userEmail', '==', activeEmail), limit(250))
        : query(attendanceRef, orderBy('timestamp', 'desc'), limit(200));
    } catch (qErr) {
      console.warn('Could not construct scoped attendance query, falling back to bounded collection:', qErr);
      q = query(attendanceRef, limit(200));
    }

    let unsub = () => { };
    let unsubSessions = () => { };
    let unsubCorrections = () => { };
    let unsubIntegrity = () => { };

    try {
      unsub = onSnapshot(q, (snapshot) => {
        clearTimeout(fallbackTimer);
        const list = snapshot.docs.map(docSnap => {
          const data = docSnap.data() || {};
          const tsString = safeDateToISO(data.timestamp);
          return {
            id: docSnap.id,
            ...data,
            timestamp: tsString
          };
        });
        // Sort desc safely
        list.sort((a: any, b: any) => safeToDate(b.timestamp).getTime() - safeToDate(a.timestamp).getTime());
        setLogs(list);
        setIsLogsLoading(false);
      }, (err) => {
        clearTimeout(fallbackTimer);
        console.error('Attendance listener error:', err);
        setIsFallbackMode(true);
        // Safe local storage fallback
        try {
          const localLogs = JSON.parse(localStorage.getItem('apec_attendance_logs') || '[]');
          setLogs(Array.isArray(localLogs) ? localLogs : []);
        } catch {
          setLogs([]);
        }
        setIsLogsLoading(false);
      });

      // Authoritative session lifecycle documents (gracefully ignored if rules haven't added new collection yet)
      const qSess = (!isUserAdmin && activeEmail)
        ? query(collection(db, 'attendance_sessions'), where('userEmail', '==', activeEmail), limit(80))
        : query(collection(db, 'attendance_sessions'), limit(120));
      unsubSessions = onSnapshot(
        qSess,
        (snap) => {
          const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) } as AttendanceSessionRecord));
          setSessionDocs(list);
        },
        (err) => {
          console.debug('attendance_sessions listener optional fallback:', err?.code || err?.message);
        }
      );

      const qCorr = (!isUserAdmin && activeEmail)
        ? query(collection(db, 'attendance_correction_requests'), where('employeeEmail', '==', activeEmail), limit(40))
        : query(collection(db, 'attendance_correction_requests'), limit(80));
      unsubCorrections = onSnapshot(
        qCorr,
        (snap) => {
          const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) } as AttendanceCorrectionRequest));
          setCorrectionRequests(list);
        },
        (err) => {
          console.debug('attendance_correction_requests listener optional fallback:', err?.code || err?.message);
        }
      );

      unsubIntegrity = onSnapshot(
        query(collection(db, 'tracking_integrity_events'), where('status', '==', 'OPEN'), limit(50)),
        (snap) => {
          setActiveIntegrityEvents(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
        },
        () => {}
      );
    } catch (listenerErr) {
      clearTimeout(fallbackTimer);
      console.error('Failed to attach attendance onSnapshot listener:', listenerErr);
      setIsFallbackMode(true);
      setIsLogsLoading(false);
    }

    return () => {
      clearTimeout(fallbackTimer);
      unsub();
      unsubSessions();
      unsubCorrections();
      unsubIntegrity();
    };
  }, [isUserAdmin, activeEmail]);

  // Automatic offline/timeout queue sync listener
  const handleSyncPendingOps = React.useCallback(async () => {
    if (!db || isSyncingPending) return;
    if (loadPendingOperations().length === 0) return;
    setIsSyncingPending(true);
    try {
      const res = await flushPendingAttendanceOperations(uploadPhoto, createFirestoreAttendanceAdapter());
      setPendingOps(loadPendingOperations());
      if (res.syncedCount > 0) {
        setLastCheckoutFailed(false);
        setPunchNotice({
          type: 'info',
          title: 'Pending Attendance Synchronized',
          message: `Successfully synchronized ${res.syncedCount} queued attendance record(s) with the backend.`
        });
      }
    } finally {
      setIsSyncingPending(false);
    }
  }, [isSyncingPending]);

  useEffect(() => {
    const onOnline = () => {
      handleSyncPendingOps();
    };
    window.addEventListener('online', onOnline);
    // Attempt initial flush if returning online with queued records
    if (navigator.onLine && loadPendingOperations().length > 0) {
      handleSyncPendingOps();
    }
    return () => {
      window.removeEventListener('online', onOnline);
    };
  }, [handleSyncPendingOps]);

  // Automatically restore watcher session once per employee without repeatedly tearing down LocationService
  const selectedEmpId = selectedUser?.employeeId || null;
  const selectedEmpName = selectedUser?.name || '';
  const selectedEmpEmail = selectedUser?.email || '';

  useEffect(() => {
    const savedId = localStorage.getItem('apec_bg_watcher_id');
    const savedAndroidTracking = localStorage.getItem('apec_android_tracking_active') === 'true';
    const isAndroidNative = Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';

    if (selectedEmpId && trackingRestoredForEmpRef.current !== selectedEmpId) {
      if (isAndroidNative && (savedAndroidTracking || isPunchedInToday)) {
        trackingRestoredForEmpRef.current = selectedEmpId;
        // Restore Android foreground service only if not already actively running
        NativeTracking.getTrackingIntegrityStatus?.()
          .then((st: any) => {
            if (!st?.isTrackingActive) {
              startBackgroundTracking(selectedEmpId, selectedEmpName, selectedEmpEmail);
            }
          })
          .catch(() => {
            startBackgroundTracking(selectedEmpId, selectedEmpName, selectedEmpEmail);
          });
      } else if (!isAndroidNative && savedId) {
        trackingRestoredForEmpRef.current = selectedEmpId;
        bgWatcherIdRef.current = savedId;
        startBackgroundTracking(selectedEmpId, selectedEmpName, selectedEmpEmail);
        if (!Capacitor.isNativePlatform()) {
          startPeriodicLocationTimer(selectedEmpId, selectedEmpName, selectedEmpEmail);
        }
      }
    }
    return () => {
      if (bgTimerRef.current) {
        clearInterval(bgTimerRef.current);
        bgTimerRef.current = null;
      }
    };
  }, [selectedEmpId, selectedEmpName, selectedEmpEmail, isPunchedInToday]);

  // Start periodic 1-minute location tracking timer
  const startPeriodicLocationTimer = (empId: string, empName: string, empEmail: string) => {
    if (bgTimerRef.current) {
      clearInterval(bgTimerRef.current);
    }

    const logLocation = () => {
      if (!navigator.geolocation) return;

      navigator.geolocation.getCurrentPosition(
        async (position) => {
          const lat = position.coords.latitude;
          const lon = position.coords.longitude;
          const acc = position.coords.accuracy;
          if (db) {
            try {
              // Bypassing geocoding to save mobile data usage!
              const addressStr = "Background Telemetry";
              await addDoc(collection(db, 'telemetry'), {
                employeeId: empId,
                userName: empName,
                userEmail: empEmail,
                type: 'telemetry',
                photoUrl: null,
                location: {
                  latitude: lat,
                  longitude: lon,
                  accuracy: acc || 0,
                  address: addressStr
                },
                timestamp: Timestamp.fromDate(new Date())
              });
              console.log("Logged periodic background telemetry.");
            } catch (err) {
              console.error("Periodic background write failed:", err);
            }
          }
        },
        (err) => {
          console.error("Periodic background location check failed:", err);
        },
        { enableHighAccuracy: false, timeout: 20000, maximumAge: 60000 }
      );
    };

    // Run every 1 minute (60,000ms)
    bgTimerRef.current = setInterval(logLocation, 60000);
  };

  // Start background location tracking watcher
  const startBackgroundTracking = async (empId: string, empName: string, empEmail: string) => {
    if (!Capacitor.isNativePlatform()) return;
    try {
      const platform = Capacitor.getPlatform();

      if (platform === 'android') {
        // Ensure native location permission is granted while Activity is in foreground
        try {
          if (typeof NativeTracking.requestLocationPermission === 'function') {
            await NativeTracking.requestLocationPermission();
          }
        } catch (permErr) {
          console.warn("Native location permission prompt check skipped:", permErr);
        }

        // Do NOT call stopBackgroundTracking() before startTracking() on Android:
        // clearing SharedPreferences + stopService() immediately before startForegroundService()
        // creates an OS race condition that can trigger ForegroundServiceDidNotStartInTimeException.
        const apiKey = app?.options?.apiKey || import.meta.env.VITE_FIREBASE_API_KEY;
        const projectId = app?.options?.projectId || import.meta.env.VITE_FIREBASE_PROJECT_ID;
        const currentUser = auth?.currentUser;
        let idToken: string | null = null;
        if (currentUser) {
          try {
            idToken = await currentUser.getIdToken(false);
          } catch (tErr) {
            console.warn("Could not retrieve initial idToken:", tErr);
          }
        }
        const userJson: any = currentUser ? (typeof currentUser.toJSON === 'function' ? currentUser.toJSON() : null) : null;
        const refreshToken = currentUser
          ? ((currentUser as any).refreshToken || (currentUser as any).stsTokenManager?.refreshToken || userJson?.stsTokenManager?.refreshToken || null)
          : null;

        try {
          await NativeTracking.startTracking({
            employeeId: empId,
            userName: empName,
            userEmail: empEmail,
            apiKey: apiKey,
            idToken: idToken,
            refreshToken: refreshToken,
            projectId: projectId
          });
          localStorage.setItem('apec_android_tracking_active', 'true');
          console.log("Started native FusedLocation background updates.");
        } catch (nativeErr) {
          console.error("Failed to start native FusedLocation updates:", nativeErr);
        }
      } else {
        // Prevent duplicate watchers on iOS/other native platforms
        await stopBackgroundTracking();
        // Request notification permission on iOS/other native platforms
        if ('Notification' in window && (Notification as any).permission !== 'granted') {
          try {
            await (Notification as any).requestPermission();
          } catch (notifErr) {
            console.error("Failed to request notification permission:", notifErr);
          }
        }

        // Start community background geolocation plugin on iOS/other native
        const watcherId = await BackgroundGeolocation.addWatcher(
          {
            backgroundTitle: "APEC Location Tracking Active",
            backgroundMessage: "Your location is recorded for active shift verification.",
            requestPermissions: true,
            stale: false,
            distanceFilter: 0 // update irrespective of distance change
          },
          async (location, error) => {
            if (error) {
              console.error('Background geolocation error:', error);
              return;
            }
            if (location && db) {
              const lat = location.latitude;
              const lon = location.longitude;
              const acc = location.accuracy;

              // Bypassing geocoding for background tracking to save data!
              const addressStr = "Background Telemetry";

              try {
                // Add a background location update to the telemetry collection
                await addDoc(collection(db, 'telemetry'), {
                  employeeId: empId,
                  userName: empName,
                  userEmail: empEmail,
                  type: 'telemetry',
                  photoUrl: null,
                  location: {
                    latitude: lat,
                    longitude: lon,
                    accuracy: acc || 0,
                    address: addressStr
                  },
                  timestamp: Timestamp.fromDate(new Date())
                });
                console.log("Logged background geolocation coordinate update.");
              } catch (fsErr) {
                console.error("Failed to save background coordinates:", fsErr);
              }
            }
          }
        );

        bgWatcherIdRef.current = watcherId;
        localStorage.setItem('apec_bg_watcher_id', watcherId);
        console.log("Started background tracking. Watcher ID:", watcherId);
      }
    } catch (err) {
      console.error("Failed to launch background location watcher:", err);
    }
  };

  // Stop background location tracking watcher
  const stopBackgroundTracking = async () => {
    const platform = Capacitor.getPlatform();

    if (platform === 'android') {
      try {
        localStorage.removeItem('apec_android_tracking_active');
        await NativeTracking.stopTracking();
        console.log("Stopped native FusedLocation background updates.");
      } catch (nativeErr) {
        console.error("Failed to stop native FusedLocation updates:", nativeErr);
      }
    } else {
      const watcherId = bgWatcherIdRef.current || localStorage.getItem('apec_bg_watcher_id');
      if (watcherId) {
        try {
          await BackgroundGeolocation.removeWatcher({ id: watcherId });
          bgWatcherIdRef.current = null;
          localStorage.removeItem('apec_bg_watcher_id');
          console.log("Stopped background tracking. Watcher ID cleared.");
        } catch (err) {
          console.error("Failed to remove background watcher:", err);
        }
      }
    }
  };

  // Submit attendance punch with duplicate prevention, idempotent operationId & atomic transaction
  const handlePunch = async (punchType: 'punch_in' | 'punch_out') => {
    if (isPunchSubmittingRef.current || isDbActionLoading) {
      return; // Strict double-tap lock before React re-renders
    }

    setPunchNotice(null);

    if (!selectedUser) {
      setPunchNotice({
        type: 'warning',
        title: 'Profile Not Identified',
        message: 'Could not identify your user profile. Please verify your registry before punching.'
      });
      return;
    }

    if (punchType === 'punch_in' && !attendanceState.canPunchIn) {
      const blocking = attendanceState.currentActiveSession || attendanceState.unresolvedPreviousSession;
      setPunchNotice({
        type: 'blocked',
        title: 'Duplicate Check-In Blocked',
        message:
          attendanceState.punchInBlockReason ||
          'An open attendance session already exists. Please complete or resolve it before punching in again.',
        existingSession: blocking
      });
      return;
    }

    if (punchType === 'punch_out' && !attendanceState.canPunchOut) {
      setPunchNotice({
        type: 'blocked',
        title: 'No Open Session Found',
        message: 'Punch-out requires an active or unclosed attendance check-in session.'
      });
      return;
    }

    if (!capturedPhoto) {
      setCameraError('A verified camera photo must be captured before submitting attendance.');
      return;
    }
    if (!coords) {
      setLocationError('Location coordinates are required. Capture GPS before submitting.');
      return;
    }

    // Google Play Policy: Prominent disclosure must be displayed before background tracking starts
    if (punchType === 'punch_in' && !localStorage.getItem('apec_location_consent_granted')) {
      setPendingConsentType(punchType);
      setShowProminentDisclosure(true);
      return;
    }

    await executePunch(punchType);
  };

  const handleConsentAccepted = async () => {
    if (isPunchSubmittingRef.current || isDbActionLoading) return;
    localStorage.setItem('apec_location_consent_granted', 'true');
    setShowProminentDisclosure(false);
    await executePunch(pendingConsentType);
  };

  const handleConsentDeclined = () => {
    setShowProminentDisclosure(false);
  };

  const handleOpenCorrectionModal = (mode: 'CHECKOUT_CORRECTION' | 'ADMIN_ASSISTANCE') => {
    const unresolved = attendanceState.unresolvedPreviousSession;
    setCorrectionMode(mode);
    setCorrectionOutDate(unresolved?.date || getLocalDateString());
    setCorrectionOutTime('18:00');
    setCorrectionReason('');
    setShowCorrectionModal(true);
  };

  const handleSubmitCorrection = async () => {
    const unresolved = attendanceState.unresolvedPreviousSession;
    if (!unresolved || !selectedUser) return;
    if (!correctionReason.trim()) {
      alert('Please provide a clear explanation for this recovery request.');
      return;
    }

    let requestedIso: string | null = null;
    if (correctionMode === 'CHECKOUT_CORRECTION') {
      if (!correctionOutDate || !correctionOutTime) {
        alert('Please enter the actual checkout date and time.');
        return;
      }
      // Interpret entered date/time strictly in configured business timezone (IST +05:30)
      const parsedOut = new Date(`${correctionOutDate}T${correctionOutTime}:00+05:30`);
      if (isNaN(parsedOut.getTime())) {
        alert('Invalid checkout date/time entered.');
        return;
      }
      const inMs = unresolved.checkInTimestamp ? safeToDate(unresolved.checkInTimestamp).getTime() : 0;
      if (inMs > 0 && parsedOut.getTime() <= inMs) {
        alert('Requested checkout time must be after the original check-in time.');
        return;
      }
      requestedIso = parsedOut.toISOString();
    }

    setIsSubmittingCorrection(true);
    try {
      const res = await submitCorrectionRequest({
        session: unresolved,
        requestType: correctionMode,
        requestedCheckoutTimestamp: requestedIso,
        reason: correctionReason.trim(),
        requestedBy: selectedUser.email || activeEmail
      });
      if (res.ok) {
        setShowCorrectionModal(false);
        setCorrectionReason('');
        setPunchNotice({
          type: 'info',
          title:
            correctionMode === 'CHECKOUT_CORRECTION'
              ? 'Checkout Correction Request Submitted'
              : 'Administrator Assistance Requested',
          message:
            'Your request has been logged for administrator review. Original check-in records remain preserved untouched.'
        });
      } else {
        alert(res.error || 'Could not submit request. Please try again.');
      }
    } finally {
      setIsSubmittingCorrection(false);
    }
  };

  const handleResumeInterruptedSession = async () => {
    if (!selectedUser) return;
    await startBackgroundTracking(
      selectedUser.employeeId || 'APEC-MEMBER',
      selectedUser.name,
      selectedUser.email
    );
    if (!Capacitor.isNativePlatform()) {
      startPeriodicLocationTimer(
        selectedUser.employeeId || 'APEC-MEMBER',
        selectedUser.name,
        selectedUser.email
      );
    }
    if (selectedUser.employeeId) {
      closeTrackingInterruption({
        employeeId: selectedUser.employeeId,
        recoveryStatus: 'RESTORED_BY_USER'
      });
    }
    setPunchNotice({
      type: 'info',
      title: 'Session Resumed',
      message: 'Tracking resumed on your existing open shift without creating a duplicate check-in.'
    });
  };

  const executePunch = async (
    punchType: 'punch_in' | 'punch_out',
    v1033Overrides?: {
      attendanceSource?: AttendanceSource;
      qrVerification?: QrVerificationMetadata;
      faceVerification?: FaceVerificationMetadata;
    }
  ) => {
    if (isPunchSubmittingRef.current) return;
    if (!coords) {
      setLocationError('Fresh GPS coordinates are required before submitting attendance.');
      return;
    }
    if (!v1033Overrides?.attendanceSource && !capturedPhoto) {
      setCameraError('Please capture a real-time camera snapshot first.');
      return;
    }
    isPunchSubmittingRef.current = true;
    setIsDbActionLoading(true);
    setPunchNotice(null);

    try {
      const capturedAt = new Date();
      const locValidation = validateAndBuildLocationRecord({
        latitude: coords.latitude,
        longitude: coords.longitude,
        accuracy: coords.accuracy,
        address:
          address ||
          `Coordinates: ${coords.latitude.toFixed(6)}, ${coords.longitude.toFixed(6)}`,
        gpsCapturedAtMs: coords.gpsCapturedAtMs || capturedAt.getTime(),
        locationSource: coords.locationSource || 'gps-high-accuracy',
        isMockLocation: Boolean(coords.isMockLocation),
        capturedAtMs: capturedAt.getTime()
      });

      if (!locValidation.valid || !locValidation.location) {
        setLocationError(locValidation.error || 'Invalid location coordinates.');
        return;
      }

      // Preserve same operationId across retries of the same capture
      if (!activeOperationIdRef.current) {
        activeOperationIdRef.current = createOperationId(
          punchType,
          attendanceState.canonicalEmployeeKey,
          capturedAt.getTime()
        );
      }
      const operationId = activeOperationIdRef.current;

      // 1. Upload photo to storage (skips cleanly for QR/biometric punches or offline; bounded 8s timeout)
      const finalPhotoUrl = capturedPhoto
        ? await uploadPhoto(capturedPhoto, selectedUser.employeeId || selectedUser.id)
        : '';

      // 2. Prepare geofence evaluation on punch_in
      let geofenceStatus: any = null;
      if (punchType === 'punch_in') {
        if (activeShift && resolvedCoordinates) {
          const dist = getHaversineDistance(
            coords!.latitude,
            coords!.longitude,
            resolvedCoordinates.latitude,
            resolvedCoordinates.longitude
          );
          geofenceStatus = {
            isVerifiedOnSite: dist <= 500,
            distanceMeters: dist,
            assignedProjectName: activeShift.projectName,
            status: dist <= 500 ? 'Verified' : 'Off-Site'
          };
        } else {
          geofenceStatus = {
            isVerifiedOnSite: false,
            distanceMeters: null,
            assignedProjectName: null,
            status: 'Unscheduled'
          };
        }
      }

      const targetOpenSession =
        punchType === 'punch_out'
          ? attendanceState.currentActiveSession || attendanceState.unresolvedPreviousSession
          : null;

      let durationMsResult: number | null = null;

      if (db && !isFallbackMode) {
        const result = await executeTransactionalPunch(
          {
            operationId,
            punchType,
            employee: {
              id: selectedUser.id,
              userId: selectedUser.userId || selectedUser.id,
              employeeId: selectedUser.employeeId || 'APEC-MEMBER',
              name: selectedUser.name,
              email: selectedUser.email,
              department: selectedUser.department,
              designation: selectedUser.designation,
              role: selectedUser.role
            },
            photoUrl: finalPhotoUrl,
            location: locValidation.location,
            geofenceStatus,
            targetSessionId: targetOpenSession?.sessionId || null,
            capturedAtIso: capturedAt.toISOString(),
            platform: Capacitor.getPlatform(),
            recentLogs: logs,
            attendanceSource: v1033Overrides?.attendanceSource || 'MANUAL',
            qrVerification: v1033Overrides?.qrVerification || null,
            faceVerification: v1033Overrides?.faceVerification || null
          },
          createFirestoreAttendanceAdapter()
        );

        setPendingOps(loadPendingOperations());

        if (!result.ok) {
          if (result.code === 'PENDING_SYNC') {
            if (punchType === 'punch_out') setLastCheckoutFailed(false);
            setPunchNotice({
              type: 'pending_sync',
              title: 'ATTENDANCE SYNC PENDING',
              message: result.message
            });
            // Clear captured frame so queued payload isn't accidentally double-submitted manually
            activeOperationIdRef.current = null;
            setCapturedPhoto(null);
            setCoords(null);
            setAddress('');
            return;
          }

          if (result.code === 'DUPLICATE_OPEN_SESSION') {
            activeOperationIdRef.current = null;
            setPunchNotice({
              type: 'blocked',
              title: 'Open Session Already Active',
              message: result.message,
              existingSession: result.existingSession
            });
            return;
          }

          if (punchType === 'punch_out') {
            setLastCheckoutFailed(true);
            setPunchNotice({
              type: 'checkout_failed',
              title: 'CHECKOUT NOT CONFIRMED',
              message: `${result.message} Your open session remains intact so you can retry.`
            });
            return;
          }

          setPunchNotice({
            type: 'warning',
            title: 'Attendance Not Recorded',
            message: result.message
          });
          return;
        }

        durationMsResult = result.durationMs ?? null;
        if (result.shortSessionReview) {
          setPunchNotice({
            type: 'warning',
            title: 'Short Session Flagged for Review',
            message:
              'Your punch-out was confirmed, and because this session was brief it has been preserved and marked for policy review.'
          });
        }
      } else {
        // Explicit demo / unconfigured Firebase local-only fallback
        const currentLogs = JSON.parse(localStorage.getItem('apec_attendance_logs') || '[]');
        if (punchType === 'punch_in' && !attendanceState.canPunchIn) {
          setPunchNotice({
            type: 'blocked',
            title: 'Duplicate Check-In Blocked',
            message: attendanceState.punchInBlockReason || 'An open session already exists.'
          });
          return;
        }
        const localRecord = {
          id: operationId,
          operationId,
          employeeId: selectedUser.employeeId || 'APEC-MEMBER',
          canonicalEmployeeKey: attendanceState.canonicalEmployeeKey,
          userName: selectedUser.name,
          userEmail: selectedUser.email,
          type: punchType,
          sessionId: targetOpenSession?.sessionId || `local_sess_${capturedAt.getTime()}`,
          date: capturedAt.toLocaleDateString('en-CA', { timeZone: BUSINESS_TIMEZONE }),
          photoUrl: finalPhotoUrl,
          location: locValidation.location,
          ...(geofenceStatus ? { geofenceStatus } : {}),
          attendanceSource: v1033Overrides?.attendanceSource || 'MANUAL',
          ...(v1033Overrides?.qrVerification ? { qrVerification: v1033Overrides.qrVerification } : {}),
          ...(v1033Overrides?.faceVerification ? { faceVerification: v1033Overrides.faceVerification } : {}),
          timestamp: capturedAt.toISOString()
        };
        currentLogs.unshift(localRecord);
        localStorage.setItem('apec_attendance_logs', JSON.stringify(currentLogs));
        setLogs(currentLogs);
        if (targetOpenSession?.checkInTimestamp) {
          durationMsResult = capturedAt.getTime() - safeToDate(targetOpenSession.checkInTimestamp).getTime();
        }
      }

      // Confirmed by backend (or explicit local demo): clear operationId & failed-checkout flag and show confirmation
      activeOperationIdRef.current = null;
      setLastCheckoutFailed(false);

      let durationStr = '';
      if (punchType === 'punch_out' && durationMsResult !== null && durationMsResult >= 0) {
        const diffHrs = Math.floor(durationMsResult / (1000 * 60 * 60));
        const diffMins = Math.floor((durationMsResult % (1000 * 60 * 60)) / (1000 * 60));
        durationStr = `${diffHrs}h ${diffMins}m`;
      }

      setPunchSuccess({ type: punchType, time: capturedAt, duration: durationStr });

      // Non-blocking deduplicated confirmation notification
      dispatchAttendanceNotification({
        recipientKey: attendanceState.canonicalEmployeeKey,
        recipientEmail: selectedUser.email || activeEmail,
        category: punchType === 'punch_in' ? 'PUNCH_IN' : 'PUNCH_OUT',
        priority: 'INFO',
        title: punchType === 'punch_in' ? 'Check-In Confirmed' : 'Check-Out Confirmed',
        message:
          punchType === 'punch_in'
            ? `${v1033Overrides?.attendanceSource === 'QR_CODE' ? 'QR ' : ''}Punch-in recorded at ${capturedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.`
            : `Punch-out recorded at ${capturedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}${durationStr ? ` (${durationStr})` : ''}.`,
        deepLink: '/dashboard/attendance',
        contextId: operationId,
        sessionId: targetOpenSession?.sessionId || null,
        operationId
      }).catch(() => {});

      // Trigger celebratory confetti strictly AFTER confirmation
      try {
        if (isFestiveSeason) {
          triggerPunchCelebration(punchType);
        } else {
          if (punchType === 'punch_in') {
            triggerPunchInConfetti();
          } else {
            triggerPunchOutConfetti();
          }
        }
      } catch (festiveErr) {
        console.warn('Punch celebration trigger non-fatal error:', festiveErr);
      }

      // Handle mobile background location tracking hooks AFTER confirmed persistence
      if (punchType === 'punch_in') {
        await startBackgroundTracking(
          selectedUser.employeeId || 'APEC-MEMBER',
          selectedUser.name,
          selectedUser.email
        );

        if (Capacitor.isNativePlatform()) {
          try {
            const optRes = await BatteryOpt.isIgnoring?.();
            if (!optRes?.ignoring) {
              setTimeout(() => {
                BatteryOpt.requestIgnore().catch((batteryErr: any) => {
                  console.warn('Battery opt bypass request failed (non-fatal):', batteryErr);
                });
              }, 800);
            }
          } catch (batteryErr) {
            console.warn('Battery opt check failed (non-fatal):', batteryErr);
          }
        }
        if (!Capacitor.isNativePlatform()) {
          startPeriodicLocationTimer(
            selectedUser.employeeId || 'APEC-MEMBER',
            selectedUser.name,
            selectedUser.email
          );
        }
      } else {
        stopBackgroundTracking();
        closeTrackingInterruption({
          employeeId: selectedUser.employeeId || 'APEC-MEMBER',
          recoveryStatus: 'SHIFT_ENDED'
        });
        if (bgTimerRef.current) {
          clearInterval(bgTimerRef.current);
          bgTimerRef.current = null;
        }
      }

      setCapturedPhoto(null);
      setCoords(null);
      setAddress('');

      setTimeout(() => {
        setPunchSuccess(null);
      }, 5000);
    } catch (err: any) {
      console.error('Attendance punch failed:', err);
      if (punchType === 'punch_out') {
        setLastCheckoutFailed(true);
        setPunchNotice({
          type: 'checkout_failed',
          title: 'CHECKOUT NOT CONFIRMED',
          message: err?.message || 'Checkout failed before backend confirmation. Please retry.'
        });
      } else {
        setPunchNotice({
          type: 'warning',
          title: 'Submission Failed',
          message: err?.message || 'An error occurred while submitting your attendance. Please try again.'
        });
      }
    } finally {
      isPunchSubmittingRef.current = false;
      setIsDbActionLoading(false);
    }
  };

  // Export attendance logs to CSV
  const handleExportCSV = () => {
    let csvContent = 'data:text/csv;charset=utf-8,';
    csvContent += 'Date,Time,Employee ID,Name,Email,Type,Latitude,Longitude,Address\n';

    filteredLogs.forEach(log => {
      const d = new Date(log.timestamp);
      const dateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const timeStr = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
      const cleanAddress = (log.location?.address || '').replace(/"/g, '""');
      csvContent += `"${dateStr}","${timeStr}","${log.employeeId}","${log.userName}","${log.userEmail}","${log.type === 'punch_in' ? 'Punch In' : 'Punch Out'}","${log.location?.latitude || ''}","${log.location?.longitude || ''}","${cleanAddress}"\n`;
    });

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `APEC_Attendance_Report_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Filter logic
  const filteredLogs = React.useMemo(() => {
    if (!Array.isArray(logs)) return [];
    return logs.filter(log => {
      if (!log || typeof log !== 'object') return false;

      // Normal users can only see their own attendance logs (inherited from component scope)
      if (!isUserAdmin && log.userEmail?.toLowerCase() !== activeEmail.toLowerCase()) {
        return false;
      }

      // Search query match
      const term = searchTerm.toLowerCase().trim();
      if (term) {
        const nameMatch = log.userName?.toLowerCase().includes(term) || false;
        const empIdMatch = log.employeeId?.toLowerCase().includes(term) || false;
        const addrMatch = log.location?.address?.toLowerCase().includes(term) || false;
        const emailMatch = log.userEmail?.toLowerCase().includes(term) || false;
        if (!nameMatch && !empIdMatch && !addrMatch && !emailMatch) return false;
      }

      // Type filter
      if (typeFilter !== 'all' && log.type !== typeFilter) {
        return false;
      }

      // Date filter
      if (dateFilter) {
        const logDate = safeFormatDateOnly(log.timestamp);
        if (logDate !== dateFilter) return false;
      }

      return true;
    });
  }, [logs, isUserAdmin, activeEmail, searchTerm, typeFilter, dateFilter]);

  const [logLimit, setLogLimit] = useState(25);

  useEffect(() => {
    setLogLimit(25);
  }, [searchTerm, typeFilter, dateFilter]);

  const visibleLogs = React.useMemo(() => {
    return filteredLogs.slice(0, logLimit);
  }, [filteredLogs, logLimit]);

  // Pre-index punch-in timestamps for instant O(1) duration calculations
  const punchInLookup = React.useMemo(() => {
    const map = new Map<string, Date>();
    if (!Array.isArray(logs)) return map;
    logs.forEach(l => {
      if (l && l.type === 'punch_in' && l.timestamp && l.employeeId) {
        const d = safeToDate(l.timestamp);
        if (!isNaN(d.getTime())) {
          const key = `${l.employeeId}_${d.toDateString()}`;
          if (!map.has(key) || d.getTime() < map.get(key)!.getTime()) {
            map.set(key, d);
          }
        }
      }
    });
    return map;
  }, [logs]);

  // Ensure camera stops when leaving route
  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, []);

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.15, ease: 'easeOut' }}
      className="space-y-6 lg:space-y-8"
    >
      {/* Header Panel - Hidden on mobile to save viewport space */}
      <div className="hidden md:flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 p-4 lg:p-6 rounded-2xl glass-card border border-white/10 shadow-2xl relative overflow-hidden">
        <div className="relative z-10">
          <h2 className="text-xl font-bold text-slate-100 flex items-center gap-2">
            <Clock className="w-5 h-5 text-cyan-400" />
            Operational Attendance Desk
          </h2>
          <p className="text-xs text-slate-400 mt-1">Register daily attendance verified by real-time camera snapshot and GPS tracking</p>
        </div>

        {/* Fallback indicator */}
        {isFallbackMode && (
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-400 text-xs font-semibold">
            <AlertCircle className="w-4 h-4 text-amber-500" />
            Offline Local Mode Active
          </div>
        )}
      </div>

      {/* v1.0.33 Mode Tabs & Quick Links */}
      <div className="flex flex-wrap items-center justify-between gap-2 p-2 rounded-2xl glass-card border border-white/10">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => handleSwitchAttendanceTab('DESK')}
            className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${attendanceTab === 'DESK'
              ? 'bg-cyan-500 text-slate-950 shadow-lg shadow-cyan-500/20'
              : 'bg-slate-900/60 text-slate-300 hover:bg-slate-800 border border-slate-800'
              }`}
          >
            <Camera className="w-3.5 h-3.5" />
            Manual Desk
          </button>
          <button
            type="button"
            onClick={() => handleSwitchAttendanceTab('QR_SCAN')}
            className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${attendanceTab === 'QR_SCAN'
              ? 'bg-cyan-500 text-slate-950 shadow-lg shadow-cyan-500/20'
              : 'bg-slate-900/60 text-slate-300 hover:bg-slate-800 border border-slate-800'
              }`}
          >
            <QrCode className="w-3.5 h-3.5" />
            Scan QR
          </button>
          <button
            type="button"
            onClick={() => handleSwitchAttendanceTab('FACE_SETUP')}
            className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${attendanceTab === 'FACE_SETUP'
              ? 'bg-cyan-500 text-slate-950 shadow-lg shadow-cyan-500/20'
              : 'bg-slate-900/60 text-slate-300 hover:bg-slate-800 border border-slate-800'
              }`}
          >
            <UserCheck className="w-3.5 h-3.5" />
            Face Setup
          </button>
          {isUserAdmin && (
            <button
              type="button"
              onClick={() => handleSwitchAttendanceTab('ADMIN_QR')}
              className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${attendanceTab === 'ADMIN_QR'
                ? 'bg-cyan-500 text-slate-950 shadow-lg shadow-cyan-500/20'
                : 'bg-slate-900/60 text-slate-300 hover:bg-slate-800 border border-slate-800'
                }`}
            >
              <Shield className="w-3.5 h-3.5" />
              Admin QR
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => navigate('/dashboard/attendance-calendar')}
            className="px-3 py-2 rounded-xl text-xs font-semibold bg-slate-900/60 hover:bg-slate-800 text-slate-300 border border-slate-800 flex items-center gap-1.5 cursor-pointer"
          >
            <CalendarDays className="w-3.5 h-3.5 text-cyan-400" />
            My Calendar
          </button>
          <button
            type="button"
            onClick={() => navigate('/dashboard/notifications')}
            className="px-3 py-2 rounded-xl text-xs font-semibold bg-slate-900/60 hover:bg-slate-800 text-slate-300 border border-slate-800 flex items-center gap-1.5 cursor-pointer"
          >
            <Bell className="w-3.5 h-3.5 text-amber-400" />
            Notifications
          </button>
        </div>
      </div>

      {attendanceTab === 'ADMIN_QR' && isUserAdmin ? (
        <ErrorBoundary moduleName="Admin QR Attendance Management">
          <AdminQrManagementPanel
            projectsList={projectsList}
            teamList={teamList}
            adminEmail={activeEmail}
          />
        </ErrorBoundary>
      ) : (
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">

        {/* LEFT COLUMN: PUNCH DESK / QR SCANNER / FACE SETUP */}
        <div className="xl:col-span-6 h-full flex flex-col">
          {attendanceTab === 'QR_SCAN' ? (
            <ErrorBoundary moduleName="QR Attendance Scanner">
              <div className="space-y-4">
                <QrScannerPanel
                  selectedUser={selectedUser}
                  canPunchIn={attendanceState.canPunchIn}
                  canPunchOut={attendanceState.canPunchOut}
                  punchInBlockReason={attendanceState.punchInBlockReason}
                  coords={coords}
                  address={address}
                  isLocationLoading={isLocationLoading}
                  onRequestGps={handleRequestGpsOnly}
                  onCompleteQrPunch={handleCompleteQrPunch}
                />
                <TrackingStatusBanner isPunchedIn={isPunchedInToday} employeeId={selectedUser?.employeeId} />
                <ErrorBoundary moduleName="Work Session Widget">
                  <WorkSessionWidget logs={logs} selectedUser={selectedUser} attendanceState={attendanceState} />
                </ErrorBoundary>
              </div>
            </ErrorBoundary>
          ) : attendanceTab === 'FACE_SETUP' ? (
            <ErrorBoundary moduleName="Face Verification Setup">
              <div className="glass-card rounded-2xl border border-white/10 p-5 space-y-4 shadow-xl">
                <div className="flex items-center justify-between border-b border-slate-800/80 pb-3">
                  <div>
                    <h3 className="text-sm font-extrabold uppercase tracking-widest text-slate-100 flex items-center gap-2">
                      <UserCheck className="w-4 h-4 text-cyan-400" />
                      Face Verification & Liveness Setup
                    </h3>
                    <p className="text-[11px] text-slate-400 mt-1">
                      Encrypted 1024-d face template only — raw camera frames are discarded immediately after local extraction.
                    </p>
                  </div>
                  <span
                    className={`text-[10px] font-mono font-bold px-2.5 py-1 rounded-full border ${faceEnrollment?.status === 'ACTIVE'
                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                      : faceEnrollment?.status === 'OPTED_OUT_ALTERNATIVE'
                        ? 'bg-cyan-500/15 text-cyan-300 border-cyan-500/35'
                        : 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                      }`}
                  >
                    {faceEnrollment?.status || 'UNENROLLED'}
                  </span>
                </div>

                {selectedUser && (
                  <div className="p-3.5 rounded-xl bg-slate-900/60 border border-slate-800 space-y-2 text-xs">
                    <div className="flex justify-between">
                      <span className="text-slate-400">Employee:</span>
                      <span className="text-slate-100 font-bold">{selectedUser.name} ({selectedUser.employeeId || 'APEC-MEMBER'})</span>
                    </div>
                    {faceEnrollment?.enrolledAtIso && (
                      <div className="flex justify-between">
                        <span className="text-slate-400">Enrolled At:</span>
                        <span className="text-slate-200 font-mono text-[11px]">{new Date(faceEnrollment.enrolledAtIso).toLocaleString()}</span>
                      </div>
                    )}
                    {faceEnrollment?.modelVersion && (
                      <div className="flex justify-between">
                        <span className="text-slate-400">Model & Cipher:</span>
                        <span className="text-cyan-300 font-mono text-[11px]">{faceEnrollment.modelVersion} (AES-256-GCM • {faceEnrollment.vectorDim}d)</span>
                      </div>
                    )}
                    {faceEnrollment?.status === 'OPTED_OUT_ALTERNATIVE' && (
                      <div className="text-[11px] text-cyan-300 pt-1">
                        Alternative non-biometric policy workflow is active for this employee.
                      </div>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap gap-2.5">
                  <button
                    type="button"
                    disabled={!selectedUser}
                    onClick={() =>
                      setFaceModalState({
                        isOpen: true,
                        mode: faceEnrollment?.status === 'ACTIVE' ? 'REENROLL' : 'ENROLL',
                        onVerified: () => setFaceModalState(null),
                        onAlternative: () => setFaceModalState(null)
                      })
                    }
                    className="flex-1 min-w-[180px] py-3 px-4 rounded-xl bg-gradient-to-r from-cyan-500 to-cyan-400 hover:from-cyan-400 hover:to-cyan-300 text-slate-950 font-extrabold text-xs uppercase tracking-wider cursor-pointer"
                  >
                    {faceEnrollment?.status === 'ACTIVE' ? 'Re-Enroll Face Template' : 'Enroll Face Template'}
                  </button>
                  <button
                    type="button"
                    disabled={!selectedUser || faceEnrollment?.status !== 'ACTIVE'}
                    onClick={() =>
                      setFaceModalState({
                        isOpen: true,
                        mode: 'VERIFY',
                        onVerified: () => {
                          setFaceModalState(null);
                          setPunchNotice({
                            type: 'info',
                            title: 'Face Liveness Verified',
                            message: 'Test biometric liveness check passed against encrypted server template.'
                          });
                        }
                      })
                    }
                    className="py-3 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 font-bold text-xs uppercase tracking-wider disabled:opacity-40 cursor-pointer"
                  >
                    Run Liveness Check
                  </button>
                </div>

                {isUserAdmin && selectedUser && (
                  <div className="pt-3 border-t border-slate-800/80 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-bold text-slate-200">Administrator Template Reset</p>
                        <p className="text-[11px] text-slate-400">
                          Reset enrollment for the selected employee above so they can re-enroll on next verification.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await adminResetFaceEnrollment(attendanceState.canonicalEmployeeKey, activeEmail);
                          setResetFaceStatusMsg(
                            res.ok
                              ? `Enrollment reset for ${selectedUser.name}.`
                              : res.error || 'Failed to reset enrollment.'
                          );
                        }}
                        className="px-3 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-300 text-xs font-bold cursor-pointer shrink-0"
                      >
                        Reset Selected
                      </button>
                    </div>
                    {resetFaceStatusMsg && (
                      <p className="text-[11px] text-cyan-300">{resetFaceStatusMsg}</p>
                    )}
                  </div>
                )}
              </div>
            </ErrorBoundary>
          ) : (
          <ErrorBoundary moduleName="Attendance Punch Interface">
            <div className="glass-card rounded-2xl border border-white/10 p-5 space-y-5 shadow-xl relative overflow-hidden h-full flex flex-col">

              <div className="flex flex-wrap justify-between items-center gap-2 border-b border-slate-800/80 pb-3">
                <h3 className="text-sm font-extrabold uppercase tracking-widest text-slate-100 flex items-center gap-1.5">
                  <Camera className="w-4 h-4 text-cyan-400" />
                  Verified Attendance Punch
                </h3>
                {(() => {
                  const badgeMap: Record<AttendanceUiState, { label: string; cls: string }> = {
                    READY_TO_PUNCH_IN: {
                      label: 'READY TO PUNCH IN',
                      cls: 'bg-slate-900 text-slate-300 border-slate-700'
                    },
                    CURRENT_SESSION_ACTIVE: {
                      label: 'CURRENT SESSION ACTIVE',
                      cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                    },
                    ATTENDANCE_SYNC_PENDING: {
                      label: 'ATTENDANCE SYNC PENDING',
                      cls: 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                    },
                    CHECKOUT_NOT_CONFIRMED: {
                      label: 'CHECKOUT NOT CONFIRMED',
                      cls: 'bg-rose-500/15 text-rose-300 border-rose-500/35'
                    },
                    SESSION_REQUIRES_REVIEW: {
                      label: 'SESSION REQUIRES REVIEW',
                      cls: 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                    },
                    ATTENDANCE_COMPLETED: {
                      label: 'ATTENDANCE COMPLETED',
                      cls: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/35'
                    }
                  };
                  const cfg = badgeMap[attendanceState.uiState];
                  return (
                    <span className={`text-[10px] font-mono font-bold px-2.5 py-1 rounded-full border ${cfg.cls}`}>
                      {cfg.label}
                    </span>
                  );
                })()}
              </div>

              {/* Sync Pending Recovery Banner */}
              {attendanceState.pendingOperations.length > 0 && (
                <div className="p-3.5 rounded-xl bg-amber-950/30 border border-amber-500/40 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2">
                      <WifiOff className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                      <div>
                        <h4 className="text-xs font-bold text-amber-200 uppercase tracking-wide">
                          ATTENDANCE SYNC PENDING ({attendanceState.pendingOperations.length})
                        </h4>
                        <p className="text-[11px] text-amber-300/80 mt-0.5 leading-relaxed">
                          Recorded locally while offline or timed out. It has not been confirmed by the backend yet.
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleSyncPendingOps}
                      disabled={isSyncingPending}
                      className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-[10.5px] font-bold uppercase tracking-wider shrink-0 cursor-pointer disabled:opacity-50"
                    >
                      {isSyncingPending ? 'Syncing...' : 'Retry Sync'}
                    </button>
                  </div>
                </div>
              )}

              {/* Unresolved Prior / Interrupted Session Recovery Card */}
              {attendanceState.unresolvedPreviousSession && (() => {
                const u = attendanceState.unresolvedPreviousSession!;
                const uInDate = u.checkInTimestamp ? safeToDate(u.checkInTimestamp) : null;
                return (
                  <div className="p-4 rounded-xl bg-rose-950/25 border border-rose-500/40 space-y-3">
                    <div className="flex items-start gap-2.5">
                      <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
                      <div className="min-w-0 flex-1">
                        <h4 className="text-xs font-extrabold text-rose-200 uppercase tracking-wider">
                          PREVIOUS ATTENDANCE SESSION REQUIRES ATTENTION
                        </h4>
                        <p className="text-[11px] text-rose-200/80 mt-1 leading-relaxed">
                          {u.reviewReason || 'An unclosed check-in session exists without a confirmed punch-out.'}
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[10.5px] font-mono bg-slate-950/60 border border-slate-800/80 rounded-lg p-3">
                      <div>
                        <span className="text-slate-500 block text-[9.5px] uppercase">Original Check-In</span>
                        <span className="text-slate-100 font-semibold">
                          {uInDate ? `${uInDate.toLocaleDateString('en-IN', { timeZone: BUSINESS_TIMEZONE })} • ${uInDate.toLocaleTimeString('en-US', { timeZone: BUSINESS_TIMEZONE, hour: '2-digit', minute: '2-digit', hour12: true })}` : u.date}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block text-[9.5px] uppercase">Session Status</span>
                        <span className="text-amber-300 font-bold">{u.status}</span>
                      </div>
                      <div className="sm:col-span-2">
                        <span className="text-slate-500 block text-[9.5px] uppercase">Original Location</span>
                        <span className="text-slate-300 break-words">
                          {u.checkInLocation?.address || (u.checkInLocation ? `${u.checkInLocation.latitude.toFixed(6)}, ${u.checkInLocation.longitude.toFixed(6)}` : 'Not available')}
                        </span>
                      </div>
                    </div>

                    {attendanceState.pendingCorrectionForUnresolved ? (
                      <div className="px-3 py-2 rounded-lg bg-cyan-500/10 border border-cyan-500/30 text-[11px] text-cyan-200">
                        Recovery request submitted ({attendanceState.pendingCorrectionForUnresolved.requestType.replace(/_/g, ' ')}) — awaiting Administrator review.
                      </div>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        {u.status === 'INTERRUPTED' && (
                          <button
                            type="button"
                            onClick={handleResumeInterruptedSession}
                            className="px-3 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-300 text-[10.5px] font-bold flex items-center gap-1 cursor-pointer"
                          >
                            <Play className="w-3 h-3" />
                            Resume Active Session
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleOpenCorrectionModal('CHECKOUT_CORRECTION')}
                          className="px-3 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-[10.5px] font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <FileEdit className="w-3 h-3" />
                          Submit Checkout Correction
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenCorrectionModal('ADMIN_ASSISTANCE')}
                          className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 text-[10.5px] font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <HelpCircle className="w-3 h-3" />
                          Request Admin Assistance
                        </button>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Current Active Session Card */}
              {attendanceState.currentActiveSession && (() => {
                const cur = attendanceState.currentActiveSession!;
                const curDate = cur.checkInTimestamp ? safeToDate(cur.checkInTimestamp) : null;
                return (
                  <div className="p-3 rounded-xl bg-emerald-950/20 border border-emerald-500/30 flex items-start justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <span className="text-[10px] font-extrabold text-emerald-300 uppercase tracking-wider block">
                        Active Check-In Confirmed
                      </span>
                      <p className="text-[11px] text-slate-200 font-mono mt-0.5">
                        Started {curDate ? curDate.toLocaleTimeString('en-US', { timeZone: BUSINESS_TIMEZONE, hour: '2-digit', minute: '2-digit', hour12: true }) : '-'}
                        {cur.checkInLocation?.address ? ` • ${cur.checkInLocation.address.slice(0, 65)}` : ''}
                      </p>
                    </div>
                  </div>
                );
              })()}

              {/* Inline Operation Feedback / Duplicate Block Notice */}
              {punchNotice && (
                <div
                  className={`p-3.5 rounded-xl border text-xs space-y-1.5 ${
                    punchNotice.type === 'blocked' || punchNotice.type === 'checkout_failed'
                      ? 'bg-rose-950/30 border-rose-500/40 text-rose-200'
                      : punchNotice.type === 'pending_sync' || punchNotice.type === 'warning'
                      ? 'bg-amber-950/30 border-amber-500/40 text-amber-200'
                      : 'bg-cyan-950/30 border-cyan-500/40 text-cyan-200'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-bold uppercase tracking-wider text-[11px]">{punchNotice.title}</span>
                    <button
                      type="button"
                      onClick={() => setPunchNotice(null)}
                      className="text-[10px] opacity-75 hover:opacity-100 underline cursor-pointer"
                    >
                      Dismiss
                    </button>
                  </div>
                  <p className="text-[11px] leading-relaxed opacity-90">{punchNotice.message}</p>
                </div>
              )}

              {/* Simulated Profiles Dropdown for Dev/Test fallbacks */}
              {isAdmin && teamList.length > 0 && (
                <div className="space-y-1 bg-slate-950/40 p-3 rounded-xl border border-slate-900 relative">
                  <label className="text-[9px] font-extrabold uppercase tracking-wider text-slate-500 block mb-1">
                    Console Simulator (Select Team Member)
                  </label>
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setIsSimulatedTechDropdownOpen(!isSimulatedTechDropdownOpen)}
                      className="w-full bg-slate-900 border border-slate-800 text-slate-200 rounded-lg py-2 px-3 text-xs focus:outline-none focus:border-cyan-500 cursor-pointer flex justify-between items-center text-left"
                    >
                      <span>
                        {selectedUser
                          ? `${selectedUser.name || 'Team Member'} (${selectedUser.employeeId || 'N/A'}) - ${selectedUser.role || 'Staff'}`
                          : 'Select Team Member...'}
                      </span>
                      <ChevronDown className={`w-3.5 h-3.5 text-slate-500 transition-transform ${isSimulatedTechDropdownOpen ? 'rotate-180' : ''}`} />
                    </button>
                    <AnimatePresence>
                      {isSimulatedTechDropdownOpen && (
                        <>
                          <div className="fixed inset-0 z-10" onClick={() => setIsSimulatedTechDropdownOpen(false)} />
                          <motion.div
                            initial={{ opacity: 0, y: -4 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: -4 }}
                            className="absolute z-20 w-full mt-1 bg-slate-900 border border-slate-800 rounded-lg max-h-48 overflow-y-auto shadow-2xl p-1 space-y-0.5"
                          >
                            {teamList.map((t) => (
                              <button
                                key={t.id}
                                type="button"
                                onClick={() => {
                                  setSelectedUser(t);
                                  setIsSimulatedTechDropdownOpen(false);
                                }}
                                className={`w-full text-left px-2.5 py-1.5 rounded text-xs font-semibold ${selectedUser?.id === t.id
                                  ? 'bg-cyan-500/10 text-cyan-400 border border-cyan-500/20'
                                  : 'text-slate-300 hover:bg-slate-800 border border-transparent'
                                  }`}
                              >
                                {t.name} ({t.employeeId || 'N/A'}) - {t.role}
                              </button>
                            ))}
                          </motion.div>
                        </>
                      )}
                    </AnimatePresence>
                  </div>
                </div>
              )}

              {/* Profile Display Box */}
              {selectedUser && (
                <div className="flex items-center gap-3 p-3 bg-slate-900/40 border border-slate-800/60 rounded-xl">
                  <div className="w-10 h-10 rounded-full bg-gradient-to-br from-slate-800 to-slate-900 border border-slate-700 flex items-center justify-center text-xs font-bold text-slate-200 shrink-0">
                    {(selectedUser.name || 'User').slice(0, 2).toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <h4 className="text-xs font-bold text-slate-100 truncate">{selectedUser.name || 'Team Member'}</h4>
                    <p className="text-[9.5px] text-cyan-400 font-bold font-mono tracking-wide leading-tight">{selectedUser.employeeId || 'APEC-MEMBER'}</p>
                    <p className="text-[9.5px] text-slate-500 truncate">{selectedUser.email || 'No email registered'}</p>
                  </div>
                  <div className="text-right">
                    <span className="inline-block px-2 py-0.5 bg-slate-950 border border-slate-900 rounded text-[9px] font-bold text-rose-500 uppercase tracking-widest leading-none">
                      {selectedUser.branch || selectedUser.department || 'Vijayawada'}
                    </span>
                  </div>
                </div>
              )}

              {/* Today's Assignment Sub-card */}
              {selectedUser && (
                <div className={`p-3 border rounded-xl space-y-2 ${activeLeave ? 'bg-rose-950/20 border-rose-900/30' : 'bg-slate-900/40 border-slate-800/60'}`}>
                  <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    <span className="flex items-center gap-1">
                      <Calendar className={`w-3.5 h-3.5 ${activeLeave ? 'text-rose-400' : 'text-cyan-400'}`} />
                      Today's Assignment
                    </span>
                    {activeLeave ? (
                      <span className="text-[9px] text-rose-400 font-mono font-bold bg-rose-500/10 px-2 py-0.5 rounded border border-rose-500/20">
                        ON LEAVE
                      </span>
                    ) : (
                      <span className="text-[9px] text-cyan-400 font-mono">
                        {activeShift ? activeShift.time : 'No Shift Scheduled'}
                      </span>
                    )}
                  </div>
                  {activeLeave ? (
                    <div className="space-y-1 mt-1">
                      <p className="text-xs font-bold text-rose-300">
                        {activeLeave.leaveType} Leave Approved
                      </p>
                      <p className="text-[10px] text-rose-400/70 italic leading-tight">
                        You are officially on leave today. Attendance punch is not required.
                      </p>
                    </div>
                  ) : activeShift ? (
                    <div className="space-y-1">
                      <div className="flex justify-between items-start">
                        <div>
                          <h4 className="text-xs font-bold text-slate-200">
                            {activeShift.projectName}
                          </h4>
                          <p className="text-[10px] text-slate-400">
                            Site: {activeProject?.site || 'APEC Site'}
                          </p>
                        </div>
                        {resolvedCoordinates && (
                          <div className="text-right text-[9px] text-slate-500 font-mono">
                            <span>{resolvedCoordinates.latitude.toFixed(4)}, {resolvedCoordinates.longitude.toFixed(4)}</span>
                          </div>
                        )}
                      </div>
                    </div>
                  ) : (
                    <p className="text-[10px] text-slate-500 italic">
                      No active project shift scheduled for today. Geofencing verification will be marked as unscheduled.
                    </p>
                  )}
                </div>
              )}

              {/* Capture Panel Viewport */}
              <div className="relative aspect-video rounded-xl bg-slate-950/80 border border-slate-800 overflow-hidden flex flex-col items-center justify-center shadow-inner group">
                {/* Success Badge */}
                <AnimatePresence>
                  {punchSuccess && (
                    <motion.div
                      initial={{ scale: 0.8, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      exit={{ scale: 0.8, opacity: 0 }}
                      className="absolute inset-0 bg-[#070a13]/90 backdrop-blur-md flex flex-col items-center justify-center text-center p-4 z-20"
                    >
                      <div className="w-14 h-14 rounded-full bg-emerald-950/20 border border-emerald-500/30 flex items-center justify-center text-emerald-500 mb-3 shadow-[0_0_15px_rgba(16,185,129,0.1)]">
                        <CheckCircle2 className="w-8 h-8" />
                      </div>
                      <h4 className="text-sm font-bold text-slate-100 uppercase tracking-wider">Punch Success</h4>
                      <p className="text-xs text-slate-400 mt-1">
                        {punchSuccess.type === 'punch_in' ? 'PUNCHED IN' : 'PUNCHED OUT'} successfully registered.
                      </p>
                      <p className="text-[10px] text-slate-500 font-mono mt-1">
                        {punchSuccess.time.toLocaleTimeString()} · SECURE INTEGRITY
                      </p>
                      {punchSuccess.duration && (
                        <div className="mt-3 px-3 py-1.5 bg-emerald-500/10 border border-emerald-500/20 rounded-lg">
                          <p className="text-xs font-bold text-emerald-400">Session Duration: {punchSuccess.duration}</p>
                        </div>
                      )}
                    </motion.div>
                  )}
                </AnimatePresence>

                {/* Viewport content */}
                {!capturedPhoto && isCameraActive && (
                  <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    className="w-full h-full object-cover scale-x-[-1]"
                  />
                )}

                {capturedPhoto && (
                  <img
                    src={capturedPhoto}
                    alt="Captured frame"
                    className="w-full h-full object-cover"
                  />
                )}

                {/* Camera Offline Display */}
                {!isCameraActive && !capturedPhoto && (
                  <div className="text-center p-6 flex flex-col items-center gap-2">
                    <VideoOff className="w-8 h-8 text-slate-700 animate-pulse" />
                    <p className="text-xs font-semibold text-slate-500">APEC Camera feed deactivated</p>
                    <p className="text-[9px] text-slate-600 max-w-[200px]">Stand inside camera viewpoint and start system stream</p>
                  </div>
                )}
              </div>

              {/* Location Status Card */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  <span className="flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5 text-cyan-500" /> Location Registry
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowProminentDisclosure(true)}
                      className="text-[9px] text-slate-400 hover:text-cyan-400 font-bold flex items-center gap-1 cursor-pointer border border-slate-800 hover:border-cyan-500/30 px-1.5 py-0.5 rounded bg-slate-900/60 transition-colors uppercase tracking-wider leading-none"
                      title="View Google Play Location Disclosure"
                    >
                      📋 Location Notice
                    </button>
                    {Capacitor.isNativePlatform() ? (
                      <button
                        type="button"
                        onClick={() => setShowAndroidOptimizationsModal(true)}
                        className="text-[9px] text-cyan-400 hover:text-cyan-300 font-extrabold flex items-center gap-1 cursor-pointer border border-cyan-500/20 px-1.5 py-0.5 rounded bg-cyan-500/5 hover:bg-cyan-500/10 transition-colors uppercase tracking-wider leading-none"
                      >
                        ⚙️ Setup Guide
                      </button>
                    ) : (
                      <span>GPS Core Status</span>
                    )}
                  </div>
                </div>

                <div className="p-3 bg-slate-950/60 border border-slate-900 rounded-xl space-y-2 text-xs font-mono">
                  {isLocationLoading ? (
                    <div className="flex items-center gap-2 text-slate-400">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-400" />
                      <span>Resolving GPS coordinates...</span>
                    </div>
                  ) : coords ? (
                    <div className="space-y-1">
                      <div className="flex justify-between items-center text-slate-400 text-[10px]">
                        <span>LAT: {coords.latitude.toFixed(6)}</span>
                        <span>LON: {coords.longitude.toFixed(6)}</span>
                        <span className="text-slate-500">Acc: &plusmn;{Math.round(coords.accuracy)}m</span>
                      </div>
                      <div className="border-t border-slate-800/80 my-1 pt-1">
                        {isGeocoding ? (
                          <div className="flex items-center gap-1.5 text-slate-500 text-[10px]">
                            <Loader2 className="w-3 h-3 animate-spin text-cyan-500" />
                            <span>Reverse geocoding address...</span>
                          </div>
                        ) : address ? (
                          <p className="text-slate-300 text-[10.5px] leading-relaxed line-clamp-2" title={address}>
                            {address}
                          </p>
                        ) : (
                          <span className="text-slate-500 text-[10px]">Address geocode unavailable</span>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 text-slate-500 text-[10.5px]">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>GPS telemetry inactive. Telemetry will resolve on device capture.</span>
                    </div>
                  )}

                  {locationError && (
                    <div className="p-2.5 bg-rose-950/20 border border-rose-500/20 rounded-lg text-rose-500 text-[10px] flex items-start gap-1.5 leading-relaxed">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>{locationError}</span>
                    </div>
                  )}
                  {cameraError && (
                    <div className="p-2.5 bg-rose-950/20 border border-rose-500/20 rounded-lg text-rose-500 text-[10px] flex items-start gap-1.5 leading-relaxed">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>{cameraError}</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Actions Control Toolbar */}
              <div className="flex gap-2">
                {!isCameraActive && !capturedPhoto ? (
                  <button
                    type="button"
                    onClick={startCamera}
                    className="flex-1 py-3 bg-slate-900 border border-slate-800 hover:border-cyan-500/30 hover:text-cyan-400 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-2 active:scale-[0.99] cursor-pointer"
                  >
                    <Video className="w-4 h-4 text-cyan-500" />
                    Activate Camera Feed
                  </button>
                ) : (
                  <div className="flex w-full gap-2">
                    <button
                      type="button"
                      onClick={captureInfo}
                      disabled={isLocationLoading || isGeocoding}
                      className="flex-1 py-3 bg-gradient-to-r from-cyan-500 to-cyan-400 hover:from-cyan-400 hover:to-cyan-300 text-slate-950 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-2 active:scale-[0.99] cursor-pointer disabled:opacity-50"
                    >
                      {isLocationLoading || isGeocoding ? (
                        <Loader2 className="w-4 h-4 animate-spin text-slate-950" />
                      ) : (
                        <Camera className="w-4 h-4 text-slate-950" />
                      )}
                      Capture Snapshot & GPS
                    </button>

                    {(capturedPhoto || coords) && (
                      <button
                        type="button"
                        onClick={handleReset}
                        className="px-3 py-3 bg-slate-900 border border-slate-800 hover:text-slate-100 hover:border-slate-700 rounded-xl text-xs transition-all flex items-center justify-center active:scale-[0.99] cursor-pointer"
                        title="Reset Stream"
                      >
                        <RefreshCw className="w-4 h-4 text-slate-400" />
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Punch in/out triggers */}
              <div className="space-y-2 pt-2 border-t border-slate-800/80">
                <div className="flex gap-3">
                  <button
                    type="button"
                    onClick={() => handlePunch('punch_in')}
                    disabled={!attendanceState.canPunchIn || !capturedPhoto || !coords || isDbActionLoading}
                    title={attendanceState.punchInBlockReason || 'Punch In to start shift'}
                    className="flex-1 py-3.5 bg-gradient-to-r from-emerald-600 to-emerald-500 hover:from-emerald-500 hover:to-emerald-450 text-white rounded-xl text-xs font-bold uppercase tracking-wider shadow-[0_4px_14px_rgba(16,185,129,0.15)] hover:shadow-lg transition-all flex items-center justify-center gap-1.5 active:scale-[0.98] disabled:opacity-30 disabled:cursor-not-allowed disabled:shadow-none"
                  >
                    {isDbActionLoading ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Clock className="w-4 h-4" />
                    )}
                    Punch In
                  </button>

                  <button
                    type="button"
                    onClick={() => handlePunch('punch_out')}
                    disabled={!attendanceState.canPunchOut || !capturedPhoto || !coords || isDbActionLoading}
                    title={
                      !attendanceState.canPunchOut
                        ? 'Punch-out requires an active or unclosed check-in session'
                        : 'Punch Out to close your active shift'
                    }
                    className="flex-1 py-3.5 bg-gradient-to-r from-rose-600 to-rose-500 hover:from-rose-500 hover:to-rose-450 text-white rounded-xl text-xs font-bold uppercase tracking-wider shadow-[0_4px_14px_rgba(244,63,94,0.15)] hover:shadow-lg transition-all flex items-center justify-center gap-1.5 active:scale-[0.98] disabled:opacity-30 disabled:cursor-not-allowed disabled:shadow-none"
                  >
                    {isDbActionLoading ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Clock className="w-4 h-4" />
                    )}
                    Punch Out
                  </button>
                </div>

                {!attendanceState.canPunchIn && attendanceState.punchInBlockReason && (
                  <p className="text-[10.5px] text-amber-300/90 text-center leading-snug">
                    {attendanceState.punchInBlockReason}
                  </p>
                )}
              </div>

              {/* EMPLOYEE TRACKING INTEGRITY STATUS */}
              <TrackingStatusBanner isPunchedIn={isPunchedInToday} employeeId={selectedUser?.employeeId} />

              {/* EMPLOYEE WORK SESSION */}
              <ErrorBoundary moduleName="Work Session Widget">
                <WorkSessionWidget logs={logs} selectedUser={selectedUser} attendanceState={attendanceState} />
              </ErrorBoundary>

            </div>
          </ErrorBoundary>
          )}
        </div>

        {/* ATTENDANCE HISTORY LIST */}
        <div className="xl:col-span-6 relative">
          <div className="xl:absolute xl:inset-0 h-full w-full">
            <div className="glass-card rounded-2xl border border-white/10 p-5 space-y-5 shadow-xl h-full flex flex-col">

              {/* Header controls & export */}
              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-slate-800/80 pb-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-100 uppercase tracking-wide">
                    Attendance History Registry
                  </h3>
                  <p className="text-[10px] text-slate-400 mt-0.5">Showing verified logs matching filter credentials</p>
                </div>

                {isUserAdmin && (
                  <button
                    type="button"
                    onClick={handleExportCSV}
                    disabled={filteredLogs.length === 0}
                    className="w-full sm:w-auto px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-800 hover:border-slate-700 text-slate-300 hover:text-slate-100 text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <Download className="w-4 h-4" />
                    Export CSV
                  </button>
                )}
              </div>

              {/* Filter Bar */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 bg-slate-950/40 p-3 sm:p-4 rounded-2xl border border-slate-800/80 items-center">

                {/* Search Bar */}
                <div className="sm:col-span-6">
                  <SearchBar
                    value={searchTerm}
                    onChange={setSearchTerm}
                    placeholder="Search by name, ID, address..."
                    onClear={() => setSearchTerm('')}
                    resultCount={filteredLogs.length}
                  />
                </div>

                {/* Type Filter */}
                <div className="sm:col-span-3 relative h-11 sm:h-12">
                  <select
                    value={typeFilter}
                    onChange={(e) => setTypeFilter(e.target.value as any)}
                    className="w-full h-full appearance-none bg-slate-900/70 border border-slate-800/90 hover:border-slate-700/80 focus:border-cyan-500/60 focus:ring-2 focus:ring-cyan-500/20 text-slate-200 rounded-xl sm:rounded-2xl pl-3.5 pr-8 text-xs sm:text-[13px] focus:outline-none transition-all cursor-pointer shadow-[inset_0_2px_4px_rgba(0,0,0,0.2)]"
                  >
                    <option value="all">All Punches</option>
                    <option value="punch_in">Punch In Only</option>
                    <option value="punch_out">Punch Out Only</option>
                  </select>
                  <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none text-slate-500">
                    <ChevronDown className="w-4 h-4" />
                  </div>
                </div>

                {/* Date Filter */}
                <div className="sm:col-span-3 h-11 sm:h-12">
                  <input
                    type="date"
                    value={dateFilter}
                    onChange={(e) => setDateFilter(e.target.value)}
                    className="w-full h-full bg-slate-900/70 border border-slate-800/90 hover:border-slate-700/80 focus:border-cyan-500/60 focus:ring-2 focus:ring-cyan-500/20 text-slate-200 rounded-xl sm:rounded-2xl px-3 text-xs sm:text-[13px] font-mono focus:outline-none transition-all cursor-pointer shadow-[inset_0_2px_4px_rgba(0,0,0,0.2)]"
                  />
                </div>

              </div>

              {/* Log View List */}
              <ErrorBoundary moduleName="Attendance History Registry">
                {isLogsLoading ? (
                  <div className="space-y-3.5 flex-1 overflow-y-auto pr-1 no-scrollbar max-h-[600px] xl:max-h-none">
                    {[1, 2, 3, 4].map(idx => (
                      <div key={idx} className="p-3.5 rounded-xl bg-slate-950/40 border border-slate-900/60 flex gap-3.5 animate-pulse">
                        <div className="w-14 h-14 rounded-lg bg-slate-900 shrink-0" />
                        <div className="flex-1 space-y-2 py-0.5">
                          <div className="flex justify-between items-center">
                            <div className="h-3 w-28 bg-slate-800 rounded" />
                            <div className="h-4 w-16 bg-slate-800 rounded" />
                          </div>
                          <div className="h-2.5 w-40 bg-slate-850 rounded" />
                          <div className="h-2.5 w-48 bg-slate-900 rounded" />
                        </div>
                      </div>
                    ))}
                  </div>
                ) : filteredLogs.length === 0 ? (
                  <div className="py-16 text-center border-2 border-dashed border-slate-800/80 rounded-xl flex flex-col items-center gap-2">
                    <Search className="w-10 h-10 text-slate-700" />
                    <p className="text-xs font-semibold text-slate-400">No logs match your filter search</p>
                    <button
                      type="button"
                      onClick={() => {
                        setSearchTerm('');
                        setTypeFilter('all');
                        setDateFilter('');
                      }}
                      className="text-[10px] text-cyan-400 font-bold hover:underline cursor-pointer"
                    >
                      Reset Filtering Parameters
                    </button>
                  </div>
                ) : (
                  <div className="space-y-3.5 xl:flex-1 xl:overflow-y-auto xl:pr-1 no-scrollbar">
                    {visibleLogs.map((log) => {
                      const isPunchIn = log.type === 'punch_in';
                      const logDate = safeToDate(log.timestamp);

                      let workDuration = '';
                      let punchInTime = '';
                      if (!isPunchIn && log.employeeId) {
                        const key = `${log.employeeId}_${logDate.toDateString()}`;
                        const correspondingPunchInDate = punchInLookup.get(key);
                        if (correspondingPunchInDate && correspondingPunchInDate.getTime() < logDate.getTime()) {
                          const inTime = correspondingPunchInDate.getTime();
                          const diffMs = logDate.getTime() - inTime;
                          const diffHrs = Math.floor(diffMs / (1000 * 60 * 60));
                          const diffMins = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));
                          workDuration = `${diffHrs}h ${diffMins}m`;
                          punchInTime = correspondingPunchInDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                        }
                      }

                      return (
                        <div
                          key={log.id}
                          className="scroll-list-item p-3.5 rounded-xl bg-slate-950/40 border border-slate-900/60 hover:border-slate-800 transition-colors flex gap-3.5"
                        >
                          {/* Photo Thumbnail */}
                          <div
                            onClick={() => {
                              if (log.photoUrl) {
                                setViewerPhoto({
                                  url: log.photoUrl,
                                  name: `${log.userName || 'Employee'} (${log.employeeId || 'ID'}) - ${isPunchIn ? 'Punch In' : 'Punch Out'}`
                                });
                              }
                            }}
                            className="w-14 h-14 rounded-lg bg-slate-950 border border-slate-800 overflow-hidden shrink-0 cursor-pointer hover:border-cyan-500/50 relative group"
                            title="Click to view photo"
                          >
                            {log.photoUrl ? (
                              <>
                                <img
                                  src={log.photoUrl}
                                  alt="Punch"
                                  loading="lazy"
                                  decoding="async"
                                  className="w-full h-full object-cover"
                                />
                                <div className="absolute inset-0 bg-slate-950/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                                  <Eye className="w-3.5 h-3.5 text-white" />
                                </div>
                              </>
                            ) : (
                              <div className="w-full h-full flex items-center justify-center bg-slate-900">
                                <Camera className="w-4 h-4 text-slate-600" />
                              </div>
                            )}
                          </div>

                          {/* Log details */}
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <h4 className="text-xs font-bold text-slate-100 truncate flex items-center gap-1.5">
                                  {log.userName || 'APEC Staff'}
                                  <span className="text-[8.5px] font-mono text-slate-500 bg-slate-950 px-1 py-0.2 rounded border border-slate-900">
                                    {log.employeeId || 'MEMBER'}
                                  </span>
                                </h4>
                                <p className="text-[9.5px] text-slate-400 font-mono mt-0.5">{log.userEmail || ''}</p>
                              </div>
                              {/* Punch Type Badge */}
                              <div className="flex flex-col items-end gap-1.5 shrink-0">
                                {(log.isCancelled || log.status === 'CANCELLED') && (
                                  <span className="px-2 py-0.5 rounded text-[8.5px] font-extrabold uppercase tracking-wider border leading-none bg-slate-800/80 text-slate-400 border-slate-700">
                                    Voided (Audited)
                                  </span>
                                )}
                                <span className={`px-2 py-0.5 rounded text-[8.5px] font-extrabold uppercase tracking-wider border leading-none ${isPunchIn
                                  ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20 shadow-[0_0_8px_rgba(16,185,129,0.05)]'
                                  : 'bg-rose-500/10 text-rose-455 border-rose-500/20 shadow-[0_0_8px_rgba(244,63,94,0.05)]'
                                  }`}>
                                  {isPunchIn ? 'Punch In' : 'Punch Out'}
                                </span>
                                {log.attendanceSource === 'QR_CODE' && (
                                  <span className="px-2 py-0.5 rounded text-[8.5px] font-extrabold uppercase tracking-wider border leading-none bg-cyan-500/10 text-cyan-300 border-cyan-500/30">
                                    QR {log.qrVerification?.locationName ? `• ${log.qrVerification.locationName}` : 'Scan'}
                                  </span>
                                )}
                                {log.faceVerification?.verified && (
                                  <span className="px-2 py-0.5 rounded text-[8.5px] font-extrabold uppercase tracking-wider border leading-none bg-emerald-500/10 text-emerald-300 border-emerald-500/30">
                                    Face Verified
                                  </span>
                                )}
                                {log.faceVerification?.method === 'ALTERNATIVE_VERIFIED_PHOTO' && (
                                  <span className="px-2 py-0.5 rounded text-[8.5px] font-extrabold uppercase tracking-wider border leading-none bg-slate-800 text-slate-300 border-slate-700">
                                    Policy Alt
                                  </span>
                                )}
                                {isPunchIn && log.geofenceStatus && (
                                  <span className={`px-2 py-0.5 rounded text-[8.5px] font-extrabold uppercase tracking-wider border leading-none ${log.geofenceStatus.status === 'Verified'
                                    ? 'bg-cyan-500/10 text-cyan-400 border-cyan-500/20 shadow-[0_0_8px_rgba(6,182,212,0.05)]'
                                    : log.geofenceStatus.status === 'Off-Site'
                                      ? 'bg-amber-500/10 text-amber-400 border-amber-500/20 shadow-[0_0_8px_rgba(245,158,11,0.05)]'
                                      : 'bg-slate-500/10 text-slate-400 border-slate-500/20'
                                    }`}>
                                    {log.geofenceStatus.status === 'Verified' && '📍 Verified On-Site'}
                                    {log.geofenceStatus.status === 'Off-Site' && `⚠️ Off-Site (${((Number(log.geofenceStatus.distanceMeters) || 0) / 1000).toFixed(2)} km)`}
                                    {log.geofenceStatus.status === 'Unscheduled' && 'Unscheduled'}
                                  </span>
                                )}
                              </div>
                            </div>

                            {/* Location address */}
                            <div className="pt-1 flex flex-col gap-0.5 text-[10px] text-slate-450 leading-relaxed font-mono">
                              <div
                                onClick={() => setExpandedLocationLogId(expandedLocationLogId === log.id ? null : log.id)}
                                className="flex items-start gap-1 cursor-pointer group/loc"
                                title="Click to expand/collapse full address"
                              >
                                <MapPin className="w-3 h-3 text-slate-500 group-hover/loc:text-cyan-400 shrink-0 mt-0.5 transition-colors" />
                                <span className={`flex-1 transition-all ${expandedLocationLogId === log.id ? 'break-words text-slate-300' : 'truncate'} group-hover/loc:text-slate-300`}>
                                  {log.location?.address || 'Unknown coordinates'}
                                </span>
                              </div>
                              {isPunchIn && log.geofenceStatus && log.geofenceStatus.assignedProjectName && (
                                <div className="text-[9.5px] text-slate-500 pl-4">
                                  Assigned Target: <span className="text-slate-400 font-semibold">{log.geofenceStatus.assignedProjectName}</span>
                                </div>
                              )}
                              {!isPunchIn && workDuration && (
                                <div className="flex items-center gap-3 mt-2 p-2 bg-slate-900/60 rounded-lg border border-slate-800">
                                  <div className="flex items-center gap-1.5 text-emerald-400">
                                    <Clock className="w-3.5 h-3.5" />
                                    <span className="font-semibold text-[10px]">In: {punchInTime}</span>
                                  </div>
                                  <div className="w-px h-3 bg-slate-700"></div>
                                  <div className="flex items-center gap-1.5 text-cyan-400">
                                    <Loader2 className="w-3.5 h-3.5" />
                                    <span className="font-semibold text-[10px]">Work Duration: {workDuration}</span>
                                  </div>
                                </div>
                              )}
                            </div>

                            {/* Date and actions */}
                            <div className="pt-1.5 border-t border-slate-900/60 flex flex-wrap justify-between items-center gap-2 text-[9px] text-slate-500 font-mono">
                              <div className="flex items-center gap-1.5">
                                <Calendar className="w-3 h-3" />
                                <span>{logDate.toLocaleDateString()}</span>
                                <span className="text-slate-700">|</span>
                                <Clock className={`w-3 h-3 ${isPunchIn ? 'text-emerald-400' : 'text-rose-400'}`} />
                                <span className={`${isPunchIn ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'}`}>
                                  {logDate.toLocaleTimeString()}
                                </span>
                              </div>

                              <div className="flex items-center gap-2.5 shrink-0">
                                {/* Map trigger link */}
                                {log.location?.latitude && log.location?.longitude && (
                                  <a
                                    href={`https://www.google.com/maps/search/?api=1&query=${log.location.latitude},${log.location.longitude}`}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="text-cyan-400 hover:text-cyan-300 flex items-center gap-0.5 hover:underline font-bold"
                                  >
                                    <MapIcon className="w-3 h-3" />
                                    Inspect GPS Map
                                  </a>
                                )}

                                {/* Admin Non-Destructive Void Action */}
                                {isUserAdmin && !log.isCancelled && log.status !== 'CANCELLED' && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setDeletingLog(log);
                                      setDeleteReason('');
                                    }}
                                    className="text-rose-400 hover:text-rose-300 flex items-center gap-1 hover:underline font-bold transition-colors cursor-pointer"
                                    title="Void attendance record non-destructively (Admin only)"
                                  >
                                    <Ban className="w-3 h-3" />
                                    Void
                                  </button>
                                )}
                              </div>
                            </div>

                          </div>
                        </div>
                      );
                    })}

                    {filteredLogs.length > logLimit && (
                      <div className="pt-2 pb-1 flex justify-center">
                        <button
                          type="button"
                          onClick={() => setLogLimit(prev => prev + 25)}
                          className="px-4 py-2 bg-slate-900/80 hover:bg-slate-800 border border-slate-800 hover:border-cyan-500/40 text-cyan-400 text-xs font-semibold rounded-xl transition-all shadow-sm active:scale-95"
                        >
                          Load More Logs ({filteredLogs.length - logLimit} remaining)
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </ErrorBoundary>

            </div>
          </div>
        </div>

      </div>
      )}

      {/* Admin Non-Destructive Void Confirmation Modal */}
      <AnimatePresence>
        {deletingLog && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-slate-900 border border-slate-800 rounded-2xl max-w-md w-full p-6 shadow-2xl relative space-y-4"
            >
              <div className="flex items-center gap-3 border-b border-slate-800 pb-3">
                <div className="w-10 h-10 rounded-xl bg-rose-500/10 border border-rose-500/20 flex items-center justify-center text-rose-400">
                  <Ban className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-100">Void Attendance Record</h3>
                  <p className="text-xs text-rose-400/80 font-mono">Non-Destructive Audited Correction</p>
                </div>
              </div>

              <div className="p-3.5 bg-slate-950/60 rounded-xl border border-slate-800 text-xs font-mono space-y-2">
                <div className="flex justify-between">
                  <span className="text-slate-500">Employee:</span>
                  <span className="text-slate-200 font-bold">{deletingLog.userName} ({deletingLog.employeeId})</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Type:</span>
                  <span className={`font-bold ${deletingLog.type === 'punch_in' ? 'text-emerald-400' : 'text-rose-400'}`}>
                    {deletingLog.type === 'punch_in' ? 'Punch In' : 'Punch Out'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Timestamp:</span>
                  <span className="text-slate-200">{new Date(deletingLog.timestamp).toLocaleString()}</span>
                </div>
                {deletingLog.location?.address && (
                  <div className="flex flex-col gap-0.5 pt-1 border-t border-slate-800/80">
                    <span className="text-slate-500 text-[10px]">Location:</span>
                    <span className="text-slate-300 text-[10.5px] truncate">{deletingLog.location.address}</span>
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <label className="text-[11px] font-bold text-slate-300 uppercase tracking-wider">
                  Audit Reason <span className="text-slate-500 font-normal">(Recorded in audit trail)</span>
                </label>
                <input
                  type="text"
                  value={deleteReason}
                  onChange={(e) => setDeleteReason(e.target.value)}
                  placeholder="e.g., Accidental duplicate punch, GPS calibration test"
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-slate-200 placeholder-slate-600 focus:outline-none focus:border-cyan-500 transition-colors"
                />
              </div>

              <p className="text-[11px] text-slate-400 leading-relaxed">
                Historical data protection: this action marks the record as <strong>CANCELLED / VOIDED</strong> and releases any active shift lock while preserving the original timestamp and GPS evidence for audit history.
              </p>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setDeletingLog(null);
                    setDeleteReason('');
                  }}
                  disabled={isDeletingLog}
                  className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleDeleteAttendanceLog}
                  disabled={isDeletingLog}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold transition-colors flex items-center gap-1.5 disabled:opacity-50 shadow-lg shadow-rose-900/30 cursor-pointer"
                >
                  {isDeletingLog ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Ban className="w-3.5 h-3.5" />}
                  Confirm Void
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Employee Missing Checkout Recovery / Assistance Modal */}
      <AnimatePresence>
        {showCorrectionModal && attendanceState.unresolvedPreviousSession && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-slate-900 border border-slate-800 rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4"
            >
              <div className="flex items-center gap-3 border-b border-slate-800 pb-3">
                <div className="w-10 h-10 rounded-xl bg-cyan-500/10 border border-cyan-500/25 flex items-center justify-center text-cyan-400">
                  <FileEdit className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-100">
                    {correctionMode === 'CHECKOUT_CORRECTION'
                      ? 'Checkout Correction Request'
                      : 'Request Administrator Assistance'}
                  </h3>
                  <p className="text-xs text-slate-400 font-mono">Auditable Recovery Workflow</p>
                </div>
              </div>

              <div className="p-3 bg-slate-950/60 border border-slate-800 rounded-xl text-xs font-mono space-y-1">
                <div className="flex justify-between">
                  <span className="text-slate-500">Session Date:</span>
                  <span className="text-slate-200">{attendanceState.unresolvedPreviousSession.date}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Original Check-In:</span>
                  <span className="text-cyan-300">
                    {attendanceState.unresolvedPreviousSession.checkInTimestamp
                      ? safeToDate(attendanceState.unresolvedPreviousSession.checkInTimestamp).toLocaleTimeString('en-US', {
                          timeZone: BUSINESS_TIMEZONE,
                          hour: '2-digit',
                          minute: '2-digit',
                          hour12: true
                        })
                      : '-'}
                  </span>
                </div>
              </div>

              {correctionMode === 'CHECKOUT_CORRECTION' && (
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-300 uppercase">Actual Checkout Date</label>
                    <input
                      type="date"
                      value={correctionOutDate}
                      onChange={(e) => setCorrectionOutDate(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-slate-200 font-mono focus:outline-none focus:border-cyan-500"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-300 uppercase">Actual Time (IST)</label>
                    <input
                      type="time"
                      value={correctionOutTime}
                      onChange={(e) => setCorrectionOutTime(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-slate-200 font-mono focus:outline-none focus:border-cyan-500"
                    />
                  </div>
                </div>
              )}

              <div className="space-y-1.5">
                <label className="text-[11px] font-bold text-slate-300 uppercase">
                  Explanation / Reason <span className="text-rose-400">*</span>
                </label>
                <textarea
                  rows={3}
                  value={correctionReason}
                  onChange={(e) => setCorrectionReason(e.target.value)}
                  placeholder="Describe why punch-out was missed (e.g., phone battery died at site at 18:05, app closed during network loss)..."
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-slate-200 placeholder-slate-600 focus:outline-none focus:border-cyan-500"
                />
              </div>

              <div className="flex justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCorrectionModal(false)}
                  disabled={isSubmittingCorrection}
                  className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSubmitCorrection}
                  disabled={isSubmittingCorrection}
                  className="px-4 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {isSubmittingCorrection ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                  Submit Request
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ImageViewerModal for full view */}
      {viewerPhoto && (
        <ImageViewerModal
          isOpen={!!viewerPhoto}
          onClose={() => setViewerPhoto(null)}
          imageUrl={viewerPhoto.url}
          imageName={viewerPhoto.name}
        />
      )}

      {/* Android Background Tracking Optimizations Modal */}
      <AnimatePresence>
        {showAndroidOptimizationsModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="w-full max-w-lg glass-card border border-white/10 rounded-2xl p-6 shadow-2xl flex flex-col max-h-[85vh] overflow-y-auto space-y-5"
            >
              <div className="flex justify-between items-center border-b border-slate-800 pb-3">
                <h3 className="text-base font-bold text-slate-100 flex items-center gap-2">
                  <Shield className="w-5 h-5 text-cyan-400" />
                  Background Location Setup Guide
                </h3>
                <button
                  onClick={() => setShowAndroidOptimizationsModal(false)}
                  className="text-xs text-slate-450 hover:text-slate-200 px-2 py-1 rounded-lg hover:bg-slate-800 transition-colors"
                >
                  Close
                </button>
              </div>

              <p className="text-xs text-slate-300 leading-relaxed">
                To track location accurately during your work shift (especially on <strong>Samsung</strong> and other Android devices when the screen is locked), please complete the following steps:
              </p>

              <div className="space-y-4">
                {/* Step 1 */}
                <div className="p-3 bg-slate-900/50 border border-slate-850 rounded-xl space-y-1.5 text-left">
                  <div className="flex items-center gap-2">
                    <span className="w-5 h-5 rounded-full bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center text-[10px] font-bold text-cyan-400">1</span>
                    <h4 className="text-xs font-bold text-slate-200">Set Location Permission to "Allow all the time"</h4>
                  </div>
                  <p className="text-[11px] text-slate-400 pl-7 leading-relaxed">
                    Long press the APEC ERP app icon &rarr; tap <strong>App Info (ⓘ)</strong> &rarr; <strong>Permissions</strong> &rarr; <strong>Location</strong> &rarr; select <strong>"Allow all the time"</strong>.
                  </p>
                </div>

                {/* Step 2 */}
                <div className="p-3 bg-slate-900/50 border border-slate-850 rounded-xl space-y-2.5 text-left">
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2">
                      <span className="w-5 h-5 rounded-full bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center text-[10px] font-bold text-cyan-400">2</span>
                      <h4 className="text-xs font-bold text-slate-200">Disable Battery Optimization</h4>
                    </div>
                    <p className="text-[11px] text-slate-400 pl-7 leading-relaxed">
                      Android kills location services after 2 minutes to save battery. Press the button below to prompt Android to ignore optimizations for this app.
                    </p>
                  </div>
                  <div className="pl-7">
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await BatteryOpt.requestIgnore();
                          alert("Battery optimization dialog requested. Please choose 'Allow' if prompted.");
                        } catch (err) {
                          alert("Settings could not be opened automatically. Please go to Settings > Apps > APEC ERP > Battery > Optimize Battery Usage &rarr; Turn OFF.");
                        }
                      }}
                      className="px-3 py-1.5 bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold rounded-lg text-[10.5px] uppercase tracking-wider transition-colors active:scale-[0.98] cursor-pointer"
                    >
                      Bypass Battery Optimization
                    </button>
                  </div>
                </div>

                {/* Step 3 */}
                <div className="p-3 bg-slate-900/50 border border-slate-850 rounded-xl space-y-1.5 text-left">
                  <div className="flex items-center gap-2">
                    <span className="w-5 h-5 rounded-full bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center text-[10px] font-bold text-cyan-400">3</span>
                    <h4 className="text-xs font-bold text-slate-200">Prevent App Sleep (Samsung Devices)</h4>
                  </div>
                  <p className="text-[11px] text-slate-400 pl-7 leading-relaxed">
                    Open phone <strong>Settings</strong> &rarr; <strong>Device Care</strong> (or <strong>Device Maintenance</strong>) &rarr; <strong>Battery</strong> &rarr; <strong>Background usage limits</strong> &rarr; Ensure this app is **NOT** under the "Sleeping apps" or "Deep sleeping apps" lists. Add it to <strong>"Never sleeping apps"</strong> if possible.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-2 p-3 bg-amber-500/10 border border-amber-500/20 rounded-xl text-amber-400 text-left">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <p className="text-[10px] leading-relaxed">
                  <strong>Notice:</strong> Without these settings configured, your background location session will be forcefully suspended by the operating system, and you will need to re-punch to restart tracking.
                </p>
              </div>

              <div className="pt-2 flex justify-end">
                <button
                  onClick={() => setShowAndroidOptimizationsModal(false)}
                  className="px-4 py-2 bg-slate-800 hover:bg-slate-750 text-slate-100 font-bold rounded-xl text-xs uppercase tracking-wider transition-colors cursor-pointer"
                >
                  I Understand
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Google Play Prominent Location Disclosure Modal */}
      <AnimatePresence>
        {showProminentDisclosure && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/85 backdrop-blur-md">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="w-full max-w-lg glass-card border border-cyan-500/30 rounded-2xl p-6 shadow-2xl flex flex-col max-h-[90vh] overflow-y-auto space-y-4 text-left"
            >
              <div className="flex items-start justify-between border-b border-slate-800 pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-10 h-10 rounded-xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center text-cyan-400 shrink-0">
                    <MapPin className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-slate-100">Location Data Disclosure</h3>
                    <p className="text-[11px] text-cyan-400 font-mono font-medium">Google Play Background Location Policy</p>
                  </div>
                </div>
                <span className="text-[9px] uppercase tracking-wider bg-cyan-500/10 text-cyan-400 border border-cyan-500/20 px-2 py-0.5 rounded font-bold">
                  Shift Duty
                </span>
              </div>

              <div className="p-3.5 bg-cyan-950/20 border border-cyan-500/30 rounded-xl text-xs text-cyan-200 leading-relaxed font-medium">
                <strong>APEC ERP</strong> collects location data to enable <strong>shift attendance verification</strong>, <strong>substation transit tracking</strong>, and <strong>field technician safety</strong> even when the app is closed or not in active use on your screen.
              </div>

              <div className="space-y-3 text-xs text-slate-300">
                <div className="flex gap-2.5 items-start">
                  <span className="text-cyan-400 font-bold text-sm leading-none mt-0.5">•</span>
                  <div>
                    <strong className="text-slate-100 block">Why Background Tracking is Required:</strong>
                    <span className="text-slate-400 text-[11.5px] leading-relaxed">
                      Power infrastructure engineers travel between remote electrical substations and solar sites. Background tracking ensures your route and on-site attendance are logged automatically without draining battery by keeping the screen turned on.
                    </span>
                  </div>
                </div>

                <div className="flex gap-2.5 items-start">
                  <span className="text-emerald-400 font-bold text-sm leading-none mt-0.5">•</span>
                  <div>
                    <strong className="text-slate-100 block">Active Shift Limitation:</strong>
                    <span className="text-slate-400 text-[11.5px] leading-relaxed">
                      Location tracking is operative <strong>strictly while you are punched in on duty</strong>. The moment you tap <em>Punch Out</em>, all background location tracking immediately terminates.
                    </span>
                  </div>
                </div>

                <div className="flex gap-2.5 items-start">
                  <span className="text-purple-400 font-bold text-sm leading-none mt-0.5">•</span>
                  <div>
                    <strong className="text-slate-100 block">Data Privacy & Security:</strong>
                    <span className="text-slate-400 text-[11.5px] leading-relaxed">
                      Your location telemetry is encrypted in transit and stored in your organization&apos;s private database. It is strictly never sold, leased, or shared with third-party advertisers.
                    </span>
                  </div>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-800/80 flex flex-col sm:flex-row gap-2.5 justify-end">
                <button
                  type="button"
                  onClick={handleConsentDeclined}
                  className="px-4 py-2.5 bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-400 hover:text-slate-200 font-bold rounded-xl text-xs uppercase tracking-wider transition-colors cursor-pointer text-center"
                >
                  Cancel / Not Now
                </button>
                <button
                  type="button"
                  onClick={handleConsentAccepted}
                  className="px-5 py-2.5 bg-gradient-to-r from-cyan-500 to-cyan-400 hover:from-cyan-400 hover:to-cyan-300 text-slate-950 font-extrabold rounded-xl text-xs uppercase tracking-wider shadow-lg shadow-cyan-500/20 transition-all active:scale-[0.98] cursor-pointer text-center"
                >
                  Agree & Start Shift
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {faceModalState?.isOpen && selectedUser && (
        <FaceVerificationModal
          isOpen={faceModalState.isOpen}
          mode={faceModalState.mode}
          canonicalEmployeeKey={attendanceState.canonicalEmployeeKey}
          employee={{
            employeeId: selectedUser.employeeId || 'APEC-MEMBER',
            name: selectedUser.name || 'APEC Member',
            email: selectedUser.email || activeEmail
          }}
          onClose={() => setFaceModalState(null)}
          onSuccess={(meta) => faceModalState.onVerified?.(meta)}
          onUseAlternativeFallback={(meta) => faceModalState.onAlternative?.(meta)}
        />
      )}
    </motion.div>
  );
}

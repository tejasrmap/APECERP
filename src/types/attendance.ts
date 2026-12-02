/**
 * APEC ERP — Authoritative Attendance Lifecycle & Integrity Types
 */

export type AttendanceSessionLifecycle =
  | 'NOT_CLOCKED_IN'
  | 'CLOCKED_IN'
  | 'CLOCKED_OUT'
  | 'COMPLETED'
  | 'PENDING_SYNC'
  | 'CHECKOUT_PENDING'
  | 'INTERRUPTED'
  | 'REQUIRES_REVIEW'
  | 'ADMIN_CORRECTED'
  | 'CANCELLED';

export type AttendanceUiState =
  | 'READY_TO_PUNCH_IN'
  | 'CURRENT_SESSION_ACTIVE'
  | 'ATTENDANCE_SYNC_PENDING'
  | 'CHECKOUT_NOT_CONFIRMED'
  | 'SESSION_REQUIRES_REVIEW'
  | 'ATTENDANCE_COMPLETED';

export type LocationCaptureSource =
  | 'gps-high-accuracy'
  | 'gps-coarse-fallback'
  | 'capacitor-native'
  | 'legacy-untagged';

export interface AttendanceLocationRecord {
  latitude: number;
  longitude: number;
  accuracy: number;
  address: string;
  gpsCapturedAt?: string | null;
  locationSource?: LocationCaptureSource;
  timezone?: string;
  timezoneOffsetMinutes?: number;
  isMockLocation?: boolean;
  isOutsideOperationalRegion?: boolean;
  locationIntegrityNote?: string | null;
}

export type ShortSessionCategory =
  | 'VALID_SHORT_SESSION'
  | 'POSSIBLE_ACCIDENTAL_PUNCH'
  | 'POTENTIAL_DUPLICATE_SEQUENCE'
  | 'REQUIRES_REVIEW';

export interface AttendancePolicyConfig {
  shortSessionThresholdMs: number;
  accidentalPunchThresholdMs: number;
  duplicateWindowMs: number;
  staleOpenSessionHours: number;
  locationDisplacementMeters: number;
  displacementWindowMs: number;
  maxAcceptableAccuracyMeters: number;
}

export interface GeofenceResult {
  isVerifiedOnSite: boolean;
  distanceMeters: number | null;
  assignedProjectName: string | null;
  status: 'Verified' | 'Off-Site' | 'Unscheduled';
}

export interface AttendanceCorrectionSnapshot {
  correctedCheckoutTimestamp?: string | null;
  correctedStatus?: AttendanceSessionLifecycle;
  correctionReason: string;
  correctedBy: string;
  correctedByName: string;
  correctedAt: string;
  originalCheckInTimestamp?: string | null;
  originalCheckOutTimestamp?: string | null;
  originalStatus?: string;
}

export interface AttendanceSessionRecord {
  id: string;
  sessionId: string;
  canonicalEmployeeKey: string;
  employeeId: string;
  userId?: string;
  userName: string;
  userEmail: string;
  date: string; // YYYY-MM-DD in IST
  status: AttendanceSessionLifecycle;
  checkInLogId: string | null;
  checkOutLogId: string | null;
  checkInTimestamp: string | null;
  checkOutTimestamp: string | null;
  checkInLocation: AttendanceLocationRecord | null;
  checkOutLocation: AttendanceLocationRecord | null;
  durationMs: number | null;
  geofenceStatus?: GeofenceResult | null;
  shortSessionCategory?: ShortSessionCategory | null;
  requiresReview?: boolean;
  reviewReason?: string | null;
  adminCorrection?: AttendanceCorrectionSnapshot | null;
  operationIdIn?: string | null;
  operationIdOut?: string | null;
  deviceId?: string;
  platform?: string;
  appVersion?: string;
}

export interface PendingAttendanceOperation {
  operationId: string;
  canonicalEmployeeKey: string;
  employeeId: string;
  userId?: string;
  userName: string;
  userEmail: string;
  punchType: 'punch_in' | 'punch_out';
  targetSessionId?: string | null;
  capturedAtIso: string;
  date: string; // YYYY-MM-DD in business timezone
  location: AttendanceLocationRecord;
  geofenceStatus?: GeofenceResult | null;
  capturedPhotoBase64?: string | null;
  uploadedPhotoUrl?: string | null;
  deviceId: string;
  platform: string;
  status: 'PENDING_SYNC' | 'SYNCING' | 'FAILED_PERMANENT' | 'SYNCED';
  retryCount: number;
  lastError?: string | null;
  lastAttemptAtIso?: string | null;
}

export interface AttendanceCorrectionRequest {
  id?: string;
  sessionId: string;
  checkInLogId?: string | null;
  canonicalEmployeeKey: string;
  employeeId: string;
  employeeName: string;
  employeeEmail: string;
  checkInTimestamp: string;
  requestedCheckoutTimestamp?: string | null;
  requestType: 'CHECKOUT_CORRECTION' | 'ADMIN_ASSISTANCE' | 'ADMIN_DIRECT_CORRECTION';
  reason: string;
  status: 'PENDING_ADMIN_REVIEW' | 'APPROVED' | 'REJECTED';
  requestedBy: string;
  requestedAt: string;
  reviewedBy?: string | null;
  reviewedByName?: string | null;
  reviewedAt?: string | null;
  reviewNotes?: string | null;
}

export interface EmployeeAttendanceState {
  canonicalEmployeeKey: string;
  uiState: AttendanceUiState;
  lifecycleStatus: AttendanceSessionLifecycle;
  currentActiveSession: AttendanceSessionRecord | null;
  unresolvedPreviousSession: AttendanceSessionRecord | null;
  latestCompletedSession: AttendanceSessionRecord | null;
  pendingOperations: PendingAttendanceOperation[];
  pendingCorrectionForUnresolved: AttendanceCorrectionRequest | null;
  canPunchIn: boolean;
  canPunchOut: boolean;
  punchInBlockReason: string | null;
  todayCompletedMs: number;
}

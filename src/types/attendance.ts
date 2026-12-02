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
  attendanceSource?: AttendanceSource;
  qrVerification?: QrVerificationMetadata | null;
  faceVerification?: FaceVerificationMetadata | null;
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
  attendanceSource?: AttendanceSource;
  qrVerification?: QrVerificationMetadata | null;
  faceVerification?: FaceVerificationMetadata | null;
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

// ────────────── v1.0.33 EXTENSIONS: QR, FACE + LIVENESS, NOTIFICATIONS, CALENDAR ──────────────

export type AttendanceSource = 'MANUAL' | 'QR_CODE' | 'ADMIN_CORRECTION';

export interface QrLocationConfig {
  id: string;
  locationName: string;
  siteName: string;
  projectId?: string | null;
  allowedDepartments: string[];
  allowedEmployeeIds: string[];
  allowedActions: 'BOTH' | 'punch_in' | 'punch_out';
  tokenLifetimeSeconds: number; // 30-60s
  requireFaceVerification: boolean;
  isActive: boolean;
  validFrom?: string | null;
  validUntil?: string | null;
  createdBy?: string;
  createdAtIso?: string;
  updatedAtIso?: string;
}

export interface QrDynamicPayload {
  v: number;
  tid: string;
  lid: string;
  act: 'BOTH' | 'punch_in' | 'punch_out';
  iat: number;
  exp: number;
  n: string;
  sig: string;
}

export interface QrVerificationMetadata {
  verified: boolean;
  tokenId: string;
  locationId: string;
  locationName: string;
  siteName: string;
  allowedAction: 'BOTH' | 'punch_in' | 'punch_out';
  verifiedAtIso: string;
}

export type LivenessChallengeType = 'BLINK_TWICE' | 'TURN_LEFT' | 'TURN_RIGHT' | 'NOD_DOWN';

export type FaceVerificationMethod =
  | 'BIOMETRIC_FACE_LIVENESS'
  | 'ALTERNATIVE_VERIFIED_PHOTO';

export interface FaceEnrollmentMetadata {
  canonicalEmployeeKey: string;
  employeeId: string;
  employeeName: string;
  employeeEmail: string;
  status: 'ACTIVE' | 'RESET' | 'OPTED_OUT_ALTERNATIVE';
  modelVersion: string;
  vectorDim: number;
  qualityScore: number;
  consentAcceptedAt: string;
  enrolledAtIso: string;
  reEnrollCount?: number;
}

export interface FaceVerificationMetadata {
  verified: boolean;
  method: FaceVerificationMethod;
  confidence?: number | null;
  livenessResult: 'PASSED' | 'FAILED' | 'NOT_APPLICABLE_FALLBACK';
  challengeType?: LivenessChallengeType | string;
  antiSpoofScore?: number | null;
  modelVersion: string;
  verifiedAtIso: string;
  proofId?: string | null;
  failureReason?: string | null;
  fallbackReason?: string | null;
}

export type AttendanceNotificationCategory =
  | 'SHIFT_REMINDER'
  | 'PUNCH_IN'
  | 'PUNCH_OUT'
  | 'EXCEPTION'
  | 'MANAGER_ESCALATION'
  | 'SECURITY_ALERT';

export interface AttendanceNotification {
  id: string;
  dedupKey: string;
  recipientKey: string;
  recipientEmail: string;
  targetRole: 'EMPLOYEE' | 'MANAGER' | 'ADMIN';
  category: AttendanceNotificationCategory | string;
  priority: 'INFO' | 'IMPORTANT' | 'CRITICAL';
  title: string;
  message: string;
  deepLink: string;
  sessionId?: string | null;
  operationId?: string | null;
  isRead: boolean;
  readAtIso?: string | null;
  pushDeliveryState?: 'SENT_FCM' | 'IN_APP_ONLY' | 'NO_REGISTERED_TOKENS' | 'SERVICE_ACCOUNT_MISSING';
  pushDeliveredCount?: number;
  createdAtIso: string;
}

export interface EmployeeNotificationPreferences {
  canonicalEmployeeKey: string;
  employeeEmail: string;
  pushEnabled: boolean;
  inAppEnabled: boolean;
  emailEnabled: boolean;
  remindBeforeShiftMinutes: number;
  remindBeforeShiftEndMinutes: number;
  quietHoursEnabled: boolean;
  quietHoursStart: string; // "22:00"
  quietHoursEnd: string;   // "06:00"
  enabledCategories: {
    SHIFT_REMINDER: boolean;
    PUNCH_IN: boolean;
    PUNCH_OUT: boolean;
    EXCEPTION: boolean;
  };
  updatedAtIso?: string;
}

export interface ShiftReminderConfig {
  beforeShiftMinutes: number;
  lateGraceMinutes: number;
  beforeEndMinutes: number;
  missedPunchOutMinutes: number;
  managerEscalationMinutes: number;
  businessTimezone: string;
}

export type CalendarDayStatus =
  | 'PRESENT'
  | 'ABSENT'
  | 'LATE'
  | 'HALF_DAY'
  | 'ON_LEAVE'
  | 'HOLIDAY'
  | 'WEEKLY_OFF'
  | 'PENDING_SYNC'
  | 'INCOMPLETE'
  | 'REQUIRES_REVIEW'
  | 'UPCOMING';

export interface AttendanceHoliday {
  id: string;
  date: string; // YYYY-MM-DD
  name: string;
  isOptional?: boolean;
}

export interface CalendarDayRecord {
  date: string; // YYYY-MM-DD
  dayOfMonth: number;
  isCurrentMonth: boolean;
  status: CalendarDayStatus;
  statusLabel: string;
  assignedShiftText: string | null;
  assignedProjectName: string | null;
  firstPunchInIso: string | null;
  lastPunchOutIso: string | null;
  totalDurationMs: number;
  durationDisplay: string;
  sessions: AttendanceSessionRecord[];
  leaveInfo?: { leaveType: string; status: string } | null;
  holidayName?: string | null;
  hasCorrection?: boolean;
  hasPendingSync?: boolean;
  primarySource?: AttendanceSource | null;
  gpsSummary?: string | null;
  faceStatusSummary?: string | null;
  qrSummary?: string | null;
}

export interface CalendarMonthSummary {
  monthKey: string; // YYYY-MM
  presentDays: number;
  lateDays: number;
  halfDays: number;
  absentDays: number;
  leaveDays: number;
  holidayDays: number;
  weeklyOffDays: number;
  incompleteDays: number;
  reviewDays: number;
  pendingSyncDays: number;
  totalWorkedMs: number;
  totalWorkedDisplay: string;
}


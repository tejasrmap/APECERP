/**
 * APEC ERP - Location Tracking Integrity & Compliance Monitoring Types
 */

export type TrackingIntegrityStatus = 
  | 'ACTIVE'                  // 🟢 Location services on, permission granted, updates & heartbeat flowing
  | 'GPS_DISABLED'            // 🔴 Location services / GPS turned off on device
  | 'PERMISSION_REVOKED'      // 🟠 Location permission revoked or downgraded
  | 'TRACKING_INTERRUPTED'    // 🟠 Background service killed or location updates stopped
  | 'HEARTBEAT_STALE'         // 🟡 Heartbeat missing past warning threshold (e.g. 3-5m)
  | 'DEVICE_OFFLINE'          // ⚪ Network disconnected, device unreachable
  | 'LOCATION_UNAVAILABLE'    // 🟣 Provider available but cannot acquire fix (indoor, tunnels)
  | 'RECOVERING'              // 🔵 Services restored, waiting for valid GPS & heartbeat
  | 'RESTORED';               // 🟢 Successfully resumed tracking after an interruption

export type TrackingInterruptionType =
  | 'GPS_DISABLED'
  | 'PERMISSION_REVOKED'
  | 'LOCATION_PERMISSION_REVOKED'
  | 'BACKGROUND_PERMISSION_MISSING'
  | 'TRACKING_SERVICE_STOPPED'
  | 'HEARTBEAT_TIMEOUT'
  | 'NETWORK_OFFLINE'
  | 'DEVICE_UNREACHABLE'
  | 'LOCATION_PROVIDER_UNAVAILABLE'
  | 'TRACKING_RESTORED'
  | 'UNKNOWN_INTERRUPTION';

export type AlertSeverity = 'INFO' | 'WARNING' | 'CRITICAL';

export interface LocationCoordinates {
  latitude: number;
  longitude: number;
  accuracy?: number;
  altitude?: number;
  speed?: number;
  heading?: number;
  address?: string;
  isMock?: boolean;
}

/**
 * Real-time Tracking Heartbeat Payload
 * Sent independently of GPS coordinate changes
 */
export interface TrackingHeartbeat {
  id?: string;
  employeeId: string;
  userId?: string;
  userName?: string;
  userEmail?: string;
  deviceId?: string;
  shiftId?: string;
  trackingSessionId?: string;
  timestamp: string | any; // ISO string or Firestore Timestamp
  serverTimestamp?: any;
  
  // Integrity diagnostics
  status: TrackingIntegrityStatus;
  gpsEnabled: boolean;
  networkLocationEnabled?: boolean;
  permissionStatus: 'FINE' | 'COARSE' | 'BACKGROUND' | 'RESTRICTED' | 'REVOKED';
  trackingServiceRunning: boolean;
  networkOnline: boolean;
  batteryLevel?: number; // 0-100
  isCharging?: boolean;
  isBatteryOptimized?: boolean;
  isMockLocation?: boolean;

  // Timestamps
  lastValidLocation?: LocationCoordinates | null;
  lastValidLocationTime?: string | null;
  appVersion?: string;
  platform?: string;
}

/**
 * Tracking Interruption Lifecycle Event
 * Tracks interruption start, detection, duration, and recovery
 */
export interface TrackingIntegrityEvent {
  id?: string;
  employeeId: string;
  userId?: string;
  userName?: string;
  userEmail?: string;
  deviceId?: string;
  shiftId?: string;
  trackingSessionId?: string;
  
  eventType: TrackingInterruptionType;
  severity: AlertSeverity;
  status: 'OPEN' | 'CLOSED';
  
  startTime: string; // ISO string when interruption started
  detectionTime: string; // ISO string when first detected
  recoveryTime?: string | null; // ISO string when tracking resumed
  durationMs?: number; // Total duration of interruption in milliseconds
  
  lastValidGpsLocation?: LocationCoordinates | null;
  lastValidGpsTime?: string | null;
  lastHeartbeatTime?: string | null;
  
  // Recovery diagnostics
  recoveryStatus?: 'RECOVERED_AUTOMATICALLY' | 'RESTORED_BY_USER' | 'SHIFT_ENDED' | 'PENDING';
  connectivityStatus?: 'ONLINE' | 'OFFLINE';
  permissionStatus?: string;
  metadata?: Record<string, any>;
  
  createdAt?: any;
  updatedAt?: any;
}

/**
 * Admin Notification / Compliance Alert
 */
export interface TrackingAdminAlert {
  id: string;
  eventId?: string;
  employeeId: string;
  employeeName: string;
  employeeEmail?: string;
  department?: string;
  designation?: string;
  assignedSite?: string;
  
  alertType: TrackingInterruptionType;
  severity: AlertSeverity;
  title: string;
  message: string;
  status: 'ACTIVE' | 'ACKNOWLEDGED' | 'RESOLVED';
  
  createdAt: string | any;
  acknowledgedAt?: string | null;
  acknowledgedBy?: string | null;
  acknowledgedByName?: string | null;
  resolvedAt?: string | null;
  resolvedBy?: string | null;
  resolvedByName?: string | null;
  resolutionNotes?: string;
  
  lastValidLocation?: LocationCoordinates | null;
  interruptionDurationMs?: number;
}

/**
 * Employee Live Tracking Summary for Admin Health Table
 */
export interface EmployeeTrackingHealthSummary {
  employeeId: string;
  userId?: string;
  name: string;
  email: string;
  department: string;
  designation: string;
  assignedSite: string;
  shiftName: string;
  shiftId?: string;
  isOnShift: boolean;
  
  trackingStatus: TrackingIntegrityStatus;
  gpsStatus: 'ENABLED' | 'DISABLED' | 'UNKNOWN';
  permissionStatus: 'GRANTED' | 'RESTRICTED' | 'REVOKED';
  deviceStatus: 'ONLINE' | 'OFFLINE' | 'STALE';
  
  lastGpsUpdate: string | null;
  lastHeartbeat: string | null;
  lastKnownLocation?: LocationCoordinates | null;
  
  activeInterruption?: TrackingIntegrityEvent | null;
  currentInterruptionDurationMs?: number;
  totalShiftInterruptionDurationMs?: number;
  shiftInterruptionCount: number;
  
  activeAlertCount: number;
  batteryLevel?: number;
}

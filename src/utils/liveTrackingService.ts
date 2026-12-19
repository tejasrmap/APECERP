/**
 * APEC ERP - Live Tracking & Telemetry Engine
 * 
 * Provides unified coordinate validation, identity resolution,
 * telemetry aggregation, geofence calculation, and resilient state handling
 * across Live Tracking, Tracking Health Monitor, and field telemetry.
 */

import { LocationCoordinates } from '../types/trackingIntegrity';

export interface ValidatedCoordinates {
  latitude: number;
  longitude: number;
  accuracy?: number;
  timestamp?: Date;
}

export interface EmployeeProfile {
  id: string; // document id
  employeeId?: string;
  email?: string;
  name?: string;
  role?: string;
  designation?: string;
  branch?: string;
  department?: string;
  phone?: string;
  avatar?: string;
  photoUrl?: string | null;
  [key: string]: any;
}

export type LiveConnectionState =
  | 'CONNECTING'
  | 'CONNECTED'
  | 'DEGRADED'
  | 'OFFLINE'
  | 'NO_DATA'
  | 'ERROR';

export type TechnicianTrackingStatus =
  | 'LIVE'               // GPS or heartbeat < 3 mins
  | 'STALE'              // 3 to 10 mins
  | 'OFFLINE'            // Device offline or > 10 mins
  | 'GPS_DISABLED'       // GPS hardware toggled off
  | 'PERMISSION_REVOKED' // Location permission revoked
  | 'INTERRUPTED'        // Background service killed
  | 'NO_FIX';            // Clocked in or transmitting, but coordinates invalid / no GPS fix

export interface LiveTrackingRecord {
  id: string; // Primary key (team id or employeeId or email)
  employeeId: string;
  name: string;
  email: string;
  phone?: string;
  photoUrl: string | null;
  branch: string;
  role: string;
  avatar?: string;

  // Shift & Attendance
  isOnShift: boolean;
  isClockedIn: boolean;
  clockInTime?: Date | null;
  shiftTitle?: string | null;
  assignedProjectName?: string | null;
  assignedProjectId?: string | null;

  // Tracking & Diagnostics
  trackingStatus: TechnicianTrackingStatus;
  isVerifiedOnSite: boolean;
  siteDistanceMeters?: number | null;
  activeSiteName?: string | null;

  // Location
  latitude: number | null;
  longitude: number | null;
  hasValidLocation: boolean;
  isAnomalousLocation?: boolean;
  accuracy?: number;
  lastTrackedTime: Date | null;
  lastHeartbeatTime: Date | null;
  address?: string;

  // Route & Hardware
  routePoints: { latitude: number; longitude: number; timestamp: Date }[];
  batteryLevel?: number;
  isCharging?: boolean;
  networkOnline?: boolean;
  deviceStatus?: string;
  interruptionReason?: string;
}

export interface LiveTrackingAggregateResult {
  records: LiveTrackingRecord[];
  summary: {
    totalMonitored: number;
    activeTransmissions: number;
    clockedInCount: number;
    onSiteCount: number;
    offSiteCount: number;
    liveCount: number;
    staleCount: number;
    offlineCount: number;
    gpsIssueCount: number;
    validCoordsCount: number;
    missingCoordsCount: number;
  };
}

/**
 * Validates coordinate bounds. Rejects null, undefined, NaN, out-of-range, and (0,0) null-island.
 */
export function isValidCoordinate(lat: any, lng: any): boolean {
  if (lat === null || lat === undefined || lng === null || lng === undefined) {
    return false;
  }
  const nLat = typeof lat === 'number' ? lat : parseFloat(lat);
  const nLng = typeof lng === 'number' ? lng : parseFloat(lng);

  if (isNaN(nLat) || isNaN(nLng)) {
    return false;
  }
  if (nLat < -90 || nLat > 90 || nLng < -180 || nLng > 180) {
    return false;
  }
  // Reject Null Island (0, 0)
  if (Math.abs(nLat) < 0.0001 && Math.abs(nLng) < 0.0001) {
    return false;
  }
  return true;
}

/**
 * Checks if a coordinate falls within the operational region of India.
 * Used to detect emulator / foreign coordinates (e.g. Malaysia, US default emulator GPS)
 * so they don't stretch the map viewport across oceans.
 */
export function isOperationalIndiaCoordinate(lat: any, lng: any): boolean {
  if (!isValidCoordinate(lat, lng)) return false;
  const nLat = typeof lat === 'number' ? lat : parseFloat(lat);
  const nLng = typeof lng === 'number' ? lng : parseFloat(lng);
  return nLat >= 6.0 && nLat <= 37.5 && nLng >= 68.0 && nLng <= 97.5;
}

/**
 * Formats a Date into a human-readable relative duration string (e.g., 'Just now', '2m ago', '1h ago').
 */
export function formatRelativeTime(date: Date | null, referenceMs: number = Date.now()): string {
  if (!date) return 'No fix';
  const diffMs = referenceMs - date.getTime();
  if (diffMs < 0 || diffMs < 30_000) return 'Just now';
  const sec = Math.floor(diffMs / 1000);
  if (sec < 60) return `${sec}s ago`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const days = Math.floor(hr / 24);
  return `${days}d ago`;
}

/**
 * Haversine formula to compute great-circle distance in meters between two coordinates.
 */
export function calculateHaversineDistanceMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371e3; // Earth radius in meters
  const phi1 = (lat1 * Math.PI) / 180;
  const phi2 = (lat2 * Math.PI) / 180;
  const deltaPhi = ((lat2 - lat1) * Math.PI) / 180;
  const deltaLambda = ((lon2 - lon1) * Math.PI) / 180;

  const a =
    Math.sin(deltaPhi / 2) * Math.sin(deltaPhi / 2) +
    Math.cos(phi1) * Math.cos(phi2) * Math.sin(deltaLambda / 2) * Math.sin(deltaLambda / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  return R * c;
}

/**
 * Safely parses any Firestore Timestamp, ISO string, milliseconds, or Date into a native Date object.
 */
export function parseTimestamp(val: any): Date | null {
  if (!val) return null;
  if (val instanceof Date) return isNaN(val.getTime()) ? null : val;
  if (typeof val?.toDate === 'function') {
    try {
      const d = val.toDate();
      return isNaN(d.getTime()) ? null : d;
    } catch {
      return null;
    }
  }
  if (typeof val === 'number') {
    // If seconds instead of milliseconds
    const ms = val < 10000000000 ? val * 1000 : val;
    const d = new Date(ms);
    return isNaN(d.getTime()) ? null : d;
  }
  if (typeof val?.seconds === 'number') {
    const d = new Date(val.seconds * 1000);
    return isNaN(d.getTime()) ? null : d;
  }
  if (typeof val === 'string') {
    const d = new Date(val);
    return isNaN(d.getTime()) ? null : d;
  }
  return null;
}

/**
 * Robustly matches an incoming telemetry, heartbeat, or attendance record to an EmployeeProfile.
 * Prevents dropping employees due to email casing, missing email, or mismatched document IDs.
 */
export function resolveEmployeeIdentity(
  raw: {
    employeeId?: string | null;
    email?: string | null;
    userEmail?: string | null;
    userId?: string | null;
    authUid?: string | null;
    id?: string | null;
    phone?: string | null;
    userName?: string | null;
    name?: string | null;
  },
  teamList: EmployeeProfile[]
): EmployeeProfile | null {
  if (!teamList || teamList.length === 0) return null;

  const rawEmpId = (raw.employeeId || '').trim().toLowerCase();
  const rawEmail = (raw.email || raw.userEmail || '').trim().toLowerCase();
  const rawUserId = (raw.authUid || raw.userId || raw.id || '').trim();
  const rawAltId = (raw.userId || raw.id || '').trim();
  const rawPhone = (raw.phone || '').trim().replace(/\D/g, '').slice(-10);
  const rawName = (raw.userName || raw.name || '').trim().toLowerCase();

  // 1. Match by employeeId (ignoring placeholder 'apec-member' unless it's the only ID)
  if (rawEmpId && rawEmpId !== 'apec-member') {
    const match = teamList.find(t => (t.employeeId || '').trim().toLowerCase() === rawEmpId);
    if (match) return match;
  }

  // 2. Match by email (ignoring virtual phone-login domain unless matched explicitly)
  if (rawEmail) {
    const match = teamList.find(t => (t.email || '').trim().toLowerCase() === rawEmail);
    if (match) return match;
  }

  // 3. Match by team document ID, userId, or authUid
  if (rawUserId || rawAltId) {
    const match = teamList.find(
      t =>
        (rawUserId && (t.id === rawUserId || t.userId === rawUserId || t.authUid === rawUserId)) ||
        (rawAltId && (t.id === rawAltId || t.userId === rawAltId || t.authUid === rawAltId))
    );
    if (match) return match;
  }

  // 4. Match by phone digits if available
  if (rawPhone && rawPhone.length >= 7) {
    const match = teamList.find(t => {
      const tPhone = (t.phone || '').replace(/\D/g, '').slice(-10);
      return tPhone && tPhone === rawPhone;
    });
    if (match) return match;
  }

  // 5. Fallback match by exact name if unambiguous
  if (rawName && rawName.length > 2) {
    const candidates = teamList.filter(t => (t.name || '').trim().toLowerCase() === rawName);
    if (candidates.length === 1) return candidates[0];
  }

  return null;
}

/**
 * Returns YYYY-MM-DD in operational IST (`Asia/Kolkata`) timezone for a Date.
 */
export function toOperationalDateKey(date: Date): string {
  return date.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

/**
 * Checks whether a raw integrity interruption (`OPEN` event) has already been superseded
 * by a newer healthy heartbeat, a newer valid live GPS fix, or belongs to a prior calendar day
 * when today's live signals are healthy.
 */
export function isIntegrityEventSuperseded(
  event: Record<string, any> | null | undefined,
  signals: {
    todayStr: string;
    currentTimeMs: number;
    hb?: Record<string, any> | null;
    hbTime?: Date | null;
    telTime?: Date | null;
    hasValidLocation?: boolean;
  }
): boolean {
  if (!event || !event.eventType) return false;
  const eventTs = parseTimestamp(event.startTime || event.detectionTime || event.createdAt);
  const eventMs = eventTs ? eventTs.getTime() : 0;
  const eventDateStr = eventTs ? toOperationalDateKey(eventTs) : '';

  const hbMs = signals.hbTime ? signals.hbTime.getTime() : 0;
  const telMs = signals.telTime ? signals.telTime.getTime() : 0;
  const hb = signals.hb;

  const isFromPriorDay = Boolean(eventDateStr && eventDateStr !== signals.todayStr);
  const latestSignalMs = Math.max(hbMs, telMs);
  const hasRecentFix = Boolean(
    signals.hasValidLocation &&
      latestSignalMs > 0 &&
      signals.currentTimeMs - latestSignalMs <= 600_000
  );

  switch (event.eventType) {
    case 'GPS_DISABLED': {
      // Live GPS coordinates or a newer heartbeat confirming gpsEnabled=true proves GPS is on
      if (hb?.gpsEnabled === true && (hbMs >= eventMs || isFromPriorDay || signals.currentTimeMs - hbMs <= 600_000)) {
        return true;
      }
      if (hasRecentFix && hb?.gpsEnabled !== false && (telMs >= eventMs || isFromPriorDay)) {
        return true;
      }
      return false;
    }
    case 'PERMISSION_REVOKED': {
      if (
        hb &&
        hb.permissionStatus &&
        hb.permissionStatus !== 'REVOKED' &&
        hb.permissionStatus !== 'RESTRICTED' &&
        (hbMs >= eventMs || isFromPriorDay)
      ) {
        return true;
      }
      if (hasRecentFix && hb?.permissionStatus !== 'REVOKED' && hb?.permissionStatus !== 'RESTRICTED' && (telMs >= eventMs || isFromPriorDay)) {
        return true;
      }
      return false;
    }
    case 'TRACKING_SERVICE_STOPPED': {
      if (hb?.trackingServiceRunning === true && (hbMs >= eventMs || isFromPriorDay)) {
        return true;
      }
      if (hasRecentFix && (telMs >= eventMs || isFromPriorDay)) {
        return true;
      }
      return false;
    }
    case 'NETWORK_OFFLINE': {
      if (hb?.networkOnline === true && (hbMs >= eventMs || isFromPriorDay)) {
        return true;
      }
      if (telMs > eventMs || (isFromPriorDay && latestSignalMs > 0 && signals.currentTimeMs - latestSignalMs <= 600_000)) {
        return true;
      }
      return false;
    }
    default:
      return isFromPriorDay && latestSignalMs > 0 && signals.currentTimeMs - latestSignalMs <= 600_000;
  }
}

/**
 * Aggregates all tracking sources into a unified, authoritative LiveTrackingRecord list.
 */
export function aggregateLiveTrackingData(params: {
  teamList: EmployeeProfile[];
  projectsList: any[];
  schedulesList: any[];
  attendanceList: any[];
  telemetryList: any[];
  heartbeatsMap: Record<string, any>;
  integrityEventsList: any[];
  currentTimeMs?: number;
}): LiveTrackingAggregateResult {
  const {
    teamList,
    projectsList,
    schedulesList,
    attendanceList,
    telemetryList,
    heartbeatsMap,
    integrityEventsList,
    currentTimeMs = Date.now()
  } = params;

  const todayStr = toOperationalDateKey(new Date(currentTimeMs));

  // 1. Group strictly present-day (`todayStr`) telemetry chronologically per employee
  // Map across all potential keys so no records are lost due to key segregation
  const telemetryByEmp: { [key: string]: any[] } = {};

  telemetryList.forEach(item => {
    if (!item) return;
    const parsedTelTs = parseTimestamp(item.timestamp);
    if (!parsedTelTs) return;
    if (toOperationalDateKey(parsedTelTs) !== todayStr) return;
    if (item.date && String(item.date).trim() !== todayStr) return;

    const matchedProfile = resolveEmployeeIdentity(item, teamList);
    const keys: string[] = [];
    if (matchedProfile?.id) keys.push(matchedProfile.id);
    if (matchedProfile?.employeeId) keys.push(matchedProfile.employeeId.toLowerCase());
    if (matchedProfile?.email) keys.push(matchedProfile.email.toLowerCase());
    if (item.employeeId && String(item.employeeId).toLowerCase() !== 'apec-member') keys.push(String(item.employeeId).toLowerCase());
    if (item.userEmail) keys.push(String(item.userEmail).toLowerCase());
    if (item.userId) keys.push(String(item.userId));
    if (item.authUid) keys.push(String(item.authUid));

    const uniqueKeys = Array.from(new Set(keys.filter(Boolean)));
    uniqueKeys.forEach(k => {
      if (!telemetryByEmp[k]) telemetryByEmp[k] = [];
      telemetryByEmp[k].push(item);
    });
  });

  // 2. Index attendance records of today (chronological event logs OR paired/session docs)
  const attendanceByEmp: { [key: string]: any } = {};
  const attendanceEventsByEmp: { [key: string]: any[] } = {};
  attendanceList.forEach(att => {
    if (!att || att.isCancelled || att.status === 'CANCELLED') return;
    const rawTs = att.timestamp || att.punchIn || att.checkInTimestamp;
    const parsedTs = parseTimestamp(rawTs);
    const attDate =
      att.date ||
      (parsedTs ? parsedTs.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }) : '');
    if (attDate === todayStr || !attDate) {
      const matchedProfile = resolveEmployeeIdentity(att, teamList);
      const keys: string[] = [];
      if (matchedProfile?.id) keys.push(matchedProfile.id);
      if (matchedProfile?.employeeId) keys.push(matchedProfile.employeeId.toLowerCase());
      if (matchedProfile?.email) keys.push(matchedProfile.email.toLowerCase());
      if (att.employeeId && String(att.employeeId).toLowerCase() !== 'apec-member') keys.push(String(att.employeeId).toLowerCase());
      if (att.userEmail) keys.push(String(att.userEmail).toLowerCase());
      if (att.userId) keys.push(String(att.userId));
      if (att.authUid) keys.push(String(att.authUid));

      const uniqueKeys = Array.from(new Set(keys.filter(Boolean)));
      uniqueKeys.forEach(k => {
        if (!attendanceByEmp[k]) attendanceByEmp[k] = att;
        if (!attendanceEventsByEmp[k]) attendanceEventsByEmp[k] = [];
        attendanceEventsByEmp[k].push(att);
      });
    }
  });

  // 3. Build comprehensive records for all team members (or active transmitters)
  const records: LiveTrackingRecord[] = [];

  // Track which team members are processed
  const processedKeys = new Set<string>();

  teamList.forEach(member => {
    const memberKey = member.id;
    processedKeys.add(memberKey);

    const empId = member.employeeId || member.id;
    const email = (member.email || '').toLowerCase();
    const empIdLower = member.employeeId ? member.employeeId.toLowerCase() : '';

    // Retrieve and deduplicate telemetry items for this member
    const candidateArrays = [
      telemetryByEmp[memberKey],
      member.authUid ? telemetryByEmp[String(member.authUid)] : null,
      member.userId ? telemetryByEmp[String(member.userId)] : null,
      empIdLower ? telemetryByEmp[empIdLower] : null,
      email ? telemetryByEmp[email] : null
    ].filter(Boolean) as any[][];

    const seenIds = new Set<string>();
    const empTelemetry: any[] = [];
    candidateArrays.forEach(arr => {
      arr.forEach(item => {
        const itemId = item.id || `${item.timestamp?.seconds || item.timestamp}_${item.location?.latitude}_${item.location?.longitude}`;
        if (!seenIds.has(itemId)) {
          seenIds.add(itemId);
          empTelemetry.push(item);
        }
      });
    });

    // Sort chronologically ascending for route plotting
    empTelemetry.sort((a, b) => {
      const aTime = parseTimestamp(a.timestamp)?.getTime() || 0;
      const bTime = parseTimestamp(b.timestamp)?.getTime() || 0;
      return aTime - bTime;
    });

    // Retrieve heartbeat (check multiple key aliases)
    const hb = heartbeatsMap[empId] || 
               (empIdLower ? heartbeatsMap[empIdLower] : null) || 
               (member.id ? heartbeatsMap[member.id] : null) || 
               (member.authUid ? heartbeatsMap[String(member.authUid)] : null) ||
               (email ? heartbeatsMap[email] : null);

    // Retrieve today's schedule
    const shift = schedulesList.find(s =>
      s.date === todayStr &&
      ((s.technicianEmail && s.technicianEmail.toLowerCase() === email) ||
       s.technicianId === member.id ||
       s.technicianId === member.employeeId)
    );
    const project = shift ? projectsList.find(p => p.id === shift.projectId) : null;

    // Retrieve attendance (paired/session docs + raw punch event timeline, merged across all aliases)
    const rawEmpAttLists = [
      attendanceEventsByEmp[memberKey],
      member.authUid ? attendanceEventsByEmp[String(member.authUid)] : null,
      member.userId ? attendanceEventsByEmp[String(member.userId)] : null,
      empIdLower ? attendanceEventsByEmp[empIdLower] : null,
      email ? attendanceEventsByEmp[email] : null,
    ].filter(Boolean) as any[][];

    const seenAttIds = new Set<string>();
    const allEmpAttDocs: any[] = [];
    rawEmpAttLists.forEach((arr) => {
      arr.forEach((a, idx) => {
        const key = a.id || `${a.type || a.status || 'att'}_${a.timestamp || a.checkInTimestamp || idx}`;
        if (!seenAttIds.has(key)) {
          seenAttIds.add(key);
          allEmpAttDocs.push(a);
        }
      });
    });

    const expandedPunchEvents: { type: 'punch_in' | 'punch_out'; ts: number; raw: any }[] = [];
    allEmpAttDocs.forEach((doc) => {
      if (doc.type === 'punch_in' || doc.type === 'punch_out') {
        const t = parseTimestamp(doc.timestamp)?.getTime() || 0;
        expandedPunchEvents.push({ type: doc.type, ts: t, raw: doc });
        return;
      }
      const inRaw = doc.punchIn || doc.checkInTimestamp;
      const outRaw = doc.punchOut || doc.checkOutTimestamp;
      if (inRaw) {
        expandedPunchEvents.push({
          type: 'punch_in',
          ts: parseTimestamp(inRaw)?.getTime() || 0,
          raw: doc,
        });
      }
      if (outRaw) {
        expandedPunchEvents.push({
          type: 'punch_out',
          ts: parseTimestamp(outRaw)?.getTime() || 0,
          raw: doc,
        });
      }
    });

    // When two events share an exact timestamp, punch_out sorts after punch_in
    expandedPunchEvents.sort((a, b) => {
      if (a.ts !== b.ts) return a.ts - b.ts;
      if (a.type === b.type) return 0;
      return a.type === 'punch_out' ? 1 : -1;
    });

    const latestAttendancePunch =
      expandedPunchEvents.length > 0 ? expandedPunchEvents[expandedPunchEvents.length - 1] : null;
    const latestPunchOutEvent = [...expandedPunchEvents].reverse().find((e) => e.type === 'punch_out') || null;
    const latestPunchOutMs = latestPunchOutEvent ? latestPunchOutEvent.ts : 0;

    // Determine shift & clock-in status from authoritative attendance events first, then telemetry fallback
    const manualPunches = empTelemetry.filter(i => i.type === 'punch_in' || i.type === 'punch_out');
    const latestTelemetryPunch = manualPunches.length > 0 ? manualPunches[manualPunches.length - 1] : null;

    let isClockedIn = false;
    let clockInTime: Date | null = null;

    if (latestAttendancePunch) {
      if (latestAttendancePunch.type === 'punch_in') {
        isClockedIn = true;
        clockInTime = latestAttendancePunch.ts ? new Date(latestAttendancePunch.ts) : null;
      }
    } else if (latestTelemetryPunch && latestTelemetryPunch.type === 'punch_in') {
      isClockedIn = true;
      clockInTime = parseTimestamp(latestTelemetryPunch.timestamp);
    }

    const hasPunchedOutToday = !isClockedIn && latestPunchOutMs > 0;
    const isOnShift = isClockedIn || (!hasPunchedOutToday && !!shift);

    // Determine latest location and timestamp
    const latestTelemetryItem = empTelemetry.length > 0 ? empTelemetry[empTelemetry.length - 1] : null;

    const hbLocation = hb?.lastValidLocation;
    const telLocation = latestTelemetryItem?.location;

    const telTime = parseTimestamp(latestTelemetryItem?.timestamp);
    const hbTime = parseTimestamp(hb?.timestamp || hb?.lastValidLocationTime);

    const telMs = telTime ? telTime.getTime() : 0;
    const hbMs = hbTime ? hbTime.getTime() : 0;

    let resolvedLat: number | null = null;
    let resolvedLng: number | null = null;
    let resolvedAccuracy: number | undefined = undefined;
    let resolvedAddress: string | undefined = undefined;
    let lastTrackedDate: Date | null = null;

    const hasTelCoord = telLocation && isValidCoordinate(telLocation.latitude, telLocation.longitude);
    const hasHbCoord = hbLocation && isValidCoordinate(hbLocation.latitude, hbLocation.longitude);

    // Dynamic Precedence: Whichever source has a fresher valid coordinate wins;
    // fall back to today's authoritative attendance punch coordinates if morning telemetry scrolled past the stream window.
    let attLoc: any = null;
    let attLocTime: Date | null = null;
    for (let i = expandedPunchEvents.length - 1; i >= 0; i--) {
      const ev = expandedPunchEvents[i];
      const rawDoc = ev.raw || {};
      const candidateLoc =
        ev.type === 'punch_out'
          ? (rawDoc.checkOutLocation || rawDoc.location || rawDoc.checkInLocation)
          : (rawDoc.location || rawDoc.checkInLocation);
      if (candidateLoc && isValidCoordinate(candidateLoc.latitude, candidateLoc.longitude)) {
        attLoc = candidateLoc;
        attLocTime = ev.ts ? new Date(ev.ts) : (parseTimestamp(rawDoc.timestamp || rawDoc.checkInTimestamp) || null);
        break;
      }
    }

    if (hasTelCoord && hasHbCoord) {
      if (hbMs > telMs) {
        resolvedLat = Number(hbLocation.latitude);
        resolvedLng = Number(hbLocation.longitude);
        resolvedAccuracy = hbLocation.accuracy;
        resolvedAddress = hbLocation.address || 'Real-time Heartbeat';
        lastTrackedDate = hbTime;
      } else {
        resolvedLat = Number(telLocation.latitude);
        resolvedLng = Number(telLocation.longitude);
        resolvedAccuracy = telLocation.accuracy;
        resolvedAddress = telLocation.address || 'Field Telemetry';
        lastTrackedDate = telTime;
      }
    } else if (hasHbCoord) {
      resolvedLat = Number(hbLocation.latitude);
      resolvedLng = Number(hbLocation.longitude);
      resolvedAccuracy = hbLocation.accuracy;
      resolvedAddress = hbLocation.address || 'Real-time Heartbeat';
      lastTrackedDate = hbTime;
    } else if (hasTelCoord) {
      resolvedLat = Number(telLocation.latitude);
      resolvedLng = Number(telLocation.longitude);
      resolvedAccuracy = telLocation.accuracy;
      resolvedAddress = telLocation.address || 'Field Telemetry';
      lastTrackedDate = telTime;
    } else if (attLoc) {
      resolvedLat = Number(attLoc.latitude);
      resolvedLng = Number(attLoc.longitude);
      resolvedAccuracy = attLoc.accuracy;
      resolvedAddress = attLoc.address || 'Verified Punch Location';
      lastTrackedDate = attLocTime;
    } else {
      // Neither has valid coordinate, but record latest timestamp
      lastTrackedDate = telMs >= hbMs ? telTime : hbTime;
    }

    const hasValidLocation = isValidCoordinate(resolvedLat, resolvedLng);
    const isAnomalousLocation = hasValidLocation ? !isOperationalIndiaCoordinate(resolvedLat, resolvedLng) : false;

    // Build route points from telemetry (or seed with today's punch location when telemetry scrolled out of window)
    const routePoints = empTelemetry
      .filter(i => i.location && isValidCoordinate(i.location.latitude, i.location.longitude))
      .map(i => ({
        latitude: Number(i.location.latitude),
        longitude: Number(i.location.longitude),
        timestamp: parseTimestamp(i.timestamp) || new Date()
      }));
    if (routePoints.length === 0 && attLoc && isValidCoordinate(attLoc.latitude, attLoc.longitude)) {
      routePoints.push({
        latitude: Number(attLoc.latitude),
        longitude: Number(attLoc.longitude),
        timestamp: attLocTime || new Date(currentTimeMs),
      });
    }

    // Check open integrity interruption event (preferring newest; ignore stale events recovered by newer live GPS/heartbeat)
    const empOpenEvents = integrityEventsList
      .filter(e => {
        if (!e || (e.status && e.status !== 'OPEN')) return false;
        const iEmp = (e.employeeId || '').trim().toLowerCase();
        const iEmail = (e.userEmail || e.employeeEmail || '').trim().toLowerCase();
        return (
          (iEmp && (iEmp === empIdLower || iEmp === member.id.toLowerCase())) ||
          (email && iEmail && iEmail === email)
        );
      })
      .sort(
        (a, b) =>
          (parseTimestamp(b.startTime || b.detectionTime || b.createdAt)?.getTime() || 0) -
          (parseTimestamp(a.startTime || a.detectionTime || a.createdAt)?.getTime() || 0)
      );
    // Ignore post-checkout stale interruptions unless strictly emitted after punch-out (> 120s)
    const rawOpenEvent = empOpenEvents[0] || null;
    const rawEventMs = rawOpenEvent
      ? parseTimestamp(rawOpenEvent.startTime || rawOpenEvent.detectionTime || rawOpenEvent.createdAt)?.getTime() || 0
      : 0;
    const openEvent =
      rawOpenEvent &&
      !(hasPunchedOutToday && rawEventMs <= latestPunchOutMs + 120_000) &&
      !isIntegrityEventSuperseded(rawOpenEvent, {
        todayStr,
        currentTimeMs,
        hb,
        hbTime,
        telTime,
        hasValidLocation,
      })
        ? rawOpenEvent
        : null;

    // Evaluate hardware signals (treat fresh live GPS fix within 10m as confirming GPS active unless heartbeat explicitly says false)
    const gpsEnabled = hb
      ? hb.gpsEnabled !== false
      : openEvent?.eventType === 'GPS_DISABLED'
      ? false
      : true;
    const permissionStatus = hb ? hb.permissionStatus : 'FINE';
    const trackingServiceRunning = hb ? hb.trackingServiceRunning : (openEvent?.eventType === 'TRACKING_SERVICE_STOPPED' ? false : true);
    const networkOnline = hb ? hb.networkOnline : true;

    // Evaluate tracking status
    // If employee explicitly punched out today and has not started a new shift,
    // ignore pre-checkout telemetry/heartbeats (and final flush within 120s of checkout) so they go OFFLINE immediately.
    let trackingStatus: TechnicianTrackingStatus = 'OFFLINE';
    const lastLocAgeMs = lastTrackedDate ? (currentTimeMs - lastTrackedDate.getTime()) : null;
    const lastHbAgeMs = hbTime ? (currentTimeMs - hbTime.getTime()) : null;
    const latestSignalAfterCheckout = Math.max(telMs, hbMs) > latestPunchOutMs + 120_000;

    if (hasPunchedOutToday && !latestSignalAfterCheckout) {
      trackingStatus = 'OFFLINE';
    } else if (!networkOnline || openEvent?.eventType === 'NETWORK_OFFLINE') {
      trackingStatus = 'OFFLINE';
    } else if (!gpsEnabled || openEvent?.eventType === 'GPS_DISABLED') {
      trackingStatus = 'GPS_DISABLED';
    } else if (permissionStatus === 'REVOKED' || permissionStatus === 'RESTRICTED' || openEvent?.eventType === 'PERMISSION_REVOKED') {
      trackingStatus = 'PERMISSION_REVOKED';
    } else if (!trackingServiceRunning || openEvent?.eventType === 'TRACKING_SERVICE_STOPPED') {
      trackingStatus = 'INTERRUPTED';
    } else {
      // Determine freshness
      const mostRecentMs = Math.min(
        lastLocAgeMs !== null ? lastLocAgeMs : Infinity,
        lastHbAgeMs !== null ? lastHbAgeMs : Infinity
      );

      if (mostRecentMs <= 180_000) {
        // Less than 3 minutes
        trackingStatus = hasValidLocation ? 'LIVE' : (isOnShift ? 'NO_FIX' : 'LIVE');
      } else if (mostRecentMs <= 600_000) {
        // 3 to 10 minutes: temporary delay
        trackingStatus = 'STALE';
      } else {
        // Over 10 minutes: device is strictly OFFLINE
        // If they clocked in earlier in the day, their shift attendance is preserved,
        // but live telemetry transmission has ceased.
        trackingStatus = 'OFFLINE';
      }
    }

    // Geofence & On-site calculation
    let isVerifiedOnSite = false;
    let siteDistanceMeters: number | null = null;
    let activeSiteName = project?.name || latestTelemetryPunch?.geofenceStatus?.assignedProjectName || null;

    if (hasValidLocation && resolvedLat !== null && resolvedLng !== null) {
      // Check distance to assigned project
      if (project && isValidCoordinate(project.latitude, project.longitude)) {
        const pLat = Number(project.latitude);
        const pLng = Number(project.longitude);
        const dist = calculateHaversineDistanceMeters(resolvedLat, resolvedLng, pLat, pLng);
        siteDistanceMeters = Math.round(dist);
        if (dist <= 500) {
          isVerifiedOnSite = true;
        }
      }

      // If not on-site at assigned project, check all projects
      if (!isVerifiedOnSite) {
        for (const p of projectsList) {
          if (isValidCoordinate(p.latitude, p.longitude)) {
            const pLat = Number(p.latitude);
            const pLng = Number(p.longitude);
            const dist = calculateHaversineDistanceMeters(resolvedLat, resolvedLng, pLat, pLng);
            if (dist <= 500) {
              isVerifiedOnSite = true;
              activeSiteName = p.name;
              siteDistanceMeters = Math.round(dist);
              break;
            }
          }
        }
      }
    } else {
      isVerifiedOnSite = latestTelemetryPunch?.geofenceStatus?.isVerifiedOnSite || false;
    }

    records.push({
      id: memberKey,
      employeeId: empId,
      name: member.name || 'Staff Member',
      email: member.email || '',
      phone: member.phone,
      photoUrl: member.photoUrl || latestTelemetryPunch?.photoUrl || null,
      branch: member.branch || member.department || 'Vijayawada',
      role: member.role || member.designation || 'Technician',
      avatar: member.avatar,

      isOnShift,
      isClockedIn,
      clockInTime,
      shiftTitle: shift ? `${shift.startTime || '09:00'} - ${shift.endTime || '18:00'}` : (isClockedIn ? 'Clocked In' : null),
      assignedProjectName: project?.name || activeSiteName,
      assignedProjectId: project?.id,

      trackingStatus,
      isVerifiedOnSite,
      siteDistanceMeters,
      activeSiteName,

      latitude: resolvedLat,
      longitude: resolvedLng,
      hasValidLocation,
      isAnomalousLocation,
      accuracy: resolvedAccuracy,
      lastTrackedTime: lastTrackedDate,
      lastHeartbeatTime: hbTime,
      address: resolvedAddress,

      routePoints,
      batteryLevel: hb?.batteryLevel !== undefined && hb?.batteryLevel !== -1 ? hb.batteryLevel : undefined,
      isCharging: hb?.isCharging,
      networkOnline,
      deviceStatus: networkOnline ? (trackingStatus === 'LIVE' ? 'Active Stream' : 'Idle') : 'Offline',
      interruptionReason: openEvent?.eventType
    });
  });

  // Calculate summaries
  let activeTransmissions = 0;
  let clockedInCount = 0;
  let onSiteCount = 0;
  let offSiteCount = 0;
  let liveCount = 0;
  let staleCount = 0;
  let offlineCount = 0;
  let gpsIssueCount = 0;
  let validCoordsCount = 0;
  let missingCoordsCount = 0;

  records.forEach(r => {
    if (r.isClockedIn) {
      clockedInCount++;
    }

    // Active transmission is someone who is ACTUALLY transmitting (< 10 mins: LIVE or recent STALE)
    if (r.trackingStatus === 'LIVE' || r.trackingStatus === 'STALE') {
      activeTransmissions++;
    }

    if (r.isVerifiedOnSite) {
      onSiteCount++;
    } else if (r.isOnShift || r.isClockedIn || r.trackingStatus === 'LIVE' || r.trackingStatus === 'STALE') {
      offSiteCount++;
    }

    if (r.trackingStatus === 'LIVE') liveCount++;
    else if (r.trackingStatus === 'STALE') staleCount++;
    else if (r.trackingStatus === 'GPS_DISABLED' || r.trackingStatus === 'PERMISSION_REVOKED' || r.trackingStatus === 'NO_FIX') {
      gpsIssueCount++;
    } else {
      offlineCount++;
    }

    // Only count valid coordinates that are operational (not anomalous foreign/emulator coordinates)
    if (r.hasValidLocation && !r.isAnomalousLocation) validCoordsCount++;
    else missingCoordsCount++;
  });

  return {
    records,
    summary: {
      totalMonitored: records.length,
      activeTransmissions,
      clockedInCount,
      onSiteCount,
      offSiteCount,
      liveCount,
      staleCount,
      offlineCount,
      gpsIssueCount,
      validCoordsCount,
      missingCoordsCount
    }
  };
}

/**
 * Diagnostic Report Generator for System Health Export
 */
export function generateDiagnosticsReport(state: {
  connectionState: LiveConnectionState;
  activeDataSource: string;
  latencyMs: number;
  retryCount: number;
  lastSyncTime: Date | null;
  summary: LiveTrackingAggregateResult['summary'];
}): string {
  const payload = {
    system: 'APEC ERP - Live Tracking & Telemetry System',
    timestamp: new Date().toISOString(),
    connection: {
      state: state.connectionState,
      dataSource: state.activeDataSource,
      latencyMs: state.latencyMs,
      retryCount: state.retryCount,
      lastSync: state.lastSyncTime ? state.lastSyncTime.toISOString() : null
    },
    metrics: state.summary
  };
  return JSON.stringify(payload, null, 2);
}

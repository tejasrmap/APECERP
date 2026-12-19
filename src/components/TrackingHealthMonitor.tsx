import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Shield,
  ShieldAlert,
  Radio,
  MapPin,
  Clock,
  Battery,
  WifiOff,
  AlertTriangle,
  CheckCircle2,
  Search,
  Filter,
  Eye,
  ExternalLink,
  Users,
  AlertOctagon,
  Bell,
  RotateCcw,
  RefreshCw,
  X
} from 'lucide-react';
import { collection, onSnapshot, query, where, updateDoc, doc, orderBy, limit } from 'firebase/firestore';
import { useOutletContext } from 'react-router-dom';
import { db, auth } from '../firebase';
import { buildScopedQueries, classifyErpError, recordStructuredDiagnostic } from '../utils/firestoreQueryScope';
import {
  TrackingIntegrityStatus,
  TrackingIntegrityEvent,
  TrackingAdminAlert,
  EmployeeTrackingHealthSummary
} from '../types/trackingIntegrity';
import { classifyTrackingStatus, INTEGRITY_THRESHOLDS } from '../utils/trackingIntegrityEngine';
import {
  isIntegrityEventSuperseded,
  isValidCoordinate,
  parseTimestamp,
  resolveEmployeeIdentity,
} from '../utils/liveTrackingService';
import { isEmployeeActiveForScheduling } from '../utils/employeeFilter';
import { AlertCommandCenter } from './tracking-monitor/AlertCommandCenter';
import { EmployeeDetailsDrawer } from './tracking-monitor/EmployeeDetailsDrawer';
import { MobileFiltersSheet } from './tracking-monitor/MobileFiltersSheet';
import {
  AttentionItem,
  deriveAttentionItems,
  formatDurationCompact,
  formatTimestampShort,
  getQuickFilterCounts,
  getTrackingStatusPresentation
} from './tracking-monitor/trackingMonitorUtils';

export default function TrackingHealthMonitor() {
  const outletCtx = useOutletContext<any>() || {};
  const { userProfile, isAdmin, isManager, userAccess } = outletCtx;

  // Authoritative directory & shift state fetched directly from Firestore
  // (Dashboard outletContext does not provide teamList/projectsList/schedulesList)
  const [teamList, setTeamList] = useState<any[]>(outletCtx.teamList || []);
  const [projectsList, setProjectsList] = useState<any[]>(outletCtx.projectsList || []);
  const [schedulesList, setSchedulesList] = useState<any[]>(outletCtx.schedulesList || []);
  const [attendanceList, setAttendanceList] = useState<any[]>([]);
  const [teamLoaded, setTeamLoaded] = useState<boolean>(Boolean(outletCtx.teamList?.length));

  // Real-time telemetry & integrity state
  const [heartbeats, setHeartbeats] = useState<Record<string, any>>({});
  const [integrityEvents, setIntegrityEvents] = useState<TrackingIntegrityEvent[]>([]);
  const [adminAlerts, setAdminAlerts] = useState<TrackingAdminAlert[]>([]);
  const [latestTelemetry, setLatestTelemetry] = useState<Record<string, any>>({});
  const [loading, setLoading] = useState(true);
  const [lastSyncAt, setLastSyncAt] = useState<Date | null>(null);
  const [nowTick, setNowTick] = useState<number>(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowTick(Date.now());
    }, 30_000);
    return () => window.clearInterval(timer);
  }, []);

  // Search & Filter state
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [deptFilter, setDeptFilter] = useState<string>('ALL');
  const [siteFilter, setSiteFilter] = useState<string>('ALL');
  const [showMobileFilters, setShowMobileFilters] = useState(false);

  // Selected employee detail drawer
  const [selectedEmpSummary, setSelectedEmpSummary] = useState<EmployeeTrackingHealthSummary | null>(null);
  const [isDetailModalOpen, setIsDetailModalOpen] = useState(false);
  const [isResolvingAlert, setIsResolvingAlert] = useState(false);
  const [resolutionNotes, setResolutionNotes] = useState('');

  // 0. Subscribe directly to Team, Projects, Schedules & Today's Attendance
  useEffect(() => {
    if (!db) {
      setTeamLoaded(true);
      setLoading(false);
      return;
    }

    const todayStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    const activeEmail = (userAccess?.employeeEmail || userProfile?.email || auth?.currentUser?.email || '').toLowerCase();
    const scopeInput = {
      isAdmin: Boolean(isAdmin),
      userAccess: userAccess || (isManager ? { role: 'MANAGER' as const } : undefined),
      userProfile,
      authUid: auth?.currentUser?.uid,
      authEmail: activeEmail,
    };

    const unsubs: (() => void)[] = [];

    unsubs.push(onSnapshot(collection(db, isAdmin ? 'team' : 'team_directory'), (snap) => {
      setTeamList(snap.docs.map(d => ({ id: d.id, ...d.data() })));
      setTeamLoaded(true);
    }, (err) => {
      recordStructuredDiagnostic(classifyErpError(err, 'TrackingHealthMonitor', 'directory-stream'));
      console.error('TrackingMonitor directory subscription error:', err?.code);
      setTeamLoaded(true);
    }));

    unsubs.push(onSnapshot(collection(db, 'projects'), (snap) => {
      setProjectsList(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    }, (err) => {
      console.error('TrackingMonitor projects subscription error:', err?.code);
    }));

    const schQueries = buildScopedQueries(
      collection(db, 'schedules'),
      scopeInput,
      { emailField: 'technicianEmail', employeeIdField: 'technicianId', scopedLimit: 120, adminLimit: 250 }
    ).queries;
    const schMap = new Map<string, any>();
    schQueries.forEach(sq => {
      unsubs.push(onSnapshot(sq, (snap) => {
        snap.docs.forEach(d => schMap.set(d.id, { id: d.id, ...d.data() }));
        setSchedulesList(Array.from(schMap.values()));
      }, (err) => {
        recordStructuredDiagnostic(classifyErpError(err, 'TrackingHealthMonitor', 'schedules-stream'));
      }));
    });

    const attQueries = buildScopedQueries(
      collection(db, 'attendance'),
      scopeInput,
      { emailField: 'userEmail', extraConstraints: isAdmin ? [orderBy('timestamp', 'desc')] : undefined, adminLimit: 400, scopedLimit: 400 }
    ).queries;
    const attMap = new Map<string, any>();
    attQueries.forEach(aq => {
      unsubs.push(onSnapshot(aq, (snap) => {
        snap.docs.forEach(d => attMap.set(d.id, { id: d.id, ...d.data() }));
        const list = Array.from(attMap.values())
          .filter(att => {
            if (att.isCancelled || att.status === 'CANCELLED') return false;
            const attDate = att.date || (att.timestamp ? (parseTimestamp(att.timestamp)?.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }) || '') : '');
            return attDate === todayStr;
          })
          .sort((a, b) => (parseTimestamp(b.timestamp)?.getTime() || 0) - (parseTimestamp(a.timestamp)?.getTime() || 0));
        setAttendanceList(list);
      }, (err) => {
        recordStructuredDiagnostic(classifyErpError(err, 'TrackingHealthMonitor', 'attendance-stream'));
      }));
    });

    return () => {
      unsubs.forEach(u => u());
    };
  }, [isAdmin, isManager, userAccess, userProfile]);

  // 1. Subscribe to role-scoped heartbeats
  useEffect(() => {
    if (!db) return;
    const activeEmail = (userAccess?.employeeEmail || userProfile?.email || auth?.currentUser?.email || '').toLowerCase();
    const { queries } = buildScopedQueries(
      collection(db, 'tracking_heartbeats'),
      {
        isAdmin: Boolean(isAdmin),
        userAccess: userAccess || (isManager ? { role: 'MANAGER' as const } : undefined),
        userProfile,
        authUid: auth?.currentUser?.uid,
        authEmail: activeEmail,
      },
      { emailField: 'userEmail', extraConstraints: isAdmin ? [orderBy('timestamp', 'desc')] : undefined, adminLimit: 600, scopedLimit: 150 }
    );

    if (queries.length === 0) {
      setLoading(false);
      return;
    }

    const docsMap = new Map<string, any>();
    const unsubs = queries.map((hbQuery) =>
      onSnapshot(hbQuery, (snap) => {
        snap.docs.forEach((d) => docsMap.set(d.id, { id: d.id, ...d.data() }));
        const sorted = Array.from(docsMap.values()).sort(
          (a, b) => (parseTimestamp(b.timestamp)?.getTime() || 0) - (parseTimestamp(a.timestamp)?.getTime() || 0)
        );
        const map: Record<string, any> = {};
        sorted.forEach((data) => {
          const keys = [
            data.employeeId,
            data.employeeId ? String(data.employeeId).toLowerCase() : null,
            data.userId,
            data.userEmail?.toLowerCase(),
            data.id
          ].filter(Boolean) as string[];
          keys.forEach(k => {
            if (!map[k]) map[k] = data;
          });
        });
        setHeartbeats(map);
        setLastSyncAt(new Date());
        setLoading(false);
      }, (err) => {
        recordStructuredDiagnostic(classifyErpError(err, 'TrackingHealthMonitor', 'heartbeats-stream'));
        setLoading(false);
      })
    );

    return () => unsubs.forEach(u => u());
  }, [isAdmin, isManager, userAccess, userProfile]);

  // 2. Subscribe to role-scoped tracking integrity events
  useEffect(() => {
    if (!db) return;
    const activeEmail = (userAccess?.employeeEmail || userProfile?.email || auth?.currentUser?.email || '').toLowerCase();
    const { queries } = buildScopedQueries(
      collection(db, 'tracking_integrity_events'),
      {
        isAdmin: Boolean(isAdmin),
        userAccess: userAccess || (isManager ? { role: 'MANAGER' as const } : undefined),
        userProfile,
        authUid: auth?.currentUser?.uid,
        authEmail: activeEmail,
      },
      { emailField: 'userEmail', extraConstraints: isAdmin ? [orderBy('startTime', 'desc')] : undefined, adminLimit: 100, scopedLimit: 60 }
    );

    const perQueryEvents = queries.map(() => new Map<string, TrackingIntegrityEvent>());
    const unsubs = queries.map((eventsQuery, qIdx) =>
      onSnapshot(eventsQuery, (snap) => {
        const qMap = new Map<string, TrackingIntegrityEvent>();
        snap.docs.forEach(d => qMap.set(d.id, { id: d.id, ...d.data() } as TrackingIntegrityEvent));
        perQueryEvents[qIdx] = qMap;
        const merged = new Map<string, TrackingIntegrityEvent>();
        perQueryEvents.forEach((m) => m.forEach((val, key) => merged.set(key, val)));
        setIntegrityEvents(Array.from(merged.values()));
      }, (err) => {
        recordStructuredDiagnostic(classifyErpError(err, 'TrackingHealthMonitor', 'events-stream'));
      })
    );

    return () => unsubs.forEach(u => u());
  }, [isAdmin, isManager, userAccess, userProfile]);

  // 3. Subscribe to active Admin Alerts (Admin & Assigned Managers only per rules)
  useEffect(() => {
    if (!db || (!isAdmin && !isManager)) {
      setAdminAlerts([]);
      return;
    }
    const activeEmail = (userAccess?.employeeEmail || userProfile?.email || auth?.currentUser?.email || '').toLowerCase();
    const { queries } = buildScopedQueries(
      collection(db, 'admin_alerts'),
      {
        isAdmin: Boolean(isAdmin),
        userAccess: userAccess || (isManager ? { role: 'MANAGER' as const } : undefined),
        userProfile,
        authUid: auth?.currentUser?.uid,
        authEmail: activeEmail,
      },
      { emailField: 'employeeEmail', extraConstraints: isAdmin ? [where('status', 'in', ['ACTIVE', 'ACKNOWLEDGED'])] : undefined, adminLimit: 50, scopedLimit: 40 }
    );

    const map = new Map<string, TrackingAdminAlert>();
    const unsubs = queries.map((alertsQuery) =>
      onSnapshot(alertsQuery, (snap) => {
        snap.docs.forEach(d => {
          const data = d.data() as any;
          if (data.status === 'ACTIVE' || data.status === 'ACKNOWLEDGED') {
            map.set(d.id, { id: d.id, ...data } as TrackingAdminAlert);
          } else {
            map.delete(d.id);
          }
        });
        setAdminAlerts(Array.from(map.values()));
        setLastSyncAt(new Date());
      }, (err) => {
        recordStructuredDiagnostic(classifyErpError(err, 'TrackingHealthMonitor', 'admin-alerts-stream'));
      })
    );

    return () => unsubs.forEach(u => u());
  }, [isAdmin, isManager, userAccess, userProfile]);

  // 4. Subscribe to role-scoped Telemetry for coordinate fallback
  useEffect(() => {
    if (!db) return;
    const activeEmail = (userAccess?.employeeEmail || userProfile?.email || auth?.currentUser?.email || '').toLowerCase();
    const { queries } = buildScopedQueries(
      collection(db, 'telemetry'),
      {
        isAdmin: Boolean(isAdmin),
        userAccess: userAccess || (isManager ? { role: 'MANAGER' as const } : undefined),
        userProfile,
        authUid: auth?.currentUser?.uid,
        authEmail: activeEmail,
      },
      { emailField: 'userEmail', extraConstraints: isAdmin ? [orderBy('timestamp', 'desc')] : undefined, adminLimit: 800, scopedLimit: 250 }
    );

    const docsMap = new Map<string, any>();
    const unsubs = queries.map((telQuery) =>
      onSnapshot(telQuery, (snap) => {
        snap.docs.forEach((d) => docsMap.set(d.id, { id: d.id, ...d.data() }));
        const sorted = Array.from(docsMap.values()).sort(
          (a, b) => (parseTimestamp(b.timestamp)?.getTime() || 0) - (parseTimestamp(a.timestamp)?.getTime() || 0)
        );
        const map: Record<string, any> = {};
        sorted.forEach((data) => {
          const keys = [
            data.employeeId,
            data.employeeId ? String(data.employeeId).toLowerCase() : null,
            data.userId,
            data.userEmail?.toLowerCase(),
            data.id
          ].filter(Boolean) as string[];
          keys.forEach(k => {
            if (!map[k]) map[k] = data;
          });
        });
        setLatestTelemetry(map);
        setLastSyncAt(new Date());
      }, (err) => {
        recordStructuredDiagnostic(classifyErpError(err, 'TrackingHealthMonitor', 'telemetry-stream'));
      })
    );

    return () => unsubs.forEach(u => u());
  }, [isAdmin, isManager, userAccess, userProfile]);

  // Compute Comprehensive Employee Health Summaries
  const healthSummaries = useMemo<EmployeeTrackingHealthSummary[]>(() => {
    const todayStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    const now = nowTick;

    // Index today's latest attendance punch per employee
    const latestAttendanceByEmp: Record<string, any> = {};
    attendanceList.forEach((att: any) => {
      const matched = resolveEmployeeIdentity(att, teamList);
      const keys = [
        matched?.id,
        matched?.employeeId?.toLowerCase(),
        matched?.email?.toLowerCase(),
        att.employeeId ? String(att.employeeId).toLowerCase() : null,
        att.userEmail ? String(att.userEmail).toLowerCase() : null,
        att.userId,
        att.authUid
      ].filter(Boolean) as string[];
      keys.forEach(k => {
        if (!latestAttendanceByEmp[k]) {
          latestAttendanceByEmp[k] = att;
        }
      });
    });

    const summaries: EmployeeTrackingHealthSummary[] = teamList
      .filter((member: any) => {
        if (isEmployeeActiveForScheduling(member)) return true;
        const empIdL = String(member.employeeId || member.id || '').toLowerCase();
        const emailL = String(member.email || '').toLowerCase();
        return Boolean(
          (empIdL && (heartbeats[empIdL] || latestTelemetry[empIdL] || latestAttendanceByEmp[empIdL])) ||
          (member.id && (heartbeats[member.id] || latestTelemetry[member.id] || latestAttendanceByEmp[member.id])) ||
          (emailL && (heartbeats[emailL] || latestTelemetry[emailL] || latestAttendanceByEmp[emailL]))
        );
      })
      .map((member: any): EmployeeTrackingHealthSummary => {
      const empId = member.employeeId || member.id;
      const empIdLower = String(empId).toLowerCase();
      const emailLower = (member.email || '').toLowerCase();

      const hb =
        heartbeats[empId] ||
        heartbeats[empIdLower] ||
        (member.id && heartbeats[member.id]) ||
        (emailLower && heartbeats[emailLower]);

      const tel =
        latestTelemetry[empId] ||
        latestTelemetry[empIdLower] ||
        (member.id && latestTelemetry[member.id]) ||
        (emailLower && latestTelemetry[emailLower]);

      const att =
        latestAttendanceByEmp[member.id] ||
        (member.authUid && latestAttendanceByEmp[String(member.authUid)]) ||
        latestAttendanceByEmp[empIdLower] ||
        (emailLower && latestAttendanceByEmp[emailLower]);

      // Check shift (clocked in today OR scheduled today without completed punch-out)
      const shift = schedulesList.find((s: any) =>
        s.date === todayStr &&
        (s.technicianEmail?.toLowerCase() === emailLower || s.technicianId === member.id)
      );
      const project = shift ? projectsList.find((p: any) => p.id === shift.projectId) : null;
      const isClockedIn = att ? att.type === 'punch_in' : (tel && tel.type === 'punch_in');
      const hasPunchedOutToday = att?.type === 'punch_out';
      const isOnShift = Boolean(isClockedIn) || (!hasPunchedOutToday && !!shift);

      // Heartbeat & telemetry timestamps (fallback to today's punch location when morning telemetry scrolled out)
      const attDate = parseTimestamp(att?.timestamp);
      const attLoc = att?.location && isValidCoordinate(att.location.latitude, att.location.longitude) ? att.location : null;
      const hbDate = parseTimestamp(hb?.timestamp);
      const hbLocDate = parseTimestamp(hb?.lastValidLocationTime);
      const telDate = parseTimestamp(tel?.timestamp);

      const lastHeartbeatMs = hbDate ? hbDate.getTime() : null;
      const telMs = telDate ? telDate.getTime() : null;
      const hbLocMs = hbLocDate ? hbLocDate.getTime() : null;
      const attMs = attDate ? attDate.getTime() : null;
      const lastLocMs =
        telMs && hbLocMs
          ? Math.max(telMs, hbLocMs)
          : (telMs || hbLocMs || (attLoc ? attMs : null));

      // Match integrity events & admin alerts case-insensitively
      const matchesMember = (item: { employeeId?: string; userId?: string; authUid?: string; userEmail?: string; employeeEmail?: string }) => {
        const iEmp = (item.employeeId || '').toLowerCase();
        const iEmail = (item.userEmail || item.employeeEmail || '').toLowerCase();
        return (
          (iEmp && iEmp === empIdLower) ||
          (member.id && (item.userId === member.id || item.authUid === member.id)) ||
          (member.authUid && (item.userId === member.authUid || item.authUid === member.authUid)) ||
          (emailLower && iEmail && iEmail === emailLower)
        );
      };

      const empEvents = integrityEvents.filter(e => matchesMember(e));
      const openEvents = empEvents
        .filter(e => e.status === 'OPEN')
        .sort(
          (a, b) =>
            (parseTimestamp(b.startTime || b.detectionTime || b.createdAt)?.getTime() || 0) -
            (parseTimestamp(a.startTime || a.detectionTime || a.createdAt)?.getTime() || 0)
        );
      const latestOpenEvent = openEvents[0] || undefined;

      // Resolved location (fresher coordinate wins, falling back to attendance punch location)
      const loc =
        hb?.lastValidLocation && hbLocMs && (!telMs || hbLocMs >= telMs)
          ? hb.lastValidLocation
          : (tel?.location || hb?.lastValidLocation || attLoc || null);
      const hasValidLoc = Boolean(loc && isValidCoordinate(loc.latitude, loc.longitude));
      const newerLocDate =
        telMs && hbLocMs
          ? (telMs >= hbLocMs ? telDate : hbLocDate)
          : (telDate || hbLocDate || (attLoc ? attDate : null));

      const activeEvent =
        latestOpenEvent &&
        !isIntegrityEventSuperseded(latestOpenEvent, {
          todayStr,
          currentTimeMs: now,
          hb,
          hbTime: hbDate,
          telTime: newerLocDate,
          hasValidLocation: hasValidLoc,
        })
          ? latestOpenEvent
          : undefined;

      // Determine signals
      const gpsEnabled = hb ? hb.gpsEnabled !== false : (activeEvent?.eventType === 'GPS_DISABLED' ? false : true);
      const permissionStatus = hb ? hb.permissionStatus : 'FINE';
      const trackingServiceRunning = hb ? hb.trackingServiceRunning : (activeEvent?.eventType === 'TRACKING_SERVICE_STOPPED' ? false : true);
      const networkOnline = hb ? hb.networkOnline : true;

      const trackingStatus: TrackingIntegrityStatus = activeEvent
        ? (activeEvent.eventType as TrackingIntegrityStatus)
        : classifyTrackingStatus({
            isOnShift,
            gpsEnabled,
            permissionStatus: permissionStatus as any,
            trackingServiceRunning,
            networkOnline,
            lastLocationTimeMs: lastLocMs,
            lastHeartbeatTimeMs: lastHeartbeatMs,
            currentTimeMs: now
          });

      // Calculate current interruption duration
      let currentDurationMs = 0;
      if (activeEvent) {
        const start = parseTimestamp(activeEvent.startTime)?.getTime() || now;
        currentDurationMs = Math.max(0, now - start);
      }

      // Total shift interruptions duration
      const totalShiftDuration = empEvents.reduce((acc, curr) => acc + (curr.durationMs || 0), 0) + currentDurationMs;

      // Active alert count (ignore stale GPS alerts once device reports live healthy GPS)
      const activeAlertsForEmp = adminAlerts.filter(a => {
        if (!matchesMember(a) || a.status !== 'ACTIVE') return false;
        return !isIntegrityEventSuperseded(
          { eventType: a.alertType, startTime: a.createdAt },
          {
            todayStr,
            currentTimeMs: now,
            hb,
            hbTime: hbDate,
            telTime: newerLocDate,
            hasValidLocation: hasValidLoc,
          }
        );
      });

      const gpsStatus: 'ENABLED' | 'DISABLED' | 'UNKNOWN' = gpsEnabled ? 'ENABLED' : 'DISABLED';
      const resolvedPermStatus: 'GRANTED' | 'RESTRICTED' | 'REVOKED' =
        permissionStatus === 'REVOKED' || permissionStatus === 'RESTRICTED'
          ? 'REVOKED'
          : (permissionStatus === 'BACKGROUND' ? 'GRANTED' : 'RESTRICTED');
      const resolvedDeviceStatus: 'ONLINE' | 'OFFLINE' | 'STALE' = networkOnline
        ? (lastHeartbeatMs && (now - lastHeartbeatMs > INTEGRITY_THRESHOLDS.STALE_HEARTBEAT_WARNING_MS) ? 'STALE' : 'ONLINE')
        : 'OFFLINE';

      return {
        employeeId: empId,
        userId: member.id,
        name: member.name || 'Unnamed Employee',
        email: member.email || '',
        department: member.department || 'Operations',
        designation: member.designation || member.role || 'Field Engineer',
        assignedSite: project?.name || shift?.site || member.branch || 'Headquarters',
        shiftName: shift ? `${shift.startTime || '09:00'} - ${shift.endTime || '18:00'}` : (isClockedIn ? 'Clocked In Today' : 'Off Shift'),
        shiftId: shift?.id,
        isOnShift,
        trackingStatus,
        gpsStatus,
        permissionStatus: resolvedPermStatus,
        deviceStatus: resolvedDeviceStatus,
        lastGpsUpdate: lastLocMs ? new Date(lastLocMs).toISOString() : null,
        lastHeartbeat: lastHeartbeatMs ? new Date(lastHeartbeatMs).toISOString() : null,
        lastKnownLocation: loc,
        activeInterruption: activeEvent || null,
        currentInterruptionDurationMs: currentDurationMs,
        totalShiftInterruptionDurationMs: totalShiftDuration,
        shiftInterruptionCount: empEvents.length,
        activeAlertCount: activeAlertsForEmp.length,
        batteryLevel: hb?.batteryLevel !== undefined && hb?.batteryLevel !== -1 ? hb.batteryLevel : undefined
      };
    });

    // Prioritize critical issues & alerts first, then on-shift staff, then alphabetical
    const severityRank = (s: EmployeeTrackingHealthSummary) => {
      if (s.activeAlertCount > 0 || s.trackingStatus === 'GPS_DISABLED') return 0;
      if (s.trackingStatus === 'PERMISSION_REVOKED' || s.trackingStatus === 'TRACKING_INTERRUPTED') return 1;
      if (s.trackingStatus === 'HEARTBEAT_STALE' || s.trackingStatus === 'LOCATION_UNAVAILABLE') return 2;
      if (s.isOnShift) return 3;
      return 4;
    };

    return summaries.sort((a, b) => {
      const diff = severityRank(a) - severityRank(b);
      if (diff !== 0) return diff;
      return a.name.localeCompare(b.name);
    });
  }, [teamList, heartbeats, latestTelemetry, attendanceList, integrityEvents, adminAlerts, schedulesList, projectsList, nowTick]);

  // High-Level Metrics
  const metrics = useMemo(() => {
    const totalOnShift = healthSummaries.filter(s => s.isOnShift).length;
    const active = healthSummaries.filter(s => s.isOnShift && s.trackingStatus === 'ACTIVE').length;
    const gpsDisabled = healthSummaries.filter(s => s.trackingStatus === 'GPS_DISABLED').length;
    const permissionIssues = healthSummaries.filter(s => s.trackingStatus === 'PERMISSION_REVOKED').length;
    const interrupted = healthSummaries.filter(s => s.trackingStatus === 'TRACKING_INTERRUPTED' || s.trackingStatus === 'LOCATION_UNAVAILABLE').length;
    const offline = healthSummaries.filter(s => s.deviceStatus === 'OFFLINE' || s.trackingStatus === 'DEVICE_OFFLINE').length;
    const staleHeartbeat = healthSummaries.filter(s => s.deviceStatus === 'STALE' || s.trackingStatus === 'HEARTBEAT_STALE').length;
    const restored = healthSummaries.filter(s => s.trackingStatus === 'RESTORED').length;
    const criticalAlerts = adminAlerts.filter(a => a.severity === 'CRITICAL' && a.status === 'ACTIVE').length;

    return {
      totalOnShift,
      active,
      gpsDisabled,
      permissionIssues,
      interrupted,
      offline,
      staleHeartbeat,
      restored,
      criticalAlerts
    };
  }, [healthSummaries, adminAlerts]);

  // Distinct Departments and Sites for filters
  const departments = useMemo(() => {
    const set = new Set<string>();
    teamList.forEach((m: any) => { if (m.department) set.add(m.department); });
    return Array.from(set);
  }, [teamList]);

  const sites = useMemo(() => {
    const set = new Set<string>();
    projectsList.forEach((p: any) => { if (p.name) set.add(p.name); });
    return Array.from(set);
  }, [projectsList]);

  // Filtered Summaries
  const filteredSummaries = useMemo(() => {
    return healthSummaries.filter(s => {
      // 1. Search Query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchName = s.name.toLowerCase().includes(q);
        const matchId = s.employeeId.toLowerCase().includes(q);
        const matchDept = s.department.toLowerCase().includes(q);
        const matchRole = s.designation.toLowerCase().includes(q);
        const matchSite = s.assignedSite.toLowerCase().includes(q);
        if (!matchName && !matchId && !matchDept && !matchRole && !matchSite) return false;
      }

      // 2. Status Filter
      if (statusFilter !== 'ALL') {
        if (statusFilter === 'INTERRUPTED_GROUP') {
          if (
            s.trackingStatus !== 'TRACKING_INTERRUPTED' &&
            s.trackingStatus !== 'LOCATION_UNAVAILABLE'
          ) {
            return false;
          }
        } else if (s.trackingStatus !== statusFilter) {
          return false;
        }
      }

      // 3. Dept Filter
      if (deptFilter !== 'ALL' && s.department !== deptFilter) return false;

      // 4. Site Filter
      if (siteFilter !== 'ALL' && s.assignedSite !== siteFilter) return false;

      return true;
    });
  }, [healthSummaries, searchQuery, statusFilter, deptFilter, siteFilter]);

  const attentionItems = useMemo(
    () => deriveAttentionItems(adminAlerts, healthSummaries),
    [adminAlerts, healthSummaries]
  );

  const quickCounts = useMemo(
    () => getQuickFilterCounts(healthSummaries),
    [healthSummaries]
  );

  const hasActiveFilters = Boolean(
    searchQuery.trim() || statusFilter !== 'ALL' || deptFilter !== 'ALL' || siteFilter !== 'ALL'
  );

  const activeFilterBadgeCount =
    (statusFilter !== 'ALL' ? 1 : 0) +
    (deptFilter !== 'ALL' ? 1 : 0) +
    (siteFilter !== 'ALL' ? 1 : 0);

  const clearAllFilters = useCallback(() => {
    setSearchQuery('');
    setStatusFilter('ALL');
    setDeptFilter('ALL');
    setSiteFilter('ALL');
  }, []);

  const toggleStatusFilter = useCallback((next: string) => {
    setStatusFilter((prev) => (prev === next ? 'ALL' : next));
  }, []);

  const openEmployeeDrawer = useCallback((emp: EmployeeTrackingHealthSummary) => {
    setSelectedEmpSummary(emp);
    setIsResolvingAlert(false);
    setResolutionNotes('');
    setIsDetailModalOpen(true);
  }, []);

  const activeDrawerEmployee = useMemo(() => {
    if (!selectedEmpSummary) return null;
    return (
      healthSummaries.find((s) => s.employeeId === selectedEmpSummary.employeeId) ||
      selectedEmpSummary
    );
  }, [healthSummaries, selectedEmpSummary]);

  // Acknowledge Admin Alert
  const handleAcknowledgeAlert = useCallback(async (alertId: string) => {
    if (!db) return;
    try {
      await updateDoc(doc(db, 'admin_alerts', alertId), {
        status: 'ACKNOWLEDGED',
        acknowledgedAt: new Date().toISOString(),
        acknowledgedBy: userProfile?.id || 'admin',
        acknowledgedByName: userProfile?.name || 'Administrator'
      });
    } catch (err) {
      console.error('Failed to acknowledge alert:', err);
    }
  }, [userProfile]);

  // Resolve Admin Alert
  const handleResolveAlert = useCallback(async (alertId: string) => {
    if (!db) return;
    try {
      await updateDoc(doc(db, 'admin_alerts', alertId), {
        status: 'RESOLVED',
        resolvedAt: new Date().toISOString(),
        resolvedBy: userProfile?.id || 'admin',
        resolvedByName: userProfile?.name || 'Administrator',
        resolutionNotes: resolutionNotes || 'Resolved by administrator.'
      });
      setIsResolvingAlert(false);
      setResolutionNotes('');
    } catch (err) {
      console.error('Failed to resolve alert:', err);
    }
  }, [resolutionNotes, userProfile]);

  const handleInspectAttentionItem = useCallback((item: AttentionItem) => {
    if (item.summary) {
      openEmployeeDrawer(item.summary);
      return;
    }

    const alert = item.alertRecord;
    const rawAlert = alert as (TrackingAdminAlert & { userId?: string; userEmail?: string; siteName?: string; timestamp?: string }) | undefined;
    const fallbackEmpId = item.employeeId || alert?.employeeId || rawAlert?.userId || item.id;
    const fallbackStatus: TrackingIntegrityStatus =
      item.filterStatus && item.filterStatus !== 'ALL' ? item.filterStatus : 'GPS_DISABLED';
    const synthesizedSummary: EmployeeTrackingHealthSummary = {
      employeeId: fallbackEmpId,
      userId: rawAlert?.userId,
      name: item.employeeName || alert?.employeeName || 'Employee',
      email: rawAlert?.userEmail || alert?.employeeEmail || '',
      department: alert?.department || 'Operations',
      designation: alert?.designation || 'Field Staff',
      assignedSite: rawAlert?.siteName || alert?.assignedSite || 'Headquarters',
      shiftName: 'Alert Record',
      isOnShift: true,
      trackingStatus: fallbackStatus,
      gpsStatus: fallbackStatus === 'GPS_DISABLED' ? 'DISABLED' : 'UNKNOWN',
      permissionStatus: fallbackStatus === 'PERMISSION_REVOKED' ? 'REVOKED' : 'RESTRICTED',
      deviceStatus: fallbackStatus === 'DEVICE_OFFLINE' ? 'OFFLINE' : 'ONLINE',
      lastGpsUpdate: null,
      lastHeartbeat: typeof alert?.createdAt === 'string' ? alert.createdAt : (rawAlert?.timestamp || null),
      lastKnownLocation: alert?.lastValidLocation || null,
      activeInterruption: null,
      currentInterruptionDurationMs: alert?.interruptionDurationMs || 0,
      totalShiftInterruptionDurationMs: alert?.interruptionDurationMs || 0,
      shiftInterruptionCount: 0,
      activeAlertCount: alert ? 1 : 0
    };
    openEmployeeDrawer(synthesizedSummary);
  }, [openEmployeeDrawer]);

  const handleFilterAttentionItem = useCallback((item: AttentionItem) => {
    const targetStatus = item.filterStatus;
    const matchingCount = healthSummaries.filter((s) => s.trackingStatus === targetStatus).length;

    if (matchingCount > 0) {
      setSearchQuery('');
      setDeptFilter('ALL');
      setSiteFilter('ALL');
      setStatusFilter(targetStatus);
    } else {
      // Fallback for stale/unresolved alerts whose live telemetry has recovered:
      // show matching employee records instead of an empty 0-row filtered table.
      setStatusFilter('ALL');
      setDeptFilter('ALL');
      setSiteFilter('ALL');
      setSearchQuery(item.employeeId || item.employeeName || '');
    }
  }, [healthSummaries]);

  const quickFilterTabs: Array<{ key: TrackingIntegrityStatus | 'ALL'; label: string; count: number }> = [
    { key: 'ALL', label: 'All', count: quickCounts.ALL },
    { key: 'ACTIVE', label: 'Healthy', count: quickCounts.ACTIVE },
    { key: 'GPS_DISABLED', label: 'GPS Disabled', count: quickCounts.GPS_DISABLED },
    { key: 'TRACKING_INTERRUPTED', label: 'Interrupted', count: quickCounts.TRACKING_INTERRUPTED },
    { key: 'LOCATION_UNAVAILABLE', label: 'No GPS Fix', count: quickCounts.LOCATION_UNAVAILABLE },
    { key: 'DEVICE_OFFLINE', label: 'Offline', count: quickCounts.DEVICE_OFFLINE },
    { key: 'HEARTBEAT_STALE', label: 'Stale', count: quickCounts.HEARTBEAT_STALE },
    { key: 'PERMISSION_REVOKED', label: 'Permission Issues', count: quickCounts.PERMISSION_REVOKED }
  ];

  const primaryKpis = [
    {
      key: 'ALL',
      label: 'On Shift',
      value: metrics.totalOnShift,
      subtitle: 'Scheduled or clocked in',
      icon: Users,
      accent: 'border-cyan-500/25 bg-[#0b1324] hover:border-cyan-500/45',
      valueClass: 'text-white',
      iconClass: 'text-cyan-400 bg-cyan-500/10 border-cyan-500/25'
    },
    {
      key: 'ACTIVE',
      label: 'Actively Tracked',
      value: metrics.active,
      subtitle: 'GPS & heartbeat healthy',
      icon: Radio,
      accent: 'border-emerald-500/25 bg-[#091718] hover:border-emerald-500/45',
      valueClass: 'text-emerald-400',
      iconClass: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/25'
    },
    {
      key: 'GPS_DISABLED',
      label: 'GPS Disabled',
      value: metrics.gpsDisabled,
      subtitle: 'Location Services OFF',
      icon: AlertOctagon,
      accent: 'border-rose-500/30 bg-[#180d16] hover:border-rose-500/50',
      valueClass: 'text-rose-400',
      iconClass: 'text-rose-400 bg-rose-500/10 border-rose-500/25'
    },
    {
      key: 'INTERRUPTED_GROUP',
      label: 'Interrupted',
      value: metrics.interrupted,
      subtitle: 'Service or signal lost',
      icon: AlertTriangle,
      accent: 'border-amber-500/30 bg-[#17120c] hover:border-amber-500/50',
      valueClass: 'text-amber-400',
      iconClass: 'text-amber-400 bg-amber-500/10 border-amber-500/25'
    }
  ];

  const secondaryMetrics = [
    {
      key: 'PERMISSION_REVOKED',
      label: 'Permission Issues',
      value: metrics.permissionIssues,
      icon: ShieldAlert,
      colorClass: 'text-amber-300',
      clickable: true
    },
    {
      key: 'DEVICE_OFFLINE',
      label: 'Offline Devices',
      value: metrics.offline,
      icon: WifiOff,
      colorClass: 'text-slate-300',
      clickable: true
    },
    {
      key: 'HEARTBEAT_STALE',
      label: 'Stale Heartbeat',
      value: metrics.staleHeartbeat,
      icon: Clock,
      colorClass: 'text-amber-300',
      clickable: true
    },
    {
      key: 'RESTORED',
      label: 'Restored',
      value: metrics.restored,
      icon: CheckCircle2,
      colorClass: 'text-cyan-300',
      clickable: true
    },
    {
      key: 'ALERTS',
      label: 'Unresolved Alerts',
      value: adminAlerts.length,
      icon: Bell,
      colorClass: adminAlerts.length > 0 ? 'text-rose-400' : 'text-slate-300',
      clickable: false
    }
  ];

  return (
    <div className="w-full shrink-0 bg-[#050811] text-slate-100 px-3 pt-4 pb-20 sm:px-5 sm:pt-5 sm:pb-12 lg:px-6 rounded-2xl">
      {/* 1. Command Center Header */}
      <header className="flex flex-col lg:flex-row lg:items-center justify-between gap-3.5 pb-4 mb-5 border-b border-slate-800/80">
        <div className="flex items-start sm:items-center gap-3 min-w-0">
          <div className="p-2.5 rounded-xl bg-cyan-500/10 text-cyan-400 border border-cyan-500/25 shrink-0">
            <Shield className="w-5 h-5 sm:w-6 sm:h-6" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg sm:text-xl font-bold tracking-tight text-white">
                Tracking Health Center
              </h1>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-mono font-semibold uppercase tracking-wider bg-emerald-500/10 text-emerald-300 border border-emerald-500/25">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                LIVE MONITORING
              </span>
            </div>
            <p className="text-xs sm:text-[13px] text-slate-400 mt-0.5">
              Workforce location, device health &amp; compliance monitoring
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 shrink-0">
          {lastSyncAt && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0b1220] border border-slate-800 text-[11px] font-mono text-slate-400">
              <Clock className="w-3.5 h-3.5 text-cyan-400" />
              Updated {lastSyncAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
            </span>
          )}

          <button
            type="button"
            onClick={() => {
              setNowTick(Date.now());
              setLastSyncAt(new Date());
            }}
            title="Re-evaluate telemetry freshness"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0b1220] border border-slate-800 hover:border-slate-700 text-[11px] font-medium text-slate-300 transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5 text-cyan-400" />
            <span className="hidden sm:inline">Refresh</span>
          </button>

          {adminAlerts.length > 0 ? (
            <a
              href="#requires-attention"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-500/12 border border-rose-500/30 text-rose-300 text-xs font-semibold hover:bg-rose-500/20 transition-colors"
            >
              <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
              <span>
                {adminAlerts.length} Unresolved Alert{adminAlerts.length > 1 ? 's' : ''}
              </span>
            </a>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-emerald-300 text-xs font-semibold">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span>Compliant</span>
            </span>
          )}
        </div>
      </header>

      {/* 2. KPI Hierarchy: 4 Primary + 5 Secondary */}
      <section aria-label="Primary tracking metrics" className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-3">
        {primaryKpis.map((card) => {
          const Icon = card.icon;
          const isSelected = card.key !== 'ALL' && statusFilter === card.key;
          return (
            <button
              key={card.key}
              type="button"
              onClick={() => (card.key === 'ALL' ? setStatusFilter('ALL') : toggleStatusFilter(card.key))}
              className={`text-left p-3.5 sm:p-4 rounded-xl border transition-colors cursor-pointer flex flex-col justify-between ${
                card.accent
              } ${isSelected ? 'ring-1 ring-cyan-400/70' : ''}`}
            >
              <div className="flex items-center justify-between gap-2 mb-2.5">
                <span className="text-[11px] sm:text-xs font-semibold uppercase tracking-wider text-slate-300 truncate">
                  {card.label}
                </span>
                <span className={`p-1.5 rounded-lg border shrink-0 ${card.iconClass}`}>
                  <Icon className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                </span>
              </div>
              <div className={`text-2xl sm:text-3xl font-bold font-mono tracking-tight ${card.valueClass}`}>
                {card.value}
              </div>
              <div className="text-[11px] text-slate-400 mt-1 truncate">{card.subtitle}</div>
            </button>
          );
        })}
      </section>

      <section aria-label="Secondary compliance metrics" className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 mb-5">
        {secondaryMetrics.map((item) => {
          const Icon = item.icon;
          const isSelected = item.clickable && statusFilter === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => {
                if (item.clickable) {
                  toggleStatusFilter(item.key);
                } else {
                  document.getElementById('requires-attention')?.scrollIntoView({ behavior: 'smooth' });
                }
              }}
              className={`text-left px-3 py-2.5 rounded-xl bg-[#0b1220] border transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                isSelected ? 'border-cyan-400/60 bg-[#0e192d]' : 'border-slate-800/85 hover:border-slate-700'
              } ${item.key === 'ALERTS' ? 'col-span-2 sm:col-span-1' : ''}`}
            >
              <div className="min-w-0">
                <div className="text-[11px] text-slate-400 truncate">{item.label}</div>
                <div className={`text-base sm:text-lg font-bold font-mono mt-0.5 ${item.colorClass}`}>
                  {item.value}
                </div>
              </div>
              <Icon className={`w-4 h-4 shrink-0 opacity-80 ${item.colorClass}`} />
            </button>
          );
        })}
      </section>

      {/* 3. Alert Command Center */}
      <div id="requires-attention" className="shrink-0">
        <AlertCommandCenter
          items={attentionItems}
          unresolvedCount={adminAlerts.length}
          onInspectItem={handleInspectAttentionItem}
          onFilterByItem={handleFilterAttentionItem}
          onResolveAlertDirect={handleResolveAlert}
        />
      </div>

      {/* 4. Search, Filters & Quick Status Chips */}
      <section aria-label="Filters" className="rounded-xl bg-[#0b1220] border border-slate-800/90 p-3 sm:p-4 mb-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center gap-2.5">
          {/* Search Bar */}
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search employee, ID, department, role, or site..."
              className="w-full h-10 bg-slate-950/90 border border-slate-800 rounded-xl pl-9 pr-20 text-xs sm:text-[13px] text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500/60"
            />
            <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1.5">
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-900 text-slate-400 border border-slate-800">
                {filteredSummaries.length}/{healthSummaries.length}
              </span>
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-slate-800"
                  aria-label="Clear search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Mobile Filters Trigger */}
          <div className="flex items-center gap-2 lg:hidden">
            <button
              type="button"
              onClick={() => setShowMobileFilters(true)}
              className="flex-1 h-10 px-3 rounded-xl bg-slate-900 border border-slate-800 text-xs font-semibold text-slate-200 flex items-center justify-center gap-2 hover:bg-slate-800 transition-colors"
            >
              <Filter className="w-3.5 h-3.5 text-cyan-400" />
              <span>Filters</span>
              {activeFilterBadgeCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full text-[10px] font-mono bg-cyan-500/20 text-cyan-300 border border-cyan-500/30">
                  {activeFilterBadgeCount}
                </span>
              )}
            </button>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="h-10 px-3 rounded-xl bg-slate-900 border border-slate-800 text-xs font-semibold text-slate-300 hover:text-white hover:bg-slate-800 flex items-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset
              </button>
            )}
          </div>

          {/* Desktop Dropdowns */}
          <div className="hidden lg:flex items-center gap-2 shrink-0">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter by tracking status"
              className="h-10 min-w-[155px] bg-slate-950/90 border border-slate-800 rounded-xl px-3 text-xs text-slate-200 focus:outline-none focus:border-cyan-500/60"
            >
              <option value="ALL">All Statuses</option>
              <option value="ACTIVE">Healthy (Active)</option>
              <option value="GPS_DISABLED">GPS Disabled</option>
              <option value="PERMISSION_REVOKED">Permission Issues</option>
              <option value="INTERRUPTED_GROUP">Interrupted / No GPS Fix</option>
              <option value="TRACKING_INTERRUPTED">Interrupted Only</option>
              <option value="LOCATION_UNAVAILABLE">No GPS Fix Only</option>
              <option value="HEARTBEAT_STALE">Stale Heartbeat</option>
              <option value="DEVICE_OFFLINE">Offline</option>
              <option value="RESTORED">Restored</option>
            </select>

            {departments.length > 0 && (
              <select
                value={deptFilter}
                onChange={(e) => setDeptFilter(e.target.value)}
                aria-label="Filter by department"
                className="h-10 min-w-[140px] max-w-[180px] bg-slate-950/90 border border-slate-800 rounded-xl px-3 text-xs text-slate-200 focus:outline-none focus:border-cyan-500/60"
              >
                <option value="ALL">All Departments</option>
                {departments.map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
            )}

            {sites.length > 0 && (
              <select
                value={siteFilter}
                onChange={(e) => setSiteFilter(e.target.value)}
                aria-label="Filter by site"
                className="h-10 min-w-[140px] max-w-[190px] bg-slate-950/90 border border-slate-800 rounded-xl px-3 text-xs text-slate-200 focus:outline-none focus:border-cyan-500/60"
              >
                <option value="ALL">All Sites</option>
                {sites.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            )}

            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="h-10 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-semibold text-slate-300 flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5 text-cyan-400" />
                Clear
              </button>
            )}
          </div>
        </div>

        {/* Horizontal Quick Filter Chips */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
          {quickFilterTabs.map((tab) => {
            const active = statusFilter === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setStatusFilter(tab.key)}
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border whitespace-nowrap transition-colors cursor-pointer flex items-center gap-1.5 shrink-0 ${
                  active
                    ? 'bg-cyan-500/15 text-cyan-300 border-cyan-500/40'
                    : 'bg-slate-950/70 text-slate-400 border-slate-800 hover:text-slate-200 hover:border-slate-700'
                }`}
              >
                <span>{tab.label}</span>
                <span className={`font-mono text-[10px] px-1.5 py-0.2 rounded ${
                  active ? 'bg-cyan-500/20 text-cyan-200' : 'bg-slate-900 text-slate-500'
                }`}>
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* 5. Workforce Monitoring List (Loading / Empty / Desktop Table / Mobile Cards) */}
      {!teamLoaded && loading ? (
        <div className="rounded-xl bg-[#0b1220] border border-slate-800/90 py-14 px-4 text-center">
          <div className="w-7 h-7 mx-auto mb-3 rounded-full border-2 border-cyan-500/30 border-t-cyan-400 animate-spin" />
          <p className="text-sm font-semibold text-slate-200">Synchronizing workforce tracking telemetry...</p>
          <p className="text-xs text-slate-500 mt-1">Connecting to live Firestore attendance &amp; heartbeat streams</p>
        </div>
      ) : healthSummaries.length === 0 ? (
        <div className="rounded-xl bg-[#0b1220] border border-slate-800/90 py-14 px-4 text-center">
          <ShieldAlert className="w-9 h-9 mx-auto mb-2.5 text-slate-600" />
          <p className="text-sm font-semibold text-slate-300">No active workforce directory records available</p>
          <p className="text-xs text-slate-500 mt-1">Employees will appear here automatically once synced from the team directory.</p>
        </div>
      ) : filteredSummaries.length === 0 ? (
        <div className="rounded-xl bg-[#0b1220] border border-slate-800/90 py-12 px-4 text-center space-y-3">
          <Search className="w-8 h-8 mx-auto text-slate-600" />
          <div>
            <p className="text-sm font-semibold text-slate-200">No employees match current filters</p>
            <p className="text-xs text-slate-500 mt-1">Adjust your search terms or clear status/site filters to inspect all employees.</p>
          </div>
          <button
            type="button"
            onClick={clearAllFilters}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/30 text-xs font-semibold text-cyan-300 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Filters
          </button>
        </div>
      ) : (
        <>
          {/* Desktop Employee Monitoring Table */}
          <div className="hidden lg:block shrink-0 rounded-xl bg-[#0b1220] border border-slate-800/90 shadow-sm">
            <div className="overflow-x-auto rounded-xl">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#0e1628] border-b border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    <th className="py-3 px-4">Employee</th>
                    <th className="py-3 px-3">Dept &amp; Site</th>
                    <th className="py-3 px-3">Tracking Status</th>
                    <th className="py-3 px-3">GPS &amp; Permission</th>
                    <th className="py-3 px-3">Last GPS</th>
                    <th className="py-3 px-3">Last Heartbeat</th>
                    <th className="py-3 px-3">Interruption</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70 text-xs text-slate-300">
                  {filteredSummaries.map((emp) => {
                    const statusMeta = getTrackingStatusPresentation(emp.trackingStatus);
                    const gpsTs = formatTimestampShort(emp.lastGpsUpdate);
                    const hbTs = formatTimestampShort(emp.lastHeartbeat);

                    return (
                      <tr
                        key={emp.employeeId}
                        className={`hover:bg-slate-800/35 transition-colors ${
                          emp.trackingStatus === 'GPS_DISABLED' ? 'bg-rose-950/10' : ''
                        }`}
                      >
                        {/* Employee */}
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="w-8 h-8 rounded-full bg-slate-800 border border-slate-700 flex items-center justify-center font-bold text-cyan-400 text-xs shrink-0">
                              {emp.name.slice(0, 2).toUpperCase()}
                            </div>
                            <div className="min-w-0">
                              <div className="font-semibold text-slate-100 flex items-center gap-1.5">
                                <span className="truncate max-w-[180px]">{emp.name}</span>
                                {emp.activeAlertCount > 0 && (
                                  <span
                                    className="w-2 h-2 rounded-full bg-rose-500 shrink-0"
                                    title={`${emp.activeAlertCount} unresolved alert(s)`}
                                  />
                                )}
                              </div>
                              <div className="text-[11px] text-slate-500 font-mono">{emp.employeeId}</div>
                            </div>
                          </div>
                        </td>

                        {/* Dept & Site */}
                        <td className="py-3 px-3">
                          <div className="text-slate-200 font-medium truncate max-w-[190px]">
                            {emp.department} <span className="text-slate-500">•</span>{' '}
                            <span className="text-slate-400 font-normal">{emp.designation}</span>
                          </div>
                          <div className="text-[11px] text-slate-400 flex items-center gap-1 mt-0.5 truncate max-w-[190px]">
                            <MapPin className="w-3 h-3 text-cyan-400 shrink-0" />
                            <span className="truncate">{emp.assignedSite}</span>
                            <span className="text-slate-600">•</span>
                            <span className="text-slate-500 shrink-0">{emp.shiftName}</span>
                          </div>
                        </td>

                        {/* Tracking Status */}
                        <td className="py-3 px-3 whitespace-nowrap">
                          <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border ${statusMeta.pillClass}`}>
                            <span className={`w-1.5 h-1.5 rounded-full ${statusMeta.dotClass}`} />
                            {statusMeta.label}
                          </span>
                        </td>

                        {/* GPS & Permission */}
                        <td className="py-3 px-3 whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            <span className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold border ${
                              emp.gpsStatus === 'ENABLED'
                                ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25'
                                : 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                            }`}>
                              GPS: {emp.gpsStatus}
                            </span>
                            <span className={`px-1.5 py-0.5 rounded text-[10px] font-mono border ${
                              emp.permissionStatus === 'GRANTED'
                                ? 'bg-slate-900 text-cyan-300 border-slate-700'
                                : emp.permissionStatus === 'REVOKED'
                                ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                                : 'bg-amber-500/12 text-amber-300 border-amber-500/25'
                            }`}>
                              {emp.permissionStatus}
                            </span>
                          </div>
                        </td>

                        {/* Last GPS Update */}
                        <td className="py-3 px-3 whitespace-nowrap">
                          {gpsTs ? (
                            <div>
                              <div className="text-slate-200 font-mono text-[11px]">{gpsTs.time}</div>
                              <div className="text-[10px] text-slate-500">{gpsTs.date}</div>
                            </div>
                          ) : (
                            <span className="text-slate-600 font-mono text-[11px]">No GPS fix</span>
                          )}
                        </td>

                        {/* Last Heartbeat */}
                        <td className="py-3 px-3 whitespace-nowrap">
                          {hbTs ? (
                            <div>
                              <div className="text-slate-200 font-mono text-[11px]">{hbTs.time}</div>
                              <div className="flex items-center gap-1 text-[10px] text-slate-500">
                                {emp.batteryLevel !== undefined && (
                                  <span className="inline-flex items-center gap-0.5">
                                    <Battery className="w-2.5 h-2.5 text-cyan-400" />
                                    {emp.batteryLevel}%
                                  </span>
                                )}
                                <span>•</span>
                                <span>{emp.deviceStatus}</span>
                              </div>
                            </div>
                          ) : (
                            <span className="text-slate-600 font-mono text-[11px]">No heartbeat</span>
                          )}
                        </td>

                        {/* Interruption */}
                        <td className="py-3 px-3 whitespace-nowrap">
                          {emp.currentInterruptionDurationMs && emp.currentInterruptionDurationMs > 0 ? (
                            <span className="text-rose-400 font-mono font-semibold text-[11px]">
                              {formatDurationCompact(emp.currentInterruptionDurationMs)} (Active)
                            </span>
                          ) : emp.totalShiftInterruptionDurationMs && emp.totalShiftInterruptionDurationMs > 0 ? (
                            <span className="text-amber-300 font-mono text-[11px]">
                              {formatDurationCompact(emp.totalShiftInterruptionDurationMs)} total
                            </span>
                          ) : (
                            <span className="text-slate-500 text-[11px]">None</span>
                          )}
                        </td>

                        {/* Actions */}
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {emp.lastKnownLocation?.latitude != null && emp.lastKnownLocation?.longitude != null && (
                              <a
                                href={`https://www.google.com/maps/search/?api=1&query=${emp.lastKnownLocation.latitude},${emp.lastKnownLocation.longitude}`}
                                target="_blank"
                                rel="noreferrer"
                                className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-cyan-400 hover:text-cyan-300 border border-slate-700/80 transition-colors"
                                title="Open last known coordinates in Google Maps"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                              </a>
                            )}
                            <button
                              type="button"
                              onClick={() => openEmployeeDrawer(emp)}
                              className="px-2.5 py-1.5 rounded-lg bg-cyan-500/12 hover:bg-cyan-500/20 text-cyan-300 border border-cyan-500/30 text-xs font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              Details
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile & Tablet Employee Monitoring Cards */}
          <div className="lg:hidden space-y-2.5">
            {filteredSummaries.map((emp) => {
              const statusMeta = getTrackingStatusPresentation(emp.trackingStatus);
              const gpsTs = formatTimestampShort(emp.lastGpsUpdate);
              const hbTs = formatTimestampShort(emp.lastHeartbeat);

              return (
                <article
                  key={emp.employeeId}
                  className={`scroll-list-item rounded-xl bg-[#0b1220] border p-3.5 space-y-3 ${
                    emp.trackingStatus === 'GPS_DISABLED' ? 'border-rose-500/35' : 'border-slate-800/90'
                  }`}
                >
                  {/* Card Top Row */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-9 h-9 rounded-full bg-slate-800 border border-slate-700 flex items-center justify-center font-bold text-cyan-400 text-xs shrink-0">
                        {emp.name.slice(0, 2).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-white truncate flex items-center gap-1.5">
                          <span className="truncate">{emp.name}</span>
                          {emp.activeAlertCount > 0 && (
                            <span className="w-2 h-2 rounded-full bg-rose-500 shrink-0" />
                          )}
                        </div>
                        <div className="text-[11px] font-mono text-slate-400 truncate">
                          {emp.employeeId} • {emp.department}
                        </div>
                      </div>
                    </div>

                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border shrink-0 ${statusMeta.pillClass}`}>
                      <span className={`w-1.5 h-1.5 rounded-full ${statusMeta.dotClass}`} />
                      {statusMeta.label}
                    </span>
                  </div>

                  {/* Site / Shift */}
                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400 bg-slate-950/70 border border-slate-800/80 rounded-lg px-2.5 py-1.5">
                    <span className="flex items-center gap-1 min-w-0 truncate">
                      <MapPin className="w-3 h-3 text-cyan-400 shrink-0" />
                      <span className="truncate text-slate-300">{emp.assignedSite}</span>
                    </span>
                    <span className="text-slate-500 shrink-0">{emp.shiftName}</span>
                  </div>

                  {/* Diagnostics Mini Grid */}
                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <div className="rounded-lg bg-slate-950/60 border border-slate-800/70 px-2.5 py-1.5">
                      <span className="text-[10px] text-slate-500 block">GPS / Permission</span>
                      <span className={`font-mono font-semibold ${
                        emp.gpsStatus === 'ENABLED' ? 'text-emerald-300' : 'text-rose-400'
                      }`}>
                        {emp.gpsStatus}
                      </span>
                      <span className="text-slate-500 mx-1">/</span>
                      <span className="font-mono text-slate-300">{emp.permissionStatus}</span>
                    </div>

                    <div className="rounded-lg bg-slate-950/60 border border-slate-800/70 px-2.5 py-1.5">
                      <span className="text-[10px] text-slate-500 block">Last GPS / Heartbeat</span>
                      <span className="font-mono text-slate-200">
                        {gpsTs ? gpsTs.time : '--'} / {hbTs ? hbTs.time : '--'}
                      </span>
                      {emp.batteryLevel !== undefined && (
                        <span className="text-cyan-400 font-mono ml-1.5">
                          ({emp.batteryLevel}%)
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Interruption Banner if present */}
                  {((emp.currentInterruptionDurationMs && emp.currentInterruptionDurationMs > 0) ||
                    (emp.totalShiftInterruptionDurationMs && emp.totalShiftInterruptionDurationMs > 0)) && (
                    <div className="text-[11px] font-mono px-2.5 py-1.5 rounded-lg bg-rose-500/10 border border-rose-500/25 text-rose-300">
                      {emp.currentInterruptionDurationMs && emp.currentInterruptionDurationMs > 0
                        ? `Ongoing Interruption: ${formatDurationCompact(emp.currentInterruptionDurationMs)}`
                        : `Shift Interruptions: ${formatDurationCompact(emp.totalShiftInterruptionDurationMs)}`}
                    </div>
                  )}

                  {/* Actions Row */}
                  <div className="flex items-center justify-end gap-2 pt-0.5">
                    {emp.lastKnownLocation?.latitude != null && emp.lastKnownLocation?.longitude != null && (
                      <a
                        href={`https://www.google.com/maps/search/?api=1&query=${emp.lastKnownLocation.latitude},${emp.lastKnownLocation.longitude}`}
                        target="_blank"
                        rel="noreferrer"
                        className="px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-[11px] font-semibold text-cyan-300 inline-flex items-center gap-1"
                      >
                        <ExternalLink className="w-3 h-3" />
                        Map
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => openEmployeeDrawer(emp)}
                      className="px-3 py-1.5 rounded-lg bg-cyan-500/15 border border-cyan-500/35 text-[11px] font-semibold text-cyan-300 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      View Details
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </>
      )}

      {/* Mobile Filters Bottom Sheet */}
      <MobileFiltersSheet
        isOpen={showMobileFilters}
        onClose={() => setShowMobileFilters(false)}
        statusFilter={statusFilter}
        setStatusFilter={setStatusFilter}
        deptFilter={deptFilter}
        setDeptFilter={setDeptFilter}
        siteFilter={siteFilter}
        setSiteFilter={setSiteFilter}
        departments={departments}
        sites={sites}
        onClearAll={clearAllFilters}
      />

      {/* Employee Compliance & Timeline Drawer */}
      <EmployeeDetailsDrawer
        employee={activeDrawerEmployee}
        isOpen={isDetailModalOpen}
        onClose={() => setIsDetailModalOpen(false)}
        adminAlerts={adminAlerts}
        integrityEvents={integrityEvents}
        isResolvingAlert={isResolvingAlert}
        setIsResolvingAlert={setIsResolvingAlert}
        resolutionNotes={resolutionNotes}
        setResolutionNotes={setResolutionNotes}
        onAcknowledgeAlert={handleAcknowledgeAlert}
        onResolveAlert={handleResolveAlert}
      />
    </div>
  );
}

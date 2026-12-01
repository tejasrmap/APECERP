import React, { useState, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  ShieldAlert,
  Radio,
  MapPin,
  Clock,
  Battery,
  Wifi,
  WifiOff,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  RefreshCw,
  Search,
  Filter,
  Eye,
  ExternalLink,
  ChevronRight,
  User,
  Calendar,
  Building,
  Briefcase,
  AlertOctagon,
  Bell,
  Check,
  X
} from 'lucide-react';
import { collection, onSnapshot, query, where, updateDoc, doc, Timestamp, orderBy, limit } from 'firebase/firestore';
import { useOutletContext } from 'react-router-dom';
import { db } from '../firebase';
import SearchBar from './common/SearchBar';
import {
  TrackingIntegrityStatus,
  TrackingIntegrityEvent,
  TrackingAdminAlert,
  EmployeeTrackingHealthSummary,
  LocationCoordinates
} from '../types/trackingIntegrity';
import { classifyTrackingStatus, INTEGRITY_THRESHOLDS } from '../utils/trackingIntegrityEngine';
import { parseTimestamp, resolveEmployeeIdentity } from '../utils/liveTrackingService';

export default function TrackingHealthMonitor() {
  const outletCtx = useOutletContext<any>() || {};
  const { userProfile, isAdmin } = outletCtx;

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

  // Search & Filter state
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [deptFilter, setDeptFilter] = useState<string>('ALL');
  const [siteFilter, setSiteFilter] = useState<string>('ALL');

  // Selected employee detail modal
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

    const unsubTeam = onSnapshot(collection(db, 'team'), (snap) => {
      setTeamList(snap.docs.map(d => ({ id: d.id, ...d.data() })));
      setTeamLoaded(true);
    }, (err) => {
      console.error('TrackingMonitor team subscription error:', err);
      setTeamLoaded(true);
    });

    const unsubProjects = onSnapshot(collection(db, 'projects'), (snap) => {
      setProjectsList(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    }, (err) => {
      console.error('TrackingMonitor projects subscription error:', err);
    });

    const unsubSchedules = onSnapshot(collection(db, 'schedules'), (snap) => {
      setSchedulesList(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    }, (err) => {
      console.error('TrackingMonitor schedules subscription error:', err);
    });

    const unsubAttendance = onSnapshot(
      query(collection(db, 'attendance'), orderBy('timestamp', 'desc'), limit(200)),
      (snap) => {
        const list = snap.docs
          .map(d => ({ id: d.id, ...d.data() } as any))
          .filter(att => {
            const attDate = att.date || (att.timestamp ? (parseTimestamp(att.timestamp)?.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }) || '') : '');
            return attDate === todayStr;
          });
        setAttendanceList(list);
      },
      (err) => {
        console.error('TrackingMonitor attendance subscription error:', err);
      }
    );

    return () => {
      unsubTeam();
      unsubProjects();
      unsubSchedules();
      unsubAttendance();
    };
  }, []);

  // 1. Subscribe to today's heartbeats
  useEffect(() => {
    if (!db) return;
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);

    const hbQuery = query(
      collection(db, 'tracking_heartbeats'),
      orderBy('timestamp', 'desc'),
      limit(300)
    );

    const unsub = onSnapshot(hbQuery, (snap) => {
      const map: Record<string, any> = {};
      snap.docs.forEach((d) => {
        const data = d.data();
        const keys = [
          data.employeeId,
          data.employeeId ? String(data.employeeId).toLowerCase() : null,
          data.userId,
          data.userEmail?.toLowerCase(),
          d.id
        ].filter(Boolean) as string[];
        // Keep newest heartbeat per employee key
        keys.forEach(k => {
          if (!map[k]) {
            map[k] = { id: d.id, ...data };
          }
        });
      });
      setHeartbeats(map);
      setLoading(false);
    }, (err) => {
      console.error('Tracking heartbeats subscription error:', err);
      setLoading(false);
    });

    return () => unsub();
  }, []);

  // 2. Subscribe to tracking integrity events
  useEffect(() => {
    if (!db) return;
    const eventsQuery = query(
      collection(db, 'tracking_integrity_events'),
      orderBy('startTime', 'desc'),
      limit(100)
    );

    const unsub = onSnapshot(eventsQuery, (snap) => {
      const list = snap.docs.map(d => ({ id: d.id, ...d.data() } as TrackingIntegrityEvent));
      setIntegrityEvents(list);
    }, (err) => {
      console.error('Tracking events subscription error:', err);
    });

    return () => unsub();
  }, []);

  // 3. Subscribe to active Admin Alerts
  useEffect(() => {
    if (!db) return;
    const alertsQuery = query(
      collection(db, 'admin_alerts'),
      where('status', 'in', ['ACTIVE', 'ACKNOWLEDGED']),
      limit(50)
    );

    const unsub = onSnapshot(alertsQuery, (snap) => {
      const list = snap.docs.map(d => ({ id: d.id, ...d.data() } as TrackingAdminAlert));
      setAdminAlerts(list);
    }, (err) => {
      console.error('Admin alerts subscription error:', err);
    });

    return () => unsub();
  }, []);

  // 4. Subscribe to recent Telemetry for coordinate fallback
  useEffect(() => {
    if (!db) return;

    const telQuery = query(
      collection(db, 'telemetry'),
      orderBy('timestamp', 'desc'),
      limit(500)
    );

    const unsub = onSnapshot(telQuery, (snap) => {
      const map: Record<string, any> = {};
      snap.docs.forEach((d) => {
        const data = d.data();
        const keys = [
          data.employeeId,
          data.employeeId ? String(data.employeeId).toLowerCase() : null,
          data.userId,
          data.userEmail?.toLowerCase(),
          d.id
        ].filter(Boolean) as string[];
        keys.forEach(k => {
          if (!map[k]) {
            map[k] = { id: d.id, ...data };
          }
        });
      });
      setLatestTelemetry(map);
    }, (err) => {
      console.error('Telemetry query error:', err);
    });

    return () => unsub();
  }, []);

  // Compute Comprehensive Employee Health Summaries
  const healthSummaries = useMemo<EmployeeTrackingHealthSummary[]>(() => {
    const todayStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    const now = Date.now();

    // Index today's latest attendance punch per employee
    const latestAttendanceByEmp: Record<string, any> = {};
    attendanceList.forEach((att: any) => {
      const matched = resolveEmployeeIdentity(att, teamList);
      const keys = [
        matched?.id,
        matched?.employeeId?.toLowerCase(),
        matched?.email?.toLowerCase(),
        att.employeeId ? String(att.employeeId).toLowerCase() : null,
        att.userEmail ? String(att.userEmail).toLowerCase() : null
      ].filter(Boolean) as string[];
      keys.forEach(k => {
        if (!latestAttendanceByEmp[k]) {
          latestAttendanceByEmp[k] = att;
        }
      });
    });

    const summaries: EmployeeTrackingHealthSummary[] = teamList.map((member: any): EmployeeTrackingHealthSummary => {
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
        latestAttendanceByEmp[empIdLower] ||
        (emailLower && latestAttendanceByEmp[emailLower]);

      // Check shift (scheduled today OR punched in today without punch-out)
      const shift = schedulesList.find((s: any) =>
        s.date === todayStr &&
        (s.technicianEmail?.toLowerCase() === emailLower || s.technicianId === member.id)
      );
      const project = shift ? projectsList.find((p: any) => p.id === shift.projectId) : null;
      const isClockedIn = att ? att.type === 'punch_in' : (tel && tel.type === 'punch_in');
      const isOnShift = !!shift || Boolean(isClockedIn);

      // Heartbeat & telemetry timestamps (safe universal parsing)
      const hbDate = parseTimestamp(hb?.timestamp);
      const hbLocDate = parseTimestamp(hb?.lastValidLocationTime);
      const telDate = parseTimestamp(tel?.timestamp);

      const lastHeartbeatMs = hbDate ? hbDate.getTime() : null;
      const telMs = telDate ? telDate.getTime() : null;
      const hbLocMs = hbLocDate ? hbLocDate.getTime() : null;
      const lastLocMs =
        telMs && hbLocMs ? Math.max(telMs, hbLocMs) : (telMs || hbLocMs || null);

      // Match integrity events & admin alerts case-insensitively
      const matchesMember = (item: { employeeId?: string; userEmail?: string; employeeEmail?: string }) => {
        const iEmp = (item.employeeId || '').toLowerCase();
        const iEmail = (item.userEmail || item.employeeEmail || '').toLowerCase();
        return (iEmp && iEmp === empIdLower) || (emailLower && iEmail && iEmail === emailLower);
      };

      const activeEvent = integrityEvents.find(e => matchesMember(e) && e.status === 'OPEN');
      const empEvents = integrityEvents.filter(e => matchesMember(e));

      // Determine signals
      const gpsEnabled = hb ? hb.gpsEnabled : (activeEvent?.eventType === 'GPS_DISABLED' ? false : true);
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

      // Resolved location (fresher coordinate wins)
      const loc =
        hb?.lastValidLocation && hbLocMs && (!telMs || hbLocMs >= telMs)
          ? hb.lastValidLocation
          : (tel?.location || hb?.lastValidLocation || null);

      // Active alert count
      const activeAlertsForEmp = adminAlerts.filter(a => matchesMember(a) && a.status === 'ACTIVE');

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
  }, [teamList, heartbeats, latestTelemetry, attendanceList, integrityEvents, adminAlerts, schedulesList, projectsList]);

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
        if (statusFilter === 'ACTIVE' && s.trackingStatus !== 'ACTIVE') return false;
        if (statusFilter === 'GPS_DISABLED' && s.trackingStatus !== 'GPS_DISABLED') return false;
        if (statusFilter === 'PERMISSION_REVOKED' && s.trackingStatus !== 'PERMISSION_REVOKED') return false;
        if (statusFilter === 'TRACKING_INTERRUPTED' && s.trackingStatus !== 'TRACKING_INTERRUPTED') return false;
        if (statusFilter === 'HEARTBEAT_STALE' && s.trackingStatus !== 'HEARTBEAT_STALE') return false;
        if (statusFilter === 'DEVICE_OFFLINE' && s.trackingStatus !== 'DEVICE_OFFLINE') return false;
      }

      // 3. Dept Filter
      if (deptFilter !== 'ALL' && s.department !== deptFilter) return false;

      // 4. Site Filter
      if (siteFilter !== 'ALL' && s.assignedSite !== siteFilter) return false;

      return true;
    });
  }, [healthSummaries, searchQuery, statusFilter, deptFilter, siteFilter]);

  // Duration Formatter Helper
  const formatDuration = (ms?: number) => {
    if (!ms || ms <= 0) return '0m';
    const totalSecs = Math.floor(ms / 1000);
    const mins = Math.floor(totalSecs / 60);
    const hrs = Math.floor(mins / 60);
    if (hrs > 0) {
      return `${hrs}h ${mins % 60}m`;
    }
    return `${mins}m ${totalSecs % 60}s`;
  };

  // Status Badge UI Component
  const renderStatusBadge = (status: TrackingIntegrityStatus) => {
    switch (status) {
      case 'ACTIVE':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 shadow-sm">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
            Active
          </span>
        );
      case 'GPS_DISABLED':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-rose-500/15 text-rose-400 border border-rose-500/30 shadow-sm">
            <span className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-ping" />
            GPS Disabled
          </span>
        );
      case 'PERMISSION_REVOKED':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-amber-500/15 text-amber-400 border border-amber-500/30">
            <AlertTriangle className="w-3 h-3 text-amber-400" />
            Permission Revoked
          </span>
        );
      case 'TRACKING_INTERRUPTED':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-orange-500/15 text-orange-400 border border-orange-500/30">
            <AlertOctagon className="w-3 h-3 text-orange-400" />
            Interrupted
          </span>
        );
      case 'HEARTBEAT_STALE':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-yellow-500/10 text-yellow-400 border border-yellow-500/20">
            <Clock className="w-3 h-3 text-yellow-400" />
            Stale Heartbeat
          </span>
        );
      case 'DEVICE_OFFLINE':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-slate-800 text-slate-400 border border-slate-700">
            <WifiOff className="w-3 h-3 text-slate-400" />
            Offline
          </span>
        );
      case 'LOCATION_UNAVAILABLE':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-purple-500/10 text-purple-400 border border-purple-500/20">
            <Radio className="w-3 h-3 text-purple-400" />
            No GPS Fix
          </span>
        );
      case 'RESTORED':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-cyan-500/10 text-cyan-400 border border-cyan-500/20">
            <CheckCircle2 className="w-3 h-3 text-cyan-400" />
            Restored
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-slate-800 text-slate-400">
            Unknown
          </span>
        );
    }
  };

  // Acknowledge Admin Alert
  const handleAcknowledgeAlert = async (alertId: string) => {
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
  };

  // Resolve Admin Alert
  const handleResolveAlert = async (alertId: string) => {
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
  };

  return (
    <div className="w-full flex-1 flex flex-col min-h-0 bg-[#05070c] text-slate-100 p-3 sm:p-5 lg:p-6 overflow-y-auto">
      
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-cyan-500/10 text-cyan-400 border border-cyan-500/20">
              <ShieldAlert className="w-5 h-5 sm:w-6 sm:h-6" />
            </div>
            <div>
              <h1 className="text-lg sm:text-xl font-bold tracking-tight text-white flex items-center gap-2">
                Tracking Health & Compliance Monitor
                <span className="text-[10px] uppercase font-mono px-2 py-0.5 rounded-full bg-cyan-500/10 text-cyan-400 border border-cyan-500/20">
                  Realtime Integrity
                </span>
              </h1>
              <p className="text-xs sm:text-[13px] text-slate-400">
                Continuous GPS disablement detection, heartbeat auditing & shift compliance verification
              </p>
            </div>
          </div>
        </div>

        {/* Global Active Alerts Pill */}
        {metrics.criticalAlerts > 0 && (
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs font-semibold animate-pulse">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{metrics.criticalAlerts} Critical Alert{metrics.criticalAlerts > 1 ? 's' : ''} Require Attention</span>
          </div>
        )}
      </div>

      {/* 9 Executive Metric Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 mb-6">
        
        {/* Total On Shift */}
        <div className="p-3 sm:p-4 rounded-xl bg-slate-900/60 border border-slate-800/80 flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-400 mb-2">
            <span className="text-xs font-medium">On Shift</span>
            <User className="w-4 h-4 text-cyan-400" />
          </div>
          <div className="text-xl sm:text-2xl font-bold text-white font-mono">{metrics.totalOnShift}</div>
          <div className="text-[11px] text-slate-500 mt-1">Scheduled or clocked in</div>
        </div>

        {/* Actively Tracked */}
        <div className="p-3 sm:p-4 rounded-xl bg-emerald-950/20 border border-emerald-900/40 flex flex-col justify-between">
          <div className="flex items-center justify-between text-emerald-400 mb-2">
            <span className="text-xs font-medium">Actively Tracked</span>
            <Radio className="w-4 h-4 text-emerald-400 animate-pulse" />
          </div>
          <div className="text-xl sm:text-2xl font-bold text-emerald-400 font-mono">{metrics.active}</div>
          <div className="text-[11px] text-emerald-500/80 mt-1">GPS & heartbeat healthy</div>
        </div>

        {/* GPS Disabled */}
        <div className="p-3 sm:p-4 rounded-xl bg-rose-950/30 border border-rose-900/50 flex flex-col justify-between">
          <div className="flex items-center justify-between text-rose-400 mb-2">
            <span className="text-xs font-medium font-bold">GPS Disabled</span>
            <AlertOctagon className="w-4 h-4 text-rose-400" />
          </div>
          <div className="text-xl sm:text-2xl font-bold text-rose-400 font-mono">{metrics.gpsDisabled}</div>
          <div className="text-[11px] text-rose-400/80 mt-1">Location Services turned OFF</div>
        </div>

        {/* Permission Issues */}
        <div className="p-3 sm:p-4 rounded-xl bg-amber-950/20 border border-amber-900/40 flex flex-col justify-between">
          <div className="flex items-center justify-between text-amber-400 mb-2">
            <span className="text-xs font-medium">Permission Issues</span>
            <AlertTriangle className="w-4 h-4 text-amber-400" />
          </div>
          <div className="text-xl sm:text-2xl font-bold text-amber-400 font-mono">{metrics.permissionIssues}</div>
          <div className="text-[11px] text-amber-400/80 mt-1">Revoked or restricted</div>
        </div>

        {/* Tracking Interrupted */}
        <div className="p-3 sm:p-4 rounded-xl bg-orange-950/20 border border-orange-900/40 flex flex-col justify-between">
          <div className="flex items-center justify-between text-orange-400 mb-2">
            <span className="text-xs font-medium">Interrupted</span>
            <XCircle className="w-4 h-4 text-orange-400" />
          </div>
          <div className="text-xl sm:text-2xl font-bold text-orange-400 font-mono">{metrics.interrupted}</div>
          <div className="text-[11px] text-orange-400/80 mt-1">Service or fix lost</div>
        </div>

        {/* Offline Devices */}
        <div className="p-3 sm:p-4 rounded-xl bg-slate-900/40 border border-slate-800/60 flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-400 mb-2">
            <span className="text-xs font-medium">Offline Devices</span>
            <WifiOff className="w-4 h-4 text-slate-400" />
          </div>
          <div className="text-xl sm:text-2xl font-bold text-slate-300 font-mono">{metrics.offline}</div>
          <div className="text-[11px] text-slate-500 mt-1">No network connectivity</div>
        </div>

        {/* Stale Heartbeat */}
        <div className="p-3 sm:p-4 rounded-xl bg-yellow-950/20 border border-yellow-900/30 flex flex-col justify-between">
          <div className="flex items-center justify-between text-yellow-400 mb-2">
            <span className="text-xs font-medium">Stale Heartbeat</span>
            <Clock className="w-4 h-4 text-yellow-400" />
          </div>
          <div className="text-xl sm:text-2xl font-bold text-yellow-400 font-mono">{metrics.staleHeartbeat}</div>
          <div className="text-[11px] text-yellow-500/80 mt-1">&gt; 3 mins without signal</div>
        </div>

        {/* Restored Today */}
        <div className="p-3 sm:p-4 rounded-xl bg-cyan-950/20 border border-cyan-900/30 flex flex-col justify-between">
          <div className="flex items-center justify-between text-cyan-400 mb-2">
            <span className="text-xs font-medium">Restored</span>
            <CheckCircle2 className="w-4 h-4 text-cyan-400" />
          </div>
          <div className="text-xl sm:text-2xl font-bold text-cyan-400 font-mono">{metrics.restored}</div>
          <div className="text-[11px] text-cyan-500/80 mt-1">Recovered after drop</div>
        </div>

        {/* Active Critical Alerts */}
        <div className="p-3 sm:p-4 rounded-xl bg-rose-950/40 border border-rose-900/60 flex flex-col justify-between col-span-2 sm:col-span-1">
          <div className="flex items-center justify-between text-rose-400 mb-2">
            <span className="text-xs font-medium font-bold">Unresolved Alerts</span>
            <Bell className="w-4 h-4 text-rose-400" />
          </div>
          <div className="text-xl sm:text-2xl font-bold text-rose-400 font-mono">{metrics.criticalAlerts}</div>
          <div className="text-[11px] text-rose-400/80 mt-1">Awaiting admin review</div>
        </div>

      </div>

      {/* Search & Filter Toolbar */}
      <div className="p-4 rounded-2xl bg-slate-900/60 border border-slate-800/80 mb-5 flex flex-col lg:flex-row items-center gap-3">
        <div className="w-full lg:flex-1">
          <SearchBar
            value={searchQuery}
            onChange={setSearchQuery}
            placeholder="Search by employee name, ID, department, designation, or site..."
            resultCount={filteredSummaries.length}
          />
        </div>

        <div className="w-full lg:w-auto flex flex-wrap items-center gap-2.5">
          {/* Status Filter */}
          <div className="flex-1 sm:flex-none min-w-[140px]">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-full h-11 bg-slate-900/80 border border-slate-800 rounded-xl px-3 text-xs text-slate-200 focus:outline-none focus:border-cyan-500/50"
            >
              <option value="ALL">All Statuses</option>
              <option value="ACTIVE">🟢 Active</option>
              <option value="GPS_DISABLED">🔴 GPS Disabled</option>
              <option value="PERMISSION_REVOKED">🟠 Permission Revoked</option>
              <option value="TRACKING_INTERRUPTED">🟠 Interrupted</option>
              <option value="HEARTBEAT_STALE">🟡 Stale Heartbeat</option>
              <option value="DEVICE_OFFLINE">⚪ Device Offline</option>
            </select>
          </div>

          {/* Department Filter */}
          {departments.length > 0 && (
            <div className="flex-1 sm:flex-none min-w-[130px]">
              <select
                value={deptFilter}
                onChange={(e) => setDeptFilter(e.target.value)}
                className="w-full h-11 bg-slate-900/80 border border-slate-800 rounded-xl px-3 text-xs text-slate-200 focus:outline-none focus:border-cyan-500/50"
              >
                <option value="ALL">All Departments</option>
                {departments.map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
            </div>
          )}

          {/* Site Filter */}
          {sites.length > 0 && (
            <div className="flex-1 sm:flex-none min-w-[130px]">
              <select
                value={siteFilter}
                onChange={(e) => setSiteFilter(e.target.value)}
                className="w-full h-11 bg-slate-900/80 border border-slate-800 rounded-xl px-3 text-xs text-slate-200 focus:outline-none focus:border-cyan-500/50"
              >
                <option value="ALL">All Sites</option>
                {sites.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>
          )}
        </div>
      </div>

      {/* Main Employee Tracking Health Table */}
      <div className="flex-1 rounded-2xl bg-slate-900/50 border border-slate-800/80 overflow-hidden flex flex-col shadow-xl">
        <div className="overflow-x-auto min-h-0 flex-1">
          <table className="w-full text-left border-collapse min-w-[1000px]">
            <thead>
              <tr className="bg-slate-950/80 border-b border-slate-800/80 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                <th className="py-3.5 px-4">Employee</th>
                <th className="py-3.5 px-3">Dept & Role</th>
                <th className="py-3.5 px-3">Site / Shift</th>
                <th className="py-3.5 px-3">Tracking Status</th>
                <th className="py-3.5 px-3">GPS / Perm</th>
                <th className="py-3.5 px-3">Last GPS Update</th>
                <th className="py-3.5 px-3">Last Heartbeat</th>
                <th className="py-3.5 px-3">Interruption</th>
                <th className="py-3.5 px-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 text-xs text-slate-300">
              {!teamLoaded && loading ? (
                <tr>
                  <td colSpan={9} className="py-12 text-center text-slate-400">
                    <RefreshCw className="w-7 h-7 mx-auto mb-2 text-cyan-400 animate-spin" />
                    <p className="font-semibold text-slate-300">Synchronizing workforce tracking telemetry...</p>
                  </td>
                </tr>
              ) : filteredSummaries.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-12 text-center text-slate-500">
                    <ShieldAlert className="w-10 h-10 mx-auto mb-2 text-slate-600 opacity-60" />
                    <p className="font-semibold text-slate-400">No employee tracking records found</p>
                    <p className="text-xs text-slate-600 mt-1">Try adjusting your search criteria or status filters</p>
                  </td>
                </tr>
              ) : (
                filteredSummaries.map((emp) => {
                  return (
                    <tr 
                      key={emp.employeeId} 
                      className={`hover:bg-slate-800/40 transition-colors ${
                        emp.trackingStatus === 'GPS_DISABLED' ? 'bg-rose-950/10' : ''
                      }`}
                    >
                      {/* Employee Info */}
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3">
                          <div className="w-8 h-8 rounded-full bg-slate-800 border border-slate-700 flex items-center justify-center font-bold text-cyan-400 text-xs shrink-0">
                            {emp.name.slice(0, 2).toUpperCase()}
                          </div>
                          <div>
                            <div className="font-semibold text-slate-100 flex items-center gap-1.5">
                              {emp.name}
                              {emp.activeAlertCount > 0 && (
                                <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" title="Active Alert Pending" />
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500 font-mono">{emp.employeeId}</div>
                          </div>
                        </div>
                      </td>

                      {/* Dept & Role */}
                      <td className="py-3 px-3">
                        <div className="text-slate-300 font-medium">{emp.department}</div>
                        <div className="text-[11px] text-slate-500">{emp.designation}</div>
                      </td>

                      {/* Site / Shift */}
                      <td className="py-3 px-3">
                        <div className="text-slate-300 flex items-center gap-1">
                          <MapPin className="w-3 h-3 text-cyan-400 shrink-0" />
                          <span className="truncate max-w-[150px]">{emp.assignedSite}</span>
                        </div>
                        <div className="text-[11px] text-slate-500">{emp.shiftName}</div>
                      </td>

                      {/* Tracking Status */}
                      <td className="py-3 px-3">
                        {renderStatusBadge(emp.trackingStatus)}
                      </td>

                      {/* GPS & Permission status */}
                      <td className="py-3 px-3">
                        <div className="flex items-center gap-1.5">
                          <span className={`text-[11px] font-mono font-semibold ${
                            emp.gpsStatus === 'ENABLED' ? 'text-emerald-400' : 'text-rose-400 font-bold'
                          }`}>
                            GPS: {emp.gpsStatus}
                          </span>
                        </div>
                        <div className="text-[10px] text-slate-500">
                          Perm: {emp.permissionStatus}
                        </div>
                      </td>

                      {/* Last GPS Update */}
                      <td className="py-3 px-3">
                        {emp.lastGpsUpdate ? (
                          <div>
                            <div className="text-slate-300 font-mono text-[11px]">
                              {new Date(emp.lastGpsUpdate).toLocaleTimeString()}
                            </div>
                            <div className="text-[10px] text-slate-500">
                              {new Date(emp.lastGpsUpdate).toLocaleDateString()}
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-600 font-mono text-[11px]">No GPS fix</span>
                        )}
                      </td>

                      {/* Last Heartbeat */}
                      <td className="py-3 px-3">
                        {emp.lastHeartbeat ? (
                          <div>
                            <div className="text-slate-300 font-mono text-[11px]">
                              {new Date(emp.lastHeartbeat).toLocaleTimeString()}
                            </div>
                            <div className="flex items-center gap-1 text-[10px] text-slate-500">
                              {emp.batteryLevel !== undefined && (
                                <span className="flex items-center gap-0.5">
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

                      {/* Interruption Duration */}
                      <td className="py-3 px-3">
                        {emp.currentInterruptionDurationMs && emp.currentInterruptionDurationMs > 0 ? (
                          <div className="text-rose-400 font-mono font-bold text-[11px]">
                            {formatDuration(emp.currentInterruptionDurationMs)} (Ongoing)
                          </div>
                        ) : emp.totalShiftInterruptionDurationMs && emp.totalShiftInterruptionDurationMs > 0 ? (
                          <div className="text-amber-400/90 font-mono text-[11px]">
                            {formatDuration(emp.totalShiftInterruptionDurationMs)} total
                          </div>
                        ) : (
                          <span className="text-slate-600 text-[11px]">None</span>
                        )}
                      </td>

                      {/* Action Buttons */}
                      <td className="py-3 px-3 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          {emp.lastKnownLocation?.latitude && emp.lastKnownLocation?.longitude && (
                            <a
                              href={`https://www.google.com/maps/search/?api=1&query=${emp.lastKnownLocation.latitude},${emp.lastKnownLocation.longitude}`}
                              target="_blank"
                              rel="noreferrer"
                              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-400 hover:text-cyan-300 border border-slate-700 transition-colors"
                              title="Inspect on Google Maps"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          )}

                          <button
                            type="button"
                            onClick={() => {
                              setSelectedEmpSummary(emp);
                              setIsDetailModalOpen(true);
                            }}
                            className="px-2.5 py-1.5 rounded-lg bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-400 border border-cyan-500/30 text-xs font-semibold flex items-center gap-1 transition-all"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            Details
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Employee Detail & Interruption Timeline Modal */}
      <AnimatePresence>
        {isDetailModalOpen && selectedEmpSummary && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="w-full max-w-2xl bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
            >
              {/* Modal Header */}
              <div className="p-4 sm:p-5 border-b border-slate-800 flex items-center justify-between bg-slate-950/60">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-center font-bold text-cyan-400">
                    {selectedEmpSummary.name.slice(0, 2).toUpperCase()}
                  </div>
                  <div>
                    <h2 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
                      {selectedEmpSummary.name}
                      {renderStatusBadge(selectedEmpSummary.trackingStatus)}
                    </h2>
                    <p className="text-xs text-slate-400 font-mono">
                      {selectedEmpSummary.employeeId} • {selectedEmpSummary.department} • {selectedEmpSummary.designation}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsDetailModalOpen(false)}
                  className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Modal Body */}
              <div className="p-4 sm:p-5 overflow-y-auto space-y-5 text-xs text-slate-300">
                
                {/* Diagnostics Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className="p-3 rounded-xl bg-slate-950/80 border border-slate-800">
                    <span className="text-[11px] text-slate-500 block mb-1">GPS Status</span>
                    <span className={`font-mono font-bold ${
                      selectedEmpSummary.gpsStatus === 'ENABLED' ? 'text-emerald-400' : 'text-rose-400'
                    }`}>
                      {selectedEmpSummary.gpsStatus}
                    </span>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-950/80 border border-slate-800">
                    <span className="text-[11px] text-slate-500 block mb-1">Permission</span>
                    <span className="font-mono text-cyan-400 font-bold">
                      {selectedEmpSummary.permissionStatus}
                    </span>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-950/80 border border-slate-800">
                    <span className="text-[11px] text-slate-500 block mb-1">Device Connectivity</span>
                    <span className={`font-mono font-bold ${
                      selectedEmpSummary.deviceStatus === 'ONLINE' ? 'text-emerald-400' : 'text-slate-400'
                    }`}>
                      {selectedEmpSummary.deviceStatus}
                    </span>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-950/80 border border-slate-800">
                    <span className="text-[11px] text-slate-500 block mb-1">Battery Level</span>
                    <span className="font-mono text-slate-200 font-bold">
                      {selectedEmpSummary.batteryLevel !== undefined ? `${selectedEmpSummary.batteryLevel}%` : 'N/A'}
                    </span>
                  </div>
                </div>

                {/* Last Known Coordinates Card */}
                {selectedEmpSummary.lastKnownLocation?.latitude != null && selectedEmpSummary.lastKnownLocation?.longitude != null && (
                  <div className="p-3.5 rounded-xl bg-slate-950/80 border border-slate-800 flex items-center justify-between">
                    <div>
                      <span className="text-[11px] text-slate-500 block">Last Known GPS Location</span>
                      <div className="font-mono text-cyan-400 text-xs font-semibold mt-0.5">
                        {Number(selectedEmpSummary.lastKnownLocation.latitude).toFixed(6)}, {Number(selectedEmpSummary.lastKnownLocation.longitude).toFixed(6)}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        {selectedEmpSummary.lastKnownLocation.address || 'GPS Coordinate Fix'}
                      </div>
                    </div>
                    <a
                      href={`https://www.google.com/maps/search/?api=1&query=${selectedEmpSummary.lastKnownLocation.latitude},${selectedEmpSummary.lastKnownLocation.longitude}`}
                      target="_blank"
                      rel="noreferrer"
                      className="px-3 py-1.5 rounded-xl bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-400 border border-cyan-500/30 font-semibold flex items-center gap-1.5 transition-colors"
                    >
                      <MapPin className="w-3.5 h-3.5" />
                      Open Map
                    </a>
                  </div>
                )}

                {/* Active Alerts for this Employee */}
                {adminAlerts.filter(a => (a.employeeId || '').toLowerCase() === selectedEmpSummary.employeeId.toLowerCase() && a.status !== 'RESOLVED').length > 0 && (
                  <div className="space-y-2">
                    <h3 className="text-xs font-bold text-rose-400 flex items-center gap-1.5 uppercase tracking-wider">
                      <AlertTriangle className="w-4 h-4 text-rose-400" />
                      Active Compliance Alerts
                    </h3>
                    <div className="space-y-2">
                      {adminAlerts.filter(a => (a.employeeId || '').toLowerCase() === selectedEmpSummary.employeeId.toLowerCase() && a.status !== 'RESOLVED').map(al => (
                        <div key={al.id} className="p-3 rounded-xl bg-rose-950/20 border border-rose-900/40 flex items-center justify-between">
                          <div>
                            <div className="font-bold text-rose-300 text-xs">{al.title}</div>
                            <div className="text-[11px] text-slate-400 mt-0.5">{al.message}</div>
                            <div className="text-[10px] text-slate-500 font-mono mt-1">
                              Status: {al.status} • Recorded: {(parseTimestamp(al.createdAt) || new Date()).toLocaleTimeString()}
                            </div>
                          </div>

                          <div className="flex items-center gap-2">
                            {al.status === 'ACTIVE' && (
                              <button
                                type="button"
                                onClick={() => handleAcknowledgeAlert(al.id)}
                                className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/30 font-semibold transition-colors"
                              >
                                Acknowledge
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setIsResolvingAlert(true);
                              }}
                              className="px-2.5 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/30 font-semibold transition-colors"
                            >
                              Resolve
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Resolve Form Dialog */}
                {isResolvingAlert && (
                  <div className="p-3.5 rounded-xl bg-slate-950 border border-cyan-500/30 space-y-2">
                    <span className="text-xs font-semibold text-cyan-400 block">Add Resolution Note:</span>
                    <input
                      type="text"
                      value={resolutionNotes}
                      onChange={(e) => setResolutionNotes(e.target.value)}
                      placeholder="e.g. Employee informed location services were enabled after break..."
                      className="w-full h-10 bg-slate-900 border border-slate-700 rounded-xl px-3 text-xs text-slate-100 focus:outline-none focus:border-cyan-500"
                    />
                    <div className="flex justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setIsResolvingAlert(false)}
                        className="px-3 py-1 text-slate-400 hover:text-white"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const al = adminAlerts.find(a => (a.employeeId || '').toLowerCase() === selectedEmpSummary.employeeId.toLowerCase() && a.status !== 'RESOLVED');
                          if (al) handleResolveAlert(al.id);
                        }}
                        className="px-3 py-1 rounded-lg bg-cyan-500 text-slate-950 font-bold"
                      >
                        Submit Resolution
                      </button>
                    </div>
                  </div>
                )}

                {/* Interruption Timeline */}
                <div className="space-y-3">
                  <h3 className="text-xs font-bold text-slate-300 uppercase tracking-wider flex items-center justify-between">
                    <span>Shift Interruption Timeline</span>
                    <span className="text-slate-500 font-mono text-[11px] normal-case">
                      {selectedEmpSummary.shiftInterruptionCount} Events Logged
                    </span>
                  </h3>

                  {integrityEvents.filter(e => (e.employeeId || '').toLowerCase() === selectedEmpSummary.employeeId.toLowerCase()).length === 0 ? (
                    <div className="p-4 rounded-xl bg-slate-950/60 border border-slate-800 text-center text-slate-500">
                      <CheckCircle2 className="w-5 h-5 text-emerald-400 mx-auto mb-1 opacity-70" />
                      No tracking interruptions recorded for this employee today.
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {integrityEvents
                        .filter(e => (e.employeeId || '').toLowerCase() === selectedEmpSummary.employeeId.toLowerCase())
                        .map((evt) => (
                          <div
                            key={evt.id}
                            className={`p-3 rounded-xl border flex items-start justify-between ${
                              evt.status === 'OPEN'
                                ? 'bg-rose-950/20 border-rose-900/50'
                                : 'bg-slate-950/60 border-slate-800'
                            }`}
                          >
                            <div className="space-y-1">
                              <div className="flex items-center gap-2">
                                <span className={`font-semibold ${
                                  evt.eventType === 'GPS_DISABLED' ? 'text-rose-400' : 'text-amber-400'
                                }`}>
                                  {evt.eventType.replace(/_/g, ' ')}
                                </span>
                                <span className={`text-[10px] px-2 py-0.5 rounded font-mono ${
                                  evt.status === 'OPEN'
                                    ? 'bg-rose-500/20 text-rose-300 font-bold'
                                    : 'bg-emerald-500/20 text-emerald-300'
                                }`}>
                                  {evt.status}
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-400">
                                Started: {new Date(evt.startTime).toLocaleTimeString()}
                                {evt.recoveryTime && ` • Recovered: ${new Date(evt.recoveryTime).toLocaleTimeString()}`}
                              </div>
                              {evt.durationMs !== undefined && evt.durationMs > 0 && (
                                <div className="text-[11px] font-mono text-cyan-400">
                                  Duration: {formatDuration(evt.durationMs)}
                                </div>
                              )}
                            </div>
                            {evt.lastValidGpsLocation && (
                              <a
                                href={`https://www.google.com/maps/search/?api=1&query=${evt.lastValidGpsLocation.latitude},${evt.lastValidGpsLocation.longitude}`}
                                target="_blank"
                                rel="noreferrer"
                                className="text-cyan-400 hover:text-cyan-300 text-[11px] font-semibold flex items-center gap-1 hover:underline"
                              >
                                GPS Pin <ExternalLink className="w-3 h-3" />
                              </a>
                            )}
                          </div>
                        ))}
                    </div>
                  )}
                </div>

              </div>

              {/* Modal Footer */}
              <div className="p-4 border-t border-slate-800 bg-slate-950/80 flex items-center justify-between">
                <span className="text-[11px] text-slate-500">
                  APEC Compliance Monitoring Engine v1.0.20
                </span>
                <button
                  type="button"
                  onClick={() => setIsDetailModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold transition-colors"
                >
                  Close
                </button>
              </div>

            </motion.div>
          </div>
        )}
      </AnimatePresence>

    </div>
  );
}

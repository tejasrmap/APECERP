import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  MapPin, 
  Clock, 
  Shield, 
  Loader2, 
  AlertCircle, 
  Users,
  Search, 
  Map, 
  Navigation, 
  Maximize2,
  ShieldAlert,
  WifiOff,
  AlertTriangle,
  RefreshCw,
  MapPinOff,
  Activity,
  CheckCircle2,
  Radio,
  Copy,
  Check,
  Info,
  X,
  SlidersHorizontal,
  Battery,
  BatteryCharging
} from 'lucide-react';
import { 
  collection, 
  onSnapshot, 
  query, 
  where, 
  getDocs, 
  Timestamp, 
  orderBy, 
  limit 
} from 'firebase/firestore';
import { useOutletContext, useNavigate } from 'react-router-dom';
import { db, auth } from '../firebase';
import { buildScopedQueries, classifyErpError, recordStructuredDiagnostic } from '../utils/firestoreQueryScope';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { resolveEmployeeHex } from './colorUtils';
import { 
  isValidCoordinate,
  isOperationalIndiaCoordinate,
  formatRelativeTime,
  calculateHaversineDistanceMeters,
  aggregateLiveTrackingData,
  generateDiagnosticsReport,
  parseTimestamp,
  toOperationalDateKey,
  LiveTrackingRecord,
  LiveConnectionState,
  TechnicianTrackingStatus
} from '../utils/liveTrackingService';

const getDefaultSiteCoordinates = (siteName: string) => {
  const name = (siteName || '').toLowerCase();
  if (name.includes('hubli')) return { latitude: 15.3647, longitude: 75.1240 };
  if (name.includes('koppal')) return { latitude: 15.3533, longitude: 76.1554 };
  if (name.includes('dharwad')) return { latitude: 15.4589, longitude: 75.0078 };
  if (name.includes('vijayawada') || name.includes('vja') || name.includes('vga')) return { latitude: 16.5062, longitude: 80.6480 };
  if (name.includes('gudivada') || name.includes('gdv')) return { latitude: 16.4419, longitude: 80.9928 };
  if (name.includes('hyderabad') || name.includes('hyd')) return { latitude: 17.3850, longitude: 78.4867 };
  if (name.includes('karimnagar')) return { latitude: 18.4386, longitude: 79.1288 };
  if (name.includes('visakhapatnam') || name.includes('vizag')) return { latitude: 17.6868, longitude: 83.2185 };
  if (name.includes('tirupati')) return { latitude: 13.6288, longitude: 79.4192 };
  return { latitude: 15.3647, longitude: 75.1240 }; // regional reference
};

export default function LiveTracking() {
  const navigate = useNavigate();
  const { isAdmin, isManager, userAccess, userProfile } = useOutletContext<any>() || {};
  
  // UI & Filter state
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedEmpId, setSelectedEmpId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'clocked_in' | 'on_site' | 'off_site' | 'issues'>('active');
  const [mobileTab, setMobileTab] = useState<'map' | 'list'>('map');
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const [copiedDiagnostics, setCopiedDiagnostics] = useState(false);

  // Raw Firestore data stores
  const [teamList, setTeamList] = useState<any[]>([]);
  const [projectsList, setProjectsList] = useState<any[]>([]);
  const [schedulesList, setSchedulesList] = useState<any[]>([]);
  const [attendanceList, setAttendanceList] = useState<any[]>([]);
  const [todayTelemetry, setTodayTelemetry] = useState<any[]>([]);
  const [heartbeatsMap, setHeartbeatsMap] = useState<Record<string, any>>({});
  const [integrityEventsList, setIntegrityEventsList] = useState<any[]>([]);
  const [geocodedAddresses, setGeocodedAddresses] = useState<{ [key: string]: string }>({});

  // 4-Layer Connection & Resilience State
  const [connectionState, setConnectionState] = useState<LiveConnectionState>('CONNECTING');
  const [activeDataSource, setActiveDataSource] = useState<string>('Initializing');
  const [lastSyncTime, setLastSyncTime] = useState<Date | null>(null);
  const [syncLatencyMs, setSyncLatencyMs] = useState<number>(0);
  const [retryCount, setRetryCount] = useState<number>(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Map refs
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const [mapInstance, setMapInstance] = useState<L.Map | null>(null);
  const [mapError, setMapError] = useState<string | null>(null);
  const markersRef = useRef<{ [key: string]: L.Marker }>({});
  const polylinesRef = useRef<{ [key: string]: L.Polyline }>({});
  const projectMarkersRef = useRef<L.Marker[]>([]);
  const inFlightGeocodesRef = useRef<Set<string>>(new Set());

  // Polling timer ref for Layer 3 fallback
  const pollingTimerRef = useRef<any>(null);
  const initialFetchCompletedRef = useRef<boolean>(false);
  const realtimeActiveRef = useRef<boolean>(false);

  // -------------------------------------------------------------
  // LAYER 1: Authoritative Initial Fetch (Fast < 500ms initial paint)
  // -------------------------------------------------------------
  const executeAuthoritativeFetch = useCallback(async () => {
    if (!db) return;
    const fetchStart = Date.now();

    try {
      const todayStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
      const activeEmail = (userAccess?.employeeEmail || userProfile?.email || auth?.currentUser?.email || '').toLowerCase();
      const scopeInput = {
        isAdmin: Boolean(isAdmin),
        userAccess: userAccess || (isManager ? { role: 'MANAGER' as const } : undefined),
        userProfile,
        authUid: auth?.currentUser?.uid,
        authEmail: activeEmail,
      };

      const fetchScoped = async (
        colName: string,
        opts: { emailField?: string; employeeIdField?: string; extra?: any[]; adminLim?: number; scopedLim?: number }
      ) => {
        const { queries } = buildScopedQueries(collection(db, colName), scopeInput, {
          emailField: opts.emailField || 'userEmail',
          employeeIdField: opts.employeeIdField || 'employeeId',
          extraConstraints: isAdmin ? opts.extra : undefined,
          adminLimit: opts.adminLim ?? 300,
          scopedLimit: opts.scopedLim ?? 250,
        });
        if (queries.length === 0) return [];
        const snaps = await Promise.all(queries.map((q) => getDocs(q)));
        const map = new globalThis.Map<string, any>();
        snaps.forEach((s) => s.docs.forEach((d) => map.set(d.id, { id: d.id, ...d.data() })));
        return Array.from(map.values());
      };

      const [
        teamRes,
        projectsRes,
        schedulesRes,
        attendanceRes,
        attendanceRecentRes,
        sessionsRes,
        telemetryRes,
        heartbeatRes,
        eventsRes
      ] = await Promise.allSettled([
        getDocs(collection(db, isAdmin ? 'team' : 'team_directory')).then(s => s.docs.map(d => ({ id: d.id, ...d.data() }))),
        getDocs(collection(db, 'projects')).then(s => s.docs.map(d => ({ id: d.id, ...d.data() }))),
        fetchScoped('schedules', { emailField: 'technicianEmail', employeeIdField: 'technicianId', scopedLim: 200 }),
        fetchScoped('attendance', { extra: [where('date', '==', todayStr)], adminLim: 400, scopedLim: 400 }),
        isAdmin
          ? getDocs(query(collection(db, 'attendance'), orderBy('timestamp', 'desc'), limit(250))).then(s => s.docs.map(d => ({ id: d.id, ...d.data() })))
          : Promise.resolve([]),
        fetchScoped('attendance_sessions', { extra: [where('date', '==', todayStr)], adminLim: 250, scopedLim: 200 }),
        fetchScoped('telemetry', { extra: [orderBy('timestamp', 'desc')], adminLim: 1000, scopedLim: 250 }),
        fetchScoped('tracking_heartbeats', { extra: [orderBy('timestamp', 'desc')], adminLim: 600, scopedLim: 150 }),
        fetchScoped('tracking_integrity_events', { extra: [where('status', '==', 'OPEN')], adminLim: 50, scopedLim: 30 }),
      ]);

      if (teamRes.status === 'fulfilled') {
        setTeamList(teamRes.value);
      }
      if (projectsRes.status === 'fulfilled') {
        setProjectsList(projectsRes.value);
      }
      if (schedulesRes.status === 'fulfilled') {
        setSchedulesList(schedulesRes.value);
      }
      {
        const mergedAtt = new globalThis.Map<string, any>();
        if (attendanceRes.status === 'fulfilled') {
          attendanceRes.value.forEach((a: any) => mergedAtt.set(a.id, a));
        }
        if (attendanceRecentRes.status === 'fulfilled') {
          attendanceRecentRes.value.forEach((a: any) => mergedAtt.set(a.id, a));
        }
        if (sessionsRes.status === 'fulfilled') {
          sessionsRes.value.forEach((s: any) => mergedAtt.set(`sess_${s.id}`, s));
        }
        if (mergedAtt.size > 0 || attendanceRes.status === 'fulfilled') {
          setAttendanceList(
            Array.from(mergedAtt.values()).filter((a: any) => {
              const parsed = parseTimestamp(a.timestamp || a.punchIn || a.checkInTimestamp);
              const d = a.date || (parsed ? toOperationalDateKey(parsed) : '');
              return !d || d === todayStr;
            })
          );
        }
      }
      if (telemetryRes.status === 'fulfilled') {
        const presentDayTelemetry = telemetryRes.value.filter((item: any) => {
          const ts = parseTimestamp(item?.timestamp);
          if (!ts) return false;
          if (toOperationalDateKey(ts) !== todayStr) return false;
          return !item?.date || String(item.date).trim() === todayStr;
        });
        setTodayTelemetry(presentDayTelemetry);
      }
      if (heartbeatRes.status === 'fulfilled') {
        const sortedHeartbeats = [...heartbeatRes.value].sort(
          (a: any, b: any) =>
            (parseTimestamp(b.timestamp || b.lastValidLocationTime)?.getTime() || 0) -
            (parseTimestamp(a.timestamp || a.lastValidLocationTime)?.getTime() || 0)
        );
        const hbMap: Record<string, any> = {};
        sortedHeartbeats.forEach((data: any) => {
          const keys = [
            data.employeeId,
            data.employeeId ? String(data.employeeId).toLowerCase() : null,
            data.userId,
            data.userEmail ? String(data.userEmail).toLowerCase() : null,
            data.id
          ].filter(Boolean) as string[];

          keys.forEach(k => {
            if (!hbMap[k]) hbMap[k] = data;
          });
        });
        setHeartbeatsMap(hbMap);
      }
      if (eventsRes.status === 'fulfilled') {
        setIntegrityEventsList(eventsRes.value.filter((e: any) => !e.status || e.status === 'OPEN'));
      }

      const elapsed = Date.now() - fetchStart;
      setSyncLatencyMs(elapsed);
      setLastSyncTime(new Date());
      initialFetchCompletedRef.current = true;

      // If realtime hasn't connected yet, mark as active Initial Fetch
      if (!realtimeActiveRef.current) {
        setActiveDataSource('Authoritative Snapshot');
      }
    } catch (err: any) {
      recordStructuredDiagnostic(classifyErpError(err, 'LiveTracking', 'initial-fetch'));
      console.warn('Authoritative initial fetch partial error:', err?.code || err?.message);
    }
  }, [isAdmin, isManager, userAccess, userProfile]);

  // -------------------------------------------------------------
  // LAYER 2 & LAYER 3: Realtime Listeners with Fallback Polling
  // -------------------------------------------------------------
  useEffect(() => {
    if (!db) {
      setConnectionState('ERROR');
      setErrorMessage('Database connection unavailable');
      return;
    }

    // Check device online state
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setConnectionState('OFFLINE');
      setActiveDataSource('Offline Mode');
    }

    // Step 1: Run authoritative initial fetch immediately
    executeAuthoritativeFetch();

    // Step 2: Establish Realtime Listeners
    const todayStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);

    let streamActiveCount = 0;
    const markStreamSuccess = () => {
      streamActiveCount++;
      realtimeActiveRef.current = true;
      setConnectionState('CONNECTED');
      setActiveDataSource('Real-time Stream');
      setErrorMessage(null);
      setLastSyncTime(new Date());

      // If fallback polling was running, clear it now that stream is healthy
      if (pollingTimerRef.current) {
        clearInterval(pollingTimerRef.current);
        pollingTimerRef.current = null;
      }
    };

    // Timeout guard: if realtime stream takes > 6s, gracefully fallback to polling without wiping UI
    const fallbackTimer = setTimeout(() => {
      if (!realtimeActiveRef.current) {
        console.warn('Real-time stream negotiation slow, activating Layer 3 Fallback Polling');
        setConnectionState('DEGRADED');
        setActiveDataSource('Fallback Polling (20s)');
        startFallbackPolling();
      }
    }, 6000);

    const startFallbackPolling = () => {
      if (pollingTimerRef.current) return;
      pollingTimerRef.current = setInterval(() => {
        executeAuthoritativeFetch();
      }, 20000);
    };

    // Role-scoped Realtime Subscriptions
    const activeEmail = (userAccess?.employeeEmail || userProfile?.email || auth?.currentUser?.email || '').toLowerCase();
    const scopeInput = {
      isAdmin: Boolean(isAdmin),
      userAccess: userAccess || (isManager ? { role: 'MANAGER' as const } : undefined),
      userProfile,
      authUid: auth?.currentUser?.uid,
      authEmail: activeEmail,
    };

    const subUnsubs: (() => void)[] = [];

    subUnsubs.push(onSnapshot(collection(db, isAdmin ? 'team' : 'team_directory'), (snap) => {
      setTeamList(snap.docs.map(d => ({ id: d.id, ...d.data() })));
      markStreamSuccess();
    }, (err) => {
      recordStructuredDiagnostic(classifyErpError(err, 'LiveTracking', 'directory-stream'));
      console.warn('Directory realtime subscription error:', err?.code);
      setConnectionState('DEGRADED');
      setActiveDataSource('Fallback Polling (20s)');
      startFallbackPolling();
    }));

    subUnsubs.push(onSnapshot(collection(db, 'projects'), (snap) => {
      setProjectsList(snap.docs.map(d => ({ id: d.id, ...d.data() })));
      markStreamSuccess();
    }, (err) => {
      console.warn('Projects realtime error:', err?.code);
    }));

    const subscribeScoped = (
      colName: string,
      opts: { emailField?: string; employeeIdField?: string; extra?: any[]; adminLim?: number; scopedLim?: number },
      onData: (rows: any[]) => void,
      onErr?: (err: any) => void
    ) => {
      const { queries } = buildScopedQueries(collection(db, colName), scopeInput, {
        emailField: opts.emailField || 'userEmail',
        employeeIdField: opts.employeeIdField || 'employeeId',
        extraConstraints: isAdmin ? opts.extra : undefined,
        adminLimit: opts.adminLim ?? 300,
        scopedLimit: opts.scopedLim ?? 150,
      });
      const perQueryMaps = queries.map(() => new globalThis.Map<string, any>());
      queries.forEach((q, qIdx) => {
        subUnsubs.push(
          onSnapshot(
            q,
            (snap) => {
              const qMap = new globalThis.Map<string, any>();
              snap.docs.forEach((d) => qMap.set(d.id, { id: d.id, ...d.data() }));
              perQueryMaps[qIdx] = qMap;

              const merged = new globalThis.Map<string, any>();
              perQueryMaps.forEach((m) => m.forEach((val, key) => merged.set(key, val)));
              onData(Array.from(merged.values()));
              markStreamSuccess();
            },
            (err) => {
              recordStructuredDiagnostic(classifyErpError(err, 'LiveTracking', `${colName}-stream`));
              if (onErr) onErr(err);
            }
          )
        );
      });
    };

    subscribeScoped('schedules', { emailField: 'technicianEmail', employeeIdField: 'technicianId' }, (rows) => {
      setSchedulesList(rows);
    });

    const attSources: Record<string, any[]> = { byDate: [], recent: [], sessions: [] };
    const emitMergedAttendance = () => {
      const merged = new globalThis.Map<string, any>();
      attSources.byDate.forEach((a: any) => merged.set(a.id, a));
      attSources.recent.forEach((a: any) => merged.set(a.id, a));
      attSources.sessions.forEach((s: any) => merged.set(`sess_${s.id}`, s));
      setAttendanceList(
        Array.from(merged.values()).filter((a: any) => {
          const parsed = parseTimestamp(a.timestamp || a.punchIn || a.checkInTimestamp);
          const d = a.date || (parsed ? toOperationalDateKey(parsed) : '');
          return !d || d === todayStr;
        })
      );
    };

    subscribeScoped('attendance', { extra: [where('date', '==', todayStr)], adminLim: 400, scopedLim: 400 }, (rows) => {
      attSources.byDate = rows;
      emitMergedAttendance();
    });

    if (isAdmin) {
      subUnsubs.push(
        onSnapshot(
          query(collection(db, 'attendance'), orderBy('timestamp', 'desc'), limit(250)),
          (snap) => {
            attSources.recent = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
            emitMergedAttendance();
            markStreamSuccess();
          },
          (err) => {
            console.warn('Recent attendance stream error:', err?.code);
          }
        )
      );
    }

    subscribeScoped('attendance_sessions', { extra: [where('date', '==', todayStr)], adminLim: 250, scopedLim: 200 }, (rows) => {
      attSources.sessions = rows;
      emitMergedAttendance();
    });

    subscribeScoped(
      'telemetry',
      { extra: [orderBy('timestamp', 'desc')], adminLim: 800, scopedLim: 250 },
      (rows) => {
        const presentDayRows = rows.filter((item: any) => {
          const ts = parseTimestamp(item?.timestamp);
          if (!ts) return false;
          if (toOperationalDateKey(ts) !== todayStr) return false;
          return !item?.date || String(item.date).trim() === todayStr;
        });
        setTodayTelemetry(presentDayRows);
      },
      (err) => {
        setErrorMessage(err.message || 'Stream error');
        setConnectionState('DEGRADED');
        setActiveDataSource('Fallback Polling (20s)');
        startFallbackPolling();
      }
    );

    subscribeScoped(
      'tracking_heartbeats',
      { extra: [orderBy('timestamp', 'desc')], adminLim: 600, scopedLim: 150 },
      (rows) => {
        const sortedRows = [...rows].sort(
          (a: any, b: any) =>
            (parseTimestamp(b.timestamp || b.lastValidLocationTime)?.getTime() || 0) -
            (parseTimestamp(a.timestamp || a.lastValidLocationTime)?.getTime() || 0)
        );
        const hbMap: Record<string, any> = {};
        sortedRows.forEach((data: any) => {
          const keys = [
            data.employeeId,
            data.employeeId ? String(data.employeeId).toLowerCase() : null,
            data.userId,
            data.userEmail ? String(data.userEmail).toLowerCase() : null,
            data.id
          ].filter(Boolean) as string[];
          keys.forEach(k => {
            if (!hbMap[k]) hbMap[k] = data;
          });
        });
        setHeartbeatsMap(hbMap);
      }
    );

    subscribeScoped(
      'tracking_integrity_events',
      { extra: [where('status', '==', 'OPEN')], adminLim: 50, scopedLim: 30 },
      (rows) => setIntegrityEventsList(rows.filter(r => !r.status || r.status === 'OPEN'))
    );

    const unsubTeam = () => subUnsubs.forEach(u => u());
    const unsubProjects = () => {};
    const unsubSchedules = () => {};
    const unsubAttendance = () => {};
    const unsubTelemetry = () => {};
    const unsubHeartbeats = () => {};
    const unsubEvents = () => {};

    // -------------------------------------------------------------
    // LAYER 4: Network & State Recovery Handlers
    // -------------------------------------------------------------
    const handleOnline = () => {
      setConnectionState('CONNECTING');
      setActiveDataSource('Reconnecting...');
      setRetryCount(prev => prev + 1);
      // Jittered reconnect delay (500 - 1500ms)
      const jitter = Math.floor(Math.random() * 1000) + 500;
      setTimeout(() => {
        executeAuthoritativeFetch();
      }, jitter);
    };

    const handleOffline = () => {
      setConnectionState('OFFLINE');
      setActiveDataSource('Device Offline');
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      clearTimeout(fallbackTimer);
      if (pollingTimerRef.current) {
        clearInterval(pollingTimerRef.current);
        pollingTimerRef.current = null;
      }
      unsubTeam();
      unsubProjects();
      unsubSchedules();
      unsubAttendance();
      unsubTelemetry();
      unsubHeartbeats();
      unsubEvents();
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [executeAuthoritativeFetch]);

  // -------------------------------------------------------------
  // Process Aggregated Tracking State
  // -------------------------------------------------------------
  const aggregatedData = useMemo(() => {
    return aggregateLiveTrackingData({
      teamList,
      projectsList,
      schedulesList,
      attendanceList,
      telemetryList: todayTelemetry,
      heartbeatsMap,
      integrityEventsList
    });
  }, [teamList, projectsList, schedulesList, attendanceList, todayTelemetry, heartbeatsMap, integrityEventsList]);

  const { records: trackingRecords, summary } = aggregatedData;

  // Filtered Technician List
  const filteredRecords = useMemo(() => {
    return trackingRecords.filter(rec => {
      const term = searchTerm.toLowerCase();
      const matchesSearch = (
        rec.name.toLowerCase().includes(term) ||
        rec.employeeId.toLowerCase().includes(term) ||
        (rec.branch || '').toLowerCase().includes(term) ||
        (rec.address || '').toLowerCase().includes(term) ||
        (rec.assignedProjectName || '').toLowerCase().includes(term)
      );

      if (!matchesSearch) return false;

      if (statusFilter === 'active') {
        return rec.trackingStatus === 'LIVE' || rec.trackingStatus === 'STALE';
      }
      if (statusFilter === 'clocked_in') {
        return rec.isClockedIn;
      }
      if (statusFilter === 'on_site') return rec.isVerifiedOnSite;
      if (statusFilter === 'off_site') return !rec.isVerifiedOnSite && (rec.isOnShift || rec.isClockedIn);
      if (statusFilter === 'issues') {
        return rec.trackingStatus === 'GPS_DISABLED' || 
               rec.trackingStatus === 'PERMISSION_REVOKED' || 
               rec.trackingStatus === 'INTERRUPTED' ||
               rec.trackingStatus === 'NO_FIX';
      }
      return true; // 'all'
    });
  }, [trackingRecords, searchTerm, statusFilter]);

  // Reverse Geocoding Rate-Limited Trigger
  useEffect(() => {
    const fetchGeocode = async (lat: number, lon: number, key: string) => {
      try {
        const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lon}`, {
          headers: { 'User-Agent': 'APECERP-LiveTracking/1.0' }
        });
        if (res.ok) {
          const data = await res.json();
          if (data && data.display_name) {
            setGeocodedAddresses(prev => ({ ...prev, [key]: data.display_name }));
          }
        }
      } catch (err) {
        console.warn("Client-side reverse geocoding skipped:", err);
      }
    };

    let delay = 0;
    const timers: ReturnType<typeof setTimeout>[] = [];
    trackingRecords.forEach((rec) => {
      if (rec.latitude && rec.longitude && rec.hasValidLocation) {
        const key = `${rec.latitude.toFixed(6)},${rec.longitude.toFixed(6)}`;
        const needsGeocode = !rec.address || rec.address.startsWith('Field') || rec.address.startsWith('Heartbeat');
        if (needsGeocode && !geocodedAddresses[key] && !inFlightGeocodesRef.current.has(key)) {
          inFlightGeocodesRef.current.add(key);
          const t = setTimeout(() => fetchGeocode(rec.latitude!, rec.longitude!, key), delay);
          timers.push(t);
          delay += 1100;
        }
      }
    });

    return () => {
      timers.forEach(t => clearTimeout(t));
    };
  }, [trackingRecords, geocodedAddresses]);

  // -------------------------------------------------------------
  // Initialize Leaflet Map
  // -------------------------------------------------------------
  useEffect(() => {
    if (!mapContainerRef.current) return;
    try {
      const map = L.map(mapContainerRef.current, {
        zoomControl: false
      }).setView([15.3647, 75.1240], 6);

      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
        className: 'map-clean-light'
      }).addTo(map);

      L.control.zoom({ position: 'bottomright' }).addTo(map);

      setMapInstance(map);
      setMapError(null);

      setTimeout(() => {
        map.invalidateSize();
      }, 250);

      return () => {
        map.remove();
        setMapInstance(null);
        projectMarkersRef.current = [];
      };
    } catch (err: any) {
      console.error('Leaflet Map Initialization Error (LiveTracking):', err);
      setMapError(err.message || String(err));
    }
  }, []);

  // -------------------------------------------------------------
  // Render Map Markers & Route Lines
  // -------------------------------------------------------------
  useEffect(() => {
    if (!mapInstance) return;
    const map = mapInstance;

    // Clear old markers
    Object.keys(markersRef.current).forEach(id => markersRef.current[id].remove());
    markersRef.current = {};

    Object.keys(polylinesRef.current).forEach(id => polylinesRef.current[id].remove());
    polylinesRef.current = {};

    projectMarkersRef.current.forEach(m => m.remove());
    projectMarkersRef.current = [];

    // 1. Plot Project Sites
    projectsList.forEach(p => {
      let lat = parseFloat(p.latitude);
      let lng = parseFloat(p.longitude);

      if (!isValidCoordinate(lat, lng)) {
        const defaults = getDefaultSiteCoordinates(p.site || p.name || '');
        lat = defaults.latitude;
        lng = defaults.longitude;
      }

      const pos: L.LatLngExpression = [lat, lng];

      let colorClass = 'border-amber-500 text-amber-500 bg-amber-950/20';
      let statusColor = '#f59e0b';
      if (p.status === 'Active') {
        colorClass = 'border-emerald-500 text-emerald-500 bg-emerald-950/20';
        statusColor = '#10b981';
      } else if (p.status === 'Completed') {
        colorClass = 'border-cyan-500 text-cyan-500 bg-cyan-950/20';
        statusColor = '#06b6d4';
      }

      const projectHtml = `
        <div class="relative flex items-center justify-center w-8 h-8 rounded-full border-2 shadow-lg bg-slate-900/90 ${colorClass}">
          <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0z"/><circle cx="12" cy="10" r="3"/></svg>
        </div>
      `;

      const projectIcon = L.divIcon({
        className: 'custom-project-marker',
        html: projectHtml,
        iconSize: [32, 32],
        iconAnchor: [16, 16],
        popupAnchor: [0, -16]
      });

      const popupContent = `
        <div class="p-3 min-w-[180px] text-slate-200 bg-[#0e1422]/95 backdrop-blur border border-slate-800 rounded-xl font-sans shadow-2xl">
          <h4 class="text-xs font-bold text-cyan-400 mb-1 leading-normal">${p.name}</h4>
          <div class="space-y-0.5 text-[10px] text-slate-400">
            <p><strong class="text-slate-300 font-semibold">Site:</strong> ${p.site || 'N/A'}</p>
            <p><strong class="text-slate-300 font-semibold">Manager:</strong> ${p.manager || 'N/A'}</p>
            <p><strong class="text-slate-300 font-semibold">Status:</strong> <span style="color: ${statusColor}; font-weight: bold;">${p.status || 'Active'}</span></p>
          </div>
        </div>
      `;

      const marker = L.marker(pos, { icon: projectIcon, title: p.name })
        .addTo(map)
        .bindPopup(popupContent, {
          closeButton: false,
          className: 'leaflet-custom-popup',
          offset: [0, -8]
        });

      projectMarkersRef.current.push(marker);
    });

    const regionalBounds: L.LatLngExpression[] = [];
    const allBounds: L.LatLngExpression[] = [];

    // Include valid project sites in bounds
    projectsList.forEach(p => {
      const lat = parseFloat(p.latitude);
      const lng = parseFloat(p.longitude);
      if (isValidCoordinate(lat, lng)) {
        allBounds.push([lat, lng]);
        if (isOperationalIndiaCoordinate(lat, lng)) {
          regionalBounds.push([lat, lng]);
        }
      }
    });

    // 2. Plot Technicians with VALID coordinates only
    filteredRecords.forEach(emp => {
      if (!emp.hasValidLocation || emp.latitude === null || emp.longitude === null) {
        // Strict integrity: Do NOT plot fake dummy coordinates!
        return;
      }

      // Exclude foreign/emulator coordinates (e.g. Malaysia, US default emulator)
      // from the Indian regional operations map to avoid stretching bounds across oceans.
      if (emp.isAnomalousLocation) {
        return;
      }

      const pos: L.LatLngExpression = [emp.latitude, emp.longitude];
      allBounds.push(pos);
      if (isOperationalIndiaCoordinate(emp.latitude, emp.longitude)) {
        regionalBounds.push(pos);
      }

      const empColorHex = resolveEmployeeHex(emp.id, emp.avatar);
      const isSelected = selectedEmpId === emp.id;
      const isAnySelected = selectedEmpId !== null;

      // Status indicator ring
      let statusIndicatorBg = 'bg-slate-500';
      if (emp.trackingStatus === 'LIVE') {
        statusIndicatorBg = emp.isVerifiedOnSite ? 'bg-emerald-500' : 'bg-cyan-400';
      } else if (emp.trackingStatus === 'STALE') {
        statusIndicatorBg = 'bg-amber-400';
      } else if (emp.trackingStatus === 'GPS_DISABLED' || emp.trackingStatus === 'PERMISSION_REVOKED') {
        statusIndicatorBg = 'bg-rose-500';
      }

      // Draw Route Polylines
      if (emp.routePoints && emp.routePoints.length >= 2) {
        const latlngs = emp.routePoints.map(pt => [pt.latitude, pt.longitude] as L.LatLngExpression);
        const pathGroup = L.featureGroup();

        let opacityGlow = 0.15;
        let opacityMain = 0.85;
        let weightMain = 3;
        let weightGlow = 6;

        if (isAnySelected) {
          if (isSelected) {
            opacityGlow = 0.35;
            opacityMain = 1.0;
            weightMain = 4.5;
            weightGlow = 8.5;
          } else {
            opacityGlow = 0.05;
            opacityMain = 0.15;
            weightMain = 2.0;
            weightGlow = 4.0;
          }
        }

        // Glow line
        L.polyline(latlngs, {
          color: empColorHex,
          weight: weightGlow,
          opacity: opacityGlow,
          lineJoin: 'round',
          lineCap: 'round'
        }).addTo(pathGroup);

        // Main line
        L.polyline(latlngs, {
          color: empColorHex,
          weight: weightMain,
          opacity: opacityMain,
          lineJoin: 'round',
          lineCap: 'round'
        }).addTo(pathGroup);

        // Intermediate waypoints
        emp.routePoints.forEach((pt, idx) => {
          if (idx > 0 && idx < emp.routePoints.length - 1) {
            L.circleMarker([pt.latitude, pt.longitude], {
              radius: isSelected ? 3.5 : 2.5,
              fillColor: '#ffffff',
              fillOpacity: 1,
              color: empColorHex,
              weight: isSelected ? 2.5 : 1.5,
              opacity: opacityMain
            }).addTo(pathGroup);
          }
        });

        pathGroup.addTo(map);
        polylinesRef.current[emp.id] = pathGroup as any;
      }

      const key = `${emp.latitude.toFixed(6)},${emp.longitude.toFixed(6)}`;
      const displayAddress = geocodedAddresses[key] || emp.address || `${emp.latitude.toFixed(4)}, ${emp.longitude.toFixed(4)}`;

      // Custom Dark Popup
      const popupContent = `
        <div class="p-3.5 min-w-[230px] text-slate-200 bg-[#0e1422]/95 backdrop-blur border border-slate-800 rounded-xl font-sans shadow-2xl">
          <div class="flex items-center gap-2 mb-2">
            ${emp.photoUrl 
              ? `<img src="${emp.photoUrl}" class="w-9 h-9 rounded-full object-cover border-2" style="border-color: ${empColorHex};" />`
              : `<div class="w-9 h-9 rounded-full flex items-center justify-center text-xs font-bold border-2" style="background-color: ${empColorHex}15; border-color: ${empColorHex}; color: ${empColorHex};">${emp.name.slice(0, 2).toUpperCase()}</div>`
            }
            <div>
              <h4 class="text-xs font-bold text-white leading-none">${emp.name}</h4>
              <span class="text-[9px] font-mono font-bold" style="color: ${empColorHex};">${emp.employeeId}</span>
            </div>
          </div>
          <div class="space-y-1 text-[10px] text-slate-400 border-t border-slate-800/80 pt-1.5 font-sans">
            <p><strong class="text-slate-300 font-semibold">Site / Project:</strong> ${emp.assignedProjectName || 'Unassigned'}</p>
            <p><strong class="text-slate-300 font-semibold">Geofence:</strong> ${
              emp.isVerifiedOnSite 
                ? '<span class="text-emerald-400 font-bold">On-Site</span>' 
                : `<span class="text-rose-400 font-bold">Off-Site${emp.siteDistanceMeters ? ` (${emp.siteDistanceMeters}m away)` : ''}</span>`
            }</p>
            ${emp.isAnomalousLocation ? `<div class="mb-1.5 px-2 py-0.5 rounded bg-amber-500/20 border border-amber-500/40 text-[9.5px] font-bold text-amber-300">⚠️ Foreign / Emulator GPS</div>` : ''}
            <p><strong class="text-slate-300 font-semibold">Telemetry Status:</strong> <span class="font-bold text-cyan-300">${emp.trackingStatus}</span></p>
            ${emp.clockInTime ? `<p><strong class="text-slate-300 font-semibold">Clocked In:</strong> ${emp.clockInTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</p>` : ''}
            ${emp.lastTrackedTime ? `<p><strong class="text-slate-300 font-semibold">Last Fix:</strong> ${emp.lastTrackedTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} <span class="text-slate-400 font-normal">(${formatRelativeTime(emp.lastTrackedTime)})</span></p>` : ''}
            <p class="text-[9px] text-slate-500 mt-1.5 leading-normal italic border-t border-slate-800/60 pt-1">${displayAddress.slice(0, 75)}...</p>
          </div>
        </div>
      `;

      // Custom Circular Avatar Marker
      const avatarHtml = `
        <div class="relative flex items-center justify-center w-10 h-10 rounded-full border-2 shadow-lg transition-all duration-300 transform ${
          isSelected ? 'scale-125 z-[1000]' : isAnySelected ? 'opacity-40 scale-95' : 'hover:scale-110'
        }" style="border-color: ${empColorHex}; background-color: ${empColorHex}22; color: ${empColorHex};">
          ${emp.photoUrl 
            ? `<img src="${emp.photoUrl}" class="w-full h-full rounded-full object-cover" />`
            : `<span class="text-xs font-black uppercase tracking-wider">${emp.name.slice(0, 2).toUpperCase()}</span>`
          }
          <span class="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border border-slate-900 ${statusIndicatorBg}"></span>
        </div>
      `;

      const avatarIcon = L.divIcon({
        className: 'custom-avatar-marker',
        html: avatarHtml,
        iconSize: [40, 40],
        iconAnchor: [20, 20],
        popupAnchor: [0, -20]
      });

      const marker = L.marker(pos, {
        icon: avatarIcon,
        title: emp.name,
        zIndexOffset: isSelected ? 1000 : 0
      })
        .addTo(map)
        .bindPopup(popupContent, {
          closeButton: false,
          className: 'leaflet-custom-popup',
          offset: [0, -10]
        });

      marker.on('click', () => {
        setSelectedEmpId(emp.id);
        map.setView(pos, 13);
      });

      markersRef.current[emp.id] = marker;
    });

    // Auto-fit bounds on initial load if map is zoomed out (prefer regional India bounds)
    const fitTarget = regionalBounds.length > 0 ? regionalBounds : allBounds;
    if (fitTarget.length > 0 && map.getZoom() <= 7) {
      setTimeout(() => {
        map.invalidateSize();
        map.fitBounds(fitTarget as L.LatLngBoundsExpression, { padding: [50, 50], maxZoom: 14 });
      }, 100);
    }
  }, [filteredRecords, mapInstance, projectsList, selectedEmpId, geocodedAddresses]);

  // Mobile tab resize invalidation
  useEffect(() => {
    if (mapInstance && mobileTab === 'map') {
      const timer = setTimeout(() => {
        mapInstance.invalidateSize();
      }, 150);
      return () => clearTimeout(timer);
    }
  }, [mobileTab, mapInstance]);

  // Handle Technician Card Click
  const handleSelectEmployee = (emp: LiveTrackingRecord) => {
    if (selectedEmpId === emp.id) {
      setSelectedEmpId(null);
      if (mapInstance) mapInstance.closePopup();
    } else {
      setSelectedEmpId(emp.id);
      if (typeof window !== 'undefined' && window.innerWidth < 1024) {
        setMobileTab('map');
      }
      if (mapInstance && emp.hasValidLocation && emp.latitude !== null && emp.longitude !== null) {
        mapInstance.setView([emp.latitude, emp.longitude], 14);
        const marker = markersRef.current[emp.id];
        if (marker) marker.openPopup();
      }
    }
  };

  // Fit all bounds (prefer regional India bounds to prevent emulator/foreign coordinate distortion)
  const handleFitAllBounds = () => {
    if (!mapInstance) return;
    const regionalBounds: L.LatLngExpression[] = [];
    const allBounds: L.LatLngExpression[] = [];

    projectsList.forEach(p => {
      const lat = parseFloat(p.latitude);
      const lng = parseFloat(p.longitude);
      if (isValidCoordinate(lat, lng)) {
        allBounds.push([lat, lng]);
        if (isOperationalIndiaCoordinate(lat, lng)) {
          regionalBounds.push([lat, lng]);
        }
      }
    });

    filteredRecords.forEach(emp => {
      if (emp.hasValidLocation && emp.latitude !== null && emp.longitude !== null && !emp.isAnomalousLocation) {
        allBounds.push([emp.latitude, emp.longitude]);
        if (isOperationalIndiaCoordinate(emp.latitude, emp.longitude)) {
          regionalBounds.push([emp.latitude, emp.longitude]);
        }
      }
    });

    const defaultRegionalBounds: L.LatLngExpression[] = [[14.0, 75.0], [18.5, 83.5]];
    const fitTarget = regionalBounds.length > 0 ? regionalBounds : (allBounds.length > 0 ? allBounds : defaultRegionalBounds);
    mapInstance.fitBounds(fitTarget as L.LatLngBoundsExpression, { padding: [50, 50], maxZoom: 14 });
  };

  // Copy Diagnostics JSON
  const handleCopyDiagnostics = () => {
    const report = generateDiagnosticsReport({
      connectionState,
      activeDataSource,
      latencyMs: syncLatencyMs,
      retryCount,
      lastSyncTime,
      summary
    });
    navigator.clipboard.writeText(report);
    setCopiedDiagnostics(true);
    setTimeout(() => setCopiedDiagnostics(false), 2000);
  };

  // Connection Pill Visual Config
  const connectionBadge = useMemo(() => {
    switch (connectionState) {
      case 'CONNECTED':
        return {
          label: 'Live Stream',
          dotClass: 'bg-emerald-400 animate-pulse',
          badgeClass: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/25',
          icon: Radio
        };
      case 'DEGRADED':
        return {
          label: 'Polling (20s)',
          dotClass: 'bg-amber-400 animate-pulse',
          badgeClass: 'bg-amber-500/10 text-amber-400 border-amber-500/25',
          icon: Activity
        };
      case 'CONNECTING':
        return {
          label: 'Connecting...',
          dotClass: 'bg-cyan-400 animate-ping',
          badgeClass: 'bg-cyan-500/10 text-cyan-400 border-cyan-500/25',
          icon: Loader2
        };
      case 'OFFLINE':
        return {
          label: 'Device Offline',
          dotClass: 'bg-rose-400',
          badgeClass: 'bg-rose-500/10 text-rose-400 border-rose-500/25',
          icon: WifiOff
        };
      default:
        return {
          label: 'Standby',
          dotClass: 'bg-slate-400',
          badgeClass: 'bg-slate-800 text-slate-300 border-slate-700',
          icon: Info
        };
    }
  }, [connectionState]);

  return (
    <div className="h-auto lg:h-[calc(100vh-8rem)] min-h-0 lg:min-h-[700px] w-full flex flex-col lg:flex-row gap-3 sm:gap-6 relative z-10 select-none pb-6 lg:pb-0">
      
      {/* Mobile Tab Switcher */}
      <div className="flex lg:hidden items-center p-1 rounded-xl bg-slate-900 border border-slate-800 shrink-0">
        <button
          type="button"
          onClick={() => setMobileTab('map')}
          className={`flex-1 py-2 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1.5 ${
            mobileTab === 'map'
              ? 'bg-cyan-500 text-slate-950 shadow-md'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Map className="w-3.5 h-3.5" />
          <span>Interactive Map ({summary.validCoordsCount})</span>
        </button>
        <button
          type="button"
          onClick={() => setMobileTab('list')}
          className={`flex-1 py-2 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1.5 ${
            mobileTab === 'list'
              ? 'bg-cyan-500 text-slate-950 shadow-md'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Users className="w-3.5 h-3.5" />
          <span>Technicians ({filteredRecords.length})</span>
        </button>
      </div>

      {/* LEFT PANEL: Live Technicians & Health */}
      <div className={`w-full lg:w-96 flex flex-col glass-card border border-white/10 rounded-2xl shadow-xl overflow-hidden shrink-0 ${
        mobileTab === 'list' ? 'h-[500px] sm:h-[580px] flex' : 'hidden lg:flex lg:h-full'
      }`}>
        
        {/* Panel Header */}
        <div className="p-4 border-b border-slate-800 bg-[#090d16]/30">
          <div className="flex justify-between items-center mb-2.5">
            <h3 className="text-sm font-extrabold uppercase tracking-widest text-slate-100 flex items-center gap-1.5">
              <Navigation className="w-4 h-4 text-cyan-400 animate-pulse" />
              Live Telemetry
            </h3>
            
            {/* Connection Status Badge */}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowDiagnostics(true)}
                className={`px-2 py-0.5 rounded-full border text-[9px] font-bold font-mono flex items-center gap-1.5 transition-all cursor-pointer ${connectionBadge.badgeClass}`}
                title="Click to view Live Diagnostics"
              >
                <span className={`w-1.5 h-1.5 rounded-full ${connectionBadge.dotClass}`} />
                <span>{connectionBadge.label}</span>
              </button>
              
              <button
                type="button"
                onClick={() => navigate('/dashboard/tracking-monitor')}
                className="px-2 py-0.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-[9px] font-bold text-rose-300 flex items-center gap-1 transition-all"
                title="Open GPS Compliance & Health Monitor"
              >
                <ShieldAlert className="w-3 h-3 text-rose-400" />
                <span className="hidden sm:inline">Monitor</span>
              </button>
            </div>
          </div>

          {/* Key Metrics Strip */}
          <div className="grid grid-cols-5 gap-1.5 mb-3">
            <div className="p-1.5 rounded-lg bg-slate-950/60 border border-slate-800/80 text-center">
              <span className="text-[8px] font-bold uppercase text-slate-500 block">Monitored</span>
              <span className="text-xs font-mono font-extrabold text-slate-200">{summary.totalMonitored}</span>
            </div>
            <div className={`p-1.5 rounded-lg border text-center ${
              summary.activeTransmissions > 0 
                ? 'bg-cyan-950/30 border-cyan-500/40 text-cyan-300' 
                : 'bg-slate-950/60 border-slate-800/80 text-slate-400'
            }`}>
              <span className="text-[8px] font-bold uppercase text-cyan-400 block">Live Now</span>
              <span className="text-xs font-mono font-extrabold">{summary.activeTransmissions}</span>
            </div>
            <div className="p-1.5 rounded-lg bg-indigo-950/20 border border-indigo-500/20 text-center">
              <span className="text-[8px] font-bold uppercase text-indigo-400 block">Shift Open</span>
              <span className="text-xs font-mono font-extrabold text-indigo-300">{summary.clockedInCount}</span>
            </div>
            <div className="p-1.5 rounded-lg bg-emerald-950/20 border border-emerald-500/20 text-center">
              <span className="text-[8px] font-bold uppercase text-emerald-400 block">On-Site</span>
              <span className="text-xs font-mono font-extrabold text-emerald-300">{summary.onSiteCount}</span>
            </div>
            <div className="p-1.5 rounded-lg bg-rose-950/20 border border-rose-500/20 text-center">
              <span className="text-[8px] font-bold uppercase text-rose-400 block">Issues</span>
              <span className="text-xs font-mono font-extrabold text-rose-300">{summary.gpsIssueCount}</span>
            </div>
          </div>

          {/* Search bar */}
          <div className="relative mb-3">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
            <input
              type="text"
              value={searchTerm}
              placeholder="Search technician, ID, site..."
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full bg-slate-950/40 border border-slate-800 rounded-xl py-2 pl-9 pr-3 text-xs focus:outline-none focus:border-cyan-500 text-slate-100 placeholder:text-slate-500 transition-all shadow-inner"
            />
          </div>

          {/* Status Filter Tabs */}
          <div className="flex gap-1 overflow-x-auto pb-1 scrollbar-none">
            <button
              onClick={() => setStatusFilter('active')}
              className={`py-1 px-2 rounded-lg text-[9.5px] font-bold uppercase tracking-wider transition-all border whitespace-nowrap cursor-pointer ${
                statusFilter === 'active'
                  ? 'bg-cyan-500/15 text-cyan-400 border-cyan-500/40 shadow-[0_0_8px_rgba(6,182,212,0.15)]'
                  : 'bg-slate-950/20 text-slate-400 border-slate-900 hover:text-slate-300'
              }`}
            >
              Live Now ({summary.activeTransmissions})
            </button>
            <button
              onClick={() => setStatusFilter('clocked_in')}
              className={`py-1 px-2 rounded-lg text-[9.5px] font-bold uppercase tracking-wider transition-all border whitespace-nowrap cursor-pointer ${
                statusFilter === 'clocked_in'
                  ? 'bg-indigo-500/15 text-indigo-400 border-indigo-500/40 shadow-[0_0_8px_rgba(99,102,241,0.15)]'
                  : 'bg-slate-950/20 text-slate-400 border-slate-900 hover:text-slate-300'
              }`}
            >
              Shift Open ({summary.clockedInCount})
            </button>
            <button
              onClick={() => setStatusFilter('on_site')}
              className={`py-1 px-2 rounded-lg text-[9.5px] font-bold uppercase tracking-wider transition-all border whitespace-nowrap cursor-pointer ${
                statusFilter === 'on_site'
                  ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/40 shadow-[0_0_8px_rgba(16,185,129,0.15)]'
                  : 'bg-slate-950/20 text-slate-400 border-slate-900 hover:text-slate-300'
              }`}
            >
              On-Site ({summary.onSiteCount})
            </button>
            <button
              onClick={() => setStatusFilter('off_site')}
              className={`py-1 px-2 rounded-lg text-[9.5px] font-bold uppercase tracking-wider transition-all border whitespace-nowrap cursor-pointer ${
                statusFilter === 'off_site'
                  ? 'bg-amber-500/15 text-amber-400 border-amber-500/40'
                  : 'bg-slate-950/20 text-slate-400 border-slate-900 hover:text-slate-300'
              }`}
            >
              Off-Site ({summary.offSiteCount})
            </button>
            <button
              onClick={() => setStatusFilter('issues')}
              className={`py-1 px-2 rounded-lg text-[9.5px] font-bold uppercase tracking-wider transition-all border whitespace-nowrap cursor-pointer ${
                statusFilter === 'issues'
                  ? 'bg-rose-500/15 text-rose-400 border-rose-500/40 shadow-[0_0_8px_rgba(239,68,68,0.15)]'
                  : 'bg-slate-950/20 text-slate-400 border-slate-900 hover:text-slate-300'
              }`}
            >
              Issues ({summary.gpsIssueCount})
            </button>
            <button
              onClick={() => setStatusFilter('all')}
              className={`py-1 px-2 rounded-lg text-[9.5px] font-bold uppercase tracking-wider transition-all border whitespace-nowrap cursor-pointer ${
                statusFilter === 'all'
                  ? 'bg-slate-800 text-slate-200 border-slate-700'
                  : 'bg-slate-950/20 text-slate-400 border-slate-900 hover:text-slate-300'
              }`}
            >
              All ({summary.totalMonitored})
            </button>
          </div>
        </div>

        {/* Technician Cards List */}
        <div className="flex-1 overflow-y-auto p-3 space-y-2.5 scrollbar-thin">
          {filteredRecords.length === 0 ? (
            <div className="py-12 text-center border border-dashed border-slate-800/80 rounded-xl flex flex-col items-center gap-2 p-4">
              <Users className="w-8 h-8 text-slate-700" />
              <p className="text-xs font-semibold text-slate-400">
                {statusFilter === 'active' 
                  ? 'No technicians actively transmitting live telemetry right now.' 
                  : 'No technicians match current filter.'}
              </p>
              <p className="text-[9.5px] text-slate-500 max-w-[240px]">
                {statusFilter === 'active' && summary.clockedInCount > 0
                  ? `${summary.clockedInCount} employee(s) clocked in today, but their devices have not transmitted in the last 10 minutes.`
                  : 'Try selecting a different filter tab or clearing your search term.'}
              </p>
              {statusFilter === 'active' && summary.clockedInCount > 0 ? (
                <button
                  type="button"
                  onClick={() => setStatusFilter('clocked_in')}
                  className="mt-1 px-3 py-1.5 rounded-lg bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-500/40 text-[10px] font-bold text-indigo-300 transition-all cursor-pointer"
                >
                  View {summary.clockedInCount} Clocked-In Shift Workers
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => { setSearchTerm(''); setStatusFilter('all'); }}
                  className="mt-1 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-[10px] font-bold text-cyan-400 transition-all cursor-pointer"
                >
                  View All Monitored Staff
                </button>
              )}
            </div>
          ) : (
            filteredRecords.map((emp) => {
              const isSelected = selectedEmpId === emp.id;
              const empColorHex = resolveEmployeeHex(emp.id, emp.avatar);

              // Status badges
              let statusBadge = (
                <span className={`text-[8px] font-extrabold uppercase px-1.5 py-0.5 rounded leading-none shrink-0 border ${
                  emp.isClockedIn 
                    ? 'bg-amber-500/10 text-amber-300 border-amber-500/30' 
                    : 'bg-slate-800 text-slate-400 border-slate-700'
                }`}>
                  {emp.isClockedIn ? 'Offline (Shift Open)' : 'Offline'}
                </span>
              );

              if (emp.trackingStatus === 'LIVE') {
                statusBadge = (
                  <span className={`text-[8px] font-extrabold uppercase px-1.5 py-0.5 rounded leading-none shrink-0 border ${
                    emp.isVerifiedOnSite
                      ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                      : 'bg-cyan-500/10 text-cyan-400 border-cyan-500/20'
                  }`}>
                    {emp.isVerifiedOnSite ? 'On-Site' : 'Transmitting'}
                  </span>
                );
              } else if (emp.trackingStatus === 'STALE') {
                statusBadge = (
                  <span className="text-[8px] font-extrabold uppercase px-1.5 py-0.5 rounded leading-none shrink-0 border bg-amber-500/10 text-amber-400 border-amber-500/20">
                    Stale (Delayed)
                  </span>
                );
              } else if (emp.trackingStatus === 'GPS_DISABLED') {
                statusBadge = (
                  <span className="text-[8px] font-extrabold uppercase px-1.5 py-0.5 rounded leading-none shrink-0 border bg-rose-500/10 text-rose-400 border-rose-500/20">
                    GPS Disabled
                  </span>
                );
              } else if (emp.trackingStatus === 'PERMISSION_REVOKED') {
                statusBadge = (
                  <span className="text-[8px] font-extrabold uppercase px-1.5 py-0.5 rounded leading-none shrink-0 border bg-rose-500/10 text-rose-400 border-rose-500/20">
                    Perm. Revoked
                  </span>
                );
              } else if (emp.trackingStatus === 'NO_FIX') {
                statusBadge = (
                  <span className="text-[8px] font-extrabold uppercase px-1.5 py-0.5 rounded leading-none shrink-0 border bg-amber-500/10 text-amber-400 border-amber-500/20">
                    Awaiting GPS
                  </span>
                );
              }

              return (
                <div
                  key={emp.id}
                  onClick={() => handleSelectEmployee(emp)}
                  className={`p-3.5 rounded-xl border transition-all cursor-pointer flex gap-3 ${
                    isSelected
                      ? 'bg-cyan-950/25 border-cyan-500/40 shadow-[0_0_12px_rgba(6,182,212,0.12)]'
                      : 'bg-slate-950/30 border-slate-900 hover:border-slate-800'
                  }`}
                >
                  {/* Photo / Avatar */}
                  <div 
                    className="w-10 h-10 rounded-full bg-slate-950 overflow-hidden shrink-0 flex items-center justify-center relative border-2"
                    style={{ borderColor: empColorHex }}
                  >
                    {emp.photoUrl ? (
                      <img src={emp.photoUrl} alt={emp.name} className="w-full h-full object-cover" />
                    ) : (
                      <span className="text-xs font-bold" style={{ color: empColorHex }}>
                        {emp.name.slice(0, 2).toUpperCase()}
                      </span>
                    )}
                    <span className={`absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full border-2 border-[#090d16] ${
                      emp.trackingStatus === 'LIVE' ? 'bg-emerald-500' :
                      emp.trackingStatus === 'STALE' ? 'bg-amber-400' :
                      emp.trackingStatus === 'GPS_DISABLED' || emp.trackingStatus === 'PERMISSION_REVOKED' ? 'bg-rose-500' :
                      'bg-slate-600'
                    }`} />
                  </div>

                  {/* Details */}
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center justify-between gap-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="w-2 h-2 rounded-full shrink-0 animate-pulse" style={{ backgroundColor: empColorHex }} />
                        <h4 className="text-xs font-bold text-slate-200 truncate leading-none">{emp.name}</h4>
                      </div>
                      {statusBadge}
                    </div>

                    <p className="text-[9.5px] font-bold font-mono tracking-wide leading-none" style={{ color: empColorHex }}>
                      {emp.employeeId} &bull; <span className="text-slate-400 font-normal">{emp.role}</span>
                    </p>

                    {emp.assignedProjectName && (
                      <p className="text-[9.5px] text-slate-400 font-medium truncate pt-1">
                        Site: <span className="text-slate-300 font-semibold">{emp.assignedProjectName}</span>
                        {emp.siteDistanceMeters !== null && emp.siteDistanceMeters !== undefined && (
                          <span className="text-slate-500 font-mono text-[8.5px]"> ({emp.siteDistanceMeters}m away)</span>
                        )}
                      </p>
                    )}

                    {/* Location or No GPS Fix Notice */}
                    <p className="text-[9.5px] text-slate-500 leading-normal flex items-start gap-1 whitespace-normal break-all">
                      {emp.hasValidLocation ? (
                        <>
                          <MapPin className="w-3 h-3 text-slate-600 shrink-0 mt-0.5" />
                          <span className="break-words">
                            {(() => {
                              if (emp.latitude && emp.longitude) {
                                const key = `${emp.latitude.toFixed(6)},${emp.longitude.toFixed(6)}`;
                                if (geocodedAddresses[key]) return geocodedAddresses[key];
                              }
                              return emp.address || 'Valid GPS Coordinate Fix';
                            })()}
                          </span>
                        </>
                      ) : (
                        <>
                          <MapPinOff className="w-3 h-3 text-amber-500/80 shrink-0 mt-0.5" />
                          <span className="text-amber-400/90 italic">No GPS fix recorded for today</span>
                        </>
                      )}
                    </p>

                    {/* Timing & Battery Footer */}
                    <div className="flex flex-col gap-1 pt-1.5 border-t border-slate-900/60 mt-1">
                      <div className="flex justify-between items-center text-[8.5px] text-slate-500 font-mono">
                        <span className="flex items-center gap-1">
                          <Clock className="w-3 h-3 text-slate-600 font-bold shrink-0" />
                          {emp.clockInTime ? `Punched: ${emp.clockInTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : 'Not punched today'}
                        </span>
                        {emp.batteryLevel !== undefined && (
                          <span className="flex items-center gap-1">
                            {emp.isCharging ? (
                              <BatteryCharging className="w-3 h-3 text-emerald-400" />
                            ) : (
                              <Battery className="w-3 h-3 text-slate-500" />
                            )}
                            {emp.batteryLevel}%
                          </span>
                        )}
                      </div>

                      {emp.isAnomalousLocation && (
                        <div className="flex items-center gap-1 text-[8.5px] font-bold text-amber-300 bg-amber-500/10 border border-amber-500/25 px-1.5 py-0.5 rounded-md">
                          <AlertTriangle className="w-2.5 h-2.5 text-amber-400 shrink-0" />
                          <span>Foreign / Emulator GPS</span>
                        </div>
                      )}

                      {emp.lastTrackedTime && (
                        <div className="flex items-center justify-between text-[8.2px] text-cyan-400 font-mono">
                          <span className="flex items-center gap-1">
                            <Navigation className="w-3 h-3 text-cyan-500/70 animate-pulse shrink-0" />
                            <span>Last Fix: {emp.lastTrackedTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} <span className="text-slate-400 font-normal">({formatRelativeTime(emp.lastTrackedTime)})</span></span>
                          </span>
                          {emp.accuracy && (
                            <span className="text-slate-500">&plusmn;{Math.round(emp.accuracy)}m</span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Panel Footer */}
        <div className="p-3 bg-slate-950/40 border-t border-slate-900 flex items-center justify-between text-slate-500 font-mono text-[9px] uppercase tracking-wider select-none shrink-0">
          <div className="flex items-center gap-1.5">
            <Shield className="w-3.5 h-3.5 text-cyan-500/70 shrink-0" />
            <span>Hybrid Telemetry Engine</span>
          </div>
          <button
            type="button"
            onClick={() => setShowDiagnostics(true)}
            className="text-cyan-400 hover:text-cyan-300 font-bold underline cursor-pointer"
          >
            Diagnostics
          </button>
        </div>

      </div>

      {/* RIGHT PANEL: Live Leaflet Map */}
      <div className={`flex-1 glass-card border border-white/10 rounded-2xl overflow-hidden shadow-xl relative flex flex-col ${
        mobileTab === 'map' ? 'h-[500px] sm:h-[580px] flex' : 'hidden lg:flex lg:h-full'
      }`}>
        
        {/* Map Container */}
        <div className="flex-1 w-full relative z-0 bg-[#f8fafc]/5 min-h-[300px]">
          <div ref={mapContainerRef} className="absolute inset-0" />
          {mapError && (
            <div className="absolute inset-0 flex flex-col items-center justify-center p-4 text-rose-500 bg-slate-950/95 font-mono text-xs z-10 text-center">
              <p className="font-bold mb-2">Map Load Error:</p>
              <p className="max-w-md">{mapError}</p>
            </div>
          )}
        </div>
        
        {/* Top-Left Diagnostics Badge on Map */}
        <div className="absolute top-3 left-3 sm:top-4 sm:left-4 z-10 p-2 sm:p-2.5 bg-slate-950/85 backdrop-blur border border-slate-800 rounded-xl shadow-lg pointer-events-none hidden sm:flex items-center gap-2.5">
          <div className={`w-2.5 h-2.5 rounded-full ${connectionBadge.dotClass}`} />
          <div className="font-sans">
            <span className="text-[9px] font-bold text-slate-400 uppercase tracking-widest block leading-none">Map Sync</span>
            <span className="text-[10px] font-extrabold text-slate-100 mt-0.5 block font-mono">
              {summary.liveCount > 0 ? `${summary.liveCount} Live Stream` : '0 Live Stream'} &bull; {summary.validCoordsCount} Plotted
            </span>
          </div>
        </div>

        {/* Top-Right Quick Map Controls */}
        <div className="absolute top-3 right-3 sm:top-4 sm:right-4 z-10 flex items-center gap-1.5 sm:gap-2">
          {selectedEmpId && (
            <button
              onClick={() => {
                setSelectedEmpId(null);
                if (mapInstance) mapInstance.closePopup();
              }}
              className="p-1.5 px-2.5 sm:p-2 sm:px-3 bg-slate-950/90 backdrop-blur hover:bg-slate-900 border border-slate-800 hover:border-slate-700 rounded-xl shadow-lg transition-all flex items-center gap-1 text-[10px] sm:text-[11px] font-bold text-rose-400 cursor-pointer"
            >
              <span>Clear Focus</span>
            </button>
          )}

          <button
            onClick={handleFitAllBounds}
            className="p-1.5 px-2.5 sm:p-2 sm:px-3 bg-slate-950/90 backdrop-blur hover:bg-slate-900 border border-slate-800 hover:border-slate-700 rounded-xl shadow-lg transition-all flex items-center gap-1 text-[10px] sm:text-[11px] font-bold text-slate-200 cursor-pointer"
            title="Fit map to show all filtered locations"
          >
            <Maximize2 className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-cyan-400" />
            <span>Fit All</span>
          </button>

          <button
            onClick={() => executeAuthoritativeFetch()}
            className="p-1.5 px-2 sm:p-2 bg-slate-950/90 backdrop-blur hover:bg-slate-900 border border-slate-800 hover:border-slate-700 rounded-xl shadow-lg transition-all text-cyan-400 cursor-pointer"
            title="Force Telemetry Resync"
          >
            <RefreshCw className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
          </button>
        </div>
      </div>

      {/* ADMIN DIAGNOSTICS MODAL / DRAWER */}
      <AnimatePresence>
        {showDiagnostics && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-in fade-in duration-200">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="w-full max-w-lg bg-[#0a0f1d] border border-slate-800 rounded-2xl shadow-2xl overflow-hidden font-sans flex flex-col max-h-[85vh]"
            >
              {/* Modal Header */}
              <div className="p-4 border-b border-slate-800 flex items-center justify-between bg-slate-950/40">
                <div className="flex items-center gap-2">
                  <Activity className="w-5 h-5 text-cyan-400" />
                  <h3 className="text-sm font-bold text-slate-100">Live Telemetry Diagnostics</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowDiagnostics(false)}
                  className="p-1 text-slate-400 hover:text-slate-200 rounded-lg bg-slate-900 border border-slate-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Modal Body */}
              <div className="p-4 overflow-y-auto space-y-4 text-xs scrollbar-thin">
                {/* 4-Layer Status Strip */}
                <div className="p-3 rounded-xl bg-slate-950/80 border border-slate-800/80 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400 font-medium">Pipeline Architecture</span>
                    <span className="font-mono font-bold text-cyan-400 text-[11px]">4-Layer Resilient Hybrid</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400 font-medium">Active Data Source</span>
                    <span className="font-mono font-bold text-emerald-400 text-[11px]">{activeDataSource}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400 font-medium">Connection State</span>
                    <span className="font-mono font-bold text-slate-200 text-[11px]">{connectionState}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400 font-medium">Snapshot Query Latency</span>
                    <span className="font-mono text-slate-300 text-[11px]">{syncLatencyMs} ms</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400 font-medium">Last Synchronized</span>
                    <span className="font-mono text-slate-300 text-[11px]">
                      {lastSyncTime ? lastSyncTime.toLocaleTimeString() : 'Pending'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400 font-medium">Reconnect / Retries</span>
                    <span className="font-mono text-slate-300 text-[11px]">{retryCount}</span>
                  </div>
                </div>

                {/* Metrics Breakdown */}
                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  <div className="p-2.5 rounded-xl bg-slate-900/50 border border-slate-800">
                    <span className="text-slate-500 font-bold uppercase block text-[9px]">Monitored Employees</span>
                    <span className="text-base font-extrabold text-slate-200 font-mono">{summary.totalMonitored}</span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-slate-900/50 border border-slate-800">
                    <span className="text-slate-500 font-bold uppercase block text-[9px]">Active Transmissions</span>
                    <span className="text-base font-extrabold text-cyan-400 font-mono">{summary.activeTransmissions}</span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-slate-900/50 border border-slate-800">
                    <span className="text-slate-500 font-bold uppercase block text-[9px]">Verified On-Site</span>
                    <span className="text-base font-extrabold text-emerald-400 font-mono">{summary.onSiteCount}</span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-slate-900/50 border border-slate-800">
                    <span className="text-slate-500 font-bold uppercase block text-[9px]">Valid Map Coordinates</span>
                    <span className="text-base font-extrabold text-slate-200 font-mono">{summary.validCoordsCount}</span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-slate-900/50 border border-slate-800">
                    <span className="text-slate-500 font-bold uppercase block text-[9px]">Missing GPS Fix</span>
                    <span className="text-base font-extrabold text-amber-400 font-mono">{summary.missingCoordsCount}</span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-slate-900/50 border border-slate-800">
                    <span className="text-slate-500 font-bold uppercase block text-[9px]">GPS / Sensor Issues</span>
                    <span className="text-base font-extrabold text-rose-400 font-mono">{summary.gpsIssueCount}</span>
                  </div>
                </div>

                {/* Health Guarantee Alert */}
                <div className="p-3 rounded-xl bg-cyan-950/20 border border-cyan-500/20 text-[11px] text-cyan-300 flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
                  <span>
                    Layer 1 Authoritative Snapshot prevents timeout traps. If the realtime stream disconnects, Layer 3 automatically triggers polling every 20s without disrupting the interface.
                  </span>
                </div>
              </div>

              {/* Modal Footer */}
              <div className="p-3 border-t border-slate-800 bg-slate-950/60 flex items-center justify-between">
                <button
                  type="button"
                  onClick={handleCopyDiagnostics}
                  className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-[11px] font-bold text-slate-200 flex items-center gap-1.5 transition-all cursor-pointer"
                >
                  {copiedDiagnostics ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5 text-slate-400" />}
                  <span>{copiedDiagnostics ? 'Copied Diagnostic JSON' : 'Copy Diagnostics'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    executeAuthoritativeFetch();
                    setShowDiagnostics(false);
                  }}
                  className="px-3 py-1.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-[11px] font-bold flex items-center gap-1.5 transition-all cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Resync All Streams</span>
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

    </div>
  );
}

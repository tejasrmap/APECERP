import React, { useState, useEffect, useRef, useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  MapPin, 
  Clock, 
  Shield, 
  Loader2, 
  AlertCircle, 
  User, 
  Users,
  Search, 
  Map, 
  Navigation, 
  Maximize2,
  ShieldAlert,
  WifiOff,
  AlertTriangle,
  RefreshCw,
  MapPinOff
} from 'lucide-react';
import { collection, onSnapshot, query, where, Timestamp } from 'firebase/firestore';
import { useOutletContext, useNavigate } from 'react-router-dom';
import { db } from '../firebase';
import L from 'leaflet';
import { resolveEmployeeHex } from './colorUtils';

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
  return { latitude: 15.3647, longitude: 75.1240 }; // default Hubli center
};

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

interface ActiveEmployee {
  id: string;
  name: string;
  email: string;
  employeeId: string;
  photoUrl: string | null;
  branch: string;
  role: string;
  lastPunchTime: Date;
  lastTrackedTime: Date;
  latitude: number;
  longitude: number;
  address: string;
  accuracy?: number;
  assignedProjectName?: string | null;
  isVerifiedOnSite?: boolean;
  routePoints?: { latitude: number; longitude: number; timestamp: Date }[];
  avatar?: string;
}

export default function LiveTracking() {
  const navigate = useNavigate();
  const { isAdmin } = useOutletContext<any>();
  const [searchTerm, setSearchTerm] = useState('');
  const [activeEmployees, setActiveEmployees] = useState<ActiveEmployee[]>([]);
  const [selectedEmpId, setSelectedEmpId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | 'on_site' | 'off_site'>('all');
  const [mobileTab, setMobileTab] = useState<'map' | 'list'>('map');
  
  // Real-time listener states
  const [teamList, setTeamList] = useState<any[]>([]);
  const [projectsList, setProjectsList] = useState<any[]>([]);
  const [schedulesList, setSchedulesList] = useState<any[]>([]);
  const [todayTelemetry, setTodayTelemetry] = useState<any[]>([]);
  const [geocodedAddresses, setGeocodedAddresses] = useState<{ [key: string]: string }>({});
  
  const [loading, setLoading] = useState(true);
  const [telemetryError, setTelemetryError] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState(typeof navigator !== 'undefined' ? !navigator.onLine : false);
  const [isTimedOut, setIsTimedOut] = useState(false);
  const [reloadTrigger, setReloadTrigger] = useState(0);

  const mapContainerRef = useRef<HTMLDivElement>(null);
  const [mapInstance, setMapInstance] = useState<L.Map | null>(null);
  const [mapError, setMapError] = useState<string | null>(null);
  const markersRef = useRef<{ [key: string]: L.Marker }>({});
  const polylinesRef = useRef<{ [key: string]: L.Polyline }>({});
  const projectMarkersRef = useRef<L.Marker[]>([]);
  const inFlightGeocodesRef = useRef<Set<string>>(new Set());

  // Listen for device online / offline network state changes
  useEffect(() => {
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // 1. Fetch metadata (team, projects, schedules)
  useEffect(() => {
    if (!db) {
      setLoading(false);
      return;
    }

    const unsubTeam = onSnapshot(collection(db, 'team'), (snap) => {
      setTeamList(snap.docs.map(doc => ({ id: doc.id, ...doc.data() })));
    }, (err) => {
      console.warn("Failed to subscribe to team metadata:", err);
    });

    const unsubProjects = onSnapshot(collection(db, 'projects'), (snap) => {
      setProjectsList(snap.docs.map(doc => ({ id: doc.id, ...doc.data() })));
    }, (err) => {
      console.warn("Failed to subscribe to projects metadata:", err);
    });

    const unsubSchedules = onSnapshot(collection(db, 'schedules'), (snap) => {
      setSchedulesList(snap.docs.map(doc => ({ id: doc.id, ...doc.data() })));
    }, (err) => {
      console.warn("Failed to subscribe to schedules metadata:", err);
    });

    return () => {
      unsubTeam();
      unsubProjects();
      unsubSchedules();
    };
  }, []);

  // 2. Fetch today's telemetry in real-time with defensive timeout and error recovery
  useEffect(() => {
    if (!db) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setTelemetryError(null);
    setIsTimedOut(false);

    // Defensive 8-second timeout guard to prevent infinite loading spinners
    const timeoutTimer = setTimeout(() => {
      setLoading(prev => {
        if (prev) {
          setIsTimedOut(true);
          return false;
        }
        return false;
      });
    }, 8000);

    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);

    const q = query(
      collection(db, 'telemetry'), 
      where('timestamp', '>=', Timestamp.fromDate(todayStart))
    );

    const unsubTelemetry = onSnapshot(q, (snap) => {
      clearTimeout(timeoutTimer);
      const list = snap.docs.map(doc => {
        const data = doc.data();
        let ts = new Date();
        if (data.timestamp) {
          if (data.timestamp.toDate) ts = data.timestamp.toDate();
          else if (data.timestamp.seconds) ts = new Date(data.timestamp.seconds * 1000);
        }
        return {
          id: doc.id,
          ...data,
          timestamp: ts
        };
      });
      // Sort ascending to process chronology
      list.sort((a: any, b: any) => a.timestamp.getTime() - b.timestamp.getTime());
      setTodayTelemetry(list);
      setLoading(false);
      setIsTimedOut(false);
      setTelemetryError(null);
    }, (err) => {
      clearTimeout(timeoutTimer);
      console.error("Failed to read telemetry:", err);
      setTelemetryError(err.message || "Unable to establish live connection to telemetry stream.");
      setLoading(false);
    });

    return () => {
      clearTimeout(timeoutTimer);
      unsubTelemetry();
    };
  }, [reloadTrigger]);

  // 3. Process active states
  useEffect(() => {
    // Map employee email to their chronological telemetry today
    const employeeTelemetry: { [key: string]: any[] } = {};
    todayTelemetry.forEach(item => {
      const email = item.userEmail?.toLowerCase();
      if (!email) return;
      if (!employeeTelemetry[email]) employeeTelemetry[email] = [];
      employeeTelemetry[email].push(item);
    });

    const activeList: ActiveEmployee[] = [];
    const todayStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

    Object.keys(employeeTelemetry).forEach(email => {
      const items = employeeTelemetry[email];
      if (items.length === 0) return;

      // Filter manual punches from telemetry to determine current clock status
      const manualPunches = items.filter(i => i.type === 'punch_in' || i.type === 'punch_out');
      if (manualPunches.length === 0) return;

      const latestPunch = manualPunches[manualPunches.length - 1];
      
      // If they are currently punched in (latest action today is punch_in)
      if (latestPunch.type === 'punch_in') {
        const teamMember = teamList.find(t => t.email?.toLowerCase() === email);
        
        // Find if they have a schedule shift today
        const shift = schedulesList.find(s => 
          s.date === todayStr && 
          (s.technicianEmail?.toLowerCase() === email || s.technicianId === teamMember?.id)
        );
        const project = shift ? projectsList.find(p => p.id === shift.projectId) : null;

        // Get the latest coordinates (newest item in telemetry today)
        const latestItem = items[items.length - 1];

        // Store all coordinates of today chronologically for route line plotting
        const routePoints = items
          .filter(i => i.location?.latitude && i.location?.longitude)
          .map(i => ({
            latitude: i.location.latitude,
            longitude: i.location.longitude,
            timestamp: i.timestamp
          }));

        // Compute real-time geofence verification based on latest tracked coordinates
        let currentlyOnSite = false;
        let activeProjectName = project?.name || latestPunch.geofenceStatus?.assignedProjectName || null;

        const currentLat = latestItem.location?.latitude;
        const currentLng = latestItem.location?.longitude;

        if (currentLat && currentLng) {
          // 1. First, check distance to the assigned project (from schedule)
          if (project) {
            let projLat = parseFloat(project.latitude);
            let projLng = parseFloat(project.longitude);
            if (isNaN(projLat) || isNaN(projLng)) {
              const defaults = getDefaultCoordinates(project.site || project.name || '');
              projLat = defaults.latitude;
              projLng = defaults.longitude;
            }
            const dist = getHaversineDistance(currentLat, currentLng, projLat, projLng);
            if (dist <= 500) {
              currentlyOnSite = true;
            }
          }

          // 2. If not on-site at assigned project, check if they are near ANY project in projectsList
          if (!currentlyOnSite) {
            for (const p of projectsList) {
              let pLat = parseFloat(p.latitude);
              let pLng = parseFloat(p.longitude);
              if (isNaN(pLat) || isNaN(pLng)) {
                const defaults = getDefaultCoordinates(p.site || p.name || '');
                pLat = defaults.latitude;
                pLng = defaults.longitude;
              }
              const dist = getHaversineDistance(currentLat, currentLng, pLat, pLng);
              if (dist <= 500) {
                currentlyOnSite = true;
                activeProjectName = p.name;
                break;
              }
            }
          }
        } else {
          // Fallback if current coordinates are missing
          currentlyOnSite = latestPunch.geofenceStatus?.isVerifiedOnSite || false;
        }

        activeList.push({
          id: teamMember?.id || latestPunch.employeeId || email,
          name: teamMember?.name || latestPunch.userName || 'Unknown Staff',
          email: email,
          employeeId: teamMember?.employeeId || latestPunch.employeeId || 'N/A',
          photoUrl: latestPunch.photoUrl || teamMember?.photoUrl || null,
          branch: teamMember?.branch || teamMember?.department || 'Vijayawada',
          role: teamMember?.role || 'Technician',
          lastPunchTime: latestPunch.timestamp,
          lastTrackedTime: latestItem.timestamp,
          latitude: latestItem.location?.latitude || 15.3647,
          longitude: latestItem.location?.longitude || 75.1240,
          address: latestItem.location?.address || 'Background Telemetry',
          accuracy: latestItem.location?.accuracy,
          assignedProjectName: activeProjectName,
          isVerifiedOnSite: currentlyOnSite,
          routePoints: routePoints,
          avatar: teamMember?.avatar
        });
      }
    });

    setActiveEmployees(activeList);
  }, [todayTelemetry, teamList, projectsList, schedulesList]);

  // Client-side reverse geocoding for background telemetry updates to show real location details on dashboard
  useEffect(() => {
    const fetchGeocode = async (lat: number, lon: number, key: string) => {
      try {
        const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lon}`, {
          headers: {
            'User-Agent': 'APECERP-LiveTracking/1.0'
          }
        });
        if (res.ok) {
          const data = await res.json();
          if (data && data.display_name) {
            setGeocodedAddresses(prev => ({ ...prev, [key]: data.display_name }));
          }
        }
      } catch (err) {
        console.error("Client-side reverse geocoding failed:", err);
      }
    };

    // Sequential trigger to respect Nominatim request rate limits (1 req/sec)
    let delay = 0;
    const timers: ReturnType<typeof setTimeout>[] = [];
    activeEmployees.forEach((emp) => {
      const key = `${emp.latitude.toFixed(6)},${emp.longitude.toFixed(6)}`;
      const needsGeocode = (emp.address === 'Background Telemetry' || !emp.address || emp.address.startsWith('Background'));
      if (needsGeocode && !geocodedAddresses[key] && !inFlightGeocodesRef.current.has(key)) {
        inFlightGeocodesRef.current.add(key);
        const t = setTimeout(() => fetchGeocode(emp.latitude, emp.longitude, key), delay);
        timers.push(t);
        delay += 1100; // 1.1s delay between fetches
      }
    });

    return () => {
      timers.forEach(t => clearTimeout(t));
    };
  }, [activeEmployees]);

  // Memoized filtered employees list
  const filteredEmployees = useMemo(() => {
    return activeEmployees.filter(emp => {
      const term = searchTerm.toLowerCase();
      const matchesSearch = (
        emp.name.toLowerCase().includes(term) ||
        emp.employeeId.toLowerCase().includes(term) ||
        (emp.branch || '').toLowerCase().includes(term) ||
        emp.address.toLowerCase().includes(term) ||
        (emp.assignedProjectName || '').toLowerCase().includes(term)
      );

      if (!matchesSearch) return false;
      if (statusFilter === 'on_site') return emp.isVerifiedOnSite;
      if (statusFilter === 'off_site') return !emp.isVerifiedOnSite;
      return true;
    });
  }, [activeEmployees, searchTerm, statusFilter]);

  // 4. Initialize Map
  useEffect(() => {
    if (!mapContainerRef.current) return;
    try {
      // Centered at South/Central India operations area
      const map = L.map(mapContainerRef.current, {
        zoomControl: false // custom zoom control position
      }).setView([15.3647, 75.1240], 6);

      // Apply OpenStreetMap tile layer (with clean light aesthetic filter)
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
        className: 'map-clean-light'
      }).addTo(map);

      L.control.zoom({
        position: 'bottomright'
      }).addTo(map);

      setMapInstance(map);
      setMapError(null);

      // Force size recalculation to prevent grey maps or collapsed tiles in production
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

  // 5. Update Map Markers when filteredEmployees list changes or mapInstance is ready
  useEffect(() => {
    if (!mapInstance) return;
    const map = mapInstance;

    // Clear existing employee markers
    Object.keys(markersRef.current).forEach(id => {
      markersRef.current[id].remove();
    });
    markersRef.current = {};

    // Clear existing polylines
    Object.keys(polylinesRef.current).forEach(id => {
      polylinesRef.current[id].remove();
    });
    polylinesRef.current = {};

    // Clear existing project markers
    projectMarkersRef.current.forEach(m => m.remove());
    projectMarkersRef.current = [];

    // Plot Project Location Markers (without radius circles)
    projectsList.forEach(p => {
      let lat = parseFloat(p.latitude);
      let lng = parseFloat(p.longitude);

      if (isNaN(lat) || isNaN(lng)) {
        const defaults = getDefaultCoordinates(p.site || p.name || '');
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
            <p><strong class="text-slate-300 font-semibold">Site:</strong> ${p.site}</p>
            <p><strong class="text-slate-300 font-semibold">Manager:</strong> ${p.manager}</p>
            <p><strong class="text-slate-300 font-semibold">Status:</strong> <span style="color: ${statusColor}; font-weight: bold;">${p.status}</span></p>
          </div>
        </div>
      `;

      const marker = L.marker(pos, {
        icon: projectIcon,
        title: p.name
      })
        .addTo(map)
        .bindPopup(popupContent, {
          closeButton: false,
          className: 'leaflet-custom-popup',
          offset: [0, -8]
        });

      projectMarkersRef.current.push(marker);
    });

    const bounds: L.LatLngBoundsExpression = [];

    // Include project locations in initial bounds so map centers correctly on active zones
    projectsList.forEach(p => {
      let lat = parseFloat(p.latitude);
      let lng = parseFloat(p.longitude);
      if (!isNaN(lat) && !isNaN(lng)) {
        bounds.push([lat, lng]);
      }
    });

    filteredEmployees.forEach(emp => {
      const pos: L.LatLngExpression = [emp.latitude, emp.longitude];
      bounds.push(pos);

      const empColorHex = resolveEmployeeHex(emp.id, emp.avatar);
      const isSelected = selectedEmpId === emp.id;
      const isAnySelected = selectedEmpId !== null;

      // Draw Route Lines connecting today's coordinates chronologically
      if (emp.routePoints && emp.routePoints.length >= 2) {
        const latlngs = emp.routePoints.map(pt => [pt.latitude, pt.longitude] as L.LatLngExpression);
        
        const pathGroup = L.featureGroup();

        // Determine line styling based on focus
        let opacityGlow = 0.15;
        let opacityMain = 0.85;
        let weightMain = 3;
        let weightGlow = 6;

        if (isAnySelected) {
          if (isSelected) {
            opacityGlow = 0.3;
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

        // 1. Outer glow path
        L.polyline(latlngs, {
          color: empColorHex,
          weight: weightGlow,
          opacity: opacityGlow,
          lineJoin: 'round',
          lineCap: 'round'
        }).addTo(pathGroup);

        // 2. Main solid path
        L.polyline(latlngs, {
          color: empColorHex,
          weight: weightMain,
          opacity: opacityMain,
          lineJoin: 'round',
          lineCap: 'round'
        }).addTo(pathGroup);

        // 3. Circle pings for intermediate coordinates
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

      // Compute displayAddress
      const key = `${emp.latitude.toFixed(6)},${emp.longitude.toFixed(6)}`;
      const displayAddress = geocodedAddresses[key] || 
        (emp.address === 'Background Telemetry' 
          ? `Background Telemetry (${emp.latitude.toFixed(4)}, ${emp.longitude.toFixed(4)})` 
          : emp.address);

      // Create Custom Popup HTML Content (Sleek Dark Theme)
      const popupContent = `
        <div class="p-3.5 min-w-[220px] text-slate-200 bg-[#0e1422]/95 backdrop-blur border border-slate-800 rounded-xl font-sans shadow-2xl">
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
          <div class="space-y-1 text-[10px] text-slate-450 border-t border-slate-800/80 pt-1.5 font-sans">
            <p><strong class="text-slate-300 font-semibold">Project:</strong> ${emp.assignedProjectName || 'Unassigned'}</p>
            <p><strong class="text-slate-300 font-semibold">Status:</strong> ${emp.isVerifiedOnSite ? '<span class="text-emerald-400 font-bold">On-Site</span>' : '<span class="text-rose-400 font-bold">Off-Site</span>'}</p>
            <p><strong class="text-slate-300 font-semibold">Last Punch:</strong> ${emp.lastPunchTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</p>
            <p><strong class="text-slate-300 font-semibold font-mono" style="color: ${empColorHex};">Last Tracked:</strong> ${emp.lastTrackedTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</p>
            <p class="text-[9px] text-slate-500 mt-1.5 leading-normal italic border-t border-slate-800/60 pt-1">${displayAddress.slice(0, 80)}...</p>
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
          <span class="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border border-slate-900 ${
            emp.isVerifiedOnSite ? 'bg-emerald-500' : 'bg-rose-500'
          }"></span>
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

      // Click event
      marker.on('click', () => {
        setSelectedEmpId(emp.id);
        map.setView(pos, 13);
      });

      markersRef.current[emp.id] = marker;
    });

    // Fit bounds only on initial render/load or filter change to prevent disruptive panning while user interacts
    if (bounds.length > 0 && map.getZoom() <= 7) {
      setTimeout(() => {
        map.invalidateSize();
        map.fitBounds(bounds, { padding: [50, 50], maxZoom: 14 });
      }, 100);
    }
  }, [filteredEmployees, mapInstance, projectsList, selectedEmpId, geocodedAddresses]);

  // Resize map on mobile tab switch
  useEffect(() => {
    if (mapInstance && mobileTab === 'map') {
      const timer = setTimeout(() => {
        mapInstance.invalidateSize();
      }, 150);
      return () => clearTimeout(timer);
    }
  }, [mobileTab, mapInstance]);

  // Center map on selected employee
  const handleSelectEmployee = (emp: ActiveEmployee) => {
    if (selectedEmpId === emp.id) {
      setSelectedEmpId(null);
      if (mapInstance) {
        mapInstance.closePopup();
      }
    } else {
      setSelectedEmpId(emp.id);
      if (typeof window !== 'undefined' && window.innerWidth < 1024) {
        setMobileTab('map');
      }
      if (mapInstance) {
        mapInstance.setView([emp.latitude, emp.longitude], 14);
        const marker = markersRef.current[emp.id];
        if (marker) {
          marker.openPopup();
        }
      }
    }
  };

  // Fit map to show all filtered employees & projects
  const handleFitAllBounds = () => {
    if (!mapInstance) return;
    const bounds: L.LatLngBoundsExpression = [];
    
    projectsList.forEach(p => {
      let lat = parseFloat(p.latitude);
      let lng = parseFloat(p.longitude);
      if (!isNaN(lat) && !isNaN(lng)) {
        bounds.push([lat, lng]);
      }
    });

    filteredEmployees.forEach(emp => {
      bounds.push([emp.latitude, emp.longitude]);
    });

    if (bounds.length === 0) return;
    mapInstance.fitBounds(bounds, { padding: [50, 50], maxZoom: 14 });
  };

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
          <span>Interactive Map</span>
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
          <span>Technicians ({filteredEmployees.length})</span>
        </button>
      </div>

      {/* LEFT PANEL: Live Employee List */}
      <div className={`w-full lg:w-96 flex flex-col glass-card border border-white/10 rounded-2xl shadow-xl overflow-hidden shrink-0 ${
        mobileTab === 'list' ? 'h-[500px] sm:h-[580px] flex' : 'hidden lg:flex lg:h-full'
      }`}>
        
        {/* Panel Header */}
        <div className="p-4 border-b border-slate-800 bg-[#090d16]/30">
          <div className="flex justify-between items-center mb-3">
            <h3 className="text-sm font-extrabold uppercase tracking-widest text-slate-100 flex items-center gap-1.5">
              <Navigation className="w-4 h-4 text-cyan-400 animate-pulse" />
              Active Transmissions
            </h3>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => navigate('/dashboard/tracking-monitor')}
                className="px-2 py-0.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-[9px] font-bold text-rose-300 flex items-center gap-1 transition-all"
                title="Open GPS Compliance & Health Monitor"
              >
                <ShieldAlert className="w-3 h-3 text-rose-400" />
                Integrity Monitor
              </button>
              <span className="px-2 py-0.5 rounded-full bg-cyan-950/40 border border-cyan-500/30 text-[9px] font-bold text-cyan-400 font-mono">
                {filteredEmployees.length} Online
              </span>
            </div>
          </div>

          {/* Search bar */}
          <div className="relative mb-3">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
            <input
              type="text"
              value={searchTerm}
              placeholder="Search technician, ID..."
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full bg-slate-950/40 border border-slate-800 rounded-xl py-2 pl-9 pr-3 text-xs focus:outline-none focus:border-cyan-500 text-slate-100 placeholder:text-slate-500 transition-all shadow-inner"
            />
          </div>

          {/* Status Filter Tabs */}
          <div className="flex gap-1.5">
            <button
              onClick={() => setStatusFilter('all')}
              className={`flex-1 py-1.5 px-2 rounded-lg text-[10px] font-bold uppercase tracking-wider transition-all border cursor-pointer ${
                statusFilter === 'all'
                  ? 'bg-cyan-500/10 text-cyan-400 border-cyan-500/30 shadow-[0_0_8px_rgba(6,182,212,0.1)]'
                  : 'bg-slate-950/20 text-slate-400 border-slate-900 hover:text-slate-300 hover:border-slate-800'
              }`}
            >
              All ({activeEmployees.length})
            </button>
            <button
              onClick={() => setStatusFilter('on_site')}
              className={`flex-1 py-1.5 px-2 rounded-lg text-[10px] font-bold uppercase tracking-wider transition-all border cursor-pointer ${
                statusFilter === 'on_site'
                  ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30 shadow-[0_0_8px_rgba(16,185,129,0.1)]'
                  : 'bg-slate-950/20 text-slate-400 border-slate-900 hover:text-slate-300 hover:border-slate-800'
              }`}
            >
              On-Site ({activeEmployees.filter(e => e.isVerifiedOnSite).length})
            </button>
            <button
              onClick={() => setStatusFilter('off_site')}
              className={`flex-1 py-1.5 px-2 rounded-lg text-[10px] font-bold uppercase tracking-wider transition-all border cursor-pointer ${
                statusFilter === 'off_site'
                  ? 'bg-rose-500/10 text-rose-400 border-rose-500/30 shadow-[0_0_8px_rgba(239,68,68,0.1)]'
                  : 'bg-slate-950/20 text-slate-400 border-slate-900 hover:text-slate-300 hover:border-slate-800'
              }`}
            >
              Off-Site ({activeEmployees.filter(e => !e.isVerifiedOnSite).length})
            </button>
          </div>
        </div>

        {/* Online Technicians List */}
        <div className="flex-1 overflow-y-auto p-3 space-y-2.5 scrollbar-thin">
          {/* 1. Device Offline State */}
          {isOffline ? (
            <div className="py-8 text-center border border-amber-500/20 bg-amber-500/[0.03] rounded-xl flex flex-col items-center gap-2 p-4">
              <div className="w-10 h-10 rounded-full bg-amber-500/10 border border-amber-500/25 flex items-center justify-center text-amber-400">
                <WifiOff className="w-5 h-5" />
              </div>
              <div>
                <h4 className="text-xs font-bold text-amber-300">Device Offline</h4>
                <p className="text-[10px] text-slate-400 mt-0.5 max-w-[220px]">Network unavailable. Live telemetry stream will resume once connection is restored.</p>
              </div>
              <button
                type="button"
                onClick={() => setReloadTrigger(prev => prev + 1)}
                className="mt-1 px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-[10px] font-bold text-amber-300 flex items-center gap-1.5 transition-all cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Reconnect</span>
              </button>
            </div>
          ) : telemetryError ? (
            /* 2. Stream Error State */
            <div className="py-8 text-center border border-rose-500/20 bg-rose-500/[0.03] rounded-xl flex flex-col items-center gap-2 p-4">
              <div className="w-10 h-10 rounded-full bg-rose-500/10 border border-rose-500/25 flex items-center justify-center text-rose-400">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h4 className="text-xs font-bold text-rose-300">Telemetry Stream Error</h4>
                <p className="text-[10px] text-slate-400 mt-0.5 max-w-[220px]">{telemetryError}</p>
              </div>
              <button
                type="button"
                onClick={() => setReloadTrigger(prev => prev + 1)}
                className="mt-1 px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-[10px] font-bold text-rose-300 flex items-center gap-1.5 transition-all cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Retry Stream</span>
              </button>
            </div>
          ) : isTimedOut && todayTelemetry.length === 0 ? (
            /* 3. Timeout State (no infinite spinner) */
            <div className="py-8 text-center border border-slate-800 rounded-xl flex flex-col items-center gap-2 p-4">
              <div className="w-10 h-10 rounded-full bg-slate-800/60 border border-slate-700/50 flex items-center justify-center text-slate-400">
                <Clock className="w-5 h-5" />
              </div>
              <div>
                <h4 className="text-xs font-bold text-slate-300">Live Telemetry Timed Out</h4>
                <p className="text-[10px] text-slate-400 mt-0.5 max-w-[220px]">Could not establish real-time stream within 8 seconds.</p>
              </div>
              <button
                type="button"
                onClick={() => setReloadTrigger(prev => prev + 1)}
                className="mt-1 px-3 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/30 text-[10px] font-bold text-cyan-300 flex items-center gap-1.5 transition-all cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Retry Connection</span>
              </button>
            </div>
          ) : loading ? (
            /* 4. Active Loading State */
            <div className="py-12 flex flex-col items-center justify-center text-center">
              <Loader2 className="w-5 h-5 animate-spin text-cyan-500 mb-2" />
              <p className="text-xs font-bold text-slate-300">Querying live telemetry...</p>
              <p className="text-[10px] text-slate-500 mt-0.5">Connecting to active GPS transmissions</p>
            </div>
          ) : todayTelemetry.length === 0 ? (
            /* 5. Empty State: No Telemetry Today */
            <div className="py-12 text-center border border-dashed border-slate-800/80 rounded-xl flex flex-col items-center gap-2 p-4">
              <MapPinOff className="w-8 h-8 text-slate-700" />
              <p className="text-xs font-semibold text-slate-400">No telemetry recorded today</p>
              <p className="text-[9.5px] text-slate-500">No GPS updates or location signals have been transmitted yet for today's date.</p>
            </div>
          ) : activeEmployees.length === 0 ? (
            /* 6. Empty State: Telemetry exists, but 0 currently on duty */
            <div className="py-12 text-center border border-dashed border-slate-800/80 rounded-xl flex flex-col items-center gap-2 p-4">
              <Users className="w-8 h-8 text-slate-700" />
              <p className="text-xs font-semibold text-slate-400">No active tracking connections</p>
              <p className="text-[9.5px] text-slate-500">Telemetry logs exist, but no technicians currently have an open punch-in for their shift.</p>
            </div>
          ) : filteredEmployees.length === 0 ? (
            /* 7. Empty State: Filter mismatch */
            <div className="py-12 text-center border border-dashed border-slate-800/80 rounded-xl flex flex-col items-center gap-2 p-4">
              <Search className="w-8 h-8 text-slate-700" />
              <p className="text-xs font-semibold text-slate-400">No technicians match filter</p>
              <p className="text-[9.5px] text-slate-500">No active technicians match your search or site filter.</p>
              <button
                type="button"
                onClick={() => { setSearchTerm(''); setStatusFilter('all'); }}
                className="mt-1 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-[10px] font-bold text-cyan-400 transition-all cursor-pointer"
              >
                Reset Filters
              </button>
            </div>
          ) : (
            filteredEmployees.map((emp) => {
              const isSelected = selectedEmpId === emp.id;
              const empColorHex = resolveEmployeeHex(emp.id, emp.avatar);
              return (
                <div
                  key={emp.id}
                  onClick={() => handleSelectEmployee(emp)}
                  className={`p-3.5 rounded-xl border transition-all cursor-pointer flex gap-3 ${
                    isSelected
                      ? 'bg-cyan-950/20 border-cyan-500/40 shadow-[0_0_12px_rgba(6,182,212,0.08)]'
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
                      <span className="text-xs font-bold" style={{ color: empColorHex }}>{emp.name.slice(0, 2).toUpperCase()}</span>
                    )}
                    <span className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full border-2 border-[#090d16] bg-emerald-500" />
                  </div>

                  {/* Details */}
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center justify-between gap-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="w-2 h-2 rounded-full shrink-0 animate-pulse" style={{ backgroundColor: empColorHex }} />
                        <h4 className="text-xs font-bold text-slate-200 truncate leading-none">{emp.name}</h4>
                      </div>
                      <span className={`text-[8px] font-extrabold uppercase px-1.5 py-0.5 rounded leading-none shrink-0 border ${
                        emp.isVerifiedOnSite
                          ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                          : 'bg-rose-500/10 text-rose-400 border-rose-500/20'
                      }`}>
                        {emp.isVerifiedOnSite ? 'On-Site' : 'Off-Site'}
                      </span>
                    </div>
                    
                    <p className="text-[9.5px] font-bold font-mono tracking-wide leading-none" style={{ color: empColorHex }}>{emp.employeeId}</p>
                    
                    {emp.assignedProjectName && (
                      <p className="text-[9.5px] text-slate-400 font-medium truncate pt-1">
                        Site: <span className="text-slate-300 font-semibold">{emp.assignedProjectName}</span>
                      </p>
                    )}

                    <p className="text-[9.5px] text-slate-500 leading-normal flex items-start gap-1 whitespace-normal break-all">
                      <MapPin className="w-3 h-3 text-slate-600 shrink-0 mt-0.5" />
                      <span className="break-words">
                        {(() => {
                          const key = `${emp.latitude.toFixed(6)},${emp.longitude.toFixed(6)}`;
                          if (geocodedAddresses[key]) {
                            return geocodedAddresses[key];
                          }
                          if (emp.address === 'Background Telemetry') {
                            return `Background Telemetry (${emp.latitude.toFixed(4)}, ${emp.longitude.toFixed(4)})`;
                          }
                          return emp.address;
                        })()}
                      </span>
                    </p>

                    <div className="flex flex-col gap-1 pt-1.5 border-t border-slate-900/60 mt-1">
                      <div className="flex justify-between items-center text-[8.5px] text-slate-500 font-mono">
                        <span className="flex items-center gap-1">
                          <Clock className="w-3 h-3 text-slate-600 font-bold shrink-0" />
                          Punched: {emp.lastPunchTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                        {emp.accuracy && (
                          <span>Acc: &plusmn;{Math.round(emp.accuracy)}m</span>
                        )}
                      </div>
                      <div className="flex items-center gap-1 text-[8.2px] text-cyan-400 font-mono">
                        <Navigation className="w-3 h-3 text-cyan-500/70 animate-pulse shrink-0" />
                        <span>Last Tracked: {emp.lastTrackedTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Panel Footer */}
        <div className="p-3 bg-slate-950/40 border-t border-slate-900 flex items-center justify-center gap-2 text-slate-500 font-mono text-[9px] uppercase tracking-widest text-center select-none shrink-0">
          <Shield className="w-3.5 h-3.5 text-slate-500 shrink-0" />
          <span>Real-time Secure GPS Node Telemetry</span>
        </div>

      </div>

      {/* RIGHT PANEL: Live Interactive Map */}
      <div className={`flex-1 glass-card border border-white/10 rounded-2xl overflow-hidden shadow-xl relative flex flex-col ${
        mobileTab === 'map' ? 'h-[500px] sm:h-[580px] flex' : 'hidden lg:flex lg:h-full'
      }`}>
        {/* Map Wrapper */}
        <div className="flex-1 w-full relative z-0 bg-[#f8fafc]/5 min-h-[300px]">
          <div ref={mapContainerRef} className="absolute inset-0" />
          {mapError && (
            <div className="absolute inset-0 flex flex-col items-center justify-center p-4 text-rose-500 bg-slate-950/95 font-mono text-xs z-10 text-center">
              <p className="font-bold mb-2">Map Load Error:</p>
              <p className="max-w-md">{mapError}</p>
              <p className="text-[10px] text-slate-500 mt-2">Check console for detailed stack trace</p>
            </div>
          )}
        </div>
        
        {/* Map aesthetic overlay (dark glass header) */}
        <div className="absolute top-3 left-3 sm:top-4 sm:left-4 z-10 p-2.5 sm:p-3 bg-slate-950/85 backdrop-blur border border-slate-800 rounded-xl shadow-lg pointer-events-none hidden sm:flex items-center gap-2.5 sm:gap-3.5">
          <div className="w-2.5 h-2.5 rounded-full bg-cyan-400 animate-ping shrink-0" />
          <div className="font-sans">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block leading-none">Map Diagnostics</span>
            <span className="text-[11px] font-extrabold text-slate-100 mt-0.5 block">OpenStreetMap Engine Active</span>
          </div>
        </div>

        {/* Top-Right Quick Map Actions */}
        <div className="absolute top-3 right-3 sm:top-4 sm:right-4 z-10 flex items-center gap-1.5 sm:gap-2">
          {selectedEmpId && (
            <button
              onClick={() => {
                setSelectedEmpId(null);
                if (mapInstance) {
                  mapInstance.closePopup();
                }
              }}
              className="p-1.5 px-2.5 sm:p-2 sm:px-3 bg-slate-950/90 backdrop-blur hover:bg-slate-900 border border-slate-800 hover:border-slate-700 rounded-xl shadow-lg transition-all flex items-center gap-1 text-[10px] sm:text-[11px] font-bold text-rose-400 cursor-pointer"
              title="Clear selected employee focus and show all routes"
            >
              <span>Clear Focus</span>
            </button>
          )}
          <button
            onClick={handleFitAllBounds}
            className="p-1.5 px-2.5 sm:p-2 sm:px-3 bg-slate-950/90 backdrop-blur hover:bg-slate-900 border border-slate-800 hover:border-slate-700 rounded-xl shadow-lg transition-all flex items-center gap-1 text-[10px] sm:text-[11px] font-bold text-slate-200 cursor-pointer"
            title="Fit map to show all filtered employees"
          >
            <Maximize2 className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-cyan-400" />
            <span>Fit All</span>
          </button>
        </div>
      </div>
      
    </div>
  );
}


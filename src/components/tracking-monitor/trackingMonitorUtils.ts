import {
  TrackingIntegrityStatus,
  TrackingIntegrityEvent,
  TrackingAdminAlert,
  EmployeeTrackingHealthSummary,
  AlertSeverity
} from '../../types/trackingIntegrity';

export interface StatusPresentation {
  label: string;
  pillClass: string;
  dotClass: string;
}

/**
 * Pure presentation mapping for existing TrackingIntegrityStatus enum values.
 */
export function getTrackingStatusPresentation(status: TrackingIntegrityStatus): StatusPresentation {
  switch (status) {
    case 'ACTIVE':
      return {
        label: 'Healthy',
        pillClass: 'bg-emerald-500/12 text-emerald-300 border-emerald-500/30',
        dotClass: 'bg-emerald-400'
      };
    case 'GPS_DISABLED':
      return {
        label: 'GPS Disabled',
        pillClass: 'bg-rose-500/15 text-rose-300 border-rose-500/35',
        dotClass: 'bg-rose-500'
      };
    case 'PERMISSION_REVOKED':
      return {
        label: 'Permission Issue',
        pillClass: 'bg-amber-500/15 text-amber-300 border-amber-500/35',
        dotClass: 'bg-amber-400'
      };
    case 'TRACKING_INTERRUPTED':
      return {
        label: 'Interrupted',
        pillClass: 'bg-orange-500/15 text-orange-300 border-orange-500/35',
        dotClass: 'bg-orange-400'
      };
    case 'HEARTBEAT_STALE':
      return {
        label: 'Stale',
        pillClass: 'bg-amber-500/12 text-amber-300 border-amber-500/25',
        dotClass: 'bg-amber-400'
      };
    case 'DEVICE_OFFLINE':
      return {
        label: 'Offline',
        pillClass: 'bg-slate-800/90 text-slate-300 border-slate-700',
        dotClass: 'bg-slate-400'
      };
    case 'LOCATION_UNAVAILABLE':
      return {
        label: 'No GPS Fix',
        pillClass: 'bg-cyan-500/12 text-cyan-300 border-cyan-500/30',
        dotClass: 'bg-cyan-400'
      };
    case 'RECOVERING':
      return {
        label: 'Recovering',
        pillClass: 'bg-cyan-500/12 text-cyan-300 border-cyan-500/30',
        dotClass: 'bg-cyan-400'
      };
    case 'RESTORED':
      return {
        label: 'Restored',
        pillClass: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/35',
        dotClass: 'bg-cyan-400'
      };
    default:
      return {
        label: 'Unknown',
        pillClass: 'bg-slate-800 text-slate-400 border-slate-700',
        dotClass: 'bg-slate-500'
      };
  }
}

export function formatDurationCompact(ms?: number): string {
  if (!ms || ms <= 0) return '0m';
  const totalSecs = Math.floor(ms / 1000);
  const mins = Math.floor(totalSecs / 60);
  const hrs = Math.floor(mins / 60);
  if (hrs > 0) {
    return `${hrs}h ${mins % 60}m`;
  }
  if (mins > 0) {
    return `${mins}m ${totalSecs % 60}s`;
  }
  return `${totalSecs}s`;
}

export function formatTimestampShort(isoString: string | null): { time: string; date: string } | null {
  if (!isoString) return null;
  const d = new Date(isoString);
  if (isNaN(d.getTime())) return null;
  return {
    time: d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    date: d.toLocaleDateString([], { day: '2-digit', month: 'short' })
  };
}

export interface AttentionItem {
  id: string;
  severity: AlertSeverity;
  employeeId: string;
  employeeName: string;
  category: string;
  filterStatus: TrackingIntegrityStatus | 'ALL';
  explanation: string;
  durationMs?: number;
  summary?: EmployeeTrackingHealthSummary;
  alertRecord?: TrackingAdminAlert;
}

/**
 * Derives actionable Requires Attention items strictly from existing Firestore alerts
 * and live EmployeeTrackingHealthSummary records without fabricating alerts.
 */
export function deriveAttentionItems(
  adminAlerts: TrackingAdminAlert[],
  healthSummaries: EmployeeTrackingHealthSummary[]
): AttentionItem[] {
  const items: AttentionItem[] = [];
  const seenEmpKeys = new Set<string>();

  const findSummary = (empId?: string, empEmail?: string) => {
    const idL = (empId || '').toLowerCase();
    const emL = (empEmail || '').toLowerCase();
    return healthSummaries.find(
      (s) =>
        (idL && s.employeeId.toLowerCase() === idL) ||
        (emL && s.email && s.email.toLowerCase() === emL)
    );
  };

  // 1. Active / Acknowledged Admin Alerts
  adminAlerts.forEach((al) => {
    const empKey = (al.employeeId || al.employeeEmail || al.id).toLowerCase();
    seenEmpKeys.add(empKey);
    const matchedSummary = findSummary(al.employeeId, al.employeeEmail);
    const categoryMap: Record<string, { label: string; filter: TrackingIntegrityStatus | 'ALL' }> = {
      GPS_DISABLED: { label: 'GPS Disabled', filter: 'GPS_DISABLED' },
      PERMISSION_REVOKED: { label: 'Permission Restricted', filter: 'PERMISSION_REVOKED' },
      LOCATION_PERMISSION_REVOKED: { label: 'Permission Restricted', filter: 'PERMISSION_REVOKED' },
      BACKGROUND_PERMISSION_MISSING: { label: 'Permission Restricted', filter: 'PERMISSION_REVOKED' },
      TRACKING_SERVICE_STOPPED: { label: 'Tracking Interrupted', filter: 'TRACKING_INTERRUPTED' },
      HEARTBEAT_TIMEOUT: { label: 'Stale Heartbeat', filter: 'HEARTBEAT_STALE' },
      NETWORK_OFFLINE: { label: 'Offline Device', filter: 'DEVICE_OFFLINE' },
      LOCATION_PROVIDER_UNAVAILABLE: { label: 'No GPS Fix', filter: 'LOCATION_UNAVAILABLE' }
    };
    const mapped = categoryMap[al.alertType] || {
      label: al.alertType.replace(/_/g, ' '),
      filter: 'ALL'
    };

    items.push({
      id: `alert-${al.id}`,
      severity: al.severity || 'WARNING',
      employeeId: al.employeeId || matchedSummary?.employeeId || 'N/A',
      employeeName: al.employeeName || matchedSummary?.name || al.employeeId || 'Employee',
      category: mapped.label,
      filterStatus: mapped.filter,
      explanation: al.message || al.title || 'Compliance attention required.',
      durationMs: matchedSummary?.currentInterruptionDurationMs || al.interruptionDurationMs,
      summary: matchedSummary,
      alertRecord: al
    });
  });

  // 2. Live tracking health issues without an existing open alert card
  healthSummaries.forEach((s) => {
    const empKey = s.employeeId.toLowerCase();
    const emKey = (s.email || '').toLowerCase();
    if (seenEmpKeys.has(empKey) || (emKey && seenEmpKeys.has(emKey))) return;

    if (s.trackingStatus === 'GPS_DISABLED') {
      items.push({
        id: `health-${s.employeeId}`,
        severity: 'CRITICAL',
        employeeId: s.employeeId,
        employeeName: s.name,
        category: 'GPS Disabled',
        filterStatus: 'GPS_DISABLED',
        explanation: 'Device Location Services are turned off during an active shift.',
        durationMs: s.currentInterruptionDurationMs,
        summary: s
      });
    } else if (s.trackingStatus === 'PERMISSION_REVOKED') {
      items.push({
        id: `health-${s.employeeId}`,
        severity: 'WARNING',
        employeeId: s.employeeId,
        employeeName: s.name,
        category: 'Permission Restricted',
        filterStatus: 'PERMISSION_REVOKED',
        explanation: 'Location permission was revoked or restricted on device.',
        durationMs: s.currentInterruptionDurationMs,
        summary: s
      });
    } else if (s.trackingStatus === 'TRACKING_INTERRUPTED') {
      items.push({
        id: `health-${s.employeeId}`,
        severity: 'CRITICAL',
        employeeId: s.employeeId,
        employeeName: s.name,
        category: 'Tracking Interrupted',
        filterStatus: 'TRACKING_INTERRUPTED',
        explanation: 'Background tracking service stopped or lost fix on shift.',
        durationMs: s.currentInterruptionDurationMs,
        summary: s
      });
    } else if (s.trackingStatus === 'LOCATION_UNAVAILABLE') {
      items.push({
        id: `health-${s.employeeId}`,
        severity: 'WARNING',
        employeeId: s.employeeId,
        employeeName: s.name,
        category: 'No GPS Fix',
        filterStatus: 'LOCATION_UNAVAILABLE',
        explanation: 'On active shift with no recent GPS location fix (>10 minutes).',
        durationMs: s.currentInterruptionDurationMs,
        summary: s
      });
    } else if (s.trackingStatus === 'HEARTBEAT_STALE') {
      items.push({
        id: `health-${s.employeeId}`,
        severity: 'WARNING',
        employeeId: s.employeeId,
        employeeName: s.name,
        category: 'Stale Heartbeat',
        filterStatus: 'HEARTBEAT_STALE',
        explanation: 'No device heartbeat received for over 3 minutes.',
        summary: s
      });
    } else if (s.trackingStatus === 'DEVICE_OFFLINE') {
      items.push({
        id: `health-${s.employeeId}`,
        severity: 'INFO',
        employeeId: s.employeeId,
        employeeName: s.name,
        category: 'Offline Device',
        filterStatus: 'DEVICE_OFFLINE',
        explanation: 'Device currently has no network connectivity on shift.',
        summary: s
      });
    }
  });

  const rank: Record<AlertSeverity, number> = { CRITICAL: 0, WARNING: 1, INFO: 2 };
  return items.sort((a, b) => rank[a.severity] - rank[b.severity]);
}

export function getQuickFilterCounts(healthSummaries: EmployeeTrackingHealthSummary[]) {
  return {
    ALL: healthSummaries.length,
    ACTIVE: healthSummaries.filter((s) => s.trackingStatus === 'ACTIVE').length,
    GPS_DISABLED: healthSummaries.filter((s) => s.trackingStatus === 'GPS_DISABLED').length,
    TRACKING_INTERRUPTED: healthSummaries.filter((s) => s.trackingStatus === 'TRACKING_INTERRUPTED').length,
    LOCATION_UNAVAILABLE: healthSummaries.filter((s) => s.trackingStatus === 'LOCATION_UNAVAILABLE').length,
    DEVICE_OFFLINE: healthSummaries.filter((s) => s.trackingStatus === 'DEVICE_OFFLINE').length,
    HEARTBEAT_STALE: healthSummaries.filter((s) => s.trackingStatus === 'HEARTBEAT_STALE').length,
    PERMISSION_REVOKED: healthSummaries.filter((s) => s.trackingStatus === 'PERMISSION_REVOKED').length
  };
}

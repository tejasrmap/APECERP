import React from 'react';
import {
  AlertTriangle,
  Battery,
  CheckCircle2,
  Clock,
  ExternalLink,
  MapPin,
  Shield,
  User,
  Wifi,
  X
} from 'lucide-react';
import {
  EmployeeTrackingHealthSummary,
  TrackingAdminAlert,
  TrackingIntegrityEvent
} from '../../types/trackingIntegrity';
import { parseTimestamp } from '../../utils/liveTrackingService';
import {
  formatDurationCompact,
  getTrackingStatusPresentation
} from './trackingMonitorUtils';

interface EmployeeDetailsDrawerProps {
  employee: EmployeeTrackingHealthSummary | null;
  isOpen: boolean;
  onClose: () => void;
  adminAlerts: TrackingAdminAlert[];
  integrityEvents: TrackingIntegrityEvent[];
  isResolvingAlert: boolean;
  setIsResolvingAlert: (v: boolean) => void;
  resolutionNotes: string;
  setResolutionNotes: (v: string) => void;
  onAcknowledgeAlert: (alertId: string) => void;
  onResolveAlert: (alertId: string) => void;
}

export const EmployeeDetailsDrawer: React.FC<EmployeeDetailsDrawerProps> = ({
  employee,
  isOpen,
  onClose,
  adminAlerts,
  integrityEvents,
  isResolvingAlert,
  setIsResolvingAlert,
  resolutionNotes,
  setResolutionNotes,
  onAcknowledgeAlert,
  onResolveAlert
}) => {
  if (!isOpen || !employee) return null;

  const statusMeta = getTrackingStatusPresentation(employee.trackingStatus);
  const empIdLower = employee.employeeId.toLowerCase();
  const empEmailLower = (employee.email || '').toLowerCase();
  const empUserId = employee.userId || '';

  const matchesEmployee = (item: { employeeId?: string; userId?: string; userEmail?: string; employeeEmail?: string }) => {
    const iId = (item.employeeId || '').toLowerCase();
    const iEm = (item.userEmail || item.employeeEmail || '').toLowerCase();
    return (
      (iId && iId === empIdLower) ||
      (empUserId && item.userId && item.userId === empUserId) ||
      (empEmailLower && iEm && iEm === empEmailLower)
    );
  };

  const empAlerts = adminAlerts.filter((a) => matchesEmployee(a) && a.status !== 'RESOLVED');
  const empEvents = integrityEvents
    .filter((e) => matchesEmployee(e))
    .sort((a, b) => {
      const tA = parseTimestamp(a.startTime)?.getTime() || 0;
      const tB = parseTimestamp(b.startTime)?.getTime() || 0;
      return tB - tA;
    });

  const recoveryStatusLabel =
    employee.activeInterruption?.recoveryStatus ||
    empEvents[0]?.recoveryStatus ||
    (employee.trackingStatus === 'ACTIVE' ? 'HEALTHY' : 'NONE');

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label="Employee Tracking Details">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-black/70 transition-opacity"
        onClick={onClose}
      />

      {/* Drawer Panel (Bottom/Full on mobile, Right Drawer on Desktop) */}
      <div className="relative z-10 w-full sm:max-w-xl h-full bg-[#090f1d] border-l border-slate-800 shadow-2xl flex flex-col text-slate-100">
        
        {/* Drawer Header */}
        <div
          className="px-4 sm:px-6 py-4 border-b border-slate-800 bg-[#0c1424] flex items-center justify-between gap-3 shrink-0"
          style={{ paddingTop: 'max(1rem, env(safe-area-inset-top, 0px))' }}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-cyan-500/12 border border-cyan-500/30 flex items-center justify-center font-bold text-cyan-300 text-sm shrink-0">
              {employee.name.slice(0, 2).toUpperCase()}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm sm:text-base font-bold text-white truncate">
                  {employee.name}
                </h2>
                <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${statusMeta.pillClass}`}>
                  <span className={`w-1.5 h-1.5 rounded-full ${statusMeta.dotClass}`} />
                  {statusMeta.label}
                </span>
              </div>
              <p className="text-[11px] text-slate-400 font-mono truncate mt-0.5">
                {employee.employeeId} • {employee.designation}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
            aria-label="Close details drawer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5 text-xs">
          
          {/* Section 1: Employee Profile */}
          <div className="rounded-xl bg-[#0e1729] border border-slate-800/90 p-4 space-y-3">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
              <User className="w-3.5 h-3.5 text-cyan-400" />
              Employee Profile
            </h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <span className="text-[10px] text-slate-500 block">Department</span>
                <span className="text-slate-200 font-medium">{employee.department}</span>
              </div>
              <div>
                <span className="text-[10px] text-slate-500 block">Designation</span>
                <span className="text-slate-200 font-medium">{employee.designation}</span>
              </div>
              <div>
                <span className="text-[10px] text-slate-500 block">Assigned Site</span>
                <span className="text-slate-200 font-medium">{employee.assignedSite}</span>
              </div>
              <div>
                <span className="text-[10px] text-slate-500 block">Shift Status</span>
                <span className="text-slate-200 font-medium">{employee.shiftName}</span>
              </div>
            </div>
          </div>

          {/* Section 2: Tracking Health */}
          <div className="rounded-xl bg-[#0e1729] border border-slate-800/90 p-4 space-y-3">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
              <Shield className="w-3.5 h-3.5 text-cyan-400" />
              Tracking Health & Diagnostics
            </h3>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              <div className="p-2.5 rounded-lg bg-[#080e1a] border border-slate-800">
                <span className="text-[10px] text-slate-500 block mb-0.5">GPS Hardware</span>
                <span className={`font-mono font-bold text-[11px] ${
                  employee.gpsStatus === 'ENABLED' ? 'text-emerald-400' : 'text-rose-400'
                }`}>
                  {employee.gpsStatus}
                </span>
              </div>

              <div className="p-2.5 rounded-lg bg-[#080e1a] border border-slate-800">
                <span className="text-[10px] text-slate-500 block mb-0.5">Permission</span>
                <span className={`font-mono font-bold text-[11px] ${
                  employee.permissionStatus === 'GRANTED'
                    ? 'text-emerald-400'
                    : employee.permissionStatus === 'RESTRICTED'
                    ? 'text-amber-400'
                    : 'text-rose-400'
                }`}>
                  {employee.permissionStatus}
                </span>
              </div>

              <div className="p-2.5 rounded-lg bg-[#080e1a] border border-slate-800">
                <span className="text-[10px] text-slate-500 block mb-0.5">Connectivity</span>
                <span className={`font-mono font-bold text-[11px] inline-flex items-center gap-1 ${
                  employee.deviceStatus === 'ONLINE'
                    ? 'text-emerald-400'
                    : employee.deviceStatus === 'STALE'
                    ? 'text-amber-400'
                    : 'text-slate-400'
                }`}>
                  <Wifi className="w-3 h-3" />
                  {employee.deviceStatus}
                </span>
              </div>

              <div className="p-2.5 rounded-lg bg-[#080e1a] border border-slate-800">
                <span className="text-[10px] text-slate-500 block mb-0.5">Last GPS Update</span>
                <span className="font-mono text-slate-200 font-semibold text-[11px]">
                  {employee.lastGpsUpdate
                    ? new Date(employee.lastGpsUpdate).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                    : 'No GPS fix'}
                </span>
              </div>

              <div className="p-2.5 rounded-lg bg-[#080e1a] border border-slate-800">
                <span className="text-[10px] text-slate-500 block mb-0.5">Last Heartbeat</span>
                <span className="font-mono text-slate-200 font-semibold text-[11px]">
                  {employee.lastHeartbeat
                    ? new Date(employee.lastHeartbeat).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                    : 'No heartbeat'}
                </span>
              </div>

              <div className="p-2.5 rounded-lg bg-[#080e1a] border border-slate-800">
                <span className="text-[10px] text-slate-500 block mb-0.5">Battery</span>
                <span className="font-mono text-slate-200 font-semibold text-[11px] inline-flex items-center gap-1">
                  <Battery className="w-3 h-3 text-cyan-400" />
                  {employee.batteryLevel !== undefined ? `${employee.batteryLevel}%` : 'N/A'}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <div className="p-2.5 rounded-lg bg-[#080e1a] border border-slate-800">
                <span className="text-[10px] text-slate-500 block mb-0.5">Interruption Duration</span>
                <span className={`font-mono font-bold text-[11px] ${
                  employee.currentInterruptionDurationMs && employee.currentInterruptionDurationMs > 0
                    ? 'text-rose-400'
                    : employee.totalShiftInterruptionDurationMs && employee.totalShiftInterruptionDurationMs > 0
                    ? 'text-amber-300'
                    : 'text-slate-400'
                }`}>
                  {employee.currentInterruptionDurationMs && employee.currentInterruptionDurationMs > 0
                    ? `${formatDurationCompact(employee.currentInterruptionDurationMs)} (Ongoing)`
                    : employee.totalShiftInterruptionDurationMs && employee.totalShiftInterruptionDurationMs > 0
                    ? `${formatDurationCompact(employee.totalShiftInterruptionDurationMs)} Total`
                    : 'None'}
                </span>
              </div>

              <div className="p-2.5 rounded-lg bg-[#080e1a] border border-slate-800">
                <span className="text-[10px] text-slate-500 block mb-0.5">Recovery Status</span>
                <span className="font-mono font-semibold text-[11px] text-cyan-300">
                  {recoveryStatusLabel.replace(/_/g, ' ')}
                </span>
              </div>
            </div>
          </div>

          {/* Last Known Coordinates */}
          {employee.lastKnownLocation?.latitude != null && employee.lastKnownLocation?.longitude != null && (
            <div className="p-3.5 rounded-xl bg-[#0e1729] border border-slate-800 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <span className="text-[10px] text-slate-500 uppercase tracking-wider font-semibold block">
                  Last Known Coordinates
                </span>
                <div className="font-mono text-cyan-300 text-xs font-semibold mt-0.5">
                  {Number(employee.lastKnownLocation.latitude).toFixed(6)}, {Number(employee.lastKnownLocation.longitude).toFixed(6)}
                </div>
                <div className="text-[11px] text-slate-400 truncate mt-0.5">
                  {employee.lastKnownLocation.address || 'GPS Coordinate Fix'}
                </div>
              </div>
              <a
                href={`https://www.google.com/maps/search/?api=1&query=${employee.lastKnownLocation.latitude},${employee.lastKnownLocation.longitude}`}
                target="_blank"
                rel="noreferrer"
                className="px-3 py-2 rounded-lg bg-cyan-500/12 hover:bg-cyan-500/20 text-cyan-300 border border-cyan-500/30 font-semibold flex items-center gap-1.5 transition-colors shrink-0"
              >
                <MapPin className="w-3.5 h-3.5" />
                <span>Open Map</span>
              </a>
            </div>
          )}

          {/* Active Compliance Alerts & Actions */}
          {empAlerts.length > 0 && (
            <div className="space-y-2.5">
              <h3 className="text-[11px] font-bold text-rose-300 flex items-center gap-1.5 uppercase tracking-wider">
                <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />
                Active Compliance Alerts ({empAlerts.length})
              </h3>

              <div className="space-y-2">
                {empAlerts.map((al) => (
                  <div
                    key={al.id}
                    className="p-3.5 rounded-xl bg-rose-950/20 border border-rose-900/40 flex flex-col gap-3"
                  >
                    <div>
                      <div className="font-bold text-rose-200 text-xs">{al.title}</div>
                      <div className="text-[11px] text-slate-300 mt-0.5 leading-relaxed">{al.message}</div>
                      <div className="text-[10px] text-slate-500 font-mono mt-1.5">
                        Status: {al.status} • Recorded: {(parseTimestamp(al.createdAt) || new Date()).toLocaleTimeString()}
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {al.status === 'ACTIVE' && (
                        <button
                          type="button"
                          onClick={() => onAcknowledgeAlert(al.id)}
                          className="px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 font-semibold transition-colors cursor-pointer"
                        >
                          Acknowledge
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setIsResolvingAlert(true)}
                        className="px-3 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 font-semibold transition-colors cursor-pointer"
                      >
                        Resolve Alert
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Resolve Form */}
          {isResolvingAlert && empAlerts.length > 0 && (
            <div className="p-3.5 rounded-xl bg-[#0e1729] border border-cyan-500/30 space-y-2.5">
              <span className="text-xs font-semibold text-cyan-300 block">Resolution Note</span>
              <input
                type="text"
                value={resolutionNotes}
                onChange={(e) => setResolutionNotes(e.target.value)}
                placeholder="e.g. Employee confirmed GPS was re-enabled..."
                className="w-full h-10 bg-[#070b14] border border-slate-700 rounded-lg px-3 text-xs text-slate-100 focus:outline-none focus:border-cyan-500"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsResolvingAlert(false)}
                  className="px-3 py-1.5 text-slate-400 hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => onResolveAlert(empAlerts[0].id)}
                  className="px-3.5 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold cursor-pointer"
                >
                  Submit Resolution
                </button>
              </div>
            </div>
          )}

          {/* Chronological Timeline */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-[11px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-cyan-400" />
                Interruption & Integrity Timeline
              </h3>
              <span className="text-[11px] font-mono text-slate-500">
                {empEvents.length} Logged
              </span>
            </div>

            {empEvents.length === 0 ? (
              <div className="p-4 rounded-xl bg-[#0e1729] border border-slate-800 text-center text-slate-400">
                <CheckCircle2 className="w-5 h-5 text-emerald-400 mx-auto mb-1.5 opacity-80" />
                <p className="font-medium text-slate-300">No tracking interruptions logged</p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  All recorded integrity signals remain clear.
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                {empEvents.map((evt) => {
                  const startDate = parseTimestamp(evt.startTime);
                  const recDate = evt.recoveryTime ? parseTimestamp(evt.recoveryTime) : null;

                  return (
                    <div
                      key={evt.id}
                      className={`p-3 rounded-xl border flex items-start justify-between gap-3 ${
                        evt.status === 'OPEN'
                          ? 'bg-rose-950/15 border-rose-900/45'
                          : 'bg-[#0e1729] border-slate-800'
                      }`}
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className={`font-semibold ${
                            evt.eventType === 'GPS_DISABLED'
                              ? 'text-rose-300'
                              : evt.eventType === 'TRACKING_RESTORED'
                              ? 'text-emerald-300'
                              : 'text-amber-300'
                          }`}>
                            {evt.eventType.replace(/_/g, ' ')}
                          </span>
                          <span className={`text-[10px] px-2 py-0.5 rounded font-mono ${
                            evt.status === 'OPEN'
                              ? 'bg-rose-500/20 text-rose-300 font-bold'
                              : 'bg-emerald-500/15 text-emerald-300'
                          }`}>
                            {evt.status}
                          </span>
                        </div>

                        <div className="text-[11px] text-slate-400">
                          Started: {startDate ? startDate.toLocaleTimeString() : 'N/A'}
                          {recDate && ` • Recovered: ${recDate.toLocaleTimeString()}`}
                        </div>

                        {evt.durationMs !== undefined && evt.durationMs > 0 && (
                          <div className="text-[11px] font-mono text-cyan-400">
                            Duration: {formatDurationCompact(evt.durationMs)}
                          </div>
                        )}
                      </div>

                      {evt.lastValidGpsLocation?.latitude != null && evt.lastValidGpsLocation?.longitude != null && (
                        <a
                          href={`https://www.google.com/maps/search/?api=1&query=${evt.lastValidGpsLocation.latitude},${evt.lastValidGpsLocation.longitude}`}
                          target="_blank"
                          rel="noreferrer"
                          className="text-cyan-400 hover:text-cyan-300 text-[11px] font-semibold flex items-center gap-1 shrink-0 hover:underline"
                        >
                          <span>Pin</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

        </div>

        {/* Drawer Footer */}
        <div
          className="px-4 sm:px-6 py-3.5 border-t border-slate-800 bg-[#0c1424] flex items-center justify-between shrink-0"
          style={{ paddingBottom: 'max(0.875rem, env(safe-area-inset-bottom, 0px))' }}
        >
          <span className="text-[11px] text-slate-500 font-mono">
            APEC Integrity Monitor
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold transition-colors cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};

export default EmployeeDetailsDrawer;

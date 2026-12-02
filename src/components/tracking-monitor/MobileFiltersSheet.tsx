import React from 'react';
import { Filter, RotateCcw, X } from 'lucide-react';

interface MobileFiltersSheetProps {
  isOpen: boolean;
  onClose: () => void;
  statusFilter: string;
  setStatusFilter: (val: string) => void;
  deptFilter: string;
  setDeptFilter: (val: string) => void;
  siteFilter: string;
  setSiteFilter: (val: string) => void;
  departments: string[];
  sites: string[];
  onClearAll: () => void;
}

export const MobileFiltersSheet: React.FC<MobileFiltersSheetProps> = ({
  isOpen,
  onClose,
  statusFilter,
  setStatusFilter,
  deptFilter,
  setDeptFilter,
  siteFilter,
  setSiteFilter,
  departments,
  sites,
  onClearAll
}) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center lg:hidden" role="dialog" aria-modal="true">
      <div className="fixed inset-0 bg-black/70" onClick={onClose} />

      <div
        className="relative z-10 w-full rounded-t-2xl bg-[#0b1220] border-t border-slate-800 p-5 space-y-4 shadow-2xl max-h-[85vh] overflow-y-auto"
        style={{ paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom, 0px))' }}
      >
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div className="flex items-center gap-2">
            <Filter className="w-4 h-4 text-cyan-400" />
            <h3 className="text-sm font-bold text-white">Filter Tracking Records</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
            aria-label="Close filters"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-3 text-xs">
          <div>
            <label className="text-[11px] font-semibold text-slate-400 block mb-1.5">Tracking Status</label>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-full h-11 bg-[#070b14] border border-slate-700 rounded-xl px-3 text-slate-100 focus:outline-none focus:border-cyan-500"
            >
              <option value="ALL">All Statuses</option>
              <option value="ACTIVE">Healthy</option>
              <option value="GPS_DISABLED">GPS Disabled</option>
              <option value="PERMISSION_REVOKED">Permission Issue</option>
              <option value="INTERRUPTED_GROUP">Interrupted / No GPS Fix</option>
              <option value="TRACKING_INTERRUPTED">Interrupted Only</option>
              <option value="HEARTBEAT_STALE">Stale Heartbeat</option>
              <option value="DEVICE_OFFLINE">Offline Device</option>
              <option value="LOCATION_UNAVAILABLE">No GPS Fix Only</option>
              <option value="RESTORED">Restored</option>
            </select>
          </div>

          {departments.length > 0 && (
            <div>
              <label className="text-[11px] font-semibold text-slate-400 block mb-1.5">Department</label>
              <select
                value={deptFilter}
                onChange={(e) => setDeptFilter(e.target.value)}
                className="w-full h-11 bg-[#070b14] border border-slate-700 rounded-xl px-3 text-slate-100 focus:outline-none focus:border-cyan-500"
              >
                <option value="ALL">All Departments</option>
                {departments.map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
            </div>
          )}

          {sites.length > 0 && (
            <div>
              <label className="text-[11px] font-semibold text-slate-400 block mb-1.5">Site / Project</label>
              <select
                value={siteFilter}
                onChange={(e) => setSiteFilter(e.target.value)}
                className="w-full h-11 bg-[#070b14] border border-slate-700 rounded-xl px-3 text-slate-100 focus:outline-none focus:border-cyan-500"
              >
                <option value="ALL">All Sites</option>
                {sites.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2.5 pt-2">
          <button
            type="button"
            onClick={() => {
              onClearAll();
              onClose();
            }}
            className="flex-1 h-11 rounded-xl bg-slate-900 border border-slate-700 text-slate-300 font-semibold text-xs flex items-center justify-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset All
          </button>
          <button
            type="button"
            onClick={onClose}
            className="flex-1 h-11 rounded-xl bg-cyan-500 text-slate-950 font-bold text-xs"
          >
            Apply Filters
          </button>
        </div>
      </div>
    </div>
  );
};

export default MobileFiltersSheet;

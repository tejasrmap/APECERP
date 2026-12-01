import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  Clock,
  Filter,
  ShieldAlert
} from 'lucide-react';
import { EmployeeTrackingHealthSummary, TrackingIntegrityStatus } from '../../types/trackingIntegrity';
import { AttentionItem, formatDurationCompact } from './trackingMonitorUtils';

interface AlertCommandCenterProps {
  items: AttentionItem[];
  unresolvedCount: number;
  onInspectEmployee: (summary: EmployeeTrackingHealthSummary) => void;
  onFilterByStatus: (status: TrackingIntegrityStatus | 'ALL') => void;
}

export const AlertCommandCenter: React.FC<AlertCommandCenterProps> = React.memo(({
  items,
  unresolvedCount,
  onInspectEmployee,
  onFilterByStatus
}) => {
  return (
    <section
      aria-label="Requires Attention"
      className="rounded-xl bg-[#0b1220] border border-slate-800/90 shadow-sm overflow-hidden mb-5"
    >
      {/* Header Bar */}
      <div className="px-4 py-3 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-2 bg-[#0d1526]">
        <div className="flex items-center gap-2.5">
          <div className={`p-1.5 rounded-lg border ${
            items.length > 0
              ? 'bg-rose-500/12 border-rose-500/30 text-rose-400'
              : 'bg-emerald-500/10 border-emerald-500/25 text-emerald-400'
          }`}>
            {items.length > 0 ? (
              <ShieldAlert className="w-4 h-4" />
            ) : (
              <CheckCircle2 className="w-4 h-4" />
            )}
          </div>
          <div>
            <h2 className="text-xs sm:text-sm font-bold text-slate-100 tracking-tight flex items-center gap-2">
              Requires Attention
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold border ${
                unresolvedCount > 0 || items.length > 0
                  ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                  : 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25'
              }`}>
                {unresolvedCount > 0 ? `${unresolvedCount} Unresolved` : `${items.length} Active`}
              </span>
            </h2>
          </div>
        </div>

        {items.length > 0 && (
          <span className="text-[11px] text-slate-400">
            Select an item to inspect timeline or filter table
          </span>
        )}
      </div>

      {/* Content */}
      {items.length === 0 ? (
        <div className="px-4 py-4 flex items-center gap-3 text-xs text-slate-400">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>No active GPS, permission, or device compliance alerts at this time.</span>
        </div>
      ) : (
        <div className="divide-y divide-slate-800/70 max-h-60 overflow-y-auto">
          {items.map((item) => {
            const sevStyles =
              item.severity === 'CRITICAL'
                ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                : item.severity === 'WARNING'
                ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                : 'bg-cyan-500/12 text-cyan-300 border-cyan-500/25';

            return (
              <div
                key={item.id}
                className="px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 hover:bg-slate-800/35 transition-colors"
              >
                <div className="flex items-start sm:items-center gap-3 min-w-0">
                  <span className={`px-2 py-0.5 rounded text-[10px] font-bold font-mono border shrink-0 mt-0.5 sm:mt-0 ${sevStyles}`}>
                    {item.severity}
                  </span>

                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="text-xs font-semibold text-slate-100 truncate">
                        {item.employeeName}
                      </span>
                      <span className="text-[11px] font-mono text-slate-500">
                        {item.employeeId}
                      </span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800/90 text-slate-300 border border-slate-700/80 font-medium">
                        {item.category}
                      </span>
                      {item.durationMs !== undefined && item.durationMs > 0 && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-mono text-rose-300">
                          <Clock className="w-3 h-3" />
                          {formatDurationCompact(item.durationMs)}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-400 truncate mt-0.5">
                      {item.explanation}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                  {item.filterStatus !== 'ALL' && (
                    <button
                      type="button"
                      onClick={() => onFilterByStatus(item.filterStatus)}
                      className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700/80 text-[11px] font-medium text-slate-300 flex items-center gap-1 transition-colors cursor-pointer"
                    >
                      <Filter className="w-3 h-3 text-cyan-400" />
                      Filter
                    </button>
                  )}

                  {item.summary ? (
                    <button
                      type="button"
                      onClick={() => onInspectEmployee(item.summary!)}
                      className="px-2.5 py-1 rounded-lg bg-cyan-500/12 hover:bg-cyan-500/20 border border-cyan-500/30 text-[11px] font-semibold text-cyan-300 flex items-center gap-1 transition-colors cursor-pointer"
                    >
                      <span>Inspect</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onFilterByStatus(item.filterStatus)}
                      className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] font-semibold text-slate-200 flex items-center gap-1 transition-colors cursor-pointer"
                    >
                      <AlertTriangle className="w-3 h-3 text-amber-400" />
                      View
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
});

export default AlertCommandCenter;

import React from 'react';
import { useChristmas } from './ChristmasContext';
import { X, Sparkles } from 'lucide-react';

/**
 * APEC ERP — Festive Attendance Punch Toast Notification
 * Non-intrusively appears following successful punch-in or punch-out operations
 * during the Christmas countdown.
 */
export const ChristmasPunchToast: React.FC = () => {
  const { activePunchToast, dismissPunchToast } = useChristmas();

  if (!activePunchToast) return null;

  return (
    <div
      className="fixed z-50 top-5 right-4 sm:top-6 sm:right-6 max-w-sm w-[calc(100vw-2rem)] sm:w-auto bg-[#0b1426]/95 backdrop-blur-md border border-amber-500/40 p-4 rounded-2xl shadow-[0_10px_35px_rgba(251,191,36,0.2)] flex items-start gap-3 text-slate-100 animate-in slide-in-from-top-4 duration-300 pointer-events-auto"
      role="alert"
    >
      <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-xl shrink-0 select-none shadow-sm">
        {activePunchToast.icon}
      </div>

      <div className="flex-1 min-w-0 pr-1">
        <div className="flex items-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          <h4 className="text-xs font-bold text-amber-300 truncate">
            {activePunchToast.title}
          </h4>
        </div>
        <p className="text-xs text-slate-300 mt-0.5 leading-snug">
          {activePunchToast.message}
        </p>
      </div>

      <button
        onClick={dismissPunchToast}
        className="p-1 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-slate-800/60 transition-colors"
        aria-label="Dismiss toast"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
};
export default ChristmasPunchToast;

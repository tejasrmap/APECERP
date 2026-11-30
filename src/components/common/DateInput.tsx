import React from 'react';
import { Calendar } from 'lucide-react';

export interface DateInputProps {
  value: string;
  onChange: (value: string) => void;
  label?: string;
  max?: string;
  min?: string;
  className?: string;
  disabled?: boolean;
}

/**
 * Standardized ERP DateInput Component
 * Consistent 44-48px height matching SearchBar & FilterSelect.
 */
export const DateInput: React.FC<DateInputProps> = ({
  value,
  onChange,
  label,
  max,
  min,
  className = '',
  disabled = false
}) => {
  return (
    <div className={`relative flex flex-col gap-1 w-full ${className}`}>
      {label && (
        <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider ml-1 flex items-center gap-1.5">
          <Calendar className="w-3 h-3 text-cyan-400" />
          {label}
        </label>
      )}
      <div className="relative w-full h-11 sm:h-12">
        <input
          type="date"
          value={value}
          max={max}
          min={min}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
          className="w-full h-full bg-slate-900/70 border border-slate-800/90 hover:border-slate-700/80 focus:border-cyan-500/60 focus:ring-2 focus:ring-cyan-500/20 rounded-xl sm:rounded-2xl px-3.5 text-xs sm:text-[13px] text-slate-200 font-mono focus:outline-none transition-all shadow-[inset_0_2px_4px_rgba(0,0,0,0.2)] disabled:opacity-50 disabled:cursor-not-allowed"
        />
      </div>
    </div>
  );
};

export default DateInput;

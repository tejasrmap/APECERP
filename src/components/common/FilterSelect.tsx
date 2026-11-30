import React from 'react';
import { ChevronDown } from 'lucide-react';

export interface FilterOption {
  value: string;
  label: string;
}

export interface FilterSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: FilterOption[];
  label?: string;
  icon?: React.ReactNode;
  placeholder?: string;
  className?: string;
  disabled?: boolean;
}

/**
 * Standardized ERP FilterSelect Component
 * Consistent 44-48px height matching SearchBar, dark industrial aesthetic,
 * custom chevron indicator, and responsive width.
 */
export const FilterSelect: React.FC<FilterSelectProps> = ({
  value,
  onChange,
  options,
  label,
  icon,
  placeholder,
  className = '',
  disabled = false
}) => {
  return (
    <div className={`relative flex flex-col gap-1 w-full ${className}`}>
      {label && (
        <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider ml-1 flex items-center gap-1.5">
          {icon}
          {label}
        </label>
      )}
      <div className="relative w-full h-11 sm:h-12">
        <select
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
          className="w-full h-full appearance-none bg-slate-900/70 border border-slate-800/90 hover:border-slate-700/80 focus:border-cyan-500/60 focus:ring-2 focus:ring-cyan-500/20 rounded-xl sm:rounded-2xl pl-3.5 pr-9 text-xs sm:text-[13px] text-slate-200 focus:outline-none transition-all cursor-pointer shadow-[inset_0_2px_4px_rgba(0,0,0,0.2)] disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {placeholder && <option value="" className="bg-slate-900 text-slate-400">{placeholder}</option>}
          {options.map((opt) => (
            <option key={opt.value} value={opt.value} className="bg-slate-900 text-slate-200 py-1">
              {opt.label}
            </option>
          ))}
        </select>
        <div className="absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none text-slate-500">
          <ChevronDown className="w-4 h-4" />
        </div>
      </div>
    </div>
  );
};

export default FilterSelect;

import React, { useState, useEffect, useRef } from 'react';
import { Search, X } from 'lucide-react';

export interface SearchBarProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
  inputClassName?: string;
  autoFocus?: boolean;
  disabled?: boolean;
  debounceMs?: number;
  resultCount?: number;
  onClear?: () => void;
  ariaLabel?: string;
}

/**
 * Standardized High-Performance ERP SearchBar Component
 * - 0-latency typing with internal input state
 * - Configurable debounced callback (defaults to 150ms) to prevent expensive UI thrashing
 * - Optional result count pill (e.g., "12 found")
 * - 44-48px touch-friendly height, clear button, and dark enterprise aesthetic
 */
export const SearchBar: React.FC<SearchBarProps> = ({
  value,
  onChange,
  placeholder = 'Search...',
  className = '',
  inputClassName = '',
  autoFocus = false,
  disabled = false,
  debounceMs = 150,
  resultCount,
  onClear,
  ariaLabel = 'Search'
}) => {
  const [localValue, setLocalValue] = useState(value);
  const isInitialMount = useRef(true);

  // Sync internal state when controlled external value changes (e.g. on clear or reset)
  useEffect(() => {
    setLocalValue(value);
  }, [value]);

  // Debounced notification of external onChange
  useEffect(() => {
    if (isInitialMount.current) {
      isInitialMount.current = false;
      return;
    }

    if (debounceMs <= 0) {
      onChange(localValue);
      return;
    }

    const timer = setTimeout(() => {
      onChange(localValue);
    }, debounceMs);

    return () => clearTimeout(timer);
  }, [localValue, debounceMs, onChange]);

  const handleClear = () => {
    setLocalValue('');
    onChange('');
    if (onClear) onClear();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape' && localValue) {
      handleClear();
    }
  };

  return (
    <div 
      className={`relative w-full flex items-center h-11 sm:h-12 bg-slate-900/70 border border-slate-800/90 rounded-xl sm:rounded-2xl transition-all duration-200 focus-within:border-cyan-500/60 focus-within:ring-2 focus-within:ring-cyan-500/20 focus-within:bg-slate-900/90 hover:border-slate-700/80 shadow-[inset_0_2px_4px_rgba(0,0,0,0.2)] ${
        disabled ? 'opacity-50 cursor-not-allowed' : ''
      } ${className}`}
    >
      <div className="absolute left-3.5 sm:left-4 flex items-center justify-center pointer-events-none text-slate-400 group-focus-within:text-cyan-400 transition-colors">
        <Search className="w-4 h-4 sm:w-4.5 sm:h-4.5" />
      </div>

      <input
        type="text"
        value={localValue}
        onChange={(e) => setLocalValue(e.target.value)}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        disabled={disabled}
        autoFocus={autoFocus}
        aria-label={ariaLabel}
        className={`w-full h-full bg-transparent pl-10 sm:pl-11 pr-20 text-xs sm:text-[13px] text-slate-100 placeholder:text-slate-500 font-sans focus:outline-none transition-colors ${inputClassName}`}
      />

      <div className="absolute right-2.5 sm:right-3 flex items-center gap-1.5">
        {resultCount !== undefined && localValue.trim() !== '' && (
          <span className="hidden xs:inline-flex items-center text-[10px] font-mono px-2 py-0.5 rounded-full bg-cyan-500/10 text-cyan-400 border border-cyan-500/20">
            {resultCount} {resultCount === 1 ? 'found' : 'found'}
          </span>
        )}

        {localValue && !disabled && (
          <button
            type="button"
            onClick={handleClear}
            aria-label="Clear search input"
            className="p-1 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-slate-800/80 transition-all cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );
};

export default React.memo(SearchBar);

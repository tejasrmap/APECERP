import React from 'react';
import { Search, X } from 'lucide-react';

export interface SearchBarProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
  inputClassName?: string;
  autoFocus?: boolean;
  disabled?: boolean;
  onClear?: () => void;
  ariaLabel?: string;
}

/**
 * Standardized ERP SearchBar Component
 * Consistent 44-48px touch-friendly height, dark industrial aesthetic,
 * clear (X) button, aligned search icon, and smooth focus states.
 */
export const SearchBar: React.FC<SearchBarProps> = ({
  value,
  onChange,
  placeholder = 'Search...',
  className = '',
  inputClassName = '',
  autoFocus = false,
  disabled = false,
  onClear,
  ariaLabel = 'Search'
}) => {
  const handleClear = () => {
    onChange('');
    if (onClear) onClear();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape' && value) {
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
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        disabled={disabled}
        autoFocus={autoFocus}
        aria-label={ariaLabel}
        className={`w-full h-full bg-transparent pl-10 sm:pl-11 pr-10 text-xs sm:text-[13px] text-slate-100 placeholder:text-slate-500 font-sans focus:outline-none transition-colors ${inputClassName}`}
      />

      {value && !disabled && (
        <button
          type="button"
          onClick={handleClear}
          aria-label="Clear search input"
          className="absolute right-3 p-1 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-slate-800/80 transition-all cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      )}
    </div>
  );
};

export default SearchBar;

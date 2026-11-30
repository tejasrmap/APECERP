import React from 'react';
import { useChristmas } from './ChristmasContext';
import { Sparkles } from 'lucide-react';

/**
 * APEC ERP — Compact Header Countdown Badge / Widget
 * Situated in the header to give a subtle, elegant countdown indicator.
 * Tapping it opens the detailed countdown & stage progression modal.
 */
export const ChristmasCountdownWidget: React.FC = () => {
  const { config, isFestiveSeason, info, openCountdown, openCelebration } = useChristmas();

  if (!config.enabled || !config.countdownEnabled || !isFestiveSeason) {
    return null;
  }

  const handleClick = () => {
    if (info.isChristmasDay) {
      openCelebration('general');
    } else {
      openCountdown();
    }
  };

  return (
    <button
      onClick={handleClick}
      className="flex items-center gap-1.5 px-2.5 py-1 sm:px-3 sm:py-1.5 rounded-full bg-slate-900/80 hover:bg-slate-800/90 border border-amber-500/30 hover:border-amber-400/50 shadow-[0_0_12px_rgba(251,191,36,0.12)] text-xs font-semibold transition-all duration-200 active:scale-95 group shrink-0 cursor-pointer"
      title="Click to view Christmas Countdown details"
      aria-label="Christmas Countdown"
    >
      <span className="text-sm select-none animate-pulse">
        {info.isChristmasDay ? '🎅' : '🎄'}
      </span>
      <span className="text-[11px] sm:text-xs font-bold text-amber-300 group-hover:text-amber-200 font-mono tracking-tight">
        {info.isChristmasDay ? (
          'Merry Christmas!'
        ) : info.isChristmasEve ? (
          'Christmas Eve!'
        ) : (
          `${info.daysRemaining}d to Christmas`
        )}
      </span>
      <Sparkles className="w-3 h-3 text-amber-400 opacity-80 group-hover:opacity-100 group-hover:rotate-12 transition-all hidden xs:block" />
    </button>
  );
};
export default ChristmasCountdownWidget;

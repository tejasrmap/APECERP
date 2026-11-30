import React from 'react';
import { useChristmas } from './ChristmasContext';
import { Sparkles } from 'lucide-react';

/**
 * APEC ERP — Compact Christmas Header Countdown Badge
 * Situated gracefully in the header with a subtle evergreen/golden ambient glow.
 * Adapts gracefully across 320px–430px mobile screens without colliding with navigation controls.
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
      type="button"
      onClick={handleClick}
      className="festive-header-pill flex items-center gap-1 sm:gap-1.5 px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-full bg-gradient-to-r from-emerald-950/30 via-slate-900/90 to-amber-950/30 border border-amber-500/30 hover:border-amber-400/50 text-xs font-semibold transition-all duration-300 active:scale-95 group shrink-0 cursor-pointer"
      title="Click to view Christmas Countdown & Festive Greeting"
      aria-label="Christmas Countdown"
    >
      <style>{`
        @keyframes headerGlow {
          0%, 100% {
            box-shadow: 0 0 6px rgba(251, 191, 36, 0.1), 0 0 10px rgba(16, 185, 129, 0.06);
          }
          50% {
            box-shadow: 0 0 12px rgba(251, 191, 36, 0.18), 0 0 16px rgba(16, 185, 129, 0.12);
          }
        }
        .festive-header-pill {
          animation: headerGlow 4s ease-in-out infinite;
        }
        @media (prefers-reduced-motion: reduce) {
          .festive-header-pill {
            animation: none !important;
          }
        }
      `}</style>

      <span className="text-xs sm:text-sm select-none">
        {info.isChristmasDay ? '🎅' : '🎄'}
      </span>

      {/* Full text on sm screens, ultra-compact on narrow mobile (<360px) */}
      <span className="text-[10px] sm:text-[11px] font-bold text-amber-300 group-hover:text-amber-200 font-mono tracking-tight whitespace-nowrap">
        {info.isChristmasDay ? (
          'Merry Christmas!'
        ) : info.isChristmasEve ? (
          'Christmas Eve!'
        ) : (
          <>
            <span className="inline sm:hidden">{info.daysRemaining}d🎄</span>
            <span className="hidden sm:inline">{info.daysRemaining}d to Christmas</span>
          </>
        )}
      </span>

      <Sparkles className="w-2.5 h-2.5 text-amber-400/80 group-hover:text-amber-300 group-hover:rotate-12 transition-all hidden xs:block" />
    </button>
  );
};

export default ChristmasCountdownWidget;

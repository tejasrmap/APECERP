import React from 'react';
import { useChristmas } from './ChristmasContext';

/**
 * APEC ERP — Hanging Christmas Baubles, Bells & Pine Garland
 * Refined for mobile to have shortened strings, reduced quantity and sizes,
 * and zero interference with navigation buttons, hamburger menu, or countdown badges.
 */
export const ChristmasHeaderGarland: React.FC = React.memo(() => {
  const { config, isFestiveSeason, lifecycleState, performanceTier } = useChristmas();

  if (!config.enabled || !config.headerGarlandEnabled || !isFestiveSeason) {
    return null;
  }

  const isLowTier = performanceTier === 'low' || !lifecycleState.isForeground;

  return (
    <div
      className="absolute top-0 left-0 right-0 h-6 sm:h-8 pointer-events-none z-10 overflow-hidden select-none"
      aria-hidden="true"
    >
      <style>{`
        @keyframes swingSubtleA {
          0%, 100% { transform: rotate(-3deg); }
          50% { transform: rotate(3deg); }
        }
        @keyframes swingSubtleB {
          0%, 100% { transform: rotate(3.5deg); }
          50% { transform: rotate(-3.5deg); }
        }
        @media (prefers-reduced-motion: reduce) {
          .garland-item {
            animation: none !important;
          }
        }
      `}</style>

      {/* Pine Swag Wire */}
      <svg
        className="w-full h-2 sm:h-2.5 text-emerald-900/30"
        viewBox="0 0 1200 16"
        preserveAspectRatio="none"
        fill="currentColor"
      >
        <path d="M0,0 Q300,12 600,4 Q900,12 1200,0 L1200,0 L0,0 Z" />
      </svg>

      {/* Hanging Ornaments Array - Positioned in the middle void between left controls & right controls */}
      <div className="relative w-full h-full flex justify-around px-24 sm:px-36 max-w-5xl mx-auto -mt-1">
        
        {/* Ornament 1: Ruby Glass Bauble (desktop/tablet only) */}
        <div
          className="garland-item hidden sm:flex flex-col items-center origin-top"
          style={{ animation: isLowTier ? 'none' : 'swingSubtleA 3.6s ease-in-out infinite' }}
        >
          <div className="w-[1px] h-2.5 sm:h-3.5 bg-amber-400/50" />
          <div className="w-3 sm:w-3.5 h-3 sm:h-3.5 rounded-full bg-gradient-to-br from-rose-400 to-rose-800 border border-rose-300/40 relative shadow-sm">
            <div className="absolute top-0.5 left-0.5 w-0.8 h-0.8 rounded-full bg-white/70" />
          </div>
        </div>

        {/* Ornament 2: Small Golden Bell (Compact on mobile) */}
        <div
          className="garland-item flex flex-col items-center origin-top"
          style={{ animation: isLowTier ? 'none' : 'swingSubtleB 4s ease-in-out infinite', animationDelay: '0.3s' }}
        >
          <div className="w-[1px] h-1.5 sm:h-3 bg-amber-300/50" />
          <svg className="w-2.5 h-2.5 sm:w-3.5 sm:h-3.5 text-amber-400/90" viewBox="0 0 24 24" fill="currentColor">
            <path d="M12 2C8.69 2 6 4.69 6 8v5l-2 2v1h16v-1l-2-2V8c0-3.31-2.69-6-6-6zm0 19c1.1 0 2-.9 2-2h-4c0 1.1.9 2 2 2z" />
          </svg>
        </div>

        {/* Ornament 3: Ice Cyan Crystal Ball (Desktop only) */}
        <div
          className="garland-item hidden md:flex flex-col items-center origin-top"
          style={{ animation: isLowTier ? 'none' : 'swingSubtleA 3.8s ease-in-out infinite', animationDelay: '0.8s' }}
        >
          <div className="w-[1px] h-4 bg-cyan-300/50" />
          <div className="w-3 h-3 rounded-full bg-gradient-to-br from-cyan-300 to-cyan-700 border border-cyan-200/40 relative shadow-sm">
            <div className="absolute top-0.5 left-0.5 w-0.5 h-0.5 rounded-full bg-white/80" />
          </div>
        </div>

        {/* Ornament 4: Small Amber Glitter Bauble */}
        <div
          className="garland-item flex flex-col items-center origin-top"
          style={{ animation: isLowTier ? 'none' : 'swingSubtleA 4.2s ease-in-out infinite', animationDelay: '0.6s' }}
        >
          <div className="w-[1px] h-1.5 sm:h-2.5 bg-amber-400/50" />
          <div className="w-2.5 h-2.5 sm:w-3.5 sm:h-3.5 rounded-full bg-gradient-to-br from-amber-300 to-amber-700 border border-amber-300/40 relative shadow-sm">
            <div className="absolute top-0.5 left-0.5 w-0.5 h-0.5 rounded-full bg-white/70" />
          </div>
        </div>

        {/* Ornament 5: Festive Emerald Bauble (Desktop only) */}
        <div
          className="garland-item hidden sm:flex flex-col items-center origin-top"
          style={{ animation: isLowTier ? 'none' : 'swingSubtleB 3.7s ease-in-out infinite', animationDelay: '1.1s' }}
        >
          <div className="w-[1px] h-3.5 bg-emerald-300/50" />
          <div className="w-3 h-3 rounded-full bg-gradient-to-br from-emerald-300 to-emerald-800 border border-emerald-300/40 relative shadow-sm">
            <div className="absolute top-0.5 left-0.5 w-0.5 h-0.5 rounded-full bg-white/70" />
          </div>
        </div>

      </div>
    </div>
  );
});

export default ChristmasHeaderGarland;

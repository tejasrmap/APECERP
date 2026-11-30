import React from 'react';
import { useChristmas } from './ChristmasContext';

/**
 * APEC ERP — Hanging Christmas Balls, Bells and Pine Garland
 * Suspended along the upper boundary of the header.
 * Designed with pointer-events-none and positioned so it never obstructs
 * hamburger buttons, page titles, or navigation controls.
 */
export const ChristmasHeaderGarland: React.FC = () => {
  const { config, isFestiveSeason } = useChristmas();

  if (!config.enabled || !config.headerGarlandEnabled || !isFestiveSeason) {
    return null;
  }

  return (
    <div
      className="absolute top-0 left-0 right-0 h-10 pointer-events-none z-10 overflow-hidden select-none"
      aria-hidden="true"
    >
      <style>{`
        @keyframes swingSlow {
          0%, 100% { transform: rotate(-5deg); }
          50% { transform: rotate(5deg); }
        }
        @keyframes swingMed {
          0%, 100% { transform: rotate(7deg); }
          50% { transform: rotate(-7deg); }
        }
        @keyframes swingGentle {
          0%, 100% { transform: rotate(-3deg); }
          50% { transform: rotate(3deg); }
        }
        @media (prefers-reduced-motion: reduce) {
          .garland-item {
            animation: none !important;
          }
        }
      `}</style>

      {/* Pine Needle Top Swag Wire */}
      <svg
        className="w-full h-3 text-emerald-800/40"
        viewBox="0 0 1200 20"
        preserveAspectRatio="none"
        fill="currentColor"
      >
        <path d="M0,0 Q300,16 600,6 Q900,16 1200,0 L1200,0 L0,0 Z" />
      </svg>

      {/* Hanging Ornaments Array - Positioned in gaps away from buttons */}
      <div className="relative w-full h-full flex justify-between px-16 sm:px-32 max-w-6xl mx-auto -mt-1.5">
        
        {/* Ornament 1: Ruby Glass Bauble (Hidden on smallest screens) */}
        <div
          className="garland-item hidden sm:flex flex-col items-center origin-top"
          style={{ animation: 'swingSlow 3.8s ease-in-out infinite' }}
        >
          <div className="w-[1px] h-3.5 bg-amber-400/60" />
          <div className="w-4 h-4 rounded-full bg-gradient-to-br from-rose-400 via-rose-600 to-rose-900 shadow-[0_0_8px_rgba(244,63,94,0.6)] border border-rose-300/40 relative">
            <div className="absolute top-0.5 left-0.5 w-1 h-1 rounded-full bg-white/70" />
          </div>
        </div>

        {/* Ornament 2: Golden Christmas Bell */}
        <div
          className="garland-item flex flex-col items-center origin-top"
          style={{ animation: 'swingMed 4.2s ease-in-out infinite', animationDelay: '0.4s' }}
        >
          <div className="w-[1px] h-4 bg-amber-300/60" />
          <svg className="w-3.5 h-3.5 text-amber-400 drop-shadow-[0_0_6px_rgba(251,191,36,0.6)]" viewBox="0 0 24 24" fill="currentColor">
            <path d="M12 2C8.69 2 6 4.69 6 8v5l-2 2v1h16v-1l-2-2V8c0-3.31-2.69-6-6-6zm0 19c1.1 0 2-.9 2-2h-4c0 1.1.9 2 2 2z" />
          </svg>
        </div>

        {/* Ornament 3: Ice Cyan Crystal Ball */}
        <div
          className="garland-item hidden md:flex flex-col items-center origin-top"
          style={{ animation: 'swingGentle 3.5s ease-in-out infinite', animationDelay: '1.1s' }}
        >
          <div className="w-[1px] h-5 bg-cyan-300/60" />
          <div className="w-3.5 h-3.5 rounded-full bg-gradient-to-br from-cyan-300 via-cyan-500 to-cyan-800 shadow-[0_0_8px_rgba(6,182,212,0.6)] border border-cyan-200/50 relative">
            <div className="absolute top-0.5 left-0.5 w-0.8 h-0.8 rounded-full bg-white/80" />
          </div>
        </div>

        {/* Ornament 4: Golden Glitter Bauble */}
        <div
          className="garland-item flex flex-col items-center origin-top"
          style={{ animation: 'swingSlow 4.5s ease-in-out infinite', animationDelay: '0.7s' }}
        >
          <div className="w-[1px] h-3 bg-amber-400/60" />
          <div className="w-4 h-4 rounded-full bg-gradient-to-br from-amber-200 via-amber-400 to-amber-700 shadow-[0_0_8px_rgba(245,158,11,0.6)] border border-amber-200/50 relative">
            <div className="absolute top-0.5 left-0.5 w-1 h-1 rounded-full bg-white/70" />
          </div>
        </div>

        {/* Ornament 5: Festive Emerald Bauble (Hidden on phone) */}
        <div
          className="garland-item hidden sm:flex flex-col items-center origin-top"
          style={{ animation: 'swingMed 3.9s ease-in-out infinite', animationDelay: '1.4s' }}
        >
          <div className="w-[1px] h-4.5 bg-emerald-300/60" />
          <div className="w-3.5 h-3.5 rounded-full bg-gradient-to-br from-emerald-300 via-emerald-600 to-emerald-950 shadow-[0_0_8px_rgba(16,185,129,0.6)] border border-emerald-300/50 relative">
            <div className="absolute top-0.5 left-0.5 w-0.8 h-0.8 rounded-full bg-white/70" />
          </div>
        </div>

      </div>
    </div>
  );
};
export default ChristmasHeaderGarland;

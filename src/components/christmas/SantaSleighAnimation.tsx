import React, { useState, useEffect } from 'react';
import { useChristmas } from './ChristmasContext';

interface DroppedGift {
  id: number;
  leftPercent: number; // percentage where gift lands
  delay: number;
}

/**
 * APEC ERP — Santa Claus Flying Sleigh & Gift Drop Animation
 * Periodically glides across the upper screen, parachuting down decorative gift parcels
 * with sparkle effects. Purely decorative and pointer-events: none.
 */
export const SantaSleighAnimation: React.FC = React.memo(() => {
  const { config, isFestiveSeason, isSantaFlying, lifecycleState, performanceTier } = useChristmas();
  const [activeFlight, setActiveFlight] = useState(false);
  const [droppedGifts, setDroppedGifts] = useState<DroppedGift[]>([]);
  const [showSurprisePill, setShowSurprisePill] = useState(false);

  // Stop flight immediately if backgrounded or downgraded to low tier
  useEffect(() => {
    if (!lifecycleState.isForeground || performanceTier === 'low') {
      setActiveFlight(false);
      setDroppedGifts([]);
      setShowSurprisePill(false);
    }
  }, [lifecycleState.isForeground, performanceTier]);

  useEffect(() => {
    if (isSantaFlying && !activeFlight && lifecycleState.isForeground && performanceTier !== 'low') {
      setActiveFlight(true);
      setDroppedGifts([]);
      setShowSurprisePill(false);

      // Schedule gift drops at 2.5s and 4.5s of the 9s flight
      const gift1Timer = setTimeout(() => {
        setDroppedGifts((prev) => [...prev, { id: 1, leftPercent: 35, delay: 0 }]);
      }, 2500);

      const gift2Timer = setTimeout(() => {
        setDroppedGifts((prev) => [...prev, { id: 2, leftPercent: 65, delay: 0 }]);
        setShowSurprisePill(true);
      }, 4500);

      const pillHideTimer = setTimeout(() => {
        setShowSurprisePill(false);
      }, 8500);

      // Complete flight after 9.5s
      const endFlightTimer = setTimeout(() => {
        setActiveFlight(false);
        setDroppedGifts([]);
      }, 9500);

      return () => {
        clearTimeout(gift1Timer);
        clearTimeout(gift2Timer);
        clearTimeout(pillHideTimer);
        clearTimeout(endFlightTimer);
      };
    }
  }, [isSantaFlying, activeFlight, lifecycleState.isForeground, performanceTier]);

  if (!config.enabled || !config.santaSleighEnabled || !isFestiveSeason || !activeFlight || !lifecycleState.isForeground || performanceTier === 'low') {
    return null;
  }

  return (
    <div
      className="fixed inset-0 pointer-events-none z-40 overflow-hidden select-none"
      aria-hidden="true"
    >
      <style>{`
        @keyframes flyAcrossScreen {
          0% {
            transform: translate3d(-300px, 40px, 0) scale(0.9);
            opacity: 0;
          }
          10% {
            opacity: 1;
          }
          50% {
            transform: translate3d(50vw, 25px, 0) scale(1);
          }
          90% {
            opacity: 1;
          }
          100% {
            transform: translate3d(105vw, 60px, 0) scale(0.95);
            opacity: 0;
          }
        }
        @keyframes dropGift {
          0% {
            transform: translate3d(0, 0, 0) rotate(0deg);
            opacity: 1;
          }
          80% {
            transform: translate3d(0, 50vh, 0) rotate(180deg);
            opacity: 1;
          }
          100% {
            transform: translate3d(0, 55vh, 0) rotate(210deg) scale(1.2);
            opacity: 0;
          }
        }
        @keyframes sparklePulse {
          0%, 100% { transform: scale(0.8); opacity: 0; }
          50% { transform: scale(1.4); opacity: 1; }
        }
      `}</style>

      {/* Flying Santa Sleigh Unit */}
      <div
        className="absolute top-12 left-0 w-72 sm:w-80 h-28"
        style={{
          animation: 'flyAcrossScreen 9s cubic-bezier(0.25, 0.1, 0.25, 1) forwards',
          willChange: 'transform',
        }}
      >
        <svg viewBox="0 0 320 120" fill="none" xmlns="http://www.w3.org/2000/svg" className="w-full h-full drop-shadow-[0_8px_16px_rgba(0,0,0,0.6)]">
          {/* Stardust Trail */}
          <path
            d="M 10 70 Q 60 65 110 72 Q 160 76 210 68"
            stroke="url(#stardustGrad)"
            strokeWidth="3"
            strokeDasharray="4 6"
            opacity="0.8"
          />
          <defs>
            <linearGradient id="stardustGrad" x1="10" y1="70" x2="210" y2="70" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="0" />
              <stop offset="50%" stopColor="#fef08a" stopOpacity="0.8" />
              <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.9" />
            </linearGradient>
            <linearGradient id="sleighRed" x1="20" y1="50" x2="100" y2="100" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#ef4444" />
              <stop offset="100%" stopColor="#991b1b" />
            </linearGradient>
            <linearGradient id="reindeerBrown" x1="180" y1="40" x2="280" y2="80" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#92400e" />
              <stop offset="100%" stopColor="#78350f" />
            </linearGradient>
          </defs>

          {/* Sleigh Runner / Golden Rails */}
          <path d="M 20 102 C 50 102, 110 102, 120 90 C 122 86, 126 86, 128 92 C 125 106, 45 106, 15 102 Z" fill="#fbbf24" />
          <line x1="38" y1="88" x2="38" y2="102" stroke="#fbbf24" strokeWidth="2.5" />
          <line x1="90" y1="88" x2="90" y2="102" stroke="#fbbf24" strokeWidth="2.5" />

          {/* Sleigh Body */}
          <path d="M 24 88 C 24 65, 55 65, 80 65 C 105 65, 120 72, 118 88 Z" fill="url(#sleighRed)" />
          <path d="M 118 88 C 114 74, 98 70, 78 70 L 26 70" stroke="#fbbf24" strokeWidth="2.5" fill="none" />

          {/* Santa Claus in Sleigh */}
          {/* Body */}
          <circle cx="68" cy="62" r="14" fill="#dc2626" />
          {/* Beard */}
          <ellipse cx="72" cy="63" rx="7" ry="9" fill="#f8fafc" />
          {/* Face */}
          <circle cx="71" cy="54" r="6" fill="#fbcfe8" />
          {/* Santa Hat */}
          <path d="M 64 51 C 68 40, 78 38, 83 45 Z" fill="#ef4444" />
          <circle cx="84" cy="46" r="3" fill="#ffffff" />
          <rect x="63" y="50" width="14" height="4" rx="2" fill="#ffffff" />

          {/* Gift sack in back of sleigh */}
          <ellipse cx="42" cy="64" rx="14" ry="16" fill="#b45309" />
          <circle cx="40" cy="54" r="5" fill="#f59e0b" />

          {/* Reindeer Harness Line */}
          <line x1="116" y1="78" x2="220" y2="68" stroke="#fef08a" strokeWidth="1.5" strokeDasharray="3 3" />

          {/* Lead Reindeer (Rudolph with glowing red nose) */}
          <g transform="translate(180, 20)">
            {/* Body */}
            <ellipse cx="50" cy="50" rx="20" ry="11" fill="url(#reindeerBrown)" />
            {/* Neck & Head */}
            <path d="M 60 48 L 74 34 L 84 36 L 76 52 Z" fill="url(#reindeerBrown)" />
            <circle cx="82" cy="36" r="6" fill="url(#reindeerBrown)" />
            {/* Antlers */}
            <path d="M 82 32 L 88 18 M 85 24 L 92 23 M 80 32 L 82 20" stroke="#78350f" strokeWidth="2" strokeLinecap="round" />
            {/* Legs running */}
            <line x1="40" y1="58" x2="30" y2="76" stroke="url(#reindeerBrown)" strokeWidth="3" strokeLinecap="round" />
            <line x1="48" y1="58" x2="42" y2="78" stroke="url(#reindeerBrown)" strokeWidth="3" strokeLinecap="round" />
            <line x1="62" y1="58" x2="72" y2="76" stroke="url(#reindeerBrown)" strokeWidth="3" strokeLinecap="round" />
            <line x1="58" y1="58" x2="65" y2="78" stroke="url(#reindeerBrown)" strokeWidth="3" strokeLinecap="round" />
            {/* Glowing Red Nose! */}
            <circle cx="88" cy="38" r="3" fill="#ef4444" className="animate-pulse" />
          </g>
        </svg>
      </div>

      {/* Dropped Presents */}
      {droppedGifts.map((gift) => (
        <div
          key={gift.id}
          className="absolute top-20 text-white"
          style={{
            left: `${gift.leftPercent}%`,
            animation: 'dropGift 3s cubic-bezier(0.25, 0.46, 0.45, 0.94) forwards',
          }}
        >
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-rose-500 to-rose-700 border border-amber-300 shadow-[0_0_12px_rgba(244,63,94,0.8)] relative flex items-center justify-center">
            {/* Ribbon */}
            <div className="absolute inset-x-0 h-1.5 bg-amber-400" />
            <div className="absolute inset-y-0 w-1.5 bg-amber-400" />
            <span className="text-[10px] select-none">🎁</span>
          </div>
          {/* Sparkles on drop */}
          <div
            className="absolute -bottom-2 -left-2 w-12 h-12 rounded-full pointer-events-none"
            style={{ animation: 'sparklePulse 1.5s ease-out infinite' }}
          >
            <div className="w-2 h-2 rounded-full bg-amber-300 absolute top-0 left-2" />
            <div className="w-1.5 h-1.5 rounded-full bg-cyan-300 absolute bottom-1 right-2" />
          </div>
        </div>
      ))}

      {/* Santa Surprise Floating Pill */}
      {showSurprisePill && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 px-4 py-2 rounded-full bg-[#0c1322]/95 backdrop-blur-md border border-amber-400/40 shadow-[0_10px_30px_rgba(251,191,36,0.25)] text-amber-300 text-xs font-bold flex items-center gap-2 animate-bounce">
          <span className="text-base">🎁</span>
          <span>Santa left a little Christmas surprise!</span>
        </div>
      )}
    </div>
  );
});
export default SantaSleighAnimation;

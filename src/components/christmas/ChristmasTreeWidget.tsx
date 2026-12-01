import React, { useState } from 'react';
import { useChristmas } from './ChristmasContext';
import { Sparkles } from 'lucide-react';

/**
 * APEC ERP — Christmas Tree Widget with Gifts
 * Substantially enlarged and anchored directly to the bottom viewport edge.
 * Highly optimized for Android mobile devices (OnePlus Nord 2):
 * - Eliminates expensive continuous SVG drop-shadow filter re-rasterization.
 * - Twinkle lights use pure opacity transforms (no GPU-thrashing drop-shadow filters).
 * - Pauses completely when app is backgrounded or in low-power mode.
 */
export const ChristmasTreeWidget: React.FC = React.memo(() => {
  const { config, isFestiveSeason, info, openCountdown, openCelebration, lifecycleState, performanceTier } = useChristmas();
  const [isHovered, setIsHovered] = useState(false);

  if (!config.enabled || !config.treeEnabled || !isFestiveSeason) {
    return null;
  }

  const isLowTier = performanceTier === 'low' || !lifecycleState.isForeground;

  const handleClick = () => {
    if (info.isChristmasDay) {
      openCelebration('general');
    } else {
      openCountdown();
    }
  };

  return (
    <div
      className="apec-festive-no-print print:hidden fixed bottom-0 right-2 sm:right-6 z-30 select-none group cursor-pointer pointer-events-auto"
      style={{
        paddingBottom: 'env(safe-area-inset-bottom, 0px)',
        paddingRight: 'env(safe-area-inset-right, 0px)',
      }}
      onClick={handleClick}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      title="Click to view Christmas Countdown & Greetings"
      role="button"
      tabIndex={0}
      aria-label="Christmas Tree - Tap for festive countdown"
    >
      <style>{`
        @keyframes treeTwinkleA {
          0%, 100% { opacity: 0.35; }
          50% { opacity: 1; }
        }
        @keyframes treeTwinkleB {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.3; }
        }
        @keyframes starTwinkle {
          0%, 100% { opacity: 0.85; }
          50% { opacity: 1; }
        }
        @media (prefers-reduced-motion: reduce) {
          .tree-lights-anim {
            animation: none !important;
          }
        }
      `}</style>

      {/* Floating Pill on Hover */}
      <div className={`absolute -top-7 right-2 whitespace-nowrap bg-slate-900/95 border border-amber-500/35 text-amber-300 text-[10px] sm:text-xs font-semibold px-2.5 py-0.5 rounded-full shadow-lg transition-all duration-200 pointer-events-none flex items-center gap-1.5 ${
        isHovered ? 'opacity-100 -translate-y-1' : 'opacity-0 translate-y-1'
      }`}>
        <Sparkles className="w-3 h-3 text-amber-400" />
        {info.isChristmasDay ? 'Merry Christmas!' : `${info.daysRemaining}d to Christmas`}
      </div>

      {/* Enlarged Tree Canvas (w-24 h-32 on mobile, w-32 h-44 on desktop) */}
      <div className="relative w-24 h-32 sm:w-32 sm:h-44 md:w-36 md:h-48 transition-transform duration-200 group-hover:scale-105 active:scale-95 origin-bottom">
        
        {/* Static, lightweight warm ambient presence near tree base (no blur-xl filter) */}
        <div className="absolute inset-x-2 bottom-0 top-12 bg-emerald-950/20 rounded-full pointer-events-none" />

        <svg
          viewBox="0 0 120 160"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="w-full h-full"
        >
          <defs>
            {/* Tree Branch Gradients */}
            <linearGradient id="treeGradTop" x1="60" y1="20" x2="60" y2="70" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#10b981" />
              <stop offset="60%" stopColor="#047857" />
              <stop offset="100%" stopColor="#064e3b" />
            </linearGradient>
            <linearGradient id="treeGradMid" x1="60" y1="50" x2="60" y2="105" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#059669" />
              <stop offset="60%" stopColor="#047857" />
              <stop offset="100%" stopColor="#022c22" />
            </linearGradient>
            <linearGradient id="treeGradBottom" x1="60" y1="85" x2="60" y2="145" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#047857" />
              <stop offset="70%" stopColor="#064e3b" />
              <stop offset="100%" stopColor="#022c22" />
            </linearGradient>

            {/* Tree Trunk */}
            <linearGradient id="trunkGrad" x1="50" y1="135" x2="70" y2="155" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#78350f" />
              <stop offset="100%" stopColor="#451a03" />
            </linearGradient>
          </defs>

          {/* Trunk standing on viewport bottom */}
          <rect x="52" y="132" width="16" height="24" rx="2" fill="url(#trunkGrad)" />

          {/* Bottom Tier Branches */}
          <path
            d="M 60 85 L 105 135 C 100 138, 92 135, 82 137 C 72 135, 60 137, 60 137 C 60 137, 48 135, 38 137 C 28 135, 20 138, 15 135 Z"
            fill="url(#treeGradBottom)"
          />

          {/* Middle Tier Branches */}
          <path
            d="M 60 52 L 95 95 C 90 98, 82 96, 74 97 C 66 96, 60 97, 60 97 C 60 97, 54 96, 46 97 C 38 96, 30 98, 25 95 Z"
            fill="url(#treeGradMid)"
          />

          {/* Top Tier Branches */}
          <path
            d="M 60 22 L 85 62 C 80 65, 74 63, 67 64 C 60 63, 60 64, 60 64 C 60 64, 60 63, 53 64 C 46 63, 40 65, 35 62 Z"
            fill="url(#treeGradTop)"
          />

          {/* Garland Strings */}
          <path
            d="M 38 58 Q 60 70 82 58"
            stroke="#fbbf24"
            strokeWidth="1.2"
            strokeDasharray="2 3"
            opacity="0.8"
            fill="none"
          />
          <path
            d="M 28 90 Q 60 106 92 90"
            stroke="#fbbf24"
            strokeWidth="1.2"
            strokeDasharray="2 3"
            opacity="0.8"
            fill="none"
          />
          <path
            d="M 20 128 Q 60 144 100 128"
            stroke="#fbbf24"
            strokeWidth="1.2"
            strokeDasharray="2 3"
            opacity="0.8"
            fill="none"
          />

          {/* Low-frequency Twinkling Fairy Lights (Group A) */}
          <g
            className="tree-lights-anim"
            style={{
              animation: isLowTier ? 'none' : 'treeTwinkleA 2.5s ease-in-out infinite',
            }}
          >
            <circle cx="58" cy="40" r="3" fill="#f43f5e" />
            <circle cx="42" cy="74" r="2.8" fill="#fbbf24" />
            <circle cx="76" cy="80" r="3" fill="#38bdf8" />
            <circle cx="34" cy="115" r="3" fill="#34d399" />
            <circle cx="70" cy="122" r="3" fill="#f43f5e" />
          </g>

          {/* Low-frequency Twinkling Fairy Lights (Group B) */}
          <g
            className="tree-lights-anim"
            style={{
              animation: isLowTier ? 'none' : 'treeTwinkleB 3.2s ease-in-out infinite',
            }}
          >
            <circle cx="68" cy="48" r="2.8" fill="#fbbf24" />
            <circle cx="56" cy="68" r="3" fill="#ec4899" />
            <circle cx="62" cy="102" r="3.2" fill="#fbbf24" />
            <circle cx="86" cy="118" r="2.8" fill="#38bdf8" />
            <circle cx="48" cy="128" r="3" fill="#a855f7" />
          </g>

          {/* Golden Star at Apex */}
          <g
            className="tree-lights-anim"
            style={{
              animation: isLowTier ? 'none' : 'starTwinkle 3s ease-in-out infinite',
            }}
          >
            <polygon
              points="60,10 63,18 71,18 64,23 67,31 60,26 53,31 56,23 49,18 57,18"
              fill="#fbbf24"
              stroke="#fef08a"
              strokeWidth="0.8"
            />
          </g>

          {/* Wrapped Presents Standing Along Viewport Bottom */}
          {/* Gift 1: Red box with gold ribbon (left) */}
          <rect x="18" y="136" width="16" height="18" rx="2" fill="#dc2626" />
          <line x1="26" y1="136" x2="26" y2="154" stroke="#fbbf24" strokeWidth="2.5" />
          <line x1="18" y1="145" x2="34" y2="145" stroke="#fbbf24" strokeWidth="2.5" />
          <circle cx="26" cy="136" r="2.5" fill="#fef08a" />

          {/* Gift 2: Emerald Green box with silver ribbon (center right) */}
          <rect x="76" y="138" width="15" height="16" rx="2" fill="#047857" />
          <line x1="83.5" y1="138" x2="83.5" y2="154" stroke="#e2e8f0" strokeWidth="2" />
          <line x1="76" y1="146" x2="91" y2="146" stroke="#e2e8f0" strokeWidth="2" />

          {/* Gift 3: Ice Cyan box with gold ribbon (front center) */}
          <rect x="46" y="142" width="18" height="16" rx="2" fill="#0284c7" />
          <line x1="55" y1="142" x2="55" y2="158" stroke="#fbbf24" strokeWidth="2" />
          <line x1="46" y1="150" x2="64" y2="150" stroke="#fbbf24" strokeWidth="2" />
          <circle cx="55" cy="142" r="2" fill="#fef08a" />
        </svg>
      </div>
    </div>
  );
});

export default ChristmasTreeWidget;

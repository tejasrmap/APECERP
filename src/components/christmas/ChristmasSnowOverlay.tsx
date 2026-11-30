import React, { useMemo } from 'react';
import { useChristmas } from './ChristmasContext';

interface Snowflake {
  id: number;
  left: number; // percentage (0 - 100)
  size: number; // px
  duration: number; // seconds
  delay: number; // seconds
  opacity: number;
  swayDistance: number; // px
  type: 'crystal' | 'circle' | 'diamond';
}

/**
 * APEC ERP — Continuous Global Crystal Snowfall Overlay
 * Uses hardware-accelerated CSS keyframe animations for high-performance 60fps rendering.
 * Purely decorative, pointer-events: none, non-intrusive.
 */
export const ChristmasSnowOverlay: React.FC = () => {
  const { config, isFestiveSeason } = useChristmas();

  // Generate randomized snowflakes once on mount to avoid re-renders
  const snowflakes = useMemo<Snowflake[]>(() => {
    const isMobile = typeof window !== 'undefined' && window.innerWidth < 768;
    const count = isMobile ? config.snowParticleCountMobile : config.snowParticleCountDesktop;

    const list: Snowflake[] = [];
    for (let i = 0; i < count; i++) {
      list.push({
        id: i,
        left: Math.random() * 98,
        size: Math.random() * 5 + 3, // 3px to 8px
        duration: Math.random() * 7 + 7, // 7s to 14s fall time
        delay: -(Math.random() * 15), // negative delay so snow is already falling
        opacity: Math.random() * 0.5 + 0.3, // 0.3 to 0.8
        swayDistance: (Math.random() - 0.5) * 40, // -20px to +20px
        type: i % 3 === 0 ? 'crystal' : i % 3 === 1 ? 'diamond' : 'circle',
      });
    }
    return list;
  }, [config.snowParticleCountDesktop, config.snowParticleCountMobile]);

  if (!config.enabled || !config.snowEnabled || !isFestiveSeason) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 pointer-events-none z-[15] overflow-hidden"
      aria-hidden="true"
      style={{ contain: 'strict' }}
    >
      <style>{`
        @keyframes snowfall {
          0% {
            transform: translate3d(0, -20px, 0) rotate(0deg);
          }
          50% {
            transform: translate3d(var(--sway), 50vh, 0) rotate(180deg);
          }
          100% {
            transform: translate3d(0, 105vh, 0) rotate(360deg);
          }
        }
        @media (prefers-reduced-motion: reduce) {
          .snow-particle {
            animation: none !important;
            display: none !important;
          }
        }
      `}</style>

      {snowflakes.map((flake) => (
        <div
          key={flake.id}
          className="snow-particle absolute top-0 text-white"
          style={{
            left: `${flake.left}%`,
            opacity: flake.opacity,
            animation: `snowfall ${flake.duration}s linear infinite`,
            animationDelay: `${flake.delay}s`,
            ['--sway' as any]: `${flake.swayDistance}px`,
            willChange: 'transform',
          }}
        >
          {flake.type === 'crystal' ? (
            <svg
              width={flake.size * 2}
              height={flake.size * 2}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              className="text-cyan-200/90 drop-shadow-[0_0_2px_rgba(255,255,255,0.8)]"
            >
              <line x1="12" y1="2" x2="12" y2="22" />
              <line x1="2" y1="12" x2="22" y2="12" />
              <line x1="4.93" y1="4.93" x2="19.07" y2="19.07" />
              <line x1="19.07" y1="4.93" x2="4.93" y2="19.07" />
              <circle cx="12" cy="12" r="1.5" fill="currentColor" />
            </svg>
          ) : flake.type === 'diamond' ? (
            <div
              style={{
                width: `${flake.size}px`,
                height: `${flake.size}px`,
                transform: 'rotate(45deg)',
              }}
              className="bg-white/80 border border-cyan-300/40 shadow-[0_0_4px_rgba(6,182,212,0.6)]"
            />
          ) : (
            <div
              style={{
                width: `${flake.size}px`,
                height: `${flake.size}px`,
              }}
              className="rounded-full bg-radial from-white via-cyan-100 to-transparent shadow-[0_0_3px_rgba(255,255,255,0.9)]"
            />
          )}
        </div>
      ))}
    </div>
  );
};
export default ChristmasSnowOverlay;

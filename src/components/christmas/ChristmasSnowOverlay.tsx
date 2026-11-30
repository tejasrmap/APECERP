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
 * APEC ERP — Lightweight, Subtle Global Crystal Snowfall Overlay
 * Specially optimized for Android mobile devices and desktop views.
 * Uses lightweight GPU transforms, low opacity, slow drift, and pointer-events: none.
 */
export const ChristmasSnowOverlay: React.FC = () => {
  const { config, isFestiveSeason, info } = useChristmas();

  // Generate randomized snowflakes once on mount to avoid re-renders
  const snowflakes = useMemo<Snowflake[]>(() => {
    const isMobile = typeof window !== 'undefined' && window.innerWidth < 768;
    // On Christmas Day, slightly increase density; otherwise keep subtle
    const baseCount = isMobile ? config.snowParticleCountMobile : config.snowParticleCountDesktop;
    const count = info.isChristmasDay ? Math.round(baseCount * 1.3) : baseCount;

    const list: Snowflake[] = [];
    for (let i = 0; i < count; i++) {
      // Much smaller flakes on mobile (1.5px to 3.5px) vs desktop (2px to 4.5px)
      const size = isMobile ? Math.random() * 2 + 1.5 : Math.random() * 2.5 + 2;
      // Slower, serene fall (14s to 24s)
      const duration = Math.random() * 10 + 14;
      // Gentle opacity (0.15 to 0.42) so text, numbers, and inputs are never obscured
      const opacity = Math.random() * 0.27 + 0.15;
      // Subtle sway
      const swayDistance = (Math.random() - 0.5) * (isMobile ? 20 : 35);

      list.push({
        id: i,
        left: Math.random() * 98,
        size,
        duration,
        delay: -(Math.random() * 20),
        opacity,
        swayDistance,
        type: i % 3 === 0 ? 'crystal' : i % 3 === 1 ? 'diamond' : 'circle',
      });
    }
    return list;
  }, [config.snowParticleCountDesktop, config.snowParticleCountMobile, info.isChristmasDay]);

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
        @keyframes snowfallSubtle {
          0% {
            transform: translate3d(0, -15px, 0) rotate(0deg);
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
            animation: `snowfallSubtle ${flake.duration}s linear infinite`,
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
              strokeWidth="1.2"
              className="text-cyan-100/80"
            >
              <line x1="12" y1="2" x2="12" y2="22" />
              <line x1="2" y1="12" x2="22" y2="12" />
              <line x1="4.93" y1="4.93" x2="19.07" y2="19.07" />
              <line x1="19.07" y1="4.93" x2="4.93" y2="19.07" />
            </svg>
          ) : flake.type === 'diamond' ? (
            <div
              style={{
                width: `${flake.size}px`,
                height: `${flake.size}px`,
                transform: 'rotate(45deg)',
              }}
              className="bg-white/70"
            />
          ) : (
            <div
              style={{
                width: `${flake.size}px`,
                height: `${flake.size}px`,
              }}
              className="rounded-full bg-white/75"
            />
          )}
        </div>
      ))}
    </div>
  );
};

export default ChristmasSnowOverlay;

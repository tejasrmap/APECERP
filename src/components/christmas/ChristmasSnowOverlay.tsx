import React, { useMemo } from 'react';
import { useChristmas } from './ChristmasContext';

interface Snowflake {
  id: number;
  left: number; // percentage (0 - 100)
  size: number; // px
  duration: number; // seconds
  delay: number; // seconds
  opacity: number;
  driftDir: 'A' | 'B';
}

/**
 * APEC ERP — Ultra-Lightweight Global Snowfall Overlay
 * Optimized for both modern and older Android phones (Android 7+ / low-RAM WebViews):
 * - Uses pure static translate3d keyframes (no rotate, no CSS variables in keyframes, no SVG blur).
 * - Uses at most 5–6 tiny lightweight circles on mobile/older devices (no extra will-change layer bloat).
 * - Pauses automatically in background, low-battery (<15%), or prefers-reduced-motion.
 */
export const ChristmasSnowOverlay: React.FC = React.memo(() => {
  const { config, isFestiveSeason, lifecycleState, performanceTier } = useChristmas();

  const shouldRender = config.enabled &&
    config.snowEnabled &&
    isFestiveSeason &&
    lifecycleState.isForeground &&
    performanceTier !== 'low';

  const snowflakes = useMemo<Snowflake[]>(() => {
    if (!shouldRender) return [];

    const nav: any = typeof navigator !== 'undefined' ? navigator : {};
    const isOlderLowRam = (nav.deviceMemory && nav.deviceMemory <= 3) || (nav.hardwareConcurrency && nav.hardwareConcurrency <= 2);
    const isMobile = typeof window !== 'undefined' && window.innerWidth < 768;

    // 5 gentle flakes on low-RAM/older phones, 6 on mobile, desktop count on wide screens
    const count = isOlderLowRam
      ? 5
      : isMobile
      ? Math.min(6, config.snowParticleCountMobile)
      : Math.min(18, config.snowParticleCountDesktop);

    const list: Snowflake[] = [];
    for (let i = 0; i < count; i++) {
      const size = isMobile ? (i % 2 === 0 ? 3 : 4) : (i % 3 === 0 ? 4.5 : 3.5);
      const duration = 15 + ((i * 3) % 8);
      const opacity = 0.38 + ((i % 4) * 0.08);

      list.push({
        id: i,
        left: Math.round(((i + 0.5) / count) * 92 + 4),
        size,
        duration,
        delay: -((i * 2.7) % 16),
        opacity,
        driftDir: i % 2 === 0 ? 'A' : 'B',
      });
    }
    return list;
  }, [shouldRender, config.snowParticleCountDesktop, config.snowParticleCountMobile]);

  if (!shouldRender || snowflakes.length === 0) {
    return null;
  }

  return (
    <div
      className="apec-festive-no-print print:hidden fixed inset-0 pointer-events-none z-[15] overflow-hidden"
      aria-hidden="true"
      style={{ contain: 'layout style paint' }}
    >
      <style>{`
        @keyframes snowfallDriftA {
          0% {
            transform: translate3d(0, -12px, 0);
          }
          50% {
            transform: translate3d(10px, 50vh, 0);
          }
          100% {
            transform: translate3d(-4px, 104vh, 0);
          }
        }
        @keyframes snowfallDriftB {
          0% {
            transform: translate3d(0, -12px, 0);
          }
          50% {
            transform: translate3d(-10px, 50vh, 0);
          }
          100% {
            transform: translate3d(4px, 104vh, 0);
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
          className="snow-particle absolute top-0 rounded-full bg-white/80"
          style={{
            left: `${flake.left}%`,
            width: `${flake.size}px`,
            height: `${flake.size}px`,
            opacity: flake.opacity,
            animation: `snowfallDrift${flake.driftDir} ${flake.duration}s linear infinite`,
            animationDelay: `${flake.delay}s`,
          }}
        />
      ))}
    </div>
  );
});

export default ChristmasSnowOverlay;

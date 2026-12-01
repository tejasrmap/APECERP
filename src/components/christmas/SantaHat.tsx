import React, { useId } from 'react';
import { useChristmas } from './ChristmasContext';

interface SantaHatProps {
  className?: string;
  size?: 'sm' | 'md' | 'lg' | 'letterA' | 'letterALg';
}

/**
 * APEC ERP — Santa Christmas Hat Vector Component
 * Anchored directly on top of the letter "A" in "APEC" without obscuring company logo or text.
 */
export const SantaHat: React.FC<SantaHatProps> = ({ className = '', size = 'letterA' }) => {
  const { config, isFestiveSeason } = useChristmas();
  const uid = useId().replace(/:/g, '');

  if (!config.enabled || !config.santaHatEnabled || !isFestiveSeason) {
    return null;
  }

  const sizeClasses: Record<NonNullable<SantaHatProps['size']>, string> = {
    sm: 'w-5 h-5 -top-2 -left-1.5',
    md: 'w-7 h-7 -top-3 -left-2',
    lg: 'w-9 h-9 -top-3.5 -left-2.5',
    letterA: 'w-[18px] h-[18px] -top-[11px] -left-[4px]',
    letterALg: 'w-[22px] h-[22px] -top-[13px] -left-[5px]',
  };

  const redGradId = `santaRed-${uid}`;
  const furGradId = `santaFur-${uid}`;

  return (
    <div
      className={`apec-festive-no-print print:hidden absolute pointer-events-none select-none z-10 ${sizeClasses[size]} ${className}`}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 100 100"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="w-full h-full transform -rotate-[14deg]"
      >
        <defs>
          {/* Velvet Red Gradient */}
          <linearGradient id={redGradId} x1="20" y1="20" x2="80" y2="80" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#f87171" />
            <stop offset="35%" stopColor="#ef4444" />
            <stop offset="85%" stopColor="#b91c1c" />
            <stop offset="100%" stopColor="#991b1b" />
          </linearGradient>

          {/* Plush Fur Gradient */}
          <linearGradient id={furGradId} x1="20" y1="65" x2="80" y2="85" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="70%" stopColor="#f1f5f9" />
            <stop offset="100%" stopColor="#cbd5e1" />
          </linearGradient>
        </defs>

        {/* Hat Red Velvet Cone */}
        <path
          d="M 22 72 C 28 42, 45 22, 68 18 C 82 15, 88 28, 85 40 C 82 52, 75 60, 80 72 Z"
          fill={`url(#${redGradId})`}
        />

        {/* Dark Fold Shadow */}
        <path
          d="M 68 18 C 76 22, 82 32, 80 44 C 76 36, 70 28, 64 24 Z"
          fill="#7f1d1d"
          opacity="0.35"
        />

        {/* White Pom-pom Ball at tip */}
        <g>
          <circle cx="86" cy="45" r="9.5" fill={`url(#${furGradId})`} />
          <circle cx="84" cy="43" r="3" fill="#ffffff" opacity="0.8" />
        </g>

        {/* White Plush Fur Trim Band */}
        <g>
          <rect x="15" y="66" width="70" height="15" rx="7.5" fill={`url(#${furGradId})`} />
          <circle cx="22" cy="73.5" r="7" fill={`url(#${furGradId})`} />
          <circle cx="34" cy="73.5" r="7.5" fill={`url(#${furGradId})`} />
          <circle cx="48" cy="73" r="7.8" fill={`url(#${furGradId})`} />
          <circle cx="62" cy="73.5" r="7.5" fill={`url(#${furGradId})`} />
          <circle cx="76" cy="73.5" r="7" fill={`url(#${furGradId})`} />
        </g>
      </svg>
    </div>
  );
};
export default SantaHat;

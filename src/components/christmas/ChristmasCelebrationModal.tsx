import React, { useEffect } from 'react';
import { Capacitor } from '@capacitor/core';
import { useChristmas } from './ChristmasContext';
import { X, Sparkles, Heart } from 'lucide-react';
import confetti from 'canvas-confetti';

/**
 * APEC ERP — Full Merry Christmas Celebration Modal (December 25)
 * Displays the major celebratory greeting, confetti bursts, and attendance punch wishes.
 */
export const ChristmasCelebrationModal: React.FC = () => {
  const { isCelebrationOpen, closeCelebration, celebrationPunchType } = useChristmas();

  // Trigger joyous Christmas confetti burst on modal open (desktop/web only to prevent Android WebView OOM)
  useEffect(() => {
    const isNativeAndroid = Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
    if (isCelebrationOpen && !isNativeAndroid) {
      try {
        const fire = (particleRatio: number, opts: confetti.Options) => {
          confetti({
            origin: { y: 0.6 },
            zIndex: 100000,
            disableForReducedMotion: true,
            ...opts,
            particleCount: Math.floor(180 * particleRatio),
          });
        };

        // Red, Emerald, Gold & Ice-Blue Christmas Cascade
        fire(0.25, {
          spread: 30,
          startVelocity: 55,
          colors: ['#ef4444', '#10b981', '#fbbf24', '#ffffff', '#38bdf8'],
        });
        fire(0.2, {
          spread: 70,
          colors: ['#dc2626', '#059669', '#f59e0b', '#67e8f9'],
        });
        fire(0.35, {
          spread: 110,
          decay: 0.91,
          scalar: 1.1,
          colors: ['#f43f5e', '#34d399', '#fef08a', '#ffffff'],
        });
      } catch (err) {
        console.warn('Christmas confetti failed:', err);
      }
    }
  }, [isCelebrationOpen]);

  if (!isCelebrationOpen) return null;

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-slate-950/85 backdrop-blur-lg transition-opacity"
        onClick={closeCelebration}
      />

      {/* Modal Dialog Card */}
      <div className="relative w-full max-w-lg bg-[#0c1424]/95 border-2 border-amber-400/50 rounded-3xl p-6 sm:p-10 shadow-[0_25px_60px_rgba(251,191,36,0.25)] text-center text-slate-100 z-10 space-y-6 overflow-hidden">
        
        {/* Festive Ambient Background Lighting */}
        <div className="absolute top-0 inset-x-0 h-40 bg-gradient-to-b from-rose-500/15 via-amber-500/10 to-transparent pointer-events-none" />
        <div className="absolute bottom-0 inset-x-0 h-24 bg-gradient-to-t from-emerald-500/15 to-transparent pointer-events-none" />

        {/* Close Button */}
        <button
          onClick={closeCelebration}
          className="absolute top-4 right-4 p-2 rounded-full text-slate-400 hover:text-white bg-slate-900/60 hover:bg-slate-800 transition-colors cursor-pointer"
          aria-label="Close Christmas Celebration"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Santa & Tree Celebratory Emblems */}
        <div className="flex items-center justify-center gap-3">
          <span className="text-4xl select-none animate-bounce">🎄</span>
          <span className="text-5xl select-none animate-pulse">🎅</span>
          <span className="text-4xl select-none animate-bounce" style={{ animationDelay: '0.2s' }}>🎁</span>
        </div>

        {/* Grand Merry Christmas Header */}
        <div className="space-y-2">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-rose-950/60 border border-rose-500/40 text-rose-300 text-xs font-semibold uppercase tracking-wider font-mono">
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
            <span>APEC Power Solutions Christmas 2026</span>
          </div>

          <h2 className="text-3xl sm:text-4xl font-black text-transparent bg-clip-text bg-gradient-to-r from-amber-200 via-rose-300 to-emerald-300 tracking-tight drop-shadow-lg">
            MERRY CHRISTMAS!
          </h2>

          <p className="text-sm sm:text-base text-slate-200 font-medium leading-relaxed max-w-sm mx-auto">
            Wishing you joy, happiness, peace and a wonderful Christmas!
          </p>
        </div>

        {/* Conditional Attendance Punch Wishes */}
        {celebrationPunchType === 'punch_in' && (
          <div className="p-4 rounded-2xl bg-emerald-950/40 border border-emerald-500/30 text-emerald-300 text-xs sm:text-sm font-semibold space-y-1">
            <p className="text-white font-bold">Have a wonderful and productive day!</p>
            <p className="text-emerald-400 text-xs">Your attendance has been successfully recorded.</p>
          </div>
        )}

        {celebrationPunchType === 'punch_out' && (
          <div className="p-4 rounded-2xl bg-cyan-950/40 border border-cyan-500/30 text-cyan-300 text-xs sm:text-sm font-semibold space-y-1">
            <p className="text-white font-bold">Thank you for your hard work today!</p>
            <p className="text-cyan-300 text-xs">Have a wonderful evening and enjoy Christmas with your family!</p>
          </div>
        )}

        {/* Warm Organization Wish */}
        <div className="p-3.5 rounded-xl bg-slate-900/60 border border-slate-800 text-xs text-slate-400 flex items-center justify-center gap-2">
          <Heart className="w-4 h-4 text-rose-400 shrink-0" />
          <span>Warmest holiday greetings from GT InnoX & APEC Power Solutions leadership</span>
        </div>

        {/* Action Button */}
        <div>
          <button
            onClick={closeCelebration}
            className="w-full py-3.5 px-6 rounded-2xl bg-gradient-to-r from-amber-500 via-amber-400 to-amber-500 text-slate-950 font-bold text-xs uppercase tracking-wider shadow-[0_0_20px_rgba(251,191,36,0.3)] hover:brightness-110 transition-all cursor-pointer active:scale-98"
          >
            Merry Christmas & Continue
          </button>
        </div>

      </div>
    </div>
  );
};
export default ChristmasCelebrationModal;

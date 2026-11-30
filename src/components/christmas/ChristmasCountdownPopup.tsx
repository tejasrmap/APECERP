import React, { useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { useChristmas } from './ChristmasContext';
import { triggerChristmasConfetti } from '../../utils/confetti';
import { X, Sparkles, CheckCircle2 } from 'lucide-react';

/**
 * APEC ERP — Festive Christmas Countdown Popup + Confetti Celebration
 * 
 * Replaces simple toasts with a premium, animated festive celebration popup
 * that displays following a successful attendance punch during the countdown.
 * Automatically triggers festive Christmas confetti and auto-dismisses after 6 seconds.
 */
export const ChristmasCountdownPopup: React.FC = React.memo(() => {
  const { activePunchToast, dismissPunchToast, info, lifecycleState } = useChristmas();
  const confettiTriggeredRef = useRef<boolean>(false);
  const popupRef = useRef<HTMLDivElement>(null);

  // Auto-dismiss if backgrounded
  useEffect(() => {
    if (!lifecycleState.isForeground && activePunchToast) {
      dismissPunchToast();
    }
  }, [lifecycleState.isForeground, activePunchToast, dismissPunchToast]);

  // Trigger festive Christmas confetti when the popup appears (single burst)
  useEffect(() => {
    if (activePunchToast && !confettiTriggeredRef.current && lifecycleState.isForeground) {
      confettiTriggeredRef.current = true;

      // Calculate origin coordinates based on popup position
      let originX = 0.5;
      let originY = 0.15;
      if (popupRef.current) {
        const rect = popupRef.current.getBoundingClientRect();
        originX = (rect.left + rect.width / 2) / window.innerWidth;
        originY = (rect.top + rect.height / 2) / window.innerHeight;
      }

      triggerChristmasConfetti({ x: originX, y: originY });
    }

    if (!activePunchToast) {
      confettiTriggeredRef.current = false;
    }
  }, [activePunchToast, lifecycleState.isForeground]);

  return (
    <AnimatePresence>
      {activePunchToast && (
        <div
          ref={popupRef}
          className="fixed top-4 sm:top-6 left-1/2 -translate-x-1/2 z-50 w-[calc(100vw-1.5rem)] sm:w-[440px] max-w-md pointer-events-auto select-none"
          style={{
            paddingTop: 'env(safe-area-inset-top, 0px)',
          }}
          role="alert"
          aria-live="polite"
        >
          <motion.div
            initial={{ opacity: 0, y: -25, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -15, scale: 0.98 }}
            transition={{ duration: 0.25, ease: 'easeOut' }}
            className="relative overflow-hidden rounded-2xl bg-[#091122]/98 border border-amber-500/40 p-4 sm:p-5 shadow-[0_12px_32px_rgba(0,0,0,0.6)] text-slate-100"
          >
            <style>{`
              @keyframes timerProgress {
                0% { width: 100%; }
                100% { width: 0%; }
              }
              @media (prefers-reduced-motion: reduce) {
                .festive-anim {
                  animation: none !important;
                }
              }
            `}</style>

            {/* Corner Decorative Sparkles (Static) */}
            <div className="absolute top-2 right-10 text-amber-400/50 pointer-events-none text-xs">
              ✦
            </div>
            <div className="absolute bottom-3 left-4 text-cyan-300/40 text-xs pointer-events-none">
              ❄
            </div>
            <div className="absolute top-3 left-14 text-emerald-300/40 text-[10px] pointer-events-none">
              ✨
            </div>

            <div className="flex items-start gap-3.5 relative z-10">
              {/* Festive Icon / Tree Badge */}
              <div className="relative shrink-0">
                <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-amber-500/25 via-emerald-600/20 to-slate-900 border border-amber-400/50 flex items-center justify-center text-2xl shadow-inner select-none">
                  {activePunchToast.icon || '🎄'}
                </div>
                {/* Subtle verified checkmark badge */}
                <div className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-emerald-500 border-2 border-[#091122] flex items-center justify-center text-slate-950 shadow-sm">
                  <CheckCircle2 className="w-3.5 h-3.5 text-slate-950 font-bold" />
                </div>
              </div>

              {/* Text Content */}
              <div className="flex-1 min-w-0 pr-6">
                <div className="flex items-center gap-1.5 mb-1">
                  <Sparkles className="w-4 h-4 text-amber-400 shrink-0 festive-anim" style={{ animation: 'sparkleFloat 2s ease-in-out infinite' }} />
                  <span className="text-[10px] uppercase font-extrabold tracking-wider text-amber-400/90 font-mono">
                    APEC Christmas 2026
                  </span>
                </div>

                {/* Countdown Headline */}
                <h3 className="text-sm sm:text-base font-extrabold text-amber-300 leading-tight drop-shadow-[0_2px_8px_rgba(251,191,36,0.3)]">
                  {activePunchToast.title || `🎄 ${info.daysRemaining} Days Until Christmas!`}
                </h3>

                {/* Attendance Verification Message */}
                <p className="text-xs sm:text-[13px] text-slate-200 mt-1 leading-snug flex items-center gap-1.5 font-medium">
                  <span>{activePunchToast.message || 'Attendance successfully verified and recorded.'}</span>
                </p>
              </div>

              {/* Close Button with accessible 40x40px touch area */}
              <button
                type="button"
                onClick={dismissPunchToast}
                className="absolute top-0 right-0 p-2 text-slate-400 hover:text-slate-100 hover:bg-slate-800/80 rounded-xl transition-all active:scale-95 cursor-pointer"
                aria-label="Close festive countdown popup"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Auto-Dismiss Progress Bar (6 Seconds) */}
            <div className="absolute bottom-0 inset-x-0 h-1 bg-slate-900/80 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-amber-400 via-emerald-400 to-cyan-400 festive-anim"
                style={{
                  animation: 'timerProgress 6s linear forwards',
                  willChange: 'width'
                }}
              />
            </div>

          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
});

export default ChristmasCountdownPopup;

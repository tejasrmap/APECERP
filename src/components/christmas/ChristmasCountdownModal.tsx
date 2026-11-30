import React from 'react';
import { useChristmas } from './ChristmasContext';
import { X, Sparkles, Send } from 'lucide-react';

/**
 * APEC ERP — Interactive Christmas Countdown Modal
 * Displays the dynamic days remaining, evolving stage progression, and festive greeting.
 */
export const ChristmasCountdownModal: React.FC = () => {
  const { isCountdownOpen, closeCountdown, info, triggerSantaSleigh } = useChristmas();

  if (!isCountdownOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-slate-950/75 backdrop-blur-md transition-opacity"
        onClick={closeCountdown}
      />

      {/* Modal Dialog Card */}
      <div className="relative w-full max-w-md bg-[#0b1220]/95 border border-amber-500/30 rounded-3xl p-6 sm:p-8 shadow-[0_20px_50px_rgba(251,191,36,0.15)] text-center text-slate-100 z-10 space-y-6 overflow-hidden">
        
        {/* Ambient Top Glow */}
        <div className="absolute top-0 inset-x-0 h-32 bg-gradient-to-b from-amber-500/10 via-emerald-500/5 to-transparent pointer-events-none" />

        {/* Close Button */}
        <button
          onClick={closeCountdown}
          className="absolute top-4 right-4 p-2 rounded-full text-slate-400 hover:text-white bg-slate-900/60 hover:bg-slate-800 transition-colors cursor-pointer"
          aria-label="Close countdown dialog"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Top Icon Badge */}
        <div className="w-16 h-16 mx-auto rounded-2xl bg-gradient-to-br from-amber-500/20 to-emerald-500/20 border border-amber-500/30 flex items-center justify-center shadow-inner">
          <span className="text-3xl select-none animate-bounce">🎄</span>
        </div>

        {/* Dynamic Countdown Header */}
        <div className="space-y-2">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-950/60 border border-emerald-500/30 text-emerald-400 text-xs font-semibold uppercase tracking-wider font-mono">
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
            <span>APEC Festive Season 2026</span>
          </div>

          <h2 className="text-4xl sm:text-5xl font-black text-transparent bg-clip-text bg-gradient-to-r from-amber-200 via-amber-400 to-amber-100 tracking-tight drop-shadow-md">
            {info.daysRemaining} DAYS
          </h2>

          <h3 className="text-base sm:text-lg font-bold text-slate-200 tracking-wide uppercase">
            UNTIL CHRISTMAS
          </h3>

          <p className="text-sm text-slate-400 font-mono">
            Target: December 25, 2026
          </p>
        </div>

        {/* Stage Progression Description Card */}
        <div className="p-4 rounded-2xl bg-slate-900/80 border border-slate-800 text-left space-y-2 text-xs leading-relaxed">
          <div className="flex items-center justify-between text-slate-350">
            <span className="font-bold text-amber-400 uppercase tracking-wider text-[10px]">
              Current Festive Phase
            </span>
            <span className="text-slate-500 font-mono">
              Stage: {info.stage.replace(/_/g, ' ').toUpperCase()}
            </span>
          </div>
          <p className="text-slate-300">
            {info.stage === 'stage_30_to_21' &&
              '❄️ Gentle crystal snowfall, warm ambient tree lighting, and daily countdown activated throughout the ERP.'}
            {info.stage === 'stage_20_to_11' &&
              '✨ Tree lights become vibrant, decorative ornaments shimmer, and Santa begins scouting flight paths.'}
            {info.stage === 'stage_10_to_5' &&
              '🎁 Santa sleigh visits regularly, dropping gift surprises across the ERP interface.'}
            {info.stage === 'stage_4_to_2' &&
              '🌟 Christmas is right around the corner! Glowing holiday particles and celebratory anticipation.'}
            {info.stage === 'christmas_eve' &&
              '🎄 Christmas Eve! Santa and his reindeer are airborne delivering gifts around the world!'}
            {info.stage === 'christmas_day' &&
              '🎅 Merry Christmas! Full celebration unlocked across APEC Power Solutions ERP!'}
          </p>
        </div>

        {/* Interactive Actions */}
        <div className="flex flex-col sm:flex-row gap-3 pt-2">
          <button
            onClick={() => {
              triggerSantaSleigh();
              closeCountdown();
            }}
            className="flex-1 py-3 px-4 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 font-bold text-xs uppercase tracking-wider shadow-lg flex items-center justify-center gap-2 transition-all cursor-pointer active:scale-95"
          >
            <Send className="w-3.5 h-3.5" />
            Spot Santa&apos;s Sleigh Now
          </button>
          <button
            onClick={closeCountdown}
            className="py-3 px-5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 font-semibold text-xs transition-colors cursor-pointer"
          >
            Close
          </button>
        </div>

      </div>
    </div>
  );
};
export default ChristmasCountdownModal;

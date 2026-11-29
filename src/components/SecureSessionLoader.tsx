import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { ShieldCheck, RefreshCw, LogOut } from 'lucide-react';

interface SecureSessionLoaderProps {
  isProlonged?: boolean;
  onRetry?: () => void;
  onLogout?: () => void;
  isRetrying?: boolean;
  subTitle?: string;
}

const STATUS_MESSAGES = [
  'Initializing secure connection...',
  'Verifying authentication credentials...',
  'Restoring user workspace...',
  'Synchronizing ERP telemetry...'
];

export default function SecureSessionLoader({
  isProlonged = false,
  onRetry,
  onLogout,
  isRetrying = false,
  subTitle
}: SecureSessionLoaderProps) {
  const [messageIndex, setMessageIndex] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => {
      setMessageIndex((prev) => (prev + 1) % STATUS_MESSAGES.length);
    }, 2200);
    return () => clearInterval(timer);
  }, []);

  return (
    <div 
      className="min-h-[100dvh] w-full bg-[#05070c] flex flex-col justify-between items-center p-6 relative overflow-hidden select-none font-sans"
      style={{
        paddingTop: 'max(1.5rem, env(safe-area-inset-top, 0px))',
        paddingBottom: 'max(1.5rem, env(safe-area-inset-bottom, 0px))',
        paddingLeft: 'max(1.5rem, env(safe-area-inset-left, 0px))',
        paddingRight: 'max(1.5rem, env(safe-area-inset-right, 0px))'
      }}
    >
      {/* Background Ambience - Radial Cyan & Deep Rose Blur */}
      <div className="absolute inset-0 z-0 overflow-hidden pointer-events-none" style={{ contain: 'strict' }}>
        <div 
          className="absolute top-1/4 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[70vw] max-w-[500px] h-[70vw] max-h-[500px] rounded-full pointer-events-none"
          style={{
            background: 'radial-gradient(circle, rgba(6, 182, 212, 0.12) 0%, rgba(6, 182, 212, 0.03) 45%, transparent 70%)',
            transform: 'translateZ(0)'
          }}
        />
        <div 
          className="absolute bottom-10 right-1/4 w-[50vw] max-w-[350px] h-[50vw] max-h-[350px] rounded-full pointer-events-none"
          style={{
            background: 'radial-gradient(circle, rgba(244, 63, 94, 0.08) 0%, rgba(244, 63, 94, 0.02) 50%, transparent 70%)',
            transform: 'translateZ(0)'
          }}
        />
        {/* Subtle dot matrix grid */}
        <div 
          className="absolute inset-0 opacity-15 pointer-events-none"
          style={{
            backgroundImage: 'radial-gradient(rgba(6, 182, 212, 0.15) 1px, transparent 1px)',
            backgroundSize: '24px 24px'
          }}
        />
      </div>

      {/* Top Header Identity Pill */}
      <div className="z-10 flex items-center gap-2 px-3 py-1.5 rounded-full bg-slate-900/60 border border-slate-800/80 backdrop-blur-md shadow-sm">
        <ShieldCheck className="w-3.5 h-3.5 text-cyan-400" />
        <span className="text-[10px] uppercase font-bold tracking-widest text-slate-300">
          Enterprise Security Gateway
        </span>
      </div>

      {/* Centerpiece: Logo, Animated Progress Bar & Dynamic Status */}
      <div className="z-10 w-full max-w-sm flex flex-col items-center text-center my-auto space-y-6">
        {/* Logo Container with Dual Ambient Rings */}
        <div className="relative">
          <div className="absolute -inset-2 rounded-3xl bg-cyan-500/10 blur-xl animate-pulse" />
          <div className="relative w-20 h-20 sm:w-22 sm:h-22 rounded-2xl bg-slate-900/90 border border-slate-700/80 p-3 shadow-[0_8px_30px_rgba(0,0,0,0.6)] backdrop-blur-xl flex items-center justify-center">
            <img 
              src="/logo.jpeg" 
              alt="APEC Power Solutions" 
              width="80"
              height="80"
              className="w-full h-full object-contain drop-shadow"
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).src = '/logo.png';
              }}
            />
          </div>
          {/* Active status pulse indicator */}
          <span className="absolute -bottom-1 -right-1 flex h-4 w-4">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-cyan-400 opacity-75" />
            <span className="relative inline-flex rounded-full h-4 w-4 bg-cyan-500 border-2 border-[#05070c]" />
          </span>
        </div>

        {/* Headings */}
        <div className="space-y-2">
          <h2 className="text-lg sm:text-xl font-extrabold text-white tracking-tight">
            Securing Your Workspace
          </h2>
          <p className="text-xs sm:text-[13px] text-slate-400 max-w-xs mx-auto leading-relaxed">
            {subTitle || 'Restoring your authenticated session and synchronizing your workspace...'}
          </p>
        </div>

        {/* Sophisticated Animated Progress Indicator */}
        <div className="w-48 sm:w-56 h-1 bg-slate-900 rounded-full overflow-hidden relative border border-slate-800">
          <motion.div 
            className="absolute top-0 bottom-0 left-0 bg-gradient-to-r from-transparent via-cyan-400 to-cyan-300 rounded-full shadow-[0_0_12px_rgba(6,182,212,0.8)]"
            animate={{
              x: ['-100%', '200%'],
              width: ['40%', '60%', '40%']
            }}
            transition={{
              repeat: Infinity,
              duration: 1.8,
              ease: 'easeInOut'
            }}
          />
        </div>

        {/* Dynamic cycling status messages */}
        <div className="h-6 flex items-center justify-center">
          <AnimatePresence mode="wait">
            <motion.p
              key={messageIndex}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.25 }}
              className="text-[11px] font-mono text-cyan-400/90 font-medium tracking-wide"
            >
              {STATUS_MESSAGES[messageIndex]}
            </motion.p>
          </AnimatePresence>
        </div>

        {/* Latency Recovery Options (Appears if prolonged) */}
        {isProlonged && (
          <motion.div 
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="pt-2 flex flex-col items-center gap-2.5 w-full max-w-xs"
          >
            <p className="text-[10px] text-amber-400/90 bg-amber-500/10 border border-amber-500/20 px-3 py-1 rounded-full">
              Network latency detected. Verifying credentials...
            </p>
            <div className="flex items-center justify-center gap-2 pt-1 w-full">
              {onRetry && (
                <button
                  type="button"
                  onClick={onRetry}
                  disabled={isRetrying}
                  className="flex-1 px-3 py-2 rounded-xl bg-cyan-600/20 hover:bg-cyan-600/30 text-cyan-300 border border-cyan-500/30 text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer mobile-touch-target"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isRetrying ? 'animate-spin' : ''}`} />
                  {isRetrying ? 'Retrying...' : 'Force Reload'}
                </button>
              )}
              {onLogout && (
                <button
                  type="button"
                  onClick={onLogout}
                  className="flex-1 px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-700 text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer mobile-touch-target"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Return to Login
                </button>
              )}
            </div>
          </motion.div>
        )}
      </div>

      {/* Subtle Footer Branding */}
      <footer className="z-10 text-center">
        <p className="text-[10px] font-bold tracking-widest text-slate-500 uppercase">
          APEC POWER SOLUTIONS ERP
        </p>
        <p className="text-[9px] text-slate-600 mt-0.5 font-medium">
          Enterprise Operations & Workforce Management System
        </p>
      </footer>
    </div>
  );
}

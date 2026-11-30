import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { CHRISTMAS_CONFIG, ChristmasConfig } from './christmasConfig';
import { getChristmasInfo, getPunchToastMessage, ChristmasInfo } from './christmasDateUtils';

export interface ChristmasContextValue {
  config: ChristmasConfig;
  info: ChristmasInfo;
  isFestiveSeason: boolean;
  isCountdownOpen: boolean;
  isCelebrationOpen: boolean;
  celebrationPunchType: 'punch_in' | 'punch_out' | 'general' | null;
  isSantaFlying: boolean;
  activePunchToast: { title: string; message: string; icon: string } | null;
  openCountdown: () => void;
  closeCountdown: () => void;
  openCelebration: (punchType?: 'punch_in' | 'punch_out' | 'general') => void;
  closeCelebration: () => void;
  triggerPunchCelebration: (punchType: 'punch_in' | 'punch_out') => void;
  triggerSantaSleigh: () => void;
  dismissPunchToast: () => void;
}

const ChristmasContext = createContext<ChristmasContextValue | null>(null);

export function ChristmasProvider({ children }: { children: React.ReactNode }) {
  const [config] = useState<ChristmasConfig>(CHRISTMAS_CONFIG);
  const [info, setInfo] = useState<ChristmasInfo>(() => getChristmasInfo());
  const [isCountdownOpen, setIsCountdownOpen] = useState(false);
  const [isCelebrationOpen, setIsCelebrationOpen] = useState(false);
  const [celebrationPunchType, setCelebrationPunchType] = useState<'punch_in' | 'punch_out' | 'general' | null>(null);
  const [isSantaFlying, setIsSantaFlying] = useState(false);
  const [activePunchToast, setActivePunchToast] = useState<{ title: string; message: string; icon: string } | null>(null);

  // Timers refs for cleanup and duplicate protection
  const toastTimerRef = useRef<any>(null);
  const santaResetTimerRef = useRef<any>(null);

  // Update date calculation once per minute or after midnight
  useEffect(() => {
    const timer = setInterval(() => {
      setInfo(getChristmasInfo());
    }, 60000);
    return () => clearInterval(timer);
  }, []);

  const isFestiveSeason = useMemo(() => {
    return config.enabled && info.isCountdownActive;
  }, [config.enabled, info.isCountdownActive]);

  // Trigger Santa sleigh flight with overlap prevention
  const triggerSantaSleigh = useCallback(() => {
    if (!config.enabled || !config.santaSleighEnabled) return;
    setIsSantaFlying((prev) => {
      if (prev) return prev; // Prevent overlapping flights
      if (santaResetTimerRef.current) clearTimeout(santaResetTimerRef.current);
      santaResetTimerRef.current = setTimeout(() => {
        setIsSantaFlying(false);
      }, 10500); // Flight animation lasts 9.5s + 1s buffer
      return true;
    });
  }, [config.enabled, config.santaSleighEnabled]);

  // Periodic Santa flyover approximately every 60 seconds (randomized between 55 and 65 seconds)
  useEffect(() => {
    if (!isFestiveSeason || !config.santaSleighEnabled) return;

    // Initial festive flight after 15 seconds of app launch
    const initialFlightTimeout = setTimeout(() => {
      triggerSantaSleigh();
    }, 15000);

    // Schedule subsequent flights randomized between 55 and 65 seconds
    let flightTimeout: any = null;
    const scheduleNextFlight = () => {
      const intervalMs = (55 + Math.random() * 10) * 1000;
      flightTimeout = setTimeout(() => {
        triggerSantaSleigh();
        scheduleNextFlight();
      }, intervalMs);
    };

    scheduleNextFlight();

    return () => {
      clearTimeout(initialFlightTimeout);
      if (flightTimeout) clearTimeout(flightTimeout);
      if (santaResetTimerRef.current) clearTimeout(santaResetTimerRef.current);
    };
  }, [isFestiveSeason, config.santaSleighEnabled, triggerSantaSleigh]);

  const openCountdown = useCallback(() => {
    setIsCountdownOpen(true);
  }, []);

  const closeCountdown = useCallback(() => {
    setIsCountdownOpen(false);
  }, []);

  const openCelebration = useCallback((punchType?: 'punch_in' | 'punch_out' | 'general') => {
    setCelebrationPunchType(punchType || null);
    setIsCelebrationOpen(true);
  }, []);

  const closeCelebration = useCallback(() => {
    setIsCelebrationOpen(false);
    setCelebrationPunchType(null);
  }, []);

  // Dismiss toast and cancel existing auto-dismiss timer
  const dismissPunchToast = useCallback(() => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setActivePunchToast(null);
  }, []);

  // Trigger countdown popup following verified punch
  const triggerPunchCelebration = useCallback((punchType: 'punch_in' | 'punch_out') => {
    if (!config.enabled || !config.punchCelebrationEnabled || !info.isCountdownActive) return;

    if (info.isChristmasDay) {
      // On December 25, trigger full festive celebration overlay!
      openCelebration(punchType);
    } else {
      // Clear any prior timer to prevent duplicate dismissals or race conditions
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }

      // Display the festive countdown popup
      const toastData = getPunchToastMessage(info, punchType);
      setActivePunchToast(toastData);

      // Automatically dismiss popup after 6 seconds (configured 5-7 seconds)
      const dismissDuration = config.popupAutoDismissMs || 6000;
      toastTimerRef.current = setTimeout(() => {
        setActivePunchToast((prev) => (prev === toastData ? null : prev));
        toastTimerRef.current = null;
      }, dismissDuration);
    }
  }, [config.enabled, config.punchCelebrationEnabled, config.popupAutoDismissMs, info, openCelebration]);

  // Clean up all timers on unmount
  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (santaResetTimerRef.current) clearTimeout(santaResetTimerRef.current);
    };
  }, []);

  const value = useMemo<ChristmasContextValue>(() => ({
    config,
    info,
    isFestiveSeason,
    isCountdownOpen,
    isCelebrationOpen,
    celebrationPunchType,
    isSantaFlying,
    activePunchToast,
    openCountdown,
    closeCountdown,
    openCelebration,
    closeCelebration,
    triggerPunchCelebration,
    triggerSantaSleigh,
    dismissPunchToast,
  }), [
    config,
    info,
    isFestiveSeason,
    isCountdownOpen,
    isCelebrationOpen,
    celebrationPunchType,
    isSantaFlying,
    activePunchToast,
    openCountdown,
    closeCountdown,
    openCelebration,
    closeCelebration,
    triggerPunchCelebration,
    triggerSantaSleigh,
    dismissPunchToast,
  ]);

  return (
    <ChristmasContext.Provider value={value}>
      {children}
    </ChristmasContext.Provider>
  );
}

export function useChristmas(): ChristmasContextValue {
  const context = useContext(ChristmasContext);
  if (!context) {
    throw new Error('useChristmas must be used within a ChristmasProvider');
  }
  return context;
}

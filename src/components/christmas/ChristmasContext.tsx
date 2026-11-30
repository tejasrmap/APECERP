import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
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

  const triggerSantaSleigh = useCallback(() => {
    if (!config.enabled || !config.santaSleighEnabled) return;
    setIsSantaFlying(true);
  }, [config.enabled, config.santaSleighEnabled]);

  // Periodic Santa sleigh flight (every 5-10 minutes, randomized)
  useEffect(() => {
    if (!isFestiveSeason || !config.santaSleighEnabled) return;

    // Initial festive flight after 15 seconds
    const initialFlightTimeout = setTimeout(() => {
      triggerSantaSleigh();
    }, 15000);

    // Periodic randomized flight between 5 and 9 minutes
    const scheduleNextFlight = (): NodeJS.Timeout => {
      const intervalMs = (5 + Math.random() * 4) * 60 * 1000;
      return setTimeout(() => {
        triggerSantaSleigh();
        flightTimeout = scheduleNextFlight();
      }, intervalMs);
    };

    let flightTimeout = scheduleNextFlight();

    return () => {
      clearTimeout(initialFlightTimeout);
      clearTimeout(flightTimeout);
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

  const dismissPunchToast = useCallback(() => {
    setActivePunchToast(null);
  }, []);

  const triggerPunchCelebration = useCallback((punchType: 'punch_in' | 'punch_out') => {
    if (!config.enabled || !config.punchCelebrationEnabled || !info.isCountdownActive) return;

    if (info.isChristmasDay) {
      // On December 25, trigger full festive celebration overlay!
      openCelebration(punchType);
    } else {
      // During the countdown, display a sleek festive toast
      const toastData = getPunchToastMessage(info, punchType);
      setActivePunchToast(toastData);

      // Auto dismiss after 4.5 seconds
      setTimeout(() => {
        setActivePunchToast((prev) => (prev === toastData ? null : prev));
      }, 4500);
    }
  }, [config.enabled, config.punchCelebrationEnabled, info, openCelebration]);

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

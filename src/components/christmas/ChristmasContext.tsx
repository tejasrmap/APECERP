import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { CHRISTMAS_CONFIG, ChristmasConfig } from './christmasConfig';
import { getChristmasInfo, getPunchToastMessage, ChristmasInfo } from './christmasDateUtils';
import { animationLifecycle, AnimationLifecycleState, PerformanceTier } from '../../utils/animationLifecycleManager';
import { cleanupConfetti } from '../../utils/confetti';

export interface ChristmasContextValue {
  config: ChristmasConfig;
  info: ChristmasInfo;
  isFestiveSeason: boolean;
  isCountdownOpen: boolean;
  isCelebrationOpen: boolean;
  celebrationPunchType: 'punch_in' | 'punch_out' | 'general' | null;
  isSantaFlying: boolean;
  activePunchToast: { title: string; message: string; icon: string } | null;
  lifecycleState: AnimationLifecycleState;
  performanceTier: PerformanceTier;
  openCountdown: () => void;
  closeCountdown: () => void;
  openCelebration: (punchType?: 'punch_in' | 'punch_out' | 'general') => void;
  closeCelebration: () => void;
  triggerPunchCelebration: (punchType: 'punch_in' | 'punch_out') => void;
  triggerSantaSleigh: () => void;
  dismissPunchToast: () => void;
  setEmergencyDisabled: (disabled: boolean) => void;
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
  const [lifecycleState, setLifecycleState] = useState<AnimationLifecycleState>(() => animationLifecycle.getState());

  // Timers refs for cleanup and duplicate protection
  const toastTimerRef = useRef<any>(null);
  const santaResetTimerRef = useRef<any>(null);

  // Subscribe to Global Animation & Lifecycle Manager
  useEffect(() => {
    const unsub = animationLifecycle.subscribe((state) => {
      setLifecycleState(state);
      if (!state.isForeground) {
        // App backgrounded: immediately cancel animations & cleanup
        setIsSantaFlying(false);
        cleanupConfetti();
      }
    });
    return unsub;
  }, []);

  // Update date calculation once per minute, ONLY triggering re-render if day or stage changed
  useEffect(() => {
    const timer = setInterval(() => {
      const next = getChristmasInfo();
      setInfo((prev) =>
        prev.daysRemaining === next.daysRemaining &&
        prev.stage === next.stage &&
        prev.isChristmasDay === next.isChristmasDay &&
        prev.isChristmasEve === next.isChristmasEve
          ? prev
          : next
      );
    }, 60000);
    return () => clearInterval(timer);
  }, []);

  const isFestiveSeason = useMemo(() => {
    if (lifecycleState.isEmergencyDisabled) return false;
    return config.enabled && info.isCountdownActive;
  }, [config.enabled, info.isCountdownActive, lifecycleState.isEmergencyDisabled]);

  // Trigger Santa sleigh flight with overlap prevention and lifecycle guards
  const triggerSantaSleigh = useCallback(() => {
    if (!config.enabled || !config.santaSleighEnabled) return;
    if (!lifecycleState.isForeground || lifecycleState.performanceTier === 'low') return;
    // Don't trigger Santa if another modal/toast is actively celebrating
    if (isCountdownOpen || isCelebrationOpen || activePunchToast !== null) return;

    setIsSantaFlying((prev) => {
      if (prev) return prev; // Prevent overlapping flights
      if (santaResetTimerRef.current) clearTimeout(santaResetTimerRef.current);
      santaResetTimerRef.current = setTimeout(() => {
        setIsSantaFlying(false);
      }, 10500); // Flight animation lasts 9.5s + 1s buffer
      return true;
    });
  }, [config.enabled, config.santaSleighEnabled, lifecycleState.isForeground, lifecycleState.performanceTier, isCountdownOpen, isCelebrationOpen, activePunchToast]);

  // Periodic Santa flyover approximately every 60 seconds (only if foreground and healthy)
  useEffect(() => {
    if (!isFestiveSeason || !config.santaSleighEnabled) return;
    if (!lifecycleState.isForeground || lifecycleState.performanceTier === 'low') return;

    // Initial festive flight after 15 seconds of app launch
    const initialFlightTimeout = setTimeout(() => {
      if (animationLifecycle.getState().isForeground) {
        triggerSantaSleigh();
      }
    }, 15000);

    // Schedule subsequent flights randomized between 55 and 65 seconds
    let flightTimeout: any = null;
    const scheduleNextFlight = () => {
      const intervalMs = (55 + Math.random() * 10) * 1000;
      flightTimeout = setTimeout(() => {
        if (animationLifecycle.getState().isForeground) {
          triggerSantaSleigh();
        }
        scheduleNextFlight();
      }, intervalMs);
    };

    scheduleNextFlight();

    return () => {
      clearTimeout(initialFlightTimeout);
      if (flightTimeout) clearTimeout(flightTimeout);
      if (santaResetTimerRef.current) clearTimeout(santaResetTimerRef.current);
    };
  }, [isFestiveSeason, config.santaSleighEnabled, lifecycleState.isForeground, lifecycleState.performanceTier, triggerSantaSleigh]);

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
    if (lifecycleState.isEmergencyDisabled) return;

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
  }, [config.enabled, config.punchCelebrationEnabled, config.popupAutoDismissMs, info, lifecycleState.isEmergencyDisabled, openCelebration]);

  const setEmergencyDisabled = useCallback((disabled: boolean) => {
    animationLifecycle.setEmergencyDisabled(disabled);
  }, []);

  // Clean up all timers on unmount
  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (santaResetTimerRef.current) clearTimeout(santaResetTimerRef.current);
      cleanupConfetti();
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
    lifecycleState,
    performanceTier: lifecycleState.performanceTier,
    openCountdown,
    closeCountdown,
    openCelebration,
    closeCelebration,
    triggerPunchCelebration,
    triggerSantaSleigh,
    dismissPunchToast,
    setEmergencyDisabled,
  }), [
    config,
    info,
    isFestiveSeason,
    isCountdownOpen,
    isCelebrationOpen,
    celebrationPunchType,
    isSantaFlying,
    activePunchToast,
    lifecycleState,
    openCountdown,
    closeCountdown,
    openCelebration,
    closeCelebration,
    triggerPunchCelebration,
    triggerSantaSleigh,
    dismissPunchToast,
    setEmergencyDisabled,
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

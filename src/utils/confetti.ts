import confetti from 'canvas-confetti';
import { Capacitor } from '@capacitor/core';

/**
 * Concurrency & Memory Safety Guard
 * Prevents multiple confetti instances from running simultaneously,
 * preventing canvas memory accumulation and GPU compositor thrashing on mobile devices.
 */
let isConfettiActive = false;
let activeResetTimer: any = null;

function isNativeAndroidWebView(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  } catch {
    return false;
  }
}

export function cleanupConfetti() {
  try {
    if (activeResetTimer) {
      clearTimeout(activeResetTimer);
      activeResetTimer = null;
    }
    confetti.reset();
    isConfettiActive = false;
  } catch (err) {
    console.warn('Confetti cleanup non-fatal error:', err);
  }
}

function scheduleCanvasCleanup(durationMs: number = 2500) {
  if (activeResetTimer) clearTimeout(activeResetTimer);
  activeResetTimer = setTimeout(() => {
    cleanupConfetti();
  }, durationMs);
}

/**
 * Triggers a celebratory confetti animation for Punch In.
 * Optimized for mobile (OnePlus Nord 2 / Android WebView) with strict particle caps.
 */
export function triggerPunchInConfetti() {
  if (isConfettiActive || isNativeAndroidWebView()) return; // Prevent concurrent bursts & full-screen canvas OOM on Android WebView
  try {
    isConfettiActive = true;
    const isMobile = typeof window !== 'undefined' && window.innerWidth < 768;

    if (isMobile) {
      // Single, ultra-lightweight burst on mobile (35 particles max)
      confetti({
        particleCount: 35,
        spread: 60,
        origin: { y: 0.7 },
        colors: ['#06b6d4', '#10b981', '#38bdf8', '#fbbf24', '#ffffff'],
        startVelocity: 35,
        decay: 0.93,
        scalar: 0.85,
        ticks: 100,
        zIndex: 99999,
        disableForReducedMotion: true
      });
      scheduleCanvasCleanup(1800);
      return;
    }

    const count = 120;
    const defaults = {
      origin: { y: 0.7 },
      zIndex: 99999,
      disableForReducedMotion: true
    };

    function fire(particleRatio: number, opts: confetti.Options) {
      confetti({
        ...defaults,
        ...opts,
        particleCount: Math.floor(count * particleRatio)
      });
    }

    fire(0.4, {
      spread: 45,
      startVelocity: 45,
      colors: ['#06b6d4', '#10b981', '#38bdf8', '#fbbf24']
    });
    fire(0.6, {
      spread: 80,
      decay: 0.92,
      scalar: 0.9,
      colors: ['#34d399', '#22d3ee', '#f59e0b', '#ffffff']
    });

    scheduleCanvasCleanup(2500);
  } catch (err) {
    console.warn('Confetti effect failed (non-fatal):', err);
    isConfettiActive = false;
  }
}

/**
 * Triggers a celebratory confetti animation for Punch Out (Shift Completed).
 * Lightweight sunset celebration without uncontrolled animation loops.
 */
export function triggerPunchOutConfetti() {
  if (isConfettiActive || isNativeAndroidWebView()) return;
  try {
    isConfettiActive = true;
    const isMobile = typeof window !== 'undefined' && window.innerWidth < 768;
    const colors = ['#818cf8', '#c084fc', '#f43f5e', '#fbbf24', '#06b6d4', '#10b981'];

    if (isMobile) {
      // Lightweight single burst from bottom corners (max 30 particles total)
      confetti({
        particleCount: 16,
        angle: 60,
        spread: 45,
        origin: { x: 0.1, y: 0.75 },
        colors: colors,
        startVelocity: 30,
        decay: 0.93,
        ticks: 100,
        zIndex: 99999,
        disableForReducedMotion: true
      });
      confetti({
        particleCount: 16,
        angle: 120,
        spread: 45,
        origin: { x: 0.9, y: 0.75 },
        colors: colors,
        startVelocity: 30,
        decay: 0.93,
        ticks: 100,
        zIndex: 99999,
        disableForReducedMotion: true
      });
      scheduleCanvasCleanup(1800);
      return;
    }

    // Controlled, bounded burst for desktop (no infinite frame loop)
    confetti({
      particleCount: 40,
      angle: 60,
      spread: 55,
      origin: { x: 0.05, y: 0.75 },
      colors: colors,
      startVelocity: 40,
      decay: 0.92,
      ticks: 140,
      zIndex: 99999,
      disableForReducedMotion: true
    });
    confetti({
      particleCount: 40,
      angle: 120,
      spread: 55,
      origin: { x: 0.95, y: 0.75 },
      colors: colors,
      startVelocity: 40,
      decay: 0.92,
      ticks: 140,
      zIndex: 99999,
      disableForReducedMotion: true
    });

    scheduleCanvasCleanup(2500);
  } catch (err) {
    console.warn('Confetti effect failed (non-fatal):', err);
    isConfettiActive = false;
  }
}

/**
 * Triggers a festive Christmas confetti burst for the Christmas Countdown Popup.
 * Adaptive: uses single tight burst on mobile (< 25 particles) to ensure 60fps stability.
 */
export function triggerChristmasConfetti(customOrigin?: { x?: number; y?: number }) {
  if (isConfettiActive || isNativeAndroidWebView()) return;
  try {
    isConfettiActive = true;
    const isMobile = typeof window !== 'undefined' && window.innerWidth < 768;

    const origin = {
      x: customOrigin?.x !== undefined ? customOrigin.x : 0.5,
      y: customOrigin?.y !== undefined ? customOrigin.y : 0.18
    };

    const christmasColors = [
      '#fbbf24', // Festive Gold
      '#ef4444', // Christmas Crimson Red
      '#10b981', // Evergreen Emerald
      '#06b6d4', // APEC Cyan
      '#ffffff'  // Snow White
    ];

    if (isMobile) {
      // Mobile Adaptive: Single lightweight burst of 22 particles, short tick duration
      confetti({
        particleCount: 22,
        spread: 45,
        origin,
        colors: christmasColors,
        startVelocity: 24,
        decay: 0.94,
        scalar: 0.75,
        ticks: 90,
        zIndex: 99999,
        disableForReducedMotion: true
      });
      scheduleCanvasCleanup(1600);
      return;
    }

    // Desktop: Controlled 2-flare burst (50 particles total)
    confetti({
      particleCount: 28,
      spread: 55,
      origin,
      colors: christmasColors,
      startVelocity: 28,
      decay: 0.93,
      scalar: 0.8,
      ticks: 130,
      zIndex: 99999,
      disableForReducedMotion: true
    });

    confetti({
      particleCount: 22,
      angle: 120,
      spread: 40,
      origin: { x: Math.max(0.25, origin.x - 0.08), y: origin.y },
      colors: ['#fbbf24', '#ef4444', '#ffffff', '#10b981'],
      startVelocity: 26,
      decay: 0.93,
      scalar: 0.75,
      ticks: 120,
      zIndex: 99999,
      disableForReducedMotion: true
    });

    scheduleCanvasCleanup(2200);
  } catch (err) {
    console.warn('Christmas confetti trigger non-fatal error:', err);
    isConfettiActive = false;
  }
}


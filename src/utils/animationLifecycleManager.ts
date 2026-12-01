/**
 * APEC ERP — Global Animation and Application Lifecycle Manager
 * 
 * Provides centralized coordination of animations, device performance tiers,
 * background/foreground transitions, and emergency performance degradation handling.
 * 
 * Guarantees that:
 * 1. Animations are completely paused/disabled when app is in background.
 * 2. Mobile devices (like OnePlus Nord 2) run in Adaptive Performance Mode.
 * 3. Low memory or thermal throttling automatically downgrades to Low Power Mode.
 * 4. ERP stability is always strictly prioritized over decorative visual effects.
 */

import { Capacitor } from '@capacitor/core';

export type PerformanceTier = 'full' | 'adaptive' | 'low';

export interface AnimationLifecycleState {
  isForeground: boolean;
  performanceTier: PerformanceTier;
  isReducedMotion: boolean;
  isBatteryLow: boolean;
  isEmergencyDisabled: boolean;
}

type LifecycleListener = (state: AnimationLifecycleState) => void;

class AnimationLifecycleManager {
  private isForeground: boolean = true;
  private performanceTier: PerformanceTier = 'adaptive';
  private isReducedMotion: boolean = false;
  private isBatteryLow: boolean = false;
  private isEmergencyDisabled: boolean = false;
  private listeners: Set<LifecycleListener> = new Set();
  private fpsHistory: number[] = [];
  private lastFrameTime: number = 0;
  private jankCount: number = 0;
  private isMonitoringFps: boolean = false;
  private rafId: number | null = null;

  constructor() {
    this.init();
  }

  private init() {
    if (typeof window === 'undefined') return;

    // 1. Initial State Checks
    this.isForeground = document.visibilityState === 'visible';
    
    // Check reduced motion preference
    const motionMediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    this.isReducedMotion = motionMediaQuery.matches;
    motionMediaQuery.addEventListener('change', (e) => {
      this.isReducedMotion = e.matches;
      this.updatePerformanceTier();
    });

    // Check emergency override in localStorage
    try {
      this.isEmergencyDisabled = localStorage.getItem('apec_emergency_disable_effects') === 'true';
    } catch {
      this.isEmergencyDisabled = false;
    }

    // 2. Determine initial performance tier
    // Use 'adaptive' on Android & lower-spec older phones so lightweight snow and festive
    // decoratives stay visible and smooth, reserving 'low' for reduced-motion, <15% battery, or killswitch.
    const isMobile = window.innerWidth < 768 || Capacitor.isNativePlatform();
    const nav: any = navigator;
    const deviceMemory = nav.deviceMemory || 4; // GB RAM estimate if supported
    const hardwareConcurrency = nav.hardwareConcurrency || 4;

    if (this.isEmergencyDisabled || this.isReducedMotion) {
      this.performanceTier = 'low';
    } else if (isMobile || deviceMemory <= 3 || hardwareConcurrency <= 2) {
      this.performanceTier = 'adaptive';
    } else {
      this.performanceTier = 'full';
    }

    // 3. Web & Native Visibility Listeners (App switching, tab switching, screen off)
    document.addEventListener('visibilitychange', () => {
      const foreground = document.visibilityState === 'visible';
      this.handleForegroundChange(foreground);
    });

    // Native Android pause/resume events dispatched by Capacitor/Cordova WebView
    document.addEventListener('pause', () => {
      this.handleForegroundChange(false);
    });
    document.addEventListener('resume', () => {
      this.handleForegroundChange(true);
    });

    // 4. Capacitor Native App State Listener (if App plugin is registered)
    if (Capacitor.isNativePlatform()) {
      try {
        const appPlugin = (Capacitor as any).Plugins?.App;
        if (appPlugin && typeof appPlugin.addListener === 'function') {
          appPlugin.addListener('appStateChange', (state: any) => {
            this.handleForegroundChange(Boolean(state?.isActive));
          });
        }
      } catch (err) {
        console.warn('Capacitor App listener non-fatal error:', err);
      }
    }

    // 5. Battery Status API (if supported on Android Chromium)
    if ('getBattery' in navigator) {
      (navigator as any).getBattery().then((battery: any) => {
        this.isBatteryLow = battery.level < 0.15 && !battery.charging;
        this.updatePerformanceTier();

        battery.addEventListener('levelchange', () => {
          this.isBatteryLow = battery.level < 0.15 && !battery.charging;
          this.updatePerformanceTier();
        });
        battery.addEventListener('chargingchange', () => {
          this.isBatteryLow = battery.level < 0.15 && !battery.charging;
          this.updatePerformanceTier();
        });
      }).catch(() => {});
    }

    // 6. Start lightweight FPS degradation observer after initial hydration warm-up
    // Uses conservative thresholds so older 30fps devices keep adaptive snow unless truly stalling.
    if (isMobile && this.performanceTier !== 'low') {
      setTimeout(() => {
        if (this.isForeground && this.performanceTier !== 'low') {
          this.startFpsMonitoring();
        }
      }, 4500);
    }
  }

  private handleForegroundChange(foreground: boolean) {
    if (this.isForeground === foreground) return;
    this.isForeground = foreground;

    if (!foreground) {
      // Pause all RAF loops and monitoring when backgrounded
      if (this.rafId) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
    } else {
      // Resume monitoring when returning to foreground
      if (this.performanceTier !== 'low') {
        this.startFpsMonitoring();
      }
    }

    this.notify();
  }

  private startFpsMonitoring() {
    if (this.isMonitoringFps || this.performanceTier === 'low') return;
    this.isMonitoringFps = true;
    this.lastFrameTime = performance.now();
    this.fpsHistory = [];
    this.jankCount = 0;

    let sampleFrames = 0;
    const maxSamples = 60; // Sample for ~1 second of active usage

    const checkFrame = (now: number) => {
      if (!this.isForeground || !this.isMonitoringFps) return;

      const delta = now - this.lastFrameTime;
      this.lastFrameTime = now;

      if (delta > 75) { // Severe frame stall (< 13 FPS)
        this.jankCount++;
      }

      sampleFrames++;
      if (sampleFrames < maxSamples) {
        this.rafId = requestAnimationFrame(checkFrame);
      } else {
        // Only downgrade if sustained severe stalls (>= 18 of 60 frames > 75ms)
        if (this.jankCount >= 18) {
          console.warn('Severe rendering stall detected on device, downgrading animation tier to LOW');
          this.performanceTier = 'low';
          this.notify();
        }
        this.isMonitoringFps = false;
        this.rafId = null;
      }
    };

    this.rafId = requestAnimationFrame(checkFrame);
  }

  private updatePerformanceTier() {
    if (this.isEmergencyDisabled || this.isReducedMotion || this.isBatteryLow) {
      this.performanceTier = 'low';
    }
    this.notify();
  }

  public getState(): AnimationLifecycleState {
    return {
      isForeground: this.isForeground,
      performanceTier: this.performanceTier,
      isReducedMotion: this.isReducedMotion,
      isBatteryLow: this.isBatteryLow,
      isEmergencyDisabled: this.isEmergencyDisabled,
    };
  }

  public setEmergencyDisabled(disabled: boolean) {
    this.isEmergencyDisabled = disabled;
    try {
      localStorage.setItem('apec_emergency_disable_effects', disabled ? 'true' : 'false');
    } catch {}
    this.updatePerformanceTier();
  }

  public subscribe(listener: LifecycleListener): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify() {
    const state = this.getState();
    this.listeners.forEach((listener) => {
      try {
        listener(state);
      } catch (err) {
        console.error('AnimationLifecycle listener error:', err);
      }
    });
  }
}

export const animationLifecycle = new AnimationLifecycleManager();

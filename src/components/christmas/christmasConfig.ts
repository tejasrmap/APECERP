/**
 * APEC Power Solutions ERP — Christmas 2026 Festive Experience Configuration
 * Centralized settings allowing easy toggling, customization, and post-holiday deactivation.
 */

export interface ChristmasConfig {
  /** Master toggle for all Christmas festive elements across the application */
  enabled: boolean;
  /** Global crystal snowfall overlay */
  snowEnabled: boolean;
  /** Santa hat on the APEC logo */
  santaHatEnabled: boolean;
  /** Hanging garlands, bells, and baubles along the header */
  headerGarlandEnabled: boolean;
  /** Bottom-anchored festive Christmas tree and gifts */
  treeEnabled: boolean;
  /** 30-day countdown widget & modal */
  countdownEnabled: boolean;
  /** Periodic Santa sleigh flyover with gift drops */
  santaSleighEnabled: boolean;
  /** Festive punch-in / punch-out popup & celebration on Christmas Day */
  punchCelebrationEnabled: boolean;
  /** Audio effects (strictly false by default, user-activated only) */
  soundEnabled: boolean;
  /** Periodic flyover interval in seconds (55 to 65 seconds window) */
  santaIntervalSeconds: number;
  /** Auto-dismiss duration in milliseconds for the Christmas countdown popup (5-7 seconds) */
  popupAutoDismissMs: number;
  /** Particle counts optimized for desktop vs mobile (strictly 5-8 on mobile) */
  snowParticleCountDesktop: number;
  snowParticleCountMobile: number;
  /** Adaptive performance mode for mobile Android devices */
  adaptivePerformance: boolean;
  /** Low power fallback mode for constrained hardware */
  lowPowerMode: boolean;
  /** Emergency master killswitch */
  emergencyKillSwitch: boolean;
}

export const CHRISTMAS_CONFIG: ChristmasConfig = {
  enabled: true,
  snowEnabled: true,
  santaHatEnabled: true,
  headerGarlandEnabled: true,
  treeEnabled: true,
  countdownEnabled: true,
  santaSleighEnabled: true,
  punchCelebrationEnabled: true,
  soundEnabled: false,
  santaIntervalSeconds: 60,
  popupAutoDismissMs: 6000,
  snowParticleCountDesktop: 20,
  snowParticleCountMobile: 6, // 6 flakes on mobile (within 5-8 requirement)
  adaptivePerformance: true,
  lowPowerMode: false,
  emergencyKillSwitch: false,
};

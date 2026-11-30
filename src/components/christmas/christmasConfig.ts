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
  /** Bottom-right festive Christmas tree and gifts */
  treeEnabled: boolean;
  /** 30-day countdown widget & modal */
  countdownEnabled: boolean;
  /** Periodic Santa sleigh flyover with gift drops */
  santaSleighEnabled: boolean;
  /** Festive punch-in / punch-out toast & celebration on Christmas Day */
  punchCelebrationEnabled: boolean;
  /** Audio effects (strictly false by default, user-activated only) */
  soundEnabled: boolean;
  /** Periodic flyover interval in minutes (5 to 10 min window) */
  santaIntervalMinutes: number;
  /** Particle counts optimized for desktop vs mobile */
  snowParticleCountDesktop: number;
  snowParticleCountMobile: number;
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
  santaIntervalMinutes: 7,
  snowParticleCountDesktop: 30,
  snowParticleCountMobile: 15,
};

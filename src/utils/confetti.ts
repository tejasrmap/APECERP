import confetti from 'canvas-confetti';

/**
 * Triggers a celebratory confetti animation for Punch In.
 * Features energized brand colors (emerald, cyan, gold, white)
 * with a burst from both sides of the screen.
 */
export function triggerPunchInConfetti() {
  try {
    const count = 200;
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

    // Energized burst with APEC brand hues
    fire(0.25, {
      spread: 26,
      startVelocity: 55,
      colors: ['#06b6d4', '#10b981', '#38bdf8', '#fbbf24']
    });
    fire(0.2, {
      spread: 60,
      colors: ['#34d399', '#22d3ee', '#f59e0b', '#ffffff']
    });
    fire(0.35, {
      spread: 100,
      decay: 0.91,
      scalar: 0.8,
      colors: ['#06b6d4', '#10b981', '#a7f3d0', '#67e8f9']
    });
    fire(0.1, {
      spread: 120,
      startVelocity: 25,
      decay: 0.92,
      scalar: 1.2,
      colors: ['#fbbf24', '#f43f5e', '#3b82f6']
    });
    fire(0.1, {
      spread: 120,
      startVelocity: 45,
      colors: ['#10b981', '#06b6d4', '#ffffff']
    });
  } catch (err) {
    console.warn('Confetti effect failed (non-fatal):', err);
  }
}

/**
 * Triggers a celebratory confetti animation for Punch Out (Shift Completed).
 * Features a golden hour sunset cascade (indigo, violet, amber, rose, cyan)
 * honoring a completed day of work.
 */
export function triggerPunchOutConfetti() {
  try {
    const end = Date.now() + 1.2 * 1000;
    const colors = ['#818cf8', '#c084fc', '#f43f5e', '#fbbf24', '#06b6d4', '#10b981'];

    (function frame() {
      confetti({
        particleCount: 4,
        angle: 60,
        spread: 55,
        origin: { x: 0, y: 0.75 },
        colors: colors,
        zIndex: 99999,
        disableForReducedMotion: true
      });
      confetti({
        particleCount: 4,
        angle: 120,
        spread: 55,
        origin: { x: 1, y: 0.75 },
        colors: colors,
        zIndex: 99999,
        disableForReducedMotion: true
      });

      if (Date.now() < end) {
        requestAnimationFrame(frame);
      }
    })();
  } catch (err) {
    console.warn('Confetti effect failed (non-fatal):', err);
  }
}

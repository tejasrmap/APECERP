/**
 * APEC Power Solutions ERP — Christmas Date & Countdown Engine
 * Centralized, timezone-aware, leap-year safe calculations for the 30-day Christmas countdown.
 */

export type ChristmasStage = 
  | 'stage_30_to_21'  // 30–21 Days: subtle snowfall, small countdown indicator, gentle tree lighting
  | 'stage_20_to_11'  // 20–11 Days: vibrant lights, visible ornaments, occasional Santa
  | 'stage_10_to_5'   // 10–5 Days: prominent countdown, enhanced sparkles, Santa sleigh
  | 'stage_4_to_2'    // 4–2 Days: special countdown animation, festive glow
  | 'christmas_eve'   // Dec 24: "1 Night to Christmas"
  | 'christmas_day'   // Dec 25: Full Merry Christmas celebration
  | 'inactive';       // Outside active countdown window (e.g. > 30 days or after season)

export interface ChristmasInfo {
  currentDate: Date;
  targetChristmas: Date;
  daysRemaining: number;
  isCountdownActive: boolean;
  isChristmasEve: boolean;
  isChristmasDay: boolean;
  isPastChristmas: boolean;
  stage: ChristmasStage;
  countdownDisplay: string;
  stageTitle: string;
  stageSubtitle: string;
}

/**
 * Calculates Christmas countdown metrics using local midnight boundaries
 * to completely eliminate UTC skew and timezone date shifting.
 */
export function getChristmasInfo(customDate?: Date): ChristmasInfo {
  const now = customDate ? new Date(customDate.getTime()) : new Date();

  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth(); // 0-indexed (10 = Nov, 11 = Dec)
  const currentDay = now.getDate();

  // Create local midnight representation of current date
  const currentMidnight = new Date(currentYear, currentMonth, currentDay, 0, 0, 0, 0);

  // Determine target Christmas (Dec 25)
  let targetYear = currentYear;
  // If we are past Dec 25 in the current year, target next year's Christmas
  if (currentMonth === 11 && currentDay > 25) {
    targetYear = currentYear + 1;
  }

  const targetChristmas = new Date(targetYear, 11, 25, 0, 0, 0, 0);

  const diffMs = targetChristmas.getTime() - currentMidnight.getTime();
  const daysRemaining = Math.round(diffMs / (1000 * 60 * 60 * 24));

  const isChristmasEve = currentMonth === 11 && currentDay === 24;
  const isChristmasDay = currentMonth === 11 && currentDay === 25;
  const isPastChristmas = currentMonth === 11 && currentDay > 25 && currentDay <= 31;

  // The countdown window is 30 days until Christmas (Nov 25 to Dec 24) plus Christmas Day (Dec 25)
  const isCountdownActive = daysRemaining >= 0 && daysRemaining <= 30;

  let stage: ChristmasStage = 'inactive';
  let countdownDisplay = '';
  let stageTitle = '';
  let stageSubtitle = '';

  if (isChristmasDay) {
    stage = 'christmas_day';
    countdownDisplay = 'Merry Christmas!';
    stageTitle = '🎄 MERRY CHRISTMAS! 🎅';
    stageSubtitle = 'Wishing you joy, happiness, peace and a wonderful Christmas!';
  } else if (isChristmasEve) {
    stage = 'christmas_eve';
    countdownDisplay = '1 Night to Christmas';
    stageTitle = '🎄 CHRISTMAS EVE 🎄';
    stageSubtitle = 'TOMORROW IS CHRISTMAS! 1 NIGHT TO CHRISTMAS';
  } else if (daysRemaining >= 2 && daysRemaining <= 4) {
    stage = 'stage_4_to_2';
    countdownDisplay = `${daysRemaining} Days to Christmas`;
    stageTitle = `🎄 ${daysRemaining} DAYS 🎄`;
    stageSubtitle = 'UNTIL CHRISTMAS';
  } else if (daysRemaining >= 5 && daysRemaining <= 10) {
    stage = 'stage_10_to_5';
    countdownDisplay = `${daysRemaining} Days to Christmas`;
    stageTitle = `🎄 ${daysRemaining} DAYS 🎄`;
    stageSubtitle = 'UNTIL CHRISTMAS';
  } else if (daysRemaining >= 11 && daysRemaining <= 20) {
    stage = 'stage_20_to_11';
    countdownDisplay = `${daysRemaining} Days to Christmas`;
    stageTitle = `🎄 ${daysRemaining} DAYS 🎄`;
    stageSubtitle = 'UNTIL CHRISTMAS';
  } else if (daysRemaining >= 21 && daysRemaining <= 30) {
    stage = 'stage_30_to_21';
    countdownDisplay = `${daysRemaining} Days to Christmas`;
    stageTitle = `🎄 ${daysRemaining} DAYS 🎄`;
    stageSubtitle = 'UNTIL CHRISTMAS';
  }

  return {
    currentDate: now,
    targetChristmas,
    daysRemaining,
    isCountdownActive,
    isChristmasEve,
    isChristmasDay,
    isPastChristmas,
    stage,
    countdownDisplay,
    stageTitle,
    stageSubtitle,
  };
}

/**
 * Returns a festive toast message for punch operations during the countdown.
 */
export function getPunchToastMessage(
  info: ChristmasInfo,
  punchType: 'punch_in' | 'punch_out'
): { title: string; message: string; icon: string } {
  if (info.isChristmasDay) {
    return {
      title: '🎄 Merry Christmas! 🎅',
      message: punchType === 'punch_in'
        ? 'Have a wonderful and productive day! Attendance successfully recorded.'
        : 'Thank you for your hard work today! Have a wonderful evening and enjoy Christmas!',
      icon: '🎅'
    };
  }

  if (info.isChristmasEve) {
    return {
      title: '🎅 Christmas is Tomorrow!',
      message: `Shift ${punchType === 'punch_in' ? 'started' : 'completed'}! 1 night until Christmas!`,
      icon: '🎁'
    };
  }

  if (info.daysRemaining === 1) {
    return {
      title: '🎄 1 Day Until Christmas!',
      message: `Shift ${punchType === 'punch_in' ? 'started' : 'completed'}! Christmas is tomorrow!`,
      icon: '✨'
    };
  }

  if (info.daysRemaining <= 5) {
    return {
      title: `🎁 Only ${info.daysRemaining} Days Left!`,
      message: `Attendance recorded! The Christmas countdown is on!`,
      icon: '🎁'
    };
  }

  return {
    title: `🎄 ${info.daysRemaining} Days Until Christmas!`,
    message: `Attendance successfully verified and recorded.`,
    icon: '❄️'
  };
}

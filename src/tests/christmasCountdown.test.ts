import { getChristmasInfo, getPunchToastMessage } from '../components/christmas/christmasDateUtils';
import { CHRISTMAS_CONFIG } from '../components/christmas/christmasConfig';

let passed = 0;
let failed = 0;

function assert(condition: boolean, testName: string) {
  if (condition) {
    console.log(`  ✓ ${testName}`);
    passed++;
  } else {
    console.error(`  ✗ FAIL: ${testName}`);
    failed++;
  }
}

console.log('--- RUNNING APEC ERP CHRISTMAS COUNTDOWN ENGINE UNIT TESTS ---');

// Suite 1: Countdown Boundary & Day Calculations
console.log('\n[Suite 1: Dynamic Countdown Days Remaining]');
{
  // 30 Days Remaining (Nov 25)
  const nov25 = new Date(2026, 10, 25, 12, 0, 0); // Month 10 = Nov
  const infoNov25 = getChristmasInfo(nov25);
  assert(infoNov25.daysRemaining === 30, 'Nov 25 calculates exactly 30 days remaining');
  assert(infoNov25.isCountdownActive === true, 'Countdown is active on Nov 25 (30 days)');
  assert(infoNov25.stage === 'stage_30_to_21', 'Nov 25 classifies as stage_30_to_21');

  // 29 Days Remaining (Nov 26)
  const nov26 = new Date(2026, 10, 26, 8, 30, 0);
  const infoNov26 = getChristmasInfo(nov26);
  assert(infoNov26.daysRemaining === 29, 'Nov 26 calculates exactly 29 days remaining');

  // Today: Nov 30, 2026
  const nov30 = new Date(2026, 10, 30, 18, 46, 0);
  const infoNov30 = getChristmasInfo(nov30);
  assert(infoNov30.daysRemaining === 25, 'Nov 30 calculates exactly 25 days remaining');
  assert(infoNov30.isCountdownActive === true, 'Countdown is active on Nov 30');
  assert(infoNov30.stage === 'stage_30_to_21', 'Nov 30 classifies as stage_30_to_21');

  // 24 Days Remaining (Dec 1)
  const dec1 = new Date(2026, 11, 1, 9, 0, 0); // Month 11 = Dec
  const infoDec1 = getChristmasInfo(dec1);
  assert(infoDec1.daysRemaining === 24, 'Dec 1 calculates exactly 24 days remaining');

  // 15 Days Remaining (Dec 10)
  const dec10 = new Date(2026, 11, 10, 14, 0, 0);
  const infoDec10 = getChristmasInfo(dec10);
  assert(infoDec10.daysRemaining === 15, 'Dec 10 calculates exactly 15 days remaining');
  assert(infoDec10.stage === 'stage_20_to_11', 'Dec 10 classifies as stage_20_to_11');

  // 5 Days Remaining (Dec 20)
  const dec20 = new Date(2026, 11, 20, 12, 0, 0);
  const infoDec20 = getChristmasInfo(dec20);
  assert(infoDec20.daysRemaining === 5, 'Dec 20 calculates exactly 5 days remaining');
  assert(infoDec20.stage === 'stage_10_to_5', 'Dec 20 classifies as stage_10_to_5');

  // 4 Days Remaining (Dec 21)
  const dec21 = new Date(2026, 11, 21, 12, 0, 0);
  const infoDec21 = getChristmasInfo(dec21);
  assert(infoDec21.daysRemaining === 4, 'Dec 21 calculates exactly 4 days remaining');
  assert(infoDec21.stage === 'stage_4_to_2', 'Dec 21 classifies as stage_4_to_2');

  // 2 Days Remaining (Dec 23)
  const dec23 = new Date(2026, 11, 23, 12, 0, 0);
  const infoDec23 = getChristmasInfo(dec23);
  assert(infoDec23.daysRemaining === 2, 'Dec 23 calculates exactly 2 days remaining');
  assert(infoDec23.stage === 'stage_4_to_2', 'Dec 23 classifies as stage_4_to_2');
}

// Suite 2: Christmas Eve & Christmas Day
console.log('\n[Suite 2: Christmas Eve and Christmas Day]');
{
  // Dec 24 — Christmas Eve
  const dec24 = new Date(2026, 11, 24, 20, 0, 0);
  const infoDec24 = getChristmasInfo(dec24);
  assert(infoDec24.daysRemaining === 1, 'Dec 24 has 1 day remaining');
  assert(infoDec24.isChristmasEve === true, 'Dec 24 identifies as isChristmasEve');
  assert(infoDec24.isChristmasDay === false, 'Dec 24 is NOT isChristmasDay');
  assert(infoDec24.stage === 'christmas_eve', 'Dec 24 stage is christmas_eve');
  assert(infoDec24.countdownDisplay === '1 Night to Christmas', 'Dec 24 displays "1 Night to Christmas"');

  // Dec 25 — Merry Christmas!
  const dec25 = new Date(2026, 11, 25, 0, 1, 0);
  const infoDec25 = getChristmasInfo(dec25);
  assert(infoDec25.daysRemaining === 0, 'Dec 25 has 0 days remaining');
  assert(infoDec25.isChristmasDay === true, 'Dec 25 identifies as isChristmasDay');
  assert(infoDec25.isChristmasEve === false, 'Dec 25 is NOT isChristmasEve');
  assert(infoDec25.stage === 'christmas_day', 'Dec 25 stage is christmas_day');
  assert(infoDec25.countdownDisplay === 'Merry Christmas!', 'Dec 25 displays "Merry Christmas!"');
}

// Suite 3: Post-Christmas & Inactive Window Boundaries
console.log('\n[Suite 3: Year Rollover and Inactive Windows]');
{
  // Dec 26 — Post Christmas
  const dec26 = new Date(2026, 11, 26, 10, 0, 0);
  const infoDec26 = getChristmasInfo(dec26);
  assert(infoDec26.isPastChristmas === true, 'Dec 26 identifies as past Christmas');
  assert(infoDec26.isChristmasDay === false, 'Dec 26 is NOT Christmas Day');
  // Rollover targets next year Dec 25 (364 days away)
  assert(infoDec26.daysRemaining > 300, 'Dec 26 calculates days to next year Christmas');
  assert(infoDec26.isCountdownActive === false, 'Dec 26 countdown is inactive (> 30 days)');

  // July 15 — Middle of year
  const july15 = new Date(2026, 6, 15, 12, 0, 0);
  const infoJuly15 = getChristmasInfo(july15);
  assert(infoJuly15.isCountdownActive === false, 'July 15 countdown is inactive');
  assert(infoJuly15.stage === 'inactive', 'July 15 stage is inactive');

  // Leap Year Test: Feb 2028
  const leapYearNov25 = new Date(2028, 10, 25, 0, 0, 0);
  const infoLeapNov25 = getChristmasInfo(leapYearNov25);
  assert(infoLeapNov25.daysRemaining === 30, 'Leap year Nov 25 accurately calculates 30 days remaining');
}

// Suite 4: Punch Toast Content Verification
console.log('\n[Suite 4: Punch-In & Punch-Out Toast Generation]');
{
  const nov30 = new Date(2026, 10, 30, 9, 0, 0);
  const infoNov30 = getChristmasInfo(nov30);
  const toastPunchIn = getPunchToastMessage(infoNov30, 'punch_in');
  assert(toastPunchIn.title === '🎄 25 Days Until Christmas!', 'Punch toast shows correct days remaining');
  assert(toastPunchIn.message.includes('successfully verified and recorded'), 'Punch toast confirms recording');

  const dec24 = new Date(2026, 11, 24, 18, 0, 0);
  const infoDec24 = getChristmasInfo(dec24);
  const toastDec24 = getPunchToastMessage(infoDec24, 'punch_out');
  assert(toastDec24.title.includes('Christmas is Tomorrow!'), 'Christmas Eve punch toast shows excitement message');

  const dec25 = new Date(2026, 11, 25, 9, 30, 0);
  const infoDec25 = getChristmasInfo(dec25);
  const toastDec25In = getPunchToastMessage(infoDec25, 'punch_in');
  assert(toastDec25In.title.includes('Merry Christmas!'), 'Christmas Day punch toast displays Merry Christmas greeting');
  assert(toastDec25In.message.includes('Have a wonderful and productive day!'), 'Christmas Day punch-in message verified');
}

// Suite 5: Festive Popup & Celebration Configuration
console.log('\n[Suite 5: Festive Popup & Celebration Configuration]');
{
  // Popup Auto-dismiss duration is between 5 and 7 seconds (5000ms - 7000ms)
  assert(
    CHRISTMAS_CONFIG.popupAutoDismissMs >= 5000 && CHRISTMAS_CONFIG.popupAutoDismissMs <= 7000,
    `Popup auto-dismiss duration (${CHRISTMAS_CONFIG.popupAutoDismissMs}ms) is within the required 5-7 second range`
  );

  // Santa flyover interval is approximately 60 seconds
  assert(
    CHRISTMAS_CONFIG.santaIntervalSeconds === 60,
    'Santa flyover interval is configured to 60 seconds'
  );

  // Mobile snowfall optimization
  assert(
    CHRISTMAS_CONFIG.snowParticleCountMobile <= 12,
    `Mobile snowflake density is reduced to ${CHRISTMAS_CONFIG.snowParticleCountMobile} particles for smooth 60fps performance`
  );
  assert(
    CHRISTMAS_CONFIG.snowParticleCountDesktop >= 20,
    'Desktop snowflake density provides rich ambient presence'
  );

  // Today dynamic title & message
  const todayInfo = getChristmasInfo(new Date(2026, 10, 30));
  const todayMessage = getPunchToastMessage(todayInfo, 'punch_in');
  assert(todayMessage.title === '🎄 25 Days Until Christmas!', 'Current date produces "🎄 25 Days Until Christmas!"');
  assert(todayMessage.message === 'Attendance successfully verified and recorded.', 'Attendance success message confirmed');
}

// ============================================================================
// SUITE 6: Android Performance & Lifecycle Adaptability
// ============================================================================
console.log('\n[Suite 6: Android Performance & Lifecycle Adaptability]');
{
  assert(CHRISTMAS_CONFIG.snowParticleCountMobile >= 5 && CHRISTMAS_CONFIG.snowParticleCountMobile <= 8, 'Mobile snowflake density is strictly between 5 and 8');
  assert(CHRISTMAS_CONFIG.adaptivePerformance === true, 'Adaptive performance mode is enabled');
  assert(typeof CHRISTMAS_CONFIG.lowPowerMode === 'boolean', 'Low power mode configuration is present');
  assert(typeof CHRISTMAS_CONFIG.emergencyKillSwitch === 'boolean', 'Emergency kill switch configuration is present');
}

console.log(`\n--- ALL CHRISTMAS COUNTDOWN TESTS FINISHED: ${passed} passed, ${failed} failed ---`);
if (failed > 0) {
  process.exit(1);
}

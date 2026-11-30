import React from 'react';
import ChristmasCountdownPopup from './ChristmasCountdownPopup';

/**
 * APEC ERP — Festive Attendance Punch Toast / Countdown Popup
 * Re-exports the refined ChristmasCountdownPopup component so all existing
 * application references throughout the ERP continue working seamlessly.
 */
export const ChristmasPunchToast: React.FC = () => {
  return <ChristmasCountdownPopup />;
};

export default ChristmasPunchToast;

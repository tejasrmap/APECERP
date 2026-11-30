/**
 * APEC ERP - Location Tracking Integrity Unit Test Suite
 * Validates deterministic state classification, threshold rules,
 * duration computation, and recovery state logic.
 */

import {
  classifyTrackingStatus,
  INTEGRITY_THRESHOLDS,
  TrackingStateInputs
} from '../utils/trackingIntegrityEngine';

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`TEST FAILED: ${message}`);
  }
  console.log(`  ✓ ${message}`);
}

console.log('--- RUNNING TRACKING INTEGRITY ENGINE UNIT TESTS ---');

const baseTime = 1732950000000; // Reference timestamp

// Test 1: Active shift with healthy signals
console.log('\n[Suite 1: Deterministic State Machine Classification]');
{
  const inputs: TrackingStateInputs = {
    isOnShift: true,
    gpsEnabled: true,
    permissionStatus: 'BACKGROUND',
    trackingServiceRunning: true,
    networkOnline: true,
    lastLocationTimeMs: baseTime - 30_000,
    lastHeartbeatTimeMs: baseTime - 20_000,
    currentTimeMs: baseTime
  };
  const status = classifyTrackingStatus(inputs);
  assert(status === 'ACTIVE', 'Healthy on-shift signals classify as ACTIVE');
}

// Test 2: GPS explicitly disabled by user
{
  const inputs: TrackingStateInputs = {
    isOnShift: true,
    gpsEnabled: false,
    permissionStatus: 'BACKGROUND',
    trackingServiceRunning: true,
    networkOnline: true,
    currentTimeMs: baseTime
  };
  const status = classifyTrackingStatus(inputs);
  assert(status === 'GPS_DISABLED', 'GPS disabled classifies as GPS_DISABLED');
}

// Test 3: Location permission revoked
{
  const inputs: TrackingStateInputs = {
    isOnShift: true,
    gpsEnabled: true,
    permissionStatus: 'REVOKED',
    trackingServiceRunning: true,
    networkOnline: true,
    currentTimeMs: baseTime
  };
  const status = classifyTrackingStatus(inputs);
  assert(status === 'PERMISSION_REVOKED', 'Revoked permission classifies as PERMISSION_REVOKED');
}

// Test 4: Tracking service interrupted/stopped
{
  const inputs: TrackingStateInputs = {
    isOnShift: true,
    gpsEnabled: true,
    permissionStatus: 'BACKGROUND',
    trackingServiceRunning: false,
    networkOnline: true,
    currentTimeMs: baseTime
  };
  const status = classifyTrackingStatus(inputs);
  assert(status === 'TRACKING_INTERRUPTED', 'Killed/stopped service classifies as TRACKING_INTERRUPTED');
}

// Test 5: Network disconnected (Device offline)
{
  const inputs: TrackingStateInputs = {
    isOnShift: true,
    gpsEnabled: true,
    permissionStatus: 'BACKGROUND',
    trackingServiceRunning: true,
    networkOnline: false,
    currentTimeMs: baseTime
  };
  const status = classifyTrackingStatus(inputs);
  assert(status === 'DEVICE_OFFLINE', 'Network failure classifies as DEVICE_OFFLINE, NOT GPS tampering');
}

// Test 6: Stale heartbeat (> 3 minutes without heartbeat)
{
  const inputs: TrackingStateInputs = {
    isOnShift: true,
    gpsEnabled: true,
    permissionStatus: 'BACKGROUND',
    trackingServiceRunning: true,
    networkOnline: true,
    lastHeartbeatTimeMs: baseTime - 200_000, // 200s > 180s threshold
    currentTimeMs: baseTime
  };
  const status = classifyTrackingStatus(inputs);
  assert(status === 'HEARTBEAT_STALE', 'Heartbeat older than 180s classifies as HEARTBEAT_STALE');
}

// Test 7: Location fix unavailable (> 10 minutes without GPS fix)
{
  const inputs: TrackingStateInputs = {
    isOnShift: true,
    gpsEnabled: true,
    permissionStatus: 'BACKGROUND',
    trackingServiceRunning: true,
    networkOnline: true,
    lastHeartbeatTimeMs: baseTime - 30_000, // Heartbeat ok
    lastLocationTimeMs: baseTime - 650_000,  // 650s > 600s threshold
    currentTimeMs: baseTime
  };
  const status = classifyTrackingStatus(inputs);
  assert(status === 'LOCATION_UNAVAILABLE', 'GPS gap > 600s classifies as LOCATION_UNAVAILABLE');
}

// Test 8: Off-shift employee
{
  const inputs: TrackingStateInputs = {
    isOnShift: false,
    gpsEnabled: false,
    permissionStatus: 'REVOKED',
    trackingServiceRunning: false,
    networkOnline: true,
    currentTimeMs: baseTime
  };
  const status = classifyTrackingStatus(inputs);
  assert(status === 'ACTIVE', 'Off shift employee defaults to inactive/ACTIVE without false alerts');
}

console.log('\n[Suite 2: Threshold Configurations]');
{
  assert(INTEGRITY_THRESHOLDS.HEARTBEAT_INTERVAL_MS === 60_000, 'Heartbeat interval is 60 seconds');
  assert(INTEGRITY_THRESHOLDS.STALE_HEARTBEAT_WARNING_MS === 180_000, 'Warning threshold is 3 minutes');
  assert(INTEGRITY_THRESHOLDS.CRITICAL_STALE_MS === 600_000, 'Critical stale threshold is 10 minutes');
}

console.log('\n--- ALL UNIT TESTS COMPLETED SUCCESSFULLY ---\n');

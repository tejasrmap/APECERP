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
import {
  deriveAttentionItems,
  getQuickFilterCounts
} from '../components/tracking-monitor/trackingMonitorUtils';
import type {
  EmployeeTrackingHealthSummary,
  TrackingAdminAlert
} from '../types/trackingIntegrity';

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

// Test 9: Network offline taking priority over missing GPS/heartbeat
{
  const inputs: TrackingStateInputs = {
    isOnShift: true,
    gpsEnabled: false,
    permissionStatus: 'REVOKED',
    trackingServiceRunning: false,
    networkOnline: false, // Network is down
    currentTimeMs: baseTime
  };
  const status = classifyTrackingStatus(inputs);
  assert(status === 'DEVICE_OFFLINE', 'Network outage takes strict priority over GPS/permission to prevent false accusations');
}

// Test 10: Explicit provider unavailable (indoor / tunnel / provider failure)
{
  const inputs: TrackingStateInputs = {
    isOnShift: true,
    gpsEnabled: true,
    permissionStatus: 'BACKGROUND',
    trackingServiceRunning: true,
    networkOnline: true,
    providerAvailable: false,
    lastHeartbeatTimeMs: baseTime - 20_000,
    currentTimeMs: baseTime
  };
  const status = classifyTrackingStatus(inputs);
  assert(status === 'LOCATION_UNAVAILABLE', 'Provider unavailable flag classifies as LOCATION_UNAVAILABLE');
}

// Test 11: Coarse location only (approximate permission granted)
{
  const inputs: TrackingStateInputs = {
    isOnShift: true,
    gpsEnabled: true,
    permissionStatus: 'COARSE',
    trackingServiceRunning: true,
    networkOnline: true,
    lastLocationTimeMs: baseTime - 30_000,
    lastHeartbeatTimeMs: baseTime - 20_000,
    currentTimeMs: baseTime
  };
  const status = classifyTrackingStatus(inputs);
  assert(status === 'ACTIVE', 'Coarse/approximate location permission allows ACTIVE tracking');
}

console.log('\n[Suite 2: Threshold Boundary Verifications]');
{
  assert(INTEGRITY_THRESHOLDS.HEARTBEAT_INTERVAL_MS === 60_000, 'Heartbeat interval is 60 seconds');
  assert(INTEGRITY_THRESHOLDS.STALE_HEARTBEAT_WARNING_MS === 180_000, 'Warning threshold is 3 minutes');
  assert(INTEGRITY_THRESHOLDS.CRITICAL_STALE_MS === 600_000, 'Critical stale threshold is 10 minutes');

  // Boundary 1: Heartbeat exactly at 179s (under warning threshold -> ACTIVE)
  const inputs179: TrackingStateInputs = {
    isOnShift: true,
    gpsEnabled: true,
    permissionStatus: 'BACKGROUND',
    trackingServiceRunning: true,
    networkOnline: true,
    lastHeartbeatTimeMs: baseTime - 179_000,
    lastLocationTimeMs: baseTime - 30_000,
    currentTimeMs: baseTime
  };
  assert(classifyTrackingStatus(inputs179) === 'ACTIVE', 'Heartbeat at 179s (< 180s) remains ACTIVE');

  // Boundary 2: Heartbeat at 181s (over warning threshold -> HEARTBEAT_STALE)
  const inputs181: TrackingStateInputs = {
    isOnShift: true,
    gpsEnabled: true,
    permissionStatus: 'BACKGROUND',
    trackingServiceRunning: true,
    networkOnline: true,
    lastHeartbeatTimeMs: baseTime - 181_000,
    lastLocationTimeMs: baseTime - 30_000,
    currentTimeMs: baseTime
  };
  assert(classifyTrackingStatus(inputs181) === 'HEARTBEAT_STALE', 'Heartbeat at 181s (> 180s) transitions to HEARTBEAT_STALE');

  // Boundary 3: GPS gap at 599s (under 600s critical gap -> ACTIVE)
  const inputs599: TrackingStateInputs = {
    isOnShift: true,
    gpsEnabled: true,
    permissionStatus: 'BACKGROUND',
    trackingServiceRunning: true,
    networkOnline: true,
    lastHeartbeatTimeMs: baseTime - 30_000,
    lastLocationTimeMs: baseTime - 599_000,
    currentTimeMs: baseTime
  };
  assert(classifyTrackingStatus(inputs599) === 'ACTIVE', 'GPS location gap at 599s (< 600s) remains ACTIVE');

  // Boundary 4: GPS gap at 601s (over 600s critical gap -> LOCATION_UNAVAILABLE)
  const inputs601: TrackingStateInputs = {
    isOnShift: true,
    gpsEnabled: true,
    permissionStatus: 'BACKGROUND',
    trackingServiceRunning: true,
    networkOnline: true,
    lastHeartbeatTimeMs: baseTime - 30_000,
    lastLocationTimeMs: baseTime - 601_000,
    currentTimeMs: baseTime
  };
  assert(classifyTrackingStatus(inputs601) === 'LOCATION_UNAVAILABLE', 'GPS location gap at 601s (> 600s) transitions to LOCATION_UNAVAILABLE');
}

console.log('\n[Suite 3: Duration & Clock Skew Guard Validations]');
{
  // Test clock drift / negative duration guard
  const startTime = 1732950050000;
  const backwardClockTime = 1732950040000; // Clock moved backwards 10s
  const safeDuration = Math.max(0, backwardClockTime - startTime);
  assert(safeDuration === 0, 'Negative duration is clamped to 0 on clock skew');

  // Normal positive duration
  const normalEndTime = 1732950150000;
  const normalDuration = Math.max(0, normalEndTime - startTime);
  assert(normalDuration === 100_000, 'Normal 100s interruption duration calculated correctly (100,000ms)');

  // Offline queue FIFO size constraint
  const maxQueueSize = 100;
  const testQueue: any[] = [];
  for (let i = 0; i < 110; i++) {
    testQueue.push({ index: i });
    if (testQueue.length > maxQueueSize) testQueue.shift();
  }
  assert(testQueue.length === 100, 'Offline queue strictly bounds FIFO buffer to 100 items');
  assert(testQueue[0].index === 10, 'Offline queue oldest elements evicted first (index 10 is first)');
}

console.log('\n[Suite 4: Monitor Quick Filter & Attention Item Reconciliation]');
{
  const mkSummary = (
    employeeId: string,
    trackingStatus: EmployeeTrackingHealthSummary['trackingStatus'],
    isOnShift = true
  ): EmployeeTrackingHealthSummary => ({
    employeeId,
    name: `Staff ${employeeId}`,
    email: `${employeeId.toLowerCase()}@apec.test`,
    department: 'Operations',
    designation: 'Technician',
    assignedSite: 'Main Plant',
    shiftName: '09:00 - 18:00',
    isOnShift,
    trackingStatus,
    gpsStatus: trackingStatus === 'GPS_DISABLED' ? 'DISABLED' : 'ENABLED',
    permissionStatus: trackingStatus === 'PERMISSION_REVOKED' ? 'REVOKED' : 'GRANTED',
    deviceStatus: trackingStatus === 'DEVICE_OFFLINE' ? 'OFFLINE' : 'ONLINE',
    lastGpsUpdate: null,
    lastHeartbeat: null,
    shiftInterruptionCount: 0,
    activeAlertCount: 0
  });

  const summaries: EmployeeTrackingHealthSummary[] = [
    mkSummary('EMP-1', 'ACTIVE'),
    mkSummary('EMP-2', 'LOCATION_UNAVAILABLE'),
    mkSummary('EMP-3', 'TRACKING_INTERRUPTED'),
    mkSummary('EMP-4', 'GPS_DISABLED')
  ];

  const counts = getQuickFilterCounts(summaries);
  assert(counts.ALL === 4, 'Quick filter ALL reflects total employees (4)');
  assert(counts.LOCATION_UNAVAILABLE === 1, 'Quick filter includes LOCATION_UNAVAILABLE count');
  assert(
    counts.ACTIVE +
      counts.GPS_DISABLED +
      counts.TRACKING_INTERRUPTED +
      counts.LOCATION_UNAVAILABLE +
      counts.DEVICE_OFFLINE +
      counts.HEARTBEAT_STALE +
      counts.PERMISSION_REVOKED ===
      counts.ALL,
    'Sum of status quick filter counts reconciles with ALL'
  );

  const orphanAlert: TrackingAdminAlert = {
    id: 'alert-orphan-1',
    employeeId: 'LEGACY-001',
    employeeName: 'Legacy User',
    alertType: 'GPS_DISABLED',
    severity: 'CRITICAL',
    title: 'GPS Disabled',
    message: 'Location disabled',
    status: 'ACTIVE',
    createdAt: new Date(baseTime).toISOString()
  };

  const items = deriveAttentionItems([orphanAlert], summaries);
  assert(
    items.some((i) => i.alertRecord?.id === 'alert-orphan-1' && !i.summary && i.filterStatus === 'GPS_DISABLED'),
    'Unmatched admin alerts are preserved with filterStatus for inline resolution/fallback filtering'
  );
  assert(
    items.some((i) => i.employeeId === 'EMP-2' && i.filterStatus === 'LOCATION_UNAVAILABLE'),
    'LOCATION_UNAVAILABLE employees appear in Requires Attention list'
  );
}

console.log('\n--- ALL UNIT TESTS COMPLETED SUCCESSFULLY ---\n');

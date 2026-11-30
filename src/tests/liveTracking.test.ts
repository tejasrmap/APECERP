/**
 * APEC ERP - Live Tracking & Telemetry Engine Unit Test Suite
 * Validates coordinate validation, identity mapping, geofencing,
 * 4-layer state aggregation, and diagnostic export.
 */

import {
  isValidCoordinate,
  calculateHaversineDistanceMeters,
  parseTimestamp,
  resolveEmployeeIdentity,
  aggregateLiveTrackingData,
  generateDiagnosticsReport,
  EmployeeProfile
} from '../utils/liveTrackingService';

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`TEST FAILED: ${message}`);
  }
  console.log(`  ✓ ${message}`);
}

console.log('--- RUNNING LIVE TRACKING & TELEMETRY ENGINE UNIT TESTS ---');

const baseTime = 1732950000000; // Reference timestamp: Nov 30, 2026

// ============================================================================
// SUITE 1: Coordinate Validation & Integrity
// ============================================================================
console.log('\n[Suite 1: Coordinate Validation & Bounds Checking]');
{
  // 1. Valid coordinates
  assert(isValidCoordinate(15.3647, 75.1240) === true, 'Standard Hubli coordinates are valid');
  assert(isValidCoordinate(16.5062, 80.6480) === true, 'Standard Vijayawada coordinates are valid');
  assert(isValidCoordinate('17.3850', '78.4867') === true, 'Stringified valid coordinates are parsed and accepted');
  assert(isValidCoordinate(-33.8688, 151.2093) === true, 'Southern & Eastern hemisphere coordinates are valid');

  // 2. Out of bounds
  assert(isValidCoordinate(95.0, 75.0) === false, 'Latitude > 90 is rejected');
  assert(isValidCoordinate(-91.5, 75.0) === false, 'Latitude < -90 is rejected');
  assert(isValidCoordinate(15.0, 185.0) === false, 'Longitude > 180 is rejected');
  assert(isValidCoordinate(15.0, -185.0) === false, 'Longitude < -180 is rejected');

  // 3. Null Island & Empty / NaN values
  assert(isValidCoordinate(0, 0) === false, 'Null Island (0,0) is strictly rejected');
  assert(isValidCoordinate(0.00001, -0.00001) === false, 'Micro-epsilon near (0,0) is rejected');
  assert(isValidCoordinate(null, 75.0) === false, 'Null latitude is rejected');
  assert(isValidCoordinate(15.0, undefined) === false, 'Undefined longitude is rejected');
  assert(isValidCoordinate(NaN, 75.0) === false, 'NaN coordinate is rejected');
  assert(isValidCoordinate('invalid_text', 75.0) === false, 'Unparseable string is rejected');
}

// ============================================================================
// SUITE 2: Haversine Distance & Geofence Boundary
// ============================================================================
console.log('\n[Suite 2: Haversine Distance & Geofence Verification]');
{
  // Point A and Point B identical
  const dZero = calculateHaversineDistanceMeters(15.3647, 75.1240, 15.3647, 75.1240);
  assert(Math.round(dZero) === 0, 'Distance between identical points is 0m');

  // Point ~200m away (Within 500m geofence)
  // Latitude offset of ~0.0018 degrees is ~200 meters
  const dNear = calculateHaversineDistanceMeters(15.3647, 75.1240, 15.3665, 75.1240);
  assert(dNear > 150 && dNear < 250, 'Computed distance of ~200m matches expected offset');
  assert(dNear <= 500, 'Point within 200m passes 500m geofence rule');

  // Point ~2000m away (Outside 500m geofence)
  const dFar = calculateHaversineDistanceMeters(15.3647, 75.1240, 15.3850, 75.1240);
  assert(dFar > 1500, 'Computed distance of ~2200m matches expected offset');
  assert(dFar > 500, 'Point at 2.2km correctly fails 500m geofence rule');
}

// ============================================================================
// SUITE 3: Multi-Key Employee Identity Resolution
// ============================================================================
console.log('\n[Suite 3: Multi-Key Employee Identity Resolution]');
{
  const mockTeam: EmployeeProfile[] = [
    {
      id: 'doc_emp_1',
      employeeId: 'APEC-001',
      name: 'Ravi Kumar',
      email: 'ravi.kumar@apec.com',
      role: 'Lead Solar Engineer',
      branch: 'Hubli',
      phone: '+919876543210'
    },
    {
      id: 'doc_emp_2',
      employeeId: 'APEC-002',
      name: 'Priya Sharma',
      email: 'priya.sharma@apec.com',
      role: 'Field Technician',
      branch: 'Vijayawada',
      phone: '9845012345'
    }
  ];

  // 1. Match by employeeId (case insensitive)
  const match1 = resolveEmployeeIdentity({ employeeId: 'apec-001' }, mockTeam);
  assert(match1?.id === 'doc_emp_1', 'Resolves employee correctly by employeeId (case-insensitive)');

  // 2. Match by email (case insensitive, mixed case)
  const match2 = resolveEmployeeIdentity({ email: 'Priya.Sharma@apec.com' }, mockTeam);
  assert(match2?.id === 'doc_emp_2', 'Resolves employee correctly by mixed-case email');

  // 3. Match by userEmail attribute from telemetry payload
  const match3 = resolveEmployeeIdentity({ userEmail: 'ravi.kumar@apec.com' }, mockTeam);
  assert(match3?.id === 'doc_emp_1', 'Resolves employee using userEmail telemetry property');

  // 4. Match by Firestore Document ID
  const match4 = resolveEmployeeIdentity({ userId: 'doc_emp_2' }, mockTeam);
  assert(match4?.id === 'doc_emp_2', 'Resolves employee by Firestore document ID');

  // 5. Match by phone digits
  const match5 = resolveEmployeeIdentity({ phone: '9876543210' }, mockTeam);
  assert(match5?.id === 'doc_emp_1', 'Resolves employee by matching phone number');

  // 6. Unknown employee
  const matchNone = resolveEmployeeIdentity({ email: 'unknown@external.com' }, mockTeam);
  assert(matchNone === null, 'Returns null safely when no profile matches');
}

// ============================================================================
// SUITE 4: Universal Timestamp Parser
// ============================================================================
console.log('\n[Suite 4: Universal Timestamp Parsing]');
{
  // 1. Native Date object
  const d = new Date(baseTime);
  assert(parseTimestamp(d)?.getTime() === baseTime, 'Parses native Date object');

  // 2. Firestore Timestamp mock (with toDate method)
  const mockFirestoreTs = { toDate: () => new Date(baseTime) };
  assert(parseTimestamp(mockFirestoreTs)?.getTime() === baseTime, 'Parses Firestore Timestamp with toDate()');

  // 3. Firestore seconds object
  const mockSecondsTs = { seconds: Math.floor(baseTime / 1000) };
  assert(parseTimestamp(mockSecondsTs)?.getTime() === Math.floor(baseTime / 1000) * 1000, 'Parses Firestore { seconds } representation');

  // 4. ISO String
  const isoStr = '2026-11-30T10:00:00.000Z';
  assert(parseTimestamp(isoStr)?.toISOString() === isoStr, 'Parses ISO-8601 string');

  // 5. Null or invalid
  assert(parseTimestamp(null) === null, 'Safely returns null for null timestamp');
  assert(parseTimestamp('invalid-date') === null, 'Safely returns null for invalid string');
}

// ============================================================================
// SUITE 5: 4-Layer Hybrid Telemetry Aggregator
// ============================================================================
console.log('\n[Suite 5: 4-Layer Hybrid Telemetry Aggregation & Classification]');
{
  const mockTeam: EmployeeProfile[] = [
    {
      id: 'emp_1',
      employeeId: 'APEC-001',
      name: 'Ravi Kumar',
      email: 'ravi@apec.com',
      role: 'Solar Lead',
      branch: 'Hubli'
    },
    {
      id: 'emp_2',
      employeeId: 'APEC-002',
      name: 'Priya Sharma',
      email: 'priya@apec.com',
      role: 'Field Technician',
      branch: 'Hubli'
    },
    {
      id: 'emp_3',
      employeeId: 'APEC-003',
      name: 'Anil Rao',
      email: 'anil@apec.com',
      role: 'Technician',
      branch: 'Koppal'
    }
  ];

  const mockProjects = [
    {
      id: 'proj_hubli_solar',
      name: 'Hubli Solar Station Phase 2',
      latitude: 15.3647,
      longitude: 75.1240,
      status: 'Active'
    }
  ];

  // Employee 1: Clocked in, transmitting LIVE GPS (< 2 min old) inside geofence
  const emp1Telemetry = [
    {
      employeeId: 'APEC-001',
      userEmail: 'ravi@apec.com',
      type: 'telemetry',
      timestamp: new Date(baseTime - 60_000), // 1 min ago
      location: {
        latitude: 15.3650, // ~35m from project
        longitude: 75.1242,
        accuracy: 12
      }
    }
  ];

  const emp1Attendance = [
    {
      employeeId: 'APEC-001',
      date: new Date(baseTime).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }),
      punchIn: new Date(baseTime - 3600_000)
    }
  ];

  // Employee 2: Clocked in, but last fix is 5 minutes old (STALE) & off-site
  const emp2Telemetry = [
    {
      employeeId: 'APEC-002',
      userEmail: 'priya@apec.com',
      type: 'telemetry',
      timestamp: new Date(baseTime - 300_000), // 5 mins ago
      location: {
        latitude: 15.4500, // ~10km away
        longitude: 75.2000,
        accuracy: 25
      }
    }
  ];

  // Employee 3: Has an active GPS_DISABLED interruption event
  const mockIntegrityEvents = [
    {
      id: 'evt_1',
      employeeId: 'APEC-003',
      eventType: 'GPS_DISABLED',
      status: 'OPEN',
      startTime: new Date(baseTime - 600_000).toISOString()
    }
  ];

  const result = aggregateLiveTrackingData({
    teamList: mockTeam,
    projectsList: mockProjects,
    schedulesList: [],
    attendanceList: emp1Attendance,
    telemetryList: [...emp1Telemetry, ...emp2Telemetry],
    heartbeatsMap: {},
    integrityEventsList: mockIntegrityEvents,
    currentTimeMs: baseTime
  });

  const { records, summary } = result;

  assert(records.length === 3, 'All 3 monitored employees are included in aggregated output');
  assert(summary.totalMonitored === 3, 'Summary totalMonitored is 3');

  // Check Employee 1
  const rec1 = records.find(r => r.employeeId === 'APEC-001');
  assert(rec1?.trackingStatus === 'LIVE', 'Employee 1 with recent fix is classified as LIVE');
  assert(rec1?.isClockedIn === true, 'Employee 1 is verified as Clocked In');
  assert(rec1?.isVerifiedOnSite === true, 'Employee 1 at 35m is verified ON-SITE');
  assert(rec1?.hasValidLocation === true, 'Employee 1 has valid location coordinates');

  // Check Employee 2
  const rec2 = records.find(r => r.employeeId === 'APEC-002');
  assert(rec2?.trackingStatus === 'STALE', 'Employee 2 with 5m delay is classified as STALE');
  assert(rec2?.isVerifiedOnSite === false, 'Employee 2 at 10km is verified OFF-SITE');

  // Check Employee 3
  const rec3 = records.find(r => r.employeeId === 'APEC-003');
  assert(rec3?.trackingStatus === 'GPS_DISABLED', 'Employee 3 with open event is classified as GPS_DISABLED');
  assert(rec3?.hasValidLocation === false, 'Employee 3 without fix correctly has hasValidLocation = false');

  // Check Aggregate Counters
  assert(summary.activeTransmissions === 2, 'Active transmissions counts LIVE and STALE clocked-in workers (2)');
  assert(summary.onSiteCount === 1, 'On-site counter equals 1');
  assert(summary.offSiteCount === 1, 'Off-site counter equals 1');
  assert(summary.gpsIssueCount === 1, 'GPS issue counter equals 1');
  assert(summary.validCoordsCount === 2, 'Valid coords count equals 2');
  assert(summary.missingCoordsCount === 1, 'Missing coords count equals 1');
}

// ============================================================================
// SUITE 6: System Diagnostics Payload Export
// ============================================================================
console.log('\n[Suite 6: Diagnostic Export Integrity]');
{
  const rawReport = generateDiagnosticsReport({
    connectionState: 'CONNECTED',
    activeDataSource: 'Real-time Stream',
    latencyMs: 145,
    retryCount: 0,
    lastSyncTime: new Date(baseTime),
    summary: {
      totalMonitored: 10,
      activeTransmissions: 6,
      onSiteCount: 4,
      offSiteCount: 2,
      liveCount: 5,
      staleCount: 1,
      offlineCount: 4,
      gpsIssueCount: 0,
      validCoordsCount: 6,
      missingCoordsCount: 4
    }
  });

  const parsed = JSON.parse(rawReport);
  assert(parsed.connection.state === 'CONNECTED', 'Diagnostic JSON contains connection state');
  assert(parsed.connection.dataSource === 'Real-time Stream', 'Diagnostic JSON contains active data source');
  assert(parsed.metrics.activeTransmissions === 6, 'Diagnostic JSON preserves transmission metrics');
  assert(!rawReport.includes('token') && !rawReport.includes('password'), 'Diagnostic JSON excludes sensitive credentials');
}

console.log('\n✅ ALL LIVE TRACKING & TELEMETRY ENGINE TESTS PASSED SUCCESSFULLY!\n');

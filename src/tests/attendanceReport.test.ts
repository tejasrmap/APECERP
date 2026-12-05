import {
  AttendanceLogInput,
  buildAttendanceCsvContent,
  buildAttendanceReport,
  DEFAULT_REPORT_TIMEZONE,
  filterAttendanceLogs,
  formatLocationInfo,
  formatReportDuration,
  formatReportTime,
} from '../utils/attendanceReportEngine';
import { EmployeeProfile } from '../utils/liveTrackingService';
import {
  buildAttendancePdfFilename,
  prepareValidatedAttendanceReportData,
  renderAttendancePdfToBuffer,
} from '../reports/pdf/services/generateAttendancePDF';
import { validateAttendanceReportData } from '../reports/pdf/data/reportValidation';

let passed = 0;
let failed = 0;

function assert(condition: boolean, name: string) {
  if (condition) {
    console.log(`  ✓ ${name}`);
    passed++;
  } else {
    console.error(`  ✗ FAIL: ${name}`);
    failed++;
  }
}

console.log('--- RUNNING EXECUTIVE ATTENDANCE REPORT UNIT TESTS ---');

const teamFixture: EmployeeProfile[] = [
  {
    id: 'uid-emp-1',
    employeeId: 'APEC-001',
    name: 'Rajesh Kumar Sharma',
    email: 'rajesh.sharma@apecpowersolutions.com',
    department: 'Solar Installation',
    role: 'Lead Field Engineer',
    designation: 'Lead Field Engineer',
    branch: 'Hyderabad North Depot',
  },
  {
    id: 'uid-emp-2',
    employeeId: 'APEC-002',
    name: 'Suneel Kumar Golla',
    email: 'suneel.golla@apecpowersolutions.com',
    department: 'EV Infrastructure',
    role: 'EV / Solar Manager (Operations)',
    designation: 'EV / Solar Manager (Operations)',
    branch: 'Gachibowli Sub-Station',
  },
  {
    id: 'uid-emp-3',
    employeeId: 'APEC-003',
    name: 'Alexandrina Venkatanarasimharajuvaripeta Subramanyam',
    email: 'alexandrina.venkatanarasimharajuvaripeta.ops@apecpowersolutions.com',
    department: 'Grid Maintenance',
    role: 'Senior Technician',
    designation: 'Senior Technician',
    branch: 'Vijayawada Zone',
  },
  {
    id: 'uid-emp-4',
    employeeId: 'APEC-004',
    name: 'Priya Darshini',
    email: 'priya.d@apecpowersolutions.com',
    department: 'Solar Installation',
    role: 'Commissioning Engineer',
    designation: 'Commissioning Engineer',
  },
];

// 1. Formatting helpers & coordinate honesty
const coordsOnlyLoc = formatLocationInfo({
  latitude: 17.4435,
  longitude: 78.3772,
  address: '17.44350, 78.37720',
});
assert(coordsOnlyLoc.coordinatesOnly === true, 'Detects coordinates-only string and avoids treating it as street address');
assert(coordsOnlyLoc.address === null, 'Does not fabricate human address for coordinate-only location');
assert(coordsOnlyLoc.coordinates === '17.443500, 78.377200', 'Formats coordinates cleanly to 6 decimals');
assert(
  Boolean(coordsOnlyLoc.mapUrl && coordsOnlyLoc.mapUrl.includes('17.4435,78.3772')),
  'Builds map link from valid coordinates'
);

const namedLoc = formatLocationInfo({
  latitude: 17.385,
  longitude: 78.4867,
  address: 'Plot 42, Industrial Estate, Madhapur, Hyderabad, Telangana 500081',
});
assert(namedLoc.coordinatesOnly === false, 'Recognizes human-readable address');
assert(
  namedLoc.address === 'Plot 42, Industrial Estate, Madhapur, Hyderabad, Telangana 500081',
  'Preserves long human-readable address without truncation'
);

assert(formatReportDuration(8 * 3600_000 + 15 * 60_000) === '08h 15m', 'Formats duration as 08h 15m');
assert(
  formatReportTime('2026-12-01T04:00:00.000Z', DEFAULT_REPORT_TIMEZONE).toUpperCase().includes('09:30 AM'),
  'Converts UTC timestamp consistently to Asia/Kolkata 09:30 AM'
);

// 2. Single employee, completed session & exact summary reconciliation
const singleCompletedLogs: AttendanceLogInput[] = [
  {
    id: 'l-single-in',
    employeeId: 'APEC-001',
    userName: 'Rajesh Kumar Sharma',
    userEmail: 'rajesh.sharma@apecpowersolutions.com',
    type: 'punch_in',
    timestamp: '2026-12-01T04:00:00.000Z', // 09:30 AM IST
    location: {
      latitude: 17.4435,
      longitude: 78.3772,
      address: 'Hitech City Substation, Hyderabad',
    },
  },
  {
    id: 'l-single-out',
    employeeId: 'APEC-001',
    userName: 'Rajesh Kumar Sharma',
    userEmail: 'rajesh.sharma@apecpowersolutions.com',
    type: 'punch_out',
    timestamp: '2026-12-01T12:15:00.000Z', // 05:45 PM IST
    location: {
      latitude: 17.4436,
      longitude: 78.3773,
      address: 'Hitech City Substation, Hyderabad',
    },
  },
];

const singleFiltered = filterAttendanceLogs({
  logs: singleCompletedLogs,
  teamList: teamFixture,
  startDateStr: '2026-12-01',
  endDateStr: '2026-12-01',
});
const singleReport = buildAttendanceReport({
  filteredLogs: singleFiltered,
  teamList: teamFixture,
  startDateStr: '2026-12-01',
  endDateStr: '2026-12-01',
  nowMs: Date.parse('2026-12-01T13:00:00.000Z'),
});
assert(singleReport.summary.totalRecords === 1, 'Single employee completed session -> totalRecords = 1');
assert(singleReport.summary.uniqueEmployees === 1, 'Single employee -> uniqueEmployees = 1');
assert(singleReport.summary.completedSessions === 1, 'Single completed -> completedSessions = 1');
assert(singleReport.summary.activeSessions === 0, 'Single completed -> activeSessions = 0');
assert(singleReport.summary.attendanceExceptions === 0, 'Clean session -> zero exceptions');
assert(
  singleReport.sessions[0].durationDisplay === '08h 15m',
  'Single completed session calculates 08h 15m duration'
);
assert(
  singleReport.narrative.includes('No data-quality or attendance policy exceptions were detected'),
  'Clean narrative explicitly states no exceptions when exception count is 0'
);

// 3. Multiple legitimate sessions per employee must NOT be flagged as duplicate
const multiLegitLogs: AttendanceLogInput[] = [
  {
    id: 'm1-in',
    employeeId: 'APEC-001',
    type: 'punch_in',
    timestamp: '2026-12-01T03:00:00.000Z', // 08:30 AM IST
    location: { latitude: 17.44, longitude: 78.37, address: 'Site Alpha' },
  },
  {
    id: 'm1-out',
    employeeId: 'APEC-001',
    type: 'punch_out',
    timestamp: '2026-12-01T06:00:00.000Z', // 11:30 AM IST
    location: { latitude: 17.44, longitude: 78.37, address: 'Site Alpha' },
  },
  {
    id: 'm2-in',
    employeeId: 'APEC-001',
    type: 'punch_in',
    timestamp: '2026-12-01T07:30:00.000Z', // 01:00 PM IST (90 min later, legitimate afternoon shift)
    location: { latitude: 17.45, longitude: 78.38, address: 'Site Beta' },
  },
  {
    id: 'm2-out',
    employeeId: 'APEC-001',
    type: 'punch_out',
    timestamp: '2026-12-01T11:30:00.000Z', // 05:00 PM IST
    location: { latitude: 17.45, longitude: 78.38, address: 'Site Beta' },
  },
];

const multiLegitReport = buildAttendanceReport({
  filteredLogs: filterAttendanceLogs({
    logs: multiLegitLogs,
    teamList: teamFixture,
    startDateStr: '2026-12-01',
    endDateStr: '2026-12-01',
  }),
  teamList: teamFixture,
  startDateStr: '2026-12-01',
  endDateStr: '2026-12-01',
  nowMs: Date.parse('2026-12-01T13:00:00.000Z'),
});
assert(multiLegitReport.sessions.length === 2, 'Two legitimate sessions preserved separately');
assert(multiLegitReport.summary.uniqueEmployees === 1, 'Multiple sessions by same employee still count 1 unique employee');
assert(multiLegitReport.summary.multipleSessionEmployees === 1, 'Tracks employees with multiple legitimate sessions');
assert(
  multiLegitReport.summary.attendanceExceptions === 0 && multiLegitReport.auditItems.length === 0,
  'Multiple legitimate sessions are NOT falsely flagged as duplicates or exceptions'
);

// 4. Complex fixture: Active session, Missing punch-out, Duplicate, Short session, Coordinates-only, Displacement review, Multi-dept/site
const complexLogs: AttendanceLogInput[] = [
  // Emp 1: Completed session (Hyderabad Depot via projectName)
  ...singleCompletedLogs.map((l) => ({ ...l, projectName: 'Hitech City Substation' })),
  // Emp 2: Active today (same day as nowMs = 2026-12-01T13:00:00Z, punched in 11:00 AM IST)
  {
    id: 'c-emp2-active',
    userId: 'uid-emp-2',
    employeeId: 'APEC-002',
    userName: 'Suneel Kumar Golla',
    siteName: 'Gachibowli Sub-Station',
    type: 'punch_in',
    timestamp: '2026-12-01T05:30:00.000Z',
    location: { latitude: 17.4401, longitude: 78.3489 }, // coordinates only!
  },
  // Emp 3: Missing punch-out (punched in yesterday 2026-11-30, still open on 2026-12-01, matched via schedulesList)
  {
    id: 'c-emp3-missed',
    employeeId: 'APEC-003',
    userName: 'Alexandrina Venkatanarasimharajuvaripeta Subramanyam',
    userEmail: 'alexandrina.venkatanarasimharajuvaripeta.ops@apecpowersolutions.com',
    type: 'punch_in',
    timestamp: '2026-11-30T04:00:00.000Z',
    location: {
      latitude: 16.5062,
      longitude: 80.648,
      address: 'Vijayawada Industrial Feeder Line Sector 14',
    },
  },
  // Emp 4: Unusually short session (2 minutes) + extreme rapid displacement (> 50km in 2 min) -> Location displacement review + Short session
  {
    id: 'c-emp4-short-in',
    employeeId: 'APEC-004',
    userName: 'Priya Darshini',
    projectName: 'Hyderabad Central Plant',
    type: 'punch_in',
    timestamp: '2026-12-01T04:00:00.000Z',
    location: { latitude: 17.385, longitude: 78.4867, address: 'Hyderabad Central' },
  },
  {
    id: 'c-emp4-short-out',
    employeeId: 'APEC-004',
    userName: 'Priya Darshini',
    projectName: 'Hyderabad Central Plant',
    type: 'punch_out',
    timestamp: '2026-12-01T04:02:00.000Z',
    location: { latitude: 16.5062, longitude: 80.648, address: 'Vijayawada Hub' },
  },
  // Emp 4 duplicate punch_in 2 minutes after previous punch_in -> Potential duplicate
  {
    id: 'c-emp4-dup-in',
    employeeId: 'APEC-004',
    userName: 'Priya Darshini',
    projectName: 'Hyderabad Central Plant',
    type: 'punch_in',
    timestamp: '2026-12-01T04:02:30.000Z',
    location: { latitude: 17.385, longitude: 78.4867, address: 'Hyderabad Central' },
  },
  {
    id: 'c-emp4-dup-out',
    employeeId: 'APEC-004',
    userName: 'Priya Darshini',
    projectName: 'Hyderabad Central Plant',
    type: 'punch_out',
    timestamp: '2026-12-01T09:00:00.000Z',
    location: { latitude: 17.385, longitude: 78.4867, address: 'Hyderabad Central' },
  },
];

const complexSchedules = [
  {
    date: '2026-11-30',
    technicianId: 'uid-emp-3',
    technicianEmail: 'alexandrina.venkatanarasimharajuvaripeta.ops@apecpowersolutions.com',
    projectName: 'Vijayawada Industrial Feeder',
  },
];

const complexFiltered = filterAttendanceLogs({
  logs: complexLogs,
  teamList: teamFixture,
  startDateStr: '2026-11-30',
  endDateStr: '2026-12-01',
});

const complexReport = buildAttendanceReport({
  filteredLogs: complexFiltered,
  teamList: teamFixture,
  schedulesList: complexSchedules,
  startDateStr: '2026-11-30',
  endDateStr: '2026-12-01',
  nowMs: Date.parse('2026-12-01T13:00:00.000Z'),
});

const sumParts =
  complexReport.summary.completedSessions +
  complexReport.summary.activeSessions +
  complexReport.summary.missingPunchOuts +
  complexReport.summary.missingCheckIns;

assert(
  sumParts === complexReport.summary.totalRecords &&
    complexReport.summary.totalRecords === complexReport.sessions.length,
  `Summary reconciliation: completed(${complexReport.summary.completedSessions}) + active(${complexReport.summary.activeSessions}) + missingOut(${complexReport.summary.missingPunchOuts}) + missingIn(${complexReport.summary.missingCheckIns}) === totalRecords(${complexReport.summary.totalRecords}) === sessions.length(${complexReport.sessions.length})`
);
assert(complexReport.summary.uniqueEmployees === 4, 'Identifies 4 unique employees accurately');
assert(complexReport.summary.activeSessions === 1, 'Detects 1 active session');
assert(complexReport.summary.missingPunchOuts === 1, 'Detects 1 missing punch-out from prior day');
assert(complexReport.summary.completedSessions === 3, 'Detects 3 completed sessions');
assert(complexReport.summary.attendanceExceptions >= 1, 'Flags double punch-in exception cleanly');

const activeSession = complexReport.sessions.find((s) => s.status === 'ACTIVE');
assert(
  Boolean(activeSession && activeSession.statusLabel === 'ACTIVE SESSION' && activeSession.statusSubLabel === 'Punch Out Pending'),
  'Active session renders ACTIVE SESSION / Punch Out Pending rather than misleading 0h duration'
);
assert(
  Boolean(activeSession && activeSession.checkInLocation.coordinatesOnly && !activeSession.checkInLocation.address),
  'Active session coordinates-only check-in stays honest (no fabricated address)'
);

const allAuditText = complexReport.auditItems.map((a) => `${a.category} ${a.reason}`).join(' ').toLowerCase();
assert(!allAuditText.includes('fraud') && !allAuditText.includes('misconduct'), 'Audit flags never accuse fraud or misconduct');
assert(allAuditText.includes('POTENTIAL_DUPLICATE'.toLowerCase()), 'Detects POTENTIAL_DUPLICATE double check-in within 5m');
assert(!allAuditText.includes('UNUSUALLY_SHORT_SESSION'.toLowerCase()), 'Short session clutter flags disabled (double punch-in only policy)');
assert(!allAuditText.includes('LOCATION_INCONSISTENCY'.toLowerCase()), 'Location inconsistency clutter flags disabled (double punch-in only policy)');
assert(!allAuditText.includes('INCOMPLETE_SESSION'.toLowerCase()), 'Incomplete session clutter flags disabled (double punch-in only policy)');

assert(complexReport.departmentBreakdown.length === 3, 'Aggregates 3 distinct departments');
assert(complexReport.siteBreakdown.length >= 2, 'Aggregates site breakdown cleanly');

// 5. Employee & Search Filtering + CSV Reconciliation
const emp2Filtered = filterAttendanceLogs({
  logs: complexLogs,
  teamList: teamFixture,
  startDateStr: '2026-11-30',
  endDateStr: '2026-12-01',
  employeeFilter: 'uid-emp-2',
});
const emp2Report = buildAttendanceReport({
  filteredLogs: emp2Filtered,
  teamList: teamFixture,
  startDateStr: '2026-11-30',
  endDateStr: '2026-12-01',
  nowMs: Date.parse('2026-12-01T13:00:00.000Z'),
});
assert(
  emp2Report.summary.totalRecords === 1 &&
    emp2Report.sessions[0].employeeId === 'APEC-002',
  'Employee filter matches selected team member and reconciles summary with register'
);

const searchFiltered = filterAttendanceLogs({
  logs: complexLogs,
  teamList: teamFixture,
  startDateStr: '2026-11-30',
  endDateStr: '2026-12-01',
  searchTerm: 'Vijayawada',
});
assert(searchFiltered.length >= 1, 'Search filter matches site/address terms');

const csv = buildAttendanceCsvContent(complexReport);
const csvLines = csv.split('\n');
assert(
  csvLines.length - 1 === complexReport.sessions.length &&
    csvLines.length - 1 === complexReport.summary.totalRecords,
  `CSV export row count (${csvLines.length - 1}) reconciles identically with register (${complexReport.sessions.length}) and executive summary (${complexReport.summary.totalRecords})`
);
assert(
  csv.includes('ACTIVE SESSION') && csv.includes('Punch Out Pending'),
  'CSV preserves ACTIVE SESSION / Punch Out Pending parity with report & PDF'
);

// 6. Duration analysis, department exceptions, and factual observations
assert(
  complexReport.durationAnalysis.validCompletedCount === 3 &&
    complexReport.durationAnalysis.excludedCount === 2,
  'Working duration analysis strictly includes 3 completed sessions and excludes 2 active/missing sessions'
);
assert(
  complexReport.durationAnalysis.longestSessionDisplay === '08h 15m' &&
    complexReport.durationAnalysis.shortestValidSessionDisplay === '00h 02m',
  'Duration analysis tracks longest and shortest valid completed sessions accurately'
);
const totalDeptExceptions = complexReport.departmentBreakdown.reduce((a, d) => a + d.exceptions, 0);
const totalDeptSessions = complexReport.departmentBreakdown.reduce((a, d) => a + d.sessions, 0);
assert(
  totalDeptExceptions === complexReport.summary.attendanceExceptions &&
    totalDeptSessions === complexReport.summary.totalRecords,
  'Department table totals (sessions & exceptions) reconcile 100% with Executive Summary'
);
assert(
  complexReport.keyObservations.length >= 4 &&
    complexReport.keyObservations.some((o) => o.includes('missing punch-out') || o.includes('lack a recorded punch-out')),
  'Key factual observations are generated strictly from filtered metrics'
);

// 7. Large dataset scale test (110 completed sessions across 10 employees over 11 days)
const largeTeam: EmployeeProfile[] = Array.from({ length: 10 }, (_, idx) => ({
  id: `lt-${idx + 1}`,
  employeeId: `APEC-L${String(idx + 1).padStart(2, '0')}`,
  name: `Technician ${idx + 1}`,
  email: `tech${idx + 1}@apecpowersolutions.com`,
  department: idx % 2 === 0 ? 'Solar Installation' : 'EV Infrastructure',
  designation: 'Field Engineer',
}));
const largeLogs: AttendanceLogInput[] = [];
for (let d = 1; d <= 11; d++) {
  const dayStr = `2026-11-${String(d).padStart(2, '0')}`;
  largeTeam.forEach((emp, eIdx) => {
    largeLogs.push({
      id: `lg-${d}-${eIdx}-in`,
      employeeId: emp.employeeId,
      projectName: eIdx % 2 === 0 ? 'Hyderabad Solar Plant' : 'Vijayawada EV Hub',
      type: 'punch_in',
      timestamp: `${dayStr}T03:30:00.000Z`,
      location: { latitude: 17.4 + eIdx * 0.01, longitude: 78.4 + eIdx * 0.01, address: `Site Sector ${eIdx + 1}` },
    });
    largeLogs.push({
      id: `lg-${d}-${eIdx}-out`,
      employeeId: emp.employeeId,
      projectName: eIdx % 2 === 0 ? 'Hyderabad Solar Plant' : 'Vijayawada EV Hub',
      type: 'punch_out',
      timestamp: `${dayStr}T11:30:00.000Z`,
      location: { latitude: 17.4 + eIdx * 0.01, longitude: 78.4 + eIdx * 0.01, address: `Site Sector ${eIdx + 1}` },
    });
  });
}
const largeFiltered = filterAttendanceLogs({
  logs: largeLogs,
  teamList: largeTeam,
  startDateStr: '2026-11-01',
  endDateStr: '2026-11-11',
});
const largeReport = buildAttendanceReport({
  filteredLogs: largeFiltered,
  teamList: largeTeam,
  startDateStr: '2026-11-01',
  endDateStr: '2026-11-11',
  nowMs: Date.parse('2026-11-12T10:00:00.000Z'),
});
const largeCsvRows = buildAttendanceCsvContent(largeReport).split('\n').length - 1;
assert(
  largeReport.summary.totalRecords === 110 &&
    largeReport.sessions.length === 110 &&
    largeCsvRows === 110 &&
    largeReport.durationAnalysis.totalRecordedDisplay === '880h 00m',
  '110-record multi-page report reconciles summary, register, CSV, and total working duration (880h 00m)'
);

// 8. Empty report behavior
const emptyReport = buildAttendanceReport({
  filteredLogs: [],
  teamList: teamFixture,
  startDateStr: '2026-12-01',
  endDateStr: '2026-12-01',
});
assert(emptyReport.summary.totalRecords === 0, 'Empty report totalRecords === 0');
assert(emptyReport.summary.uniqueEmployees === 0, 'Empty report uniqueEmployees === 0');
assert(emptyReport.keyObservations.length === 0, 'Empty report does not fabricate observations');
assert(
  emptyReport.narrative.includes('No attendance records matched'),
  'Empty report narrative explains zero matching records cleanly'
);

// 9. Programmatic PDF Data Contract, Validation, Filename & Binary Rendering
async function runPdfEngineTests() {
  assert(
    buildAttendancePdfFilename('2026-12-01', '2026-12-01') === 'APEC_Attendance_Report_2026-12-01.pdf',
    'Single-day executive PDF filename omits redundant end date'
  );
  assert(
    buildAttendancePdfFilename('2026-11-29', '2026-12-01') ===
      'APEC_Attendance_Report_2026-11-29_to_YYYY-MM-DD.pdf'.replace('YYYY-MM-DD', '2026-12-01'),
    'Range executive PDF filename uses _to_ format'
  );
  assert(
    buildAttendancePdfFilename('2026-11-29', '2026-12-01', 'register_only') ===
      'APEC_Attendance_Register_2026-11-29_to_2026-12-01.pdf',
    'Register-only PDF uses dedicated filename prefix'
  );

  const complexPdfData = prepareValidatedAttendanceReportData({
    report: complexReport,
    employeeFilterId: 'All',
    employeeFilterLabel: 'All Employees',
    searchTerm: '',
    generatedAt: new Date('2026-12-01T13:00:00.000Z'),
  });
  assert(
    complexPdfData.analytics.sites.reduce((a, s) => a + s.exceptions, 0) ===
      complexPdfData.summary.exceptions,
    'Site summary exceptions reconcile 100% with Executive Summary exceptions'
  );
  assert(
    validateAttendanceReportData({
      ...complexPdfData,
      summary: { ...complexPdfData.summary, totalRecords: 999 },
    }).valid === false,
    'Validation rejects mismatched summary vs register counts'
  );

  const singlePdfData = prepareValidatedAttendanceReportData({
    report: singleReport,
    employeeFilterId: 'All',
    employeeFilterLabel: 'All Employees',
    searchTerm: '',
    generatedAt: new Date('2026-12-01T13:00:00.000Z'),
  });
  const largePdfData = prepareValidatedAttendanceReportData({
    report: largeReport,
    employeeFilterId: 'All',
    employeeFilterLabel: 'All Employees',
    searchTerm: '',
    generatedAt: new Date('2026-11-12T10:00:00.000Z'),
  });
  const emptyPdfData = prepareValidatedAttendanceReportData({
    report: emptyReport,
    employeeFilterId: 'All',
    employeeFilterLabel: 'All Employees',
    searchTerm: '',
    generatedAt: new Date('2026-12-01T13:00:00.000Z'),
  });

  const singleBuf = await renderAttendancePdfToBuffer(singlePdfData, 'executive');
  const complexBuf = await renderAttendancePdfToBuffer(complexPdfData, 'executive');
  const registerBuf = await renderAttendancePdfToBuffer(complexPdfData, 'register_only');
  const largeBuf = await renderAttendancePdfToBuffer(largePdfData, 'executive');
  const emptyBuf = await renderAttendancePdfToBuffer(emptyPdfData, 'executive');

  assert(
    singleBuf.subarray(0, 5).toString('ascii') === '%PDF-' && singleBuf.length > 1500,
    `Single-record programmatic PDF renders valid binary PDF (${singleBuf.length} bytes)`
  );
  assert(
    complexBuf.subarray(0, 5).toString('ascii') === '%PDF-' && complexBuf.length > 2000,
    `Complex executive PDF renders valid binary PDF (${complexBuf.length} bytes)`
  );
  assert(
    registerBuf.subarray(0, 5).toString('ascii') === '%PDF-' && registerBuf.length > 1500,
    `Register-only mode renders valid standalone PDF (${registerBuf.length} bytes)`
  );
  assert(
    largeBuf.subarray(0, 5).toString('ascii') === '%PDF-' && largeBuf.length > 5000,
    `110-record multi-page programmatic PDF renders valid binary PDF (${largeBuf.length} bytes)`
  );
  assert(
    emptyBuf.subarray(0, 5).toString('ascii') === '%PDF-' && emptyBuf.length > 1200,
    `Empty dataset programmatic PDF renders valid binary PDF (${emptyBuf.length} bytes)`
  );

  console.log(`\nRESULTS: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

runPdfEngineTests().catch((err) => {
  console.error('PDF engine test suite error:', err);
  process.exit(1);
});

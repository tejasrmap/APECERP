import { isEmployeeActiveForScheduling } from '../utils/employeeFilter';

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

console.log('--- RUNNING SCHEDULING EMPLOYEE FILTER UNIT TESTS ---');

assert(
  isEmployeeActiveForScheduling({ id: '1', name: 'Active Tech', status: 'Active' }) === true,
  'Active employee is eligible for scheduling'
);
assert(
  isEmployeeActiveForScheduling({ id: '2', name: 'Site Tech', status: 'Site Visit' }) === true,
  'Site Visit employee is eligible for scheduling'
);
assert(
  isEmployeeActiveForScheduling({ id: '3', name: 'Leave Tech', status: 'On Leave' }) === true,
  'On Leave employee remains visible in scheduling (shown as On Leave)'
);
assert(
  isEmployeeActiveForScheduling({ id: '4', name: 'Default Tech' }) === true,
  'Employee with unset status is eligible for scheduling'
);

// Terminated exclusions
assert(
  isEmployeeActiveForScheduling({ id: '5', name: 'T1', terminated: true, status: 'Active' }) === false,
  'Excludes employee with terminated: true'
);
assert(
  isEmployeeActiveForScheduling({ id: '6', name: 'T2', isTerminated: true }) === false,
  'Excludes employee with isTerminated: true'
);
assert(
  isEmployeeActiveForScheduling({ id: '7', name: 'T3', terminationDate: '2026-11-28' }) === false,
  'Excludes employee with non-empty terminationDate'
);
assert(
  isEmployeeActiveForScheduling({ id: '8', name: 'T4', terminated: false, terminationDate: '', status: 'Active' }) === true,
  'Allows employee with terminated: false and empty terminationDate'
);
assert(
  isEmployeeActiveForScheduling({ id: '9', name: 'T5', status: 'Terminated' }) === false,
  'Excludes employee with status Terminated'
);

// Removed / deleted / revoked exclusions
assert(
  isEmployeeActiveForScheduling({ id: '10', name: 'R1', removed: true }) === false,
  'Excludes employee with removed: true'
);
assert(
  isEmployeeActiveForScheduling({ id: '11', name: 'R2', isRemoved: true }) === false,
  'Excludes employee with isRemoved: true'
);
assert(
  isEmployeeActiveForScheduling({ id: '12', name: 'R3', deleted: true }) === false,
  'Excludes employee with deleted: true'
);
assert(
  isEmployeeActiveForScheduling({ id: '13', name: 'R4', isDeleted: true }) === false,
  'Excludes employee with isDeleted: true'
);
assert(
  isEmployeeActiveForScheduling({ id: '14', name: 'R5', deletedAt: '2026-11-30T10:00:00Z' }) === false,
  'Excludes employee with deletedAt timestamp'
);
assert(
  isEmployeeActiveForScheduling({ id: '15', name: 'R6', removedAt: '2026-11-30T10:00:00Z' }) === false,
  'Excludes employee with removedAt timestamp'
);
assert(
  isEmployeeActiveForScheduling({ id: '16', name: 'R7', accessRevoked: true }) === false,
  'Excludes employee with accessRevoked: true'
);
assert(
  isEmployeeActiveForScheduling({ id: '17', name: 'R8', isAccessRevoked: true }) === false,
  'Excludes employee with isAccessRevoked: true'
);
assert(
  isEmployeeActiveForScheduling({ id: '18', name: 'R9', status: 'Inactive' }) === false,
  'Excludes employee with status Inactive'
);
assert(
  isEmployeeActiveForScheduling({ id: '19', name: 'R10', status: 'Removed' }) === false,
  'Excludes employee with status Removed'
);
assert(
  isEmployeeActiveForScheduling(null) === false,
  'Safely handles null employee record'
);

console.log(`\n--- SCHEDULING FILTER TESTS FINISHED: ${passed} passed, ${failed} failed ---`);
if (failed > 0) {
  process.exit(1);
}

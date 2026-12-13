import test from 'node:test';
import assert from 'node:assert/strict';
import {
  countUniqueStaffPerShift,
  isValidAssignmentDate,
  sharesScheduledDate,
  shiftsOverlap,
  validateAssignmentPayload,
} from '../utils/shiftAssignmentRules.js';

test('validates real calendar dates in YYYY-MM-DD format', () => {
  assert.equal(isValidAssignmentDate('2024-02-29'), true);
  assert.equal(isValidAssignmentDate('2025-02-29'), false);
  assert.equal(isValidAssignmentDate('2025-2-09'), false);
});

test('detects a shared working date within inclusive assignment periods', () => {
  assert.equal(
    sharesScheduledDate(
      new Date('2025-01-06T00:00:00.000Z'),
      new Date('2025-01-06T00:00:00.000Z'),
      ['Monday'],
      new Date('2025-01-06T00:00:00.000Z'),
      null,
      ['Monday', 'Friday']
    ),
    true
  );
  assert.equal(
    sharesScheduledDate(
      new Date('2025-01-06T00:00:00.000Z'),
      new Date('2025-01-06T00:00:00.000Z'),
      ['Monday'],
      new Date('2025-01-07T00:00:00.000Z'),
      null,
      ['Monday']
    ),
    false
  );
});

test('detects overlapping Ethiopian-clock shifts including wraparound', () => {
  assert.equal(shiftsOverlap({ startTime: '11:00', endTime: '1:00' }, { startTime: '12:30', endTime: '2:00' }), true);
  assert.equal(shiftsOverlap({ startTime: '2:00', endTime: '4:00' }, { startTime: '4:00', endTime: '5:00' }), false);
});

test('validates assignment fields and date ordering', () => {
  const validPayload = {
    staffId: 'staff-1',
    shiftId: 'shift-1',
    startDate: '2025-01-06',
    endDate: null,
    workingDays: ['Monday'],
    assignmentType: 'Regular',
    notes: '',
  };
  assert.equal(validateAssignmentPayload(validPayload), null);
  assert.match(validateAssignmentPayload({ ...validPayload, endDate: '2025-01-05' }), /on or after/);
  assert.match(validateAssignmentPayload({ ...validPayload, workingDays: ['Funday'] }), /working day/);
});

test('counts distinct assigned staff when a schedule is split into multiple records', () => {
  const counts = countUniqueStaffPerShift([
    { shiftId: 'shift-1', staff: 'staff-1' },
    { shiftId: 'shift-1', staff: 'staff-1' },
    { shiftId: 'shift-1', staff: 'staff-2' },
    { shiftId: 'shift-2', staff: 'staff-1' },
  ]);
  assert.equal(counts.get('shift-1'), 2);
  assert.equal(counts.get('shift-2'), 1);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildShiftChangeSegments,
  validateShiftRequestPayload,
} from '../utils/shiftRequestRules.js';

const assignment = {
  shiftId: 'shift-current',
  startDate: new Date('2026-01-05T00:00:00.000Z'),
  endDate: new Date('2026-02-01T00:00:00.000Z'),
  workingDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
  assignmentType: 'Regular',
  notes: '',
};

test('validates shift request type, date range, working days, and swap partner', () => {
  const valid = {
    requestType: 'Shift Change',
    currentAssignmentId: 'assignment-1',
    requestedShiftId: 'shift-2',
    effectiveDate: '2026-01-12',
    endDate: '2026-01-30',
    workingDays: ['Monday', 'Wednesday'],
    reason: 'Clinic coverage change',
  };
  assert.equal(validateShiftRequestPayload(valid), null);
  assert.match(validateShiftRequestPayload({ ...valid, endDate: '2026-01-11' }), /on or after/);
  assert.match(validateShiftRequestPayload({ ...valid, workingDays: ['Monday', 'Monday'] }), /without duplicates/);
  assert.match(validateShiftRequestPayload({ ...valid, requestType: 'Shift Swap' }), /swap partner/);
  assert.equal(validateShiftRequestPayload({
    ...valid,
    requestType: 'Shift Swap',
    requestedShiftId: '',
    swapPartnerAssignmentId: 'assignment-2',
  }), null);
});

test('splits a temporary shift change and preserves the original recurring schedule', () => {
  const result = buildShiftChangeSegments({
    assignment,
    targetShiftId: 'shift-requested',
    startDate: '2026-01-12',
    endDate: '2026-01-25',
    workingDays: ['Monday', 'Wednesday'],
  });

  assert.equal(result.error, null);
  assert.equal(result.segments.length, 4);
  assert.deepEqual(result.segments.map((segment) => ({
    shiftId: segment.shiftId,
    start: segment.startDate.toISOString().slice(0, 10),
    end: segment.endDate?.toISOString().slice(0, 10),
    days: segment.workingDays,
  })), [
    { shiftId: 'shift-current', start: '2026-01-05', end: '2026-02-01', days: ['Tuesday', 'Thursday', 'Friday'] },
    { shiftId: 'shift-current', start: '2026-01-05', end: '2026-01-11', days: ['Monday', 'Wednesday'] },
    { shiftId: 'shift-requested', start: '2026-01-12', end: '2026-01-25', days: ['Monday', 'Wednesday'] },
    { shiftId: 'shift-current', start: '2026-01-26', end: '2026-02-01', days: ['Monday', 'Wednesday'] },
  ]);
});

test('rejects request ranges that extend beyond the current assignment', () => {
  const result = buildShiftChangeSegments({
    assignment,
    targetShiftId: 'shift-requested',
    startDate: '2026-01-12',
    endDate: '2026-02-02',
    workingDays: ['Monday'],
  });
  assert.match(result.error, /extends beyond/);
});

test('rejects a date range with no occurrence of its selected working day', () => {
  const result = buildShiftChangeSegments({
    assignment,
    targetShiftId: 'shift-requested',
    startDate: '2026-01-05',
    endDate: '2026-01-06',
    workingDays: ['Wednesday'],
  });
  assert.match(result.error, /No selected working day occurs/);
});

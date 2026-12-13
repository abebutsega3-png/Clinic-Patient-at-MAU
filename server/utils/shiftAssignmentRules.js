const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const WEEKDAY_NUMBERS = new Map(WEEKDAYS.map((day, index) => [day, index]));
const VALID_ASSIGNMENT_TYPES = new Set(['Regular', 'Temporary']);

export const isValidAssignmentDate = (value) => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

const toUtcDate = (value) => {
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  date.setUTCHours(0, 0, 0, 0);
  return date;
};

export const sharesScheduledDate = (
  firstStart,
  firstEnd,
  firstWorkingDays,
  secondStart,
  secondEnd,
  secondWorkingDays
) => {
  const starts = [toUtcDate(firstStart), toUtcDate(secondStart)];
  if (starts.some((date) => !date)) return false;

  const start = new Date(Math.max(starts[0].getTime(), starts[1].getTime()));
  const ends = [firstEnd, secondEnd]
    .filter((date) => date != null)
    .map(toUtcDate);
  if (ends.some((date) => !date)) return false;

  const end = ends.length
    ? new Date(Math.min(...ends.map((date) => date.getTime())))
    : null;
  if (end && end < start) return false;

  const sharedDays = new Set(
    (Array.isArray(firstWorkingDays) ? firstWorkingDays : [])
      .filter((day) => WEEKDAY_NUMBERS.has(day))
  );
  const hasSharedDay = (Array.isArray(secondWorkingDays) ? secondWorkingDays : [])
    .some((day) => sharedDays.has(day));
  if (!hasSharedDay) return false;

  for (let offset = 0; offset < 7; offset += 1) {
    const date = new Date(start);
    date.setUTCDate(date.getUTCDate() + offset);
    if (end && date > end) return false;
    const mondayBasedDay = (date.getUTCDay() + 6) % 7;
    if (sharedDays.has(WEEKDAYS[mondayBasedDay])) return true;
  }
  return Boolean(end && end.getTime() - start.getTime() >= 6 * 24 * 60 * 60 * 1000);
};

const toEthiopianClockMinutes = (value) => {
  if (typeof value !== 'string') return null;
  const match = /^([1-9]|1[0-2]):([0-5]\d)$/.exec(value.trim());
  if (!match) return null;
  return (Number(match[1]) % 12) * 60 + Number(match[2]);
};

const shiftIntervals = (shift) => {
  const start = toEthiopianClockMinutes(shift?.startTime);
  const end = toEthiopianClockMinutes(shift?.endTime);
  if (start === null || end === null || start === end) return null;

  const endOnClock = end <= start ? end + 12 * 60 : end;
  return endOnClock <= 12 * 60
    ? [[start, endOnClock]]
    : [[start, 12 * 60], [0, endOnClock - 12 * 60]];
};

export const shiftsOverlap = (first, second) => {
  const firstIntervals = shiftIntervals(first);
  const secondIntervals = shiftIntervals(second);
  if (!firstIntervals || !secondIntervals) return true;

  return firstIntervals.some(([firstStart, firstEnd]) =>
    secondIntervals.some(([secondStart, secondEnd]) =>
      firstStart < secondEnd && secondStart < firstEnd
    )
  );
};

export const countUniqueStaffPerShift = (assignments) => {
  const staffByShift = new Map();
  for (const assignment of Array.isArray(assignments) ? assignments : []) {
    const shiftId = String(assignment?.shiftId || '').trim();
    const staffId = String(assignment?.staff || assignment?.staffId || '').trim();
    if (!shiftId || !staffId) continue;
    if (!staffByShift.has(shiftId)) staffByShift.set(shiftId, new Set());
    staffByShift.get(shiftId).add(staffId);
  }
  return new Map(
    [...staffByShift.entries()].map(([shiftId, staffIds]) => [shiftId, staffIds.size])
  );
};

export const validateAssignmentPayload = (payload) => {
  const body = payload && typeof payload === 'object' ? payload : {};
  if (typeof body.staffId !== 'string' || !body.staffId.trim() || body.staffId.trim().length > 128) {
    return 'Select a valid staff member.';
  }
  if (typeof body.shiftId !== 'string' || !body.shiftId.trim() || body.shiftId.trim().length > 128) {
    return 'Select a valid shift.';
  }
  if (!isValidAssignmentDate(body.startDate)) {
    return 'Start date must use YYYY-MM-DD format.';
  }
  if (body.endDate != null && body.endDate !== '') {
    if (!isValidAssignmentDate(body.endDate)) {
      return 'End date must use YYYY-MM-DD format.';
    }
    if (body.endDate < body.startDate) {
      return 'End date must be on or after the start date.';
    }
  }
  if (
    !Array.isArray(body.workingDays) ||
    body.workingDays.length === 0 ||
    body.workingDays.some((day) => !WEEKDAY_NUMBERS.has(day))
  ) {
    return 'Select at least one valid working day.';
  }
  if (body.assignmentType != null && !VALID_ASSIGNMENT_TYPES.has(body.assignmentType)) {
    return 'Assignment type must be Regular or Temporary.';
  }
  if (body.notes != null && (typeof body.notes !== 'string' || body.notes.length > 1000)) {
    return 'Notes must be 1000 characters or fewer.';
  }
  return null;
};

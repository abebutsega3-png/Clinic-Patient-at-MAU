import { isValidAssignmentDate } from './shiftAssignmentRules.js';

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const WEEKDAY_SET = new Set(WEEKDAYS);

const asDate = (value) => {
  if (value instanceof Date) {
    if (!Number.isFinite(value.getTime())) return null;
    const date = new Date(value.getTime());
    date.setUTCHours(0, 0, 0, 0);
    return date;
  }
  if (typeof value !== 'string' || !isValidAssignmentDate(value)) return null;
  return new Date(`${value}T00:00:00.000Z`);
};

const sortedDays = (days) =>
  WEEKDAYS.filter((day) => days.includes(day));

const hasScheduledDay = (startDate, endDate, workingDays) => {
  for (let offset = 0; offset < 7; offset += 1) {
    const date = new Date(startDate);
    date.setUTCDate(date.getUTCDate() + offset);
    if (endDate && date > endDate) return false;
    const mondayBasedDay = (date.getUTCDay() + 6) % 7;
    if (workingDays.includes(WEEKDAYS[mondayBasedDay])) return true;
  }
  return false;
};

export const validateShiftRequestPayload = (payload) => {
  const body = payload && typeof payload === 'object' ? payload : {};
  if (!['Shift Change', 'Shift Swap'].includes(body.requestType)) {
    return 'Select Shift Change or Shift Swap.';
  }
  if (typeof body.currentAssignmentId !== 'string' || !body.currentAssignmentId.trim()) {
    return 'Select your current shift assignment.';
  }
  if (
    body.requestType === 'Shift Change' &&
    (typeof body.requestedShiftId !== 'string' || !body.requestedShiftId.trim())
  ) {
    return 'Select a requested shift.';
  }
  if (!isValidAssignmentDate(body.effectiveDate)) {
    return 'Start date must use YYYY-MM-DD format.';
  }
  if (body.endDate != null && body.endDate !== '') {
    if (!isValidAssignmentDate(body.endDate)) {
      return 'End date must use YYYY-MM-DD format.';
    }
    if (body.endDate < body.effectiveDate) {
      return 'End date must be on or after the start date.';
    }
  }
  if (
    !Array.isArray(body.workingDays) ||
    body.workingDays.length === 0 ||
    body.workingDays.some((day) => !WEEKDAY_SET.has(day)) ||
    new Set(body.workingDays).size !== body.workingDays.length
  ) {
    return 'Select at least one valid working day without duplicates.';
  }
  if (body.requestType === 'Shift Swap') {
    if (typeof body.swapPartnerAssignmentId !== 'string' || !body.swapPartnerAssignmentId.trim()) {
      return 'Select a swap partner assignment.';
    }
  }
  if (typeof body.reason !== 'string' || !body.reason.trim() || body.reason.trim().length > 1000) {
    return 'Enter a reason of 1000 characters or fewer.';
  }
  return null;
};

export const buildShiftChangeSegments = ({
  assignment,
  targetShiftId,
  startDate,
  endDate,
  workingDays,
}) => {
  const originalStart = asDate(assignment?.startDate);
  const requestStart = asDate(startDate);
  const originalEnd = assignment?.endDate ? asDate(assignment.endDate) : null;
  const requestedEnd = endDate ? asDate(endDate) : originalEnd;
  const originalDays = Array.isArray(assignment?.workingDays)
    ? assignment.workingDays.filter((day) => WEEKDAY_SET.has(day))
    : [];
  const changedDays = Array.isArray(workingDays)
    ? sortedDays([...new Set(workingDays.filter((day) => WEEKDAY_SET.has(day)))])
    : [];

  if (!originalStart || !requestStart) {
    return { error: 'The current or requested start date is invalid.', segments: [] };
  }
  if (requestStart < originalStart) {
    return { error: 'The requested start date is before the current assignment.', segments: [] };
  }
  if (originalEnd && requestStart > originalEnd) {
    return { error: 'The requested date is after the current assignment ends.', segments: [] };
  }
  if (endDate && (!requestedEnd || requestedEnd < requestStart)) {
    return { error: 'The requested end date is invalid.', segments: [] };
  }
  if (originalEnd && requestedEnd && requestedEnd > originalEnd) {
    return { error: 'The requested end date extends beyond the current assignment.', segments: [] };
  }
  if (!changedDays.length || changedDays.some((day) => !originalDays.includes(day))) {
    return { error: 'Requested working days must belong to the current assignment.', segments: [] };
  }
  if (!hasScheduledDay(requestStart, requestedEnd, changedDays)) {
    return { error: 'No selected working day occurs within the requested date range.', segments: [] };
  }

  const unchangedDays = sortedDays(originalDays.filter((day) => !changedDays.includes(day)));
  const segments = [];
  const addSegment = (shiftId, from, through, days) => {
    if (!days.length || (through && through < from)) return;
    segments.push({
      shiftId,
      startDate: from,
      endDate: through,
      workingDays: days,
      assignmentType: assignment.assignmentType || 'Regular',
      notes: assignment.notes || '',
    });
  };

  if (unchangedDays.length) {
    addSegment(assignment.shiftId, originalStart, originalEnd, unchangedDays);
  }

  const dayBeforeRequest = new Date(requestStart);
  dayBeforeRequest.setUTCDate(dayBeforeRequest.getUTCDate() - 1);
  const beforeDays = changedDays.filter((day) => originalDays.includes(day));
  if (dayBeforeRequest >= originalStart) {
    addSegment(assignment.shiftId, originalStart, dayBeforeRequest, beforeDays);
  }

  addSegment(targetShiftId, requestStart, requestedEnd, changedDays);

  if (requestedEnd && (!originalEnd || requestedEnd < originalEnd)) {
    const dayAfterRequest = new Date(requestedEnd);
    dayAfterRequest.setUTCDate(dayAfterRequest.getUTCDate() + 1);
    addSegment(assignment.shiftId, dayAfterRequest, originalEnd, beforeDays);
  }

  return { error: null, segments };
};

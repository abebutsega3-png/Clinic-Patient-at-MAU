import prisma from '../db/db.js';

const userSelect = {
  id: true,
  name: true,
  username: true,
  position: true,
  role: true,
  roles: true,
  activeRole: true,
  department: true,
};

const roleName = (user) =>
  String(user?.position || user?.activeRole || user?.role || user?.roles?.[0] || '—').trim();

const userLabel = (user, fallback = '—') => ({
  id: String(user?.id || ''),
  name: user?.name || user?.username || fallback,
  role: roleName(user),
  assignedRoom: String(user?.department || '').trim() || 'Room not assigned',
});

const isoTimestamp = (value) => {
  if (!value) return '';
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) ? parsed.toISOString() : '';
};

const dateKey = (value) => {
  if (!value) return '';
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) ? parsed.toISOString().slice(0, 10) : '';
};

const asSnapshot = (assignment) => ({
  staff: String(assignment.staff || ''),
  shift: String(assignment.shiftId || ''),
  departmentName: assignment.departmentName || '',
  startDate: assignment.startDate,
  endDate: assignment.endDate,
  workingDays: Array.isArray(assignment.workingDays) ? assignment.workingDays : [],
  assignmentType: assignment.assignmentType || 'Regular',
  notes: assignment.notes || '',
  status: assignment.status || 'Active',
});

const shiftSnapshot = (shift) => ({
  shiftId: shift.shiftId,
  shiftName: shift.shiftName,
  startTime: shift.startTime,
  endTime: shift.endTime,
  workingDays: Array.isArray(shift.workingDays) ? shift.workingDays : [],
  description: shift.description || '',
  status: shift.status,
});

const normalizeShift = (shift) => shift
  ? {
      id: String(shift.id || ''),
      name: shift.name || shift.shiftName || '—',
      startTime: shift.startTime || '—',
      endTime: shift.endTime || '—',
      workingDays: Array.isArray(shift.workingDays) ? shift.workingDays : [],
    }
  : null;

const eventRow = ({
  id,
  timestamp,
  action,
  staff = null,
  previousStaff = null,
  swapPartner = null,
  shift = null,
  currentShift = null,
  requestedShift = null,
  startDate = '',
  endDate = '',
  workingDays = [],
  actor = null,
  reason = '',
  note = '',
  status = 'Completed',
  requestNumber = '',
}) => ({
  id,
  timestamp: isoTimestamp(timestamp),
  action,
  staff,
  previousStaff,
  swapPartner,
  shift,
  currentShift,
  requestedShift,
  startDate: dateKey(startDate),
  endDate: dateKey(endDate),
  workingDays: Array.isArray(workingDays) ? workingDays : [],
  actor,
  reason: String(reason || '').trim() || '—',
  note: String(note || '').trim() || '—',
  status,
  requestNumber,
});

const actionLabel = {
  created: 'Shift Assigned',
  reassigned: 'Shift Reassigned',
  updated: 'Shift Updated',
  cancelled: 'Shift Updated',
};

const shiftUser = (id, users, fallback = '—') =>
  userLabel(users.get(String(id || '')), fallback);

export const getShiftManagementHistory = async (req, res) => {
  try {
    const [shifts, assignments, requests] = await Promise.all([
      prisma.shift.findMany({
        include: {
          createdByUser: { select: userSelect },
          updatedByUser: { select: userSelect },
        },
      }),
      prisma.shiftAssignment.findMany(),
      prisma.shiftRequest.findMany({
        where: { status: { in: ['Approved', 'Rejected'] } },
        include: {
          requester: { select: userSelect },
          swapPartner: { select: userSelect },
          reviewer: { select: userSelect },
          currentShift: true,
          requestedShift: true,
          swapPartnerShift: true,
        },
      }),
    ]);

    const shiftById = new Map(shifts.map((shift) => [String(shift.id), shift]));
    const userIds = new Set();
    shifts.forEach((shift) => {
      userIds.add(String(shift.createdBy || ''));
      userIds.add(String(shift.updatedBy || ''));
    });
    assignments.forEach((assignment) => {
      userIds.add(String(assignment.staff || ''));
      userIds.add(String(assignment.assignedBy || ''));
      userIds.add(String(assignment.updatedBy || ''));
      (Array.isArray(assignment.history) ? assignment.history : []).forEach((item) => {
        userIds.add(String(item?.changedBy || ''));
        userIds.add(String(item?.snapshot?.staff || ''));
        userIds.add(String(item?.stateSnapshot?.staff || ''));
      });
    });
    requests.forEach((request) => {
      userIds.add(String(request.requesterUserId || ''));
      userIds.add(String(request.swapPartnerUserId || ''));
      userIds.add(String(request.reviewedById || ''));
      (Array.isArray(request.history) ? request.history : []).forEach((item) => {
        userIds.add(String(item?.changedBy || ''));
      });
    });
    userIds.delete('');

    const users = userIds.size
      ? await prisma.user.findMany({ where: { id: { in: [...userIds] } }, select: userSelect })
      : [];
    const usersById = new Map(users.map((user) => [String(user.id), user]));
    const rows = [];

    for (const shift of shifts) {
      const shiftHistory = Array.isArray(shift.history) ? shift.history : [];
      const history = shiftHistory.length
        ? shiftHistory
        : [{
            action: 'created',
            changedBy: shift.createdBy,
            changedAt: shift.createdAt,
            snapshot: shiftSnapshot(shift),
          }, ...(shift.updatedAt > shift.createdAt ? [{
            action: 'updated',
            changedBy: shift.updatedBy,
            changedAt: shift.updatedAt,
            snapshot: shiftSnapshot(shift),
          }] : [])];

      history.forEach((item, index) => {
        if (!['created', 'updated'].includes(item?.action)) return;
        const snapshot = item.snapshot || shiftSnapshot(shift);
        const actor = usersById.get(String(item.changedBy || ''));
        rows.push(eventRow({
          id: `shift-${shift.id}-${index}`,
          timestamp: item.changedAt || (item.action === 'created' ? shift.createdAt : shift.updatedAt),
          action: item.action === 'created' ? 'Shift Created' : 'Shift Updated',
          shift: {
            id: String(shift.id),
            name: snapshot.shiftName || shift.shiftName || '—',
            startTime: snapshot.startTime || '—',
            endTime: snapshot.endTime || '—',
            workingDays: snapshot.workingDays || [],
          },
          startDate: '',
          workingDays: snapshot.workingDays || [],
          actor: item.changedByName
            ? { name: item.changedByName, role: item.changedByRole || roleName(actor) }
            : { name: actor?.name || actor?.username || '—', role: roleName(actor) },
          reason: snapshot.description,
          status: 'Completed',
        }));
      });
    }

    for (const assignment of assignments) {
      const history = Array.isArray(assignment.history) ? assignment.history : [];
      const currentSnapshot = asSnapshot(assignment);
      history.forEach((item, index) => {
        if (!actionLabel[item?.action]) return;
        const before = item.snapshot || {};
        const nextHistoryEntry = history[index + 1];
        const after = item.stateSnapshot
          || (item.action === 'created'
            ? before
            : nextHistoryEntry?.snapshot || currentSnapshot);
        const staffId = String(after.staff || before.staff || assignment.staff || '');
        const previousStaffId = item.action === 'reassigned' && before.staff !== staffId
          ? String(before.staff || '')
          : '';
        const shiftId = String(item.newShiftId || after.shift || before.shift || assignment.shiftId);
        const shiftRecord = shiftById.get(shiftId);
        const eventShift = item.shiftSnapshot || shiftRecord;
        const previousShift = shiftById.get(String(before.shift || ''));
        const actor = usersById.get(String(item.changedBy || ''));
        rows.push(eventRow({
          id: `assignment-${assignment.id}-${index}`,
          timestamp: item.changedAt || assignment.updatedAt || assignment.createdAt,
          action: actionLabel[item.action],
          staff: shiftUser(staffId, usersById, assignment.staffName),
          previousStaff: previousStaffId ? shiftUser(previousStaffId, usersById) : null,
          shift: normalizeShift({ ...eventShift, id: shiftId }),
          currentShift: normalizeShift(previousShift),
          startDate: after.startDate || before.startDate || assignment.startDate,
          endDate: after.endDate || before.endDate || assignment.endDate,
          workingDays: after.workingDays || before.workingDays || assignment.workingDays,
          actor: item.changedByName
            ? { name: item.changedByName, role: item.submittedByRole || roleName(actor) }
            : { name: actor?.name || actor?.username || '—', role: roleName(actor) },
          reason: item.action === 'cancelled'
            ? 'Assignment cancelled'
            : item.decisionNote || after.notes || before.notes,
          note: item.decisionNote,
          status: 'Completed',
          requestNumber: item.requestNumber,
        }));
      });
    }

    for (const request of requests) {
      const decision = (Array.isArray(request.history) ? request.history : [])
        .find((item) => item?.action === request.status.toLowerCase());
      const actionVerb = request.status === 'Approved' ? 'Approved' : 'Rejected';
      const swap = request.requestType === 'Shift Swap';
      const requestedShiftSnapshot = swap
        ? decision?.swapPartnerShiftSnapshot
        : decision?.requestedShiftSnapshot;
      const requestedShift = requestedShiftSnapshot
        || (swap ? request.swapPartnerShift : request.requestedShift);
      const currentShift = decision?.currentShiftSnapshot || request.currentShift;
      const actor = usersById.get(String(decision?.changedBy || request.reviewedById || ''));
      rows.push(eventRow({
        id: `request-${request.id}`,
        timestamp: decision?.changedAt || request.reviewedAt || request.updatedAt,
        action: `${swap ? 'Swap' : 'Shift Change'} ${actionVerb}`,
        staff: userLabel(request.requester, request.requesterName),
        swapPartner: swap
          ? userLabel(request.swapPartner, request.swapPartnerName)
          : null,
        shift: normalizeShift(requestedShift),
        currentShift: normalizeShift(currentShift),
        requestedShift: normalizeShift(requestedShift),
        startDate: request.effectiveDate,
        endDate: request.endDate,
        workingDays: request.workingDays,
        actor: decision?.changedByName
          ? { name: decision.changedByName, role: roleName(actor) }
          : {
              name: request.reviewedBy?.name || actor?.name || actor?.username || '—',
              role: roleName(actor),
            },
        reason: request.reason,
        note: decision?.decisionNote || request.decisionNote,
        status: request.status,
        requestNumber: request.requestNumber,
      }));
    }

    rows.sort((first, second) => Date.parse(second.timestamp) - Date.parse(first.timestamp));
    return res.status(200).json({ success: true, data: rows });
  } catch (error) {
    console.error('Unable to load shift management history:', error);
    return res.status(500).json({ success: false, message: 'Unable to load shift history.' });
  }
};

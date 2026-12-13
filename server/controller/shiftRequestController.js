import { randomBytes } from 'node:crypto';
import prisma from '../db/db.js';
import {
  sharesScheduledDate,
  shiftsOverlap,
} from '../utils/shiftAssignmentRules.js';
import {
  buildShiftChangeSegments,
  validateShiftRequestPayload,
} from '../utils/shiftRequestRules.js';

const userSelect = {
  id: true,
  name: true,
  username: true,
  employeeId: true,
  position: true,
  role: true,
  roles: true,
  activeRole: true,
  department: true,
  departmentId: true,
  status: true,
};

const requestInclude = {
  requester: { select: userSelect },
  swapPartner: { select: userSelect },
  reviewer: { select: { id: true, name: true, username: true } },
  currentAssignment: true,
  swapPartnerAssignment: true,
  currentShift: true,
  requestedShift: true,
  swapPartnerShift: true,
};

const clinicalRooms = new Set([
  'card',
  'examination',
  'emergency',
  'laboratory',
  'dispensary',
  'drug store',
  'injection & dressing',
]);

class ShiftRequestConflictError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ShiftRequestConflictError';
  }
}

const actorId = (user) => String(user?.id ?? user?._id ?? '').trim();
const dateKey = (value) => (value ? new Date(value).toISOString().slice(0, 10) : '');
const toDate = (value) => new Date(`${value}T00:00:00.000Z`);
const normalizeRoom = (value) =>
  String(value || '')
    .trim()
    .toLowerCase()
    .replace(/\band\b/g, '&')
    .replace(/\s+room$/, '')
    .replace(/\s+/g, ' ');
const sameDays = (first, second) =>
  Array.isArray(first) &&
  Array.isArray(second) &&
  [...first].sort().join('|') === [...second].sort().join('|');
const todayUtc = () => {
  const date = new Date();
  date.setUTCHours(0, 0, 0, 0);
  return date;
};

const roleName = (user) =>
  String(user?.position || user?.activeRole || user?.role || user?.roles?.[0] || 'Clinic staff').trim();

const isEligibleStaff = (user) => {
  const roles = [
    user?.activeRole,
    user?.position,
    user?.role,
    ...(Array.isArray(user?.roles) ? user.roles : []),
  ]
    .filter(Boolean)
    .map((role) => String(role).toLowerCase().replace(/[_-]+/g, ' ').trim());
  return !roles.some((role) =>
    role.includes('student') ||
    role === 'admin' ||
    role === 'system admin' ||
    role.includes('clinic head')
  );
};

const isStaffAccount = (user) =>
  user?.status === 'Active' && isEligibleStaff(user);

const staffLabel = (user, fallback = 'Staff member unavailable') =>
  user?.name || user?.username || fallback;

const shiftLabel = (shift) => ({
  id: String(shift?.id || ''),
  name: shift?.shiftName || 'Shift unavailable',
  startTime: shift?.startTime || '',
  endTime: shift?.endTime || '',
  workingDays: Array.isArray(shift?.workingDays) ? shift.workingDays : [],
  status: shift?.status || 'Inactive',
});

const assignmentLabel = (assignment, user, shift) => ({
  id: String(assignment.id),
  staffId: String(assignment.staff),
  staffName: staffLabel(user),
  staffCode: user?.employeeId || user?.username || String(assignment.staff),
  role: roleName(user),
  assignedRoom: String(user?.department || assignment.departmentName || '').trim(),
  shiftId: String(assignment.shiftId),
  shift: shiftLabel(shift),
  startDate: dateKey(assignment.startDate),
  endDate: dateKey(assignment.endDate),
  workingDays: Array.isArray(assignment.workingDays) ? assignment.workingDays : [],
});

const requestHistory = (request) =>
  Array.isArray(request.history) ? request.history : [];

const mapRequest = (request, checks = null) => {
  const requester = request.requester;
  const swapPartner = request.swapPartner;
  return {
    id: String(request.id),
    requestNumber: request.requestNumber,
    requestType: request.requestType,
    requester: {
      id: String(request.requesterUserId),
      name: staffLabel(requester, request.requesterName),
      role: requester ? roleName(requester) : (request.requesterRole || '—'),
      assignedRoom: String(requester?.department || request.requesterRoom || '').trim(),
    },
    currentAssignmentId: request.currentAssignmentId,
    currentShift: {
      ...shiftLabel(request.currentShift),
      id: request.currentShiftId,
    },
    requestedShift: {
      ...shiftLabel(request.requestedShift),
      id: request.requestedShiftId,
    },
    swapPartner: request.requestType === 'Shift Swap'
      ? {
          id: String(request.swapPartnerUserId || ''),
          name: staffLabel(swapPartner, request.swapPartnerName),
          role: swapPartner ? roleName(swapPartner) : (request.swapPartnerRole || '—'),
          assignedRoom: String(swapPartner?.department || request.swapPartnerRoom || '').trim(),
          assignmentId: request.swapPartnerAssignmentId,
          shift: shiftLabel(request.swapPartnerShift),
        }
      : null,
    effectiveDate: dateKey(request.effectiveDate),
    endDate: dateKey(request.endDate),
    workingDays: Array.isArray(request.workingDays) ? request.workingDays : [],
    reason: request.reason,
    status: request.status,
    decisionNote: request.decisionNote || '',
    reviewedBy: request.reviewer?.name || request.reviewedByName || '',
    reviewedAt: request.reviewedAt,
    createdAt: request.createdAt,
    checks,
    history: requestHistory(request),
  };
};

const emitRequestUpdated = (req, action, request) => {
  req.app?.get?.('io')?.emit('clinic:shift-request-updated', {
    action,
    requestId: String(request?.id || ''),
    requestNumber: request?.requestNumber || '',
    status: request?.status || '',
  });
};

const emitAssignmentUpdated = (req, action, assignment) => {
  req.app?.get?.('io')?.emit('clinic:shift-assignment-updated', {
    action,
    assignmentId: String(assignment?.assignmentId || ''),
    staffId: String(assignment?.staff || ''),
    shiftId: String(assignment?.shiftId || ''),
  });
};

const requestableUsers = async (client = prisma) => {
  const users = await client.user.findMany({
    where: { status: 'Active' },
    select: userSelect,
    orderBy: [{ name: 'asc' }, { username: 'asc' }],
  });
  return users.filter(isStaffAccount);
};

const scheduleRangeError = (assignment, startDate, endDate, workingDays) => {
  const result = buildShiftChangeSegments({
    assignment,
    targetShiftId: assignment.shiftId,
    startDate,
    endDate,
    workingDays,
  });
  if (result.error) return result.error;
  if (
    !sharesScheduledDate(
      startDate,
      endDate,
      workingDays,
      assignment.startDate,
      assignment.endDate,
      assignment.workingDays
    )
  ) {
    return 'No selected working day occurs within the requested date range.';
  }
  return null;
};

const makeRequestNumber = () =>
  `SR-${Date.now()}-${randomBytes(3).toString('hex').toUpperCase()}`;

const serializeDecision = (history, entry) => [
  ...(Array.isArray(history) ? history : []),
  entry,
];

const assignmentSnapshot = (assignment) => ({
  staff: assignment.staff,
  shiftId: assignment.shiftId,
  departmentId: assignment.departmentId,
  departmentName: assignment.departmentName,
  startDate: assignment.startDate,
  endDate: assignment.endDate,
  workingDays: assignment.workingDays,
  assignmentType: assignment.assignmentType,
  notes: assignment.notes,
  status: assignment.status,
});

const activeAssignmentData = async (client, staffIds = null) =>
  client.shiftAssignment.findMany({
    where: {
      status: 'Active',
      ...(staffIds ? { staff: { in: staffIds } } : {}),
    },
    include: { shift: true },
  });

const buildPlans = (request, usersById, shiftsById) => {
  const plans = [];
  const conflicts = [];
  const current = request.currentAssignment;
  const requester = usersById.get(String(request.requesterUserId));
  const requestedShift = shiftsById.get(String(request.requestedShiftId));

  if (!current || current.status !== 'Active' || current.shiftId !== request.currentShiftId) {
    conflicts.push('The requesting staff member’s current assignment has changed or is no longer active.');
  } else if (
    dateKey(current.startDate) !== dateKey(request.currentStartDate) ||
    dateKey(current.endDate) !== dateKey(request.currentEndDate) ||
    !sameDays(current.workingDays, request.currentWorkingDays)
  ) {
    conflicts.push('The requesting staff member’s assignment dates or working days changed after submission.');
  }
  if (!requester || requester.status !== 'Active') {
    conflicts.push('The requesting staff account is no longer active.');
  }
  if (!requestedShift || requestedShift.status !== 'Active') {
    conflicts.push('The requested shift is no longer active.');
  }

  if (current && requester && requestedShift) {
    const rangeError = scheduleRangeError(
      current,
      request.effectiveDate,
      request.endDate,
      request.workingDays
    );
    if (rangeError) conflicts.push(rangeError);
    plans.push({
      staffId: String(request.requesterUserId),
      staffName: staffLabel(requester),
      room: String(requester.department || request.requesterRoom || current.departmentName || '').trim(),
      assignment: current,
      targetShift: requestedShift,
      startDate: request.effectiveDate,
      endDate: request.endDate || current.endDate,
      workingDays: request.workingDays,
    });
  }

  if (request.requestType === 'Shift Swap') {
    const partner = request.swapPartner;
    const partnerAssignment = request.swapPartnerAssignment;
    const partnerShift = shiftsById.get(String(request.swapPartnerShiftId || ''));
    if (
      !partner ||
      partner.status !== 'Active' ||
      !partnerAssignment ||
      partnerAssignment.status !== 'Active' ||
      partnerAssignment.staff !== request.swapPartnerUserId ||
      partnerAssignment.shiftId !== request.swapPartnerShiftId
    ) {
      conflicts.push('The swap partner’s account or shift assignment has changed or is no longer active.');
    } else if (
      dateKey(partnerAssignment.startDate) !== dateKey(request.swapPartnerStartDate) ||
      dateKey(partnerAssignment.endDate) !== dateKey(request.swapPartnerEndDate) ||
      !sameDays(partnerAssignment.workingDays, request.swapPartnerWorkingDays)
    ) {
      conflicts.push('The swap partner’s assignment dates or working days changed after submission.');
    }
    if (!partnerShift || partnerShift.status !== 'Active') {
      conflicts.push('The swap partner’s current shift is no longer active.');
    }

    if (partner && partnerAssignment && partnerShift) {
      const rangeError = scheduleRangeError(
        partnerAssignment,
        request.effectiveDate,
        request.endDate,
        request.workingDays
      );
      if (rangeError) conflicts.push(`Swap partner: ${rangeError}`);
      plans.push({
        staffId: String(request.swapPartnerUserId),
        staffName: staffLabel(partner),
        room: String(partner.department || request.swapPartnerRoom || partnerAssignment.departmentName || '').trim(),
        assignment: partnerAssignment,
        targetShift: shiftsById.get(String(request.currentShiftId)),
        startDate: request.effectiveDate,
        endDate: request.endDate || partnerAssignment.endDate,
        workingDays: request.workingDays,
      });
    }
  }

  if (
    request.requestType === 'Shift Swap' &&
    (!shiftsById.get(String(request.currentShiftId)) ||
      shiftsById.get(String(request.currentShiftId)).status !== 'Active')
  ) {
    conflicts.push('The requesting staff member’s current shift is no longer active.');
  }

  return {
    plans,
    conflicts: [...new Set(conflicts)],
  };
};

const runScheduleChecks = (request, allAssignments, usersById, shiftsById) => {
  const { plans, conflicts } = buildPlans(request, usersById, shiftsById);
  const affectedIds = new Set(plans.map((plan) => String(plan.assignment.id)));
  const overlaps = [];
  const coverageGaps = [];

  for (const plan of plans) {
    if (!plan.targetShift) continue;
    for (const existing of allAssignments) {
      if (
        affectedIds.has(String(existing.id)) ||
        String(existing.staff) !== plan.staffId ||
        existing.status !== 'Active' ||
        !sharesScheduledDate(
          plan.startDate,
          plan.endDate,
          plan.workingDays,
          existing.startDate,
          existing.endDate,
          existing.workingDays
        ) ||
        !shiftsOverlap(plan.targetShift, existing.shift)
      ) {
        continue;
      }
      const existingUser = usersById.get(String(existing.staff));
      overlaps.push(
        `${plan.staffName} already has an overlapping ${existing.shift?.shiftName || 'shift'} assignment (${existingUser?.department || existing.departmentName || 'room not assigned'}).`
      );
    }
  }

  const candidates = allAssignments
    .filter((assignment) => !affectedIds.has(String(assignment.id)) && assignment.status === 'Active')
    .map((assignment) => {
      const user = usersById.get(String(assignment.staff));
      return {
        staffId: String(assignment.staff),
        room: String(user?.department || assignment.departmentName || '').trim(),
        assignment,
        shift: assignment.shift,
      };
    });

  for (const plan of plans) {
    const roomKey = normalizeRoom(plan.room);
    if (!clinicalRooms.has(roomKey)) continue;
    const oldShift = shiftsById.get(String(plan.assignment.shiftId));
    if (!oldShift || oldShift.status !== 'Active') {
      coverageGaps.push({
        staffName: plan.staffName,
        room: plan.room,
        message: `Coverage for ${plan.room} cannot be confirmed because the current shift is unavailable.`,
      });
      continue;
    }

    const coveredByExisting = candidates.some((candidate) =>
      candidate.staffId !== plan.staffId &&
      normalizeRoom(candidate.room) === roomKey &&
      sharesScheduledDate(
        plan.startDate,
        plan.endDate,
        plan.workingDays,
        candidate.assignment.startDate,
        candidate.assignment.endDate,
        candidate.assignment.workingDays
      ) &&
      shiftsOverlap(oldShift, candidate.shift)
    );
    const coveredBySwapPlan = plans.some((candidate) =>
      candidate.staffId !== plan.staffId &&
      normalizeRoom(candidate.room) === roomKey &&
      sharesScheduledDate(
        plan.startDate,
        plan.endDate,
        plan.workingDays,
        candidate.startDate,
        candidate.endDate,
        candidate.workingDays
      ) &&
      shiftsOverlap(oldShift, candidate.targetShift)
    );

    if (!coveredByExisting && !coveredBySwapPlan) {
      coverageGaps.push({
        staffName: plan.staffName,
        room: plan.room,
        message: `This request may leave ${plan.room} without shift coverage during ${oldShift.startTime || '—'}–${oldShift.endTime || '—'}.`,
      });
    }
  }

  return {
    conflicts: [...new Set([...conflicts, ...overlaps])],
    coverageGaps,
  };
};

const loadCheckContext = async (client, request) => {
  const assignments = await activeAssignmentData(client);
  const ids = new Set([
    ...assignments.map((item) => String(item.staff)),
    String(request.requesterUserId),
    ...(request.swapPartnerUserId ? [String(request.swapPartnerUserId)] : []),
  ]);
  const [users, shifts] = await Promise.all([
    client.user.findMany({
      where: { id: { in: [...ids] } },
      select: userSelect,
    }),
    client.shift.findMany(),
  ]);
  const usersById = new Map(users.map((user) => [String(user.id), user]));
  const shiftsById = new Map(shifts.map((shift) => [String(shift.id), shift]));
  return {
    assignments,
    usersById,
    shiftsById,
    checks: runScheduleChecks(request, assignments, usersById, shiftsById),
  };
};

export const getShiftRequestOptions = async (req, res) => {
  try {
    const userId = actorId(req.user);
    const currentUser = req.user;
    if (!isStaffAccount(currentUser)) {
      return res.status(403).json({ success: false, message: 'Shift requests are available to active clinic staff only.' });
    }

    const [assignments, shifts, partnerAssignments] = await Promise.all([
      prisma.shiftAssignment.findMany({
        where: {
          staff: userId,
          status: 'Active',
          OR: [{ endDate: null }, { endDate: { gte: todayUtc() } }],
        },
        include: { shift: true },
        orderBy: { startDate: 'desc' },
      }),
      prisma.shift.findMany({
        where: { status: 'Active' },
        orderBy: { shiftName: 'asc' },
      }),
      prisma.shiftAssignment.findMany({
        where: {
          status: 'Active',
          OR: [{ endDate: null }, { endDate: { gte: todayUtc() } }],
        },
        include: { shift: true },
      }),
    ]);

    const assignedStaffIds = [...new Set(partnerAssignments.map((item) => String(item.staff)))];
    const users = await prisma.user.findMany({
      where: { id: { in: assignedStaffIds } },
      select: userSelect,
    });
    const usersById = new Map(users.map((user) => [String(user.id), user]));
    const shiftMap = new Map(shifts.map((shift) => [String(shift.id), shift]));

    return res.status(200).json({
      success: true,
      data: {
        staff: {
          id: userId,
          name: staffLabel(currentUser),
          role: roleName(currentUser),
          assignedRoom: String(currentUser.department || '').trim(),
        },
        assignments: assignments.map((assignment) =>
          assignmentLabel(assignment, currentUser, shiftMap.get(String(assignment.shiftId)))
        ),
        shifts: shifts.map(shiftLabel),
        swapAssignments: partnerAssignments
          .filter((assignment) => String(assignment.staff) !== userId)
          .map((assignment) =>
            assignmentLabel(
              assignment,
              usersById.get(String(assignment.staff)),
              shiftMap.get(String(assignment.shiftId))
            )
          )
          .filter((assignment) => assignment.staffName !== 'Staff member unavailable'),
      },
    });
  } catch (error) {
    console.error('Unable to load shift request options:', error);
    return res.status(500).json({ success: false, message: 'Unable to load shift request options.' });
  }
};

export const getClinicHeadShiftRequestOptions = async (req, res) => {
  try {
    const [staff, assignments, shifts] = await Promise.all([
      requestableUsers(prisma),
      prisma.shiftAssignment.findMany({
        where: {
          status: 'Active',
          OR: [{ endDate: null }, { endDate: { gte: todayUtc() } }],
        },
        include: { shift: true },
      }),
      prisma.shift.findMany({
        where: { status: 'Active' },
        orderBy: { shiftName: 'asc' },
      }),
    ]);
    const staffById = new Map(staff.map((member) => [String(member.id), member]));

    return res.status(200).json({
      success: true,
      data: {
        staff: staff.map((member) => ({
          id: String(member.id),
          name: staffLabel(member),
          role: roleName(member),
          assignedRoom: String(member.department || '').trim(),
        })),
        assignments: assignments
          .filter((assignment) => staffById.has(String(assignment.staff)))
          .map((assignment) =>
            assignmentLabel(
              assignment,
              staffById.get(String(assignment.staff)),
              assignment.shift
            )
          ),
        shifts: shifts.map(shiftLabel),
      },
    });
  } catch (error) {
    console.error('Unable to load Clinic Head shift request options:', error);
    return res.status(500).json({ success: false, message: 'Unable to load active staff and shift options.' });
  }
};

export const listMyShiftRequests = async (req, res) => {
  try {
    if (!isStaffAccount(req.user)) {
      return res.status(403).json({ success: false, message: 'Shift requests are available to active clinic staff only.' });
    }
    const requests = await prisma.shiftRequest.findMany({
      where: { requesterUserId: actorId(req.user) },
      include: requestInclude,
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return res.status(200).json({
      success: true,
      data: requests.map((request) => mapRequest(request)),
    });
  } catch (error) {
    console.error('Unable to load personal shift requests:', error);
    return res.status(500).json({ success: false, message: 'Unable to load your shift requests.' });
  }
};

const createShiftRequestHandler = async (req, res, submittedByClinicHead) => {
  try {
    const body = req.body || {};
    const submittedById = actorId(req.user);
    let requester = req.user;
    let requesterId = submittedById;

    if (submittedByClinicHead) {
      requesterId = String(body.requesterUserId || '').trim();
      requester = requesterId
        ? await prisma.user.findFirst({
            where: { id: requesterId, status: 'Active' },
            select: userSelect,
          })
        : null;
      if (!requester || !isStaffAccount(requester)) {
        return res.status(400).json({ success: false, message: 'Select an active staff account created by System Admin.' });
      }
    } else {
      if (!isStaffAccount(req.user)) {
        return res.status(403).json({ success: false, message: 'Shift requests are available to active clinic staff only.' });
      }
      if (body.requesterUserId && String(body.requesterUserId) !== submittedById) {
        return res.status(403).json({ success: false, message: 'Staff members can submit requests only for their own account.' });
      }
    }

    const validationError = validateShiftRequestPayload(body);
    if (validationError) {
      return res.status(400).json({ success: false, message: validationError });
    }

    const currentAssignment = await prisma.shiftAssignment.findFirst({
      where: {
        id: body.currentAssignmentId.trim(),
        staff: requesterId,
        status: 'Active',
      },
      include: { shift: true },
    });
    if (!currentAssignment) {
      return res.status(409).json({ success: false, message: 'The selected current shift assignment is no longer active.' });
    }

    const effectiveDate = toDate(body.effectiveDate);
    const endDate = body.endDate ? toDate(body.endDate) : null;
    const workingDays = [...new Set(body.workingDays)];
    if (effectiveDate < todayUtc()) {
      return res.status(400).json({ success: false, message: 'Shift requests cannot start before today.' });
    }
    const rangeError = scheduleRangeError(
      currentAssignment,
      effectiveDate,
      endDate,
      workingDays
    );
    if (rangeError) {
      return res.status(400).json({ success: false, message: rangeError });
    }

    let swapPartner = null;
    let swapPartnerAssignment = null;
    let requestedShiftId = String(body.requestedShiftId || '').trim();
    let requestedShift = null;

    if (body.requestType === 'Shift Change') {
      requestedShift = await prisma.shift.findFirst({
        where: { id: requestedShiftId, status: 'Active' },
      });
      if (!requestedShift) {
        return res.status(400).json({ success: false, message: 'Select an active requested shift.' });
      }
      if (requestedShift.id === currentAssignment.shiftId) {
        return res.status(400).json({ success: false, message: 'Choose a shift different from your current shift.' });
      }
    } else {
      swapPartnerAssignment = await prisma.shiftAssignment.findFirst({
        where: {
          id: body.swapPartnerAssignmentId.trim(),
          status: 'Active',
        },
        include: { shift: true },
      });
      if (!swapPartnerAssignment || swapPartnerAssignment.staff === requesterId) {
        return res.status(400).json({ success: false, message: 'Select a different active staff member’s shift assignment.' });
      }
      swapPartner = await prisma.user.findFirst({
        where: { id: swapPartnerAssignment.staff, status: 'Active' },
        select: userSelect,
      });
      if (!swapPartner || !isEligibleStaff(swapPartner)) {
        return res.status(400).json({ success: false, message: 'The selected swap partner is not an active clinic staff member.' });
      }
      if (swapPartnerAssignment.shift?.status !== 'Active') {
        return res.status(409).json({ success: false, message: 'The swap partner’s shift is no longer active.' });
      }
      const partnerRangeError = scheduleRangeError(
        swapPartnerAssignment,
        effectiveDate,
        endDate,
        workingDays
      );
      if (partnerRangeError) {
        return res.status(400).json({
          success: false,
          message: `The swap partner’s assignment does not cover this date range and working days. ${partnerRangeError}`,
        });
      }
      requestedShift = swapPartnerAssignment.shift;
      requestedShiftId = String(requestedShift.id);
      if (requestedShiftId === currentAssignment.shiftId) {
        return res.status(400).json({ success: false, message: 'The selected assignment already uses the same shift.' });
      }
    }

    const history = [{
      action: 'submitted',
      changedBy: submittedById,
      changedByName: staffLabel(req.user),
      submittedByRole: submittedByClinicHead ? 'Clinic Head' : 'Staff',
      changedAt: new Date().toISOString(),
    }];
    const submission = await prisma.$transaction(async (tx) => {
      const participantIds = [
        requesterId,
        ...(swapPartner ? [String(swapPartner.id)] : []),
      ];
      const duplicate = await tx.shiftRequest.findFirst({
        where: {
          status: 'Pending',
          OR: participantIds.flatMap((id) => [
            { requesterUserId: id },
            { swapPartnerUserId: id },
          ]),
        },
        select: { requestNumber: true },
      });
      if (duplicate) return { duplicate };

      const requestNumber = makeRequestNumber();
      const provisionalRequest = {
        requestNumber,
        requestType: body.requestType,
        requesterUserId: requesterId,
        requester,
        requesterRoom: String(requester.department || '').trim(),
        currentAssignment,
        currentShiftId: currentAssignment.shiftId,
        currentStartDate: currentAssignment.startDate,
        currentEndDate: currentAssignment.endDate,
        currentWorkingDays: currentAssignment.workingDays,
        currentShift: currentAssignment.shift,
        requestedShiftId,
        requestedShift,
        swapPartnerUserId: swapPartner?.id || null,
        swapPartner,
        swapPartnerRoom: String(swapPartner?.department || '').trim(),
        swapPartnerAssignment,
        swapPartnerShiftId: swapPartnerAssignment?.shiftId || null,
        swapPartnerStartDate: swapPartnerAssignment?.startDate || null,
        swapPartnerEndDate: swapPartnerAssignment?.endDate || null,
        swapPartnerWorkingDays: swapPartnerAssignment?.workingDays || [],
        effectiveDate,
        endDate,
        workingDays,
      };
      const { checks } = await loadCheckContext(tx, provisionalRequest);
      const request = await tx.shiftRequest.create({
        data: {
          requestNumber,
          requestType: body.requestType,
          requesterUserId: requesterId,
          requesterName: staffLabel(requester),
          requesterRole: roleName(requester),
          requesterRoom: String(requester.department || '').trim(),
          currentAssignmentId: currentAssignment.id,
          currentShiftId: currentAssignment.shiftId,
          currentStartDate: currentAssignment.startDate,
          currentEndDate: currentAssignment.endDate,
          currentWorkingDays: currentAssignment.workingDays,
          requestedShiftId,
          ...(swapPartner
            ? {
                swapPartnerUserId: swapPartner.id,
                swapPartnerName: staffLabel(swapPartner),
                swapPartnerRole: roleName(swapPartner),
                swapPartnerRoom: String(swapPartner.department || '').trim(),
                swapPartnerAssignmentId: swapPartnerAssignment.id,
                swapPartnerShiftId: swapPartnerAssignment.shiftId,
                swapPartnerStartDate: swapPartnerAssignment.startDate,
                swapPartnerEndDate: swapPartnerAssignment.endDate,
                swapPartnerWorkingDays: swapPartnerAssignment.workingDays,
              }
            : {}),
          effectiveDate,
          endDate,
          workingDays,
          reason: body.reason.trim(),
          history,
        },
        include: requestInclude,
      });
      const changedAt = new Date().toISOString();
      for (const assignment of [
        currentAssignment,
        ...(swapPartnerAssignment ? [swapPartnerAssignment] : []),
      ]) {
        await tx.shiftAssignment.update({
          where: { id: assignment.id },
          data: {
            updatedBy: submittedById,
            history: addAssignmentHistory(assignment, {
              action: 'request_submitted',
              requestNumber,
              newShiftId: String(assignment.shiftId),
              effectiveDate: dateKey(effectiveDate),
              changedBy: submittedById,
              changedByName: staffLabel(req.user),
              changedAt,
              snapshot: assignmentSnapshot(assignment),
            }),
          },
        });
      }
      return { request, checks, affectedAssignments: [currentAssignment, ...(swapPartnerAssignment ? [swapPartnerAssignment] : [])] };
    }, { isolationLevel: 'Serializable' });

    if (submission.duplicate) {
      return res.status(409).json({
        success: false,
        message: `Resolve pending request ${submission.duplicate.requestNumber} before submitting another shift request.`,
      });
    }

    emitRequestUpdated(req, 'submitted', submission.request);
    for (const assignment of submission.affectedAssignments || []) {
      emitAssignmentUpdated(req, 'request-submitted', assignment);
    }
    return res.status(201).json({
      success: true,
      message: `Shift request ${submission.request.requestNumber} submitted for review.`,
      data: mapRequest(submission.request, submission.checks),
    });
  } catch (error) {
    if (error?.code === 'P2034') {
      return res.status(409).json({
        success: false,
        message: 'A pending shift request was submitted concurrently. Refresh and check your requests.',
      });
    }
    console.error('Unable to create shift request:', error);
    return res.status(500).json({ success: false, message: 'Unable to submit the shift request.' });
  }
};

export const createShiftRequest = (req, res) =>
  createShiftRequestHandler(req, res, false);

export const createClinicHeadShiftRequest = (req, res) =>
  createShiftRequestHandler(req, res, true);

export const listShiftRequests = async (req, res) => {
  try {
    const requestType = String(req.query?.requestType || 'All');
    const status = String(req.query?.status || 'All');
    const staffId = String(req.query?.staffId || '').trim();
    const search = String(req.query?.search || '').trim();
    if (requestType !== 'All' && !['Shift Change', 'Shift Swap'].includes(requestType)) {
      return res.status(400).json({ success: false, message: 'Invalid request type filter.' });
    }
    if (status !== 'All' && !['Pending', 'Approved', 'Rejected'].includes(status)) {
      return res.status(400).json({ success: false, message: 'Invalid request status filter.' });
    }

    const where = {
      ...(requestType !== 'All' ? { requestType } : {}),
      ...(status !== 'All' ? { status } : {}),
      ...(staffId
        ? {
            OR: [
              { requesterUserId: staffId },
              { swapPartnerUserId: staffId },
            ],
          }
        : {}),
      ...(search
        ? {
            AND: [{
              OR: [
                { requestNumber: { contains: search, mode: 'insensitive' } },
                { requesterName: { contains: search, mode: 'insensitive' } },
                { swapPartnerName: { contains: search, mode: 'insensitive' } },
                { reason: { contains: search, mode: 'insensitive' } },
              ],
            }],
          }
        : {}),
    };

    const [requests, pending, approved, rejected, assignments, shifts, activeUsers, participants] =
      await Promise.all([
        prisma.shiftRequest.findMany({
          where,
          include: requestInclude,
          orderBy: { createdAt: 'desc' },
          take: 200,
        }),
        prisma.shiftRequest.count({ where: { status: 'Pending' } }),
        prisma.shiftRequest.count({ where: { status: 'Approved' } }),
        prisma.shiftRequest.count({ where: { status: 'Rejected' } }),
        activeAssignmentData(prisma),
        prisma.shift.findMany(),
        requestableUsers(prisma),
        prisma.shiftRequest.findMany({
          select: {
            requesterUserId: true,
            requesterName: true,
            swapPartnerUserId: true,
            swapPartnerName: true,
          },
        }),
      ]);

    const assignmentStaffIds = [...new Set(assignments.map((item) => String(item.staff)))];
    const assignmentUsers = assignmentStaffIds.length
      ? await prisma.user.findMany({
          where: { id: { in: assignmentStaffIds } },
          select: userSelect,
        })
      : [];
    const usersById = new Map([
      ...activeUsers.map((user) => [String(user.id), user]),
      ...assignmentUsers.map((user) => [String(user.id), user]),
      ...requests.flatMap((request) => [
        ...(request.requester ? [[String(request.requester.id), request.requester]] : []),
        ...(request.swapPartner ? [[String(request.swapPartner.id), request.swapPartner]] : []),
      ]),
    ]);
    const shiftsById = new Map(shifts.map((shift) => [String(shift.id), shift]));
    const staffOptionsById = new Map(
      activeUsers.map((staff) => [String(staff.id), staffLabel(staff)])
    );
    for (const participant of participants) {
      staffOptionsById.set(String(participant.requesterUserId), participant.requesterName || 'Staff member unavailable');
      if (participant.swapPartnerUserId) {
        staffOptionsById.set(String(participant.swapPartnerUserId), participant.swapPartnerName || 'Staff member unavailable');
      }
    }

    const data = requests.map((request) => {
      const checks = request.status === 'Pending'
        ? runScheduleChecks(request, assignments, usersById, shiftsById)
        : { conflicts: [], coverageGaps: [] };
      return mapRequest(request, checks);
    });

    return res.status(200).json({
      success: true,
      data,
      summary: { pending, approved, rejected },
      staffOptions: [...staffOptionsById.entries()]
        .map(([id, name]) => ({ id, name }))
        .sort((first, second) => first.name.localeCompare(second.name)),
      pagination: { total: data.length, limit: 200 },
    });
  } catch (error) {
    console.error('Unable to load shift requests:', error);
    return res.status(500).json({ success: false, message: 'Unable to load shift requests.' });
  }
};

const addAssignmentHistory = (assignment, entry) => [
  ...(Array.isArray(assignment.history) ? assignment.history : []),
  entry,
];

const uniqueAssignmentId = () =>
  `SA-${Date.now()}${randomBytes(4).readUInt32BE(0).toString().padStart(10, '0')}`;

const getActiveDepartment = async (client, user) => {
  if (user.departmentId) {
    const byId = await client.department.findFirst({
      where: { id: user.departmentId, status: 'Active' },
    });
    if (byId) return byId;
  }
  const room = String(user.department || '').trim();
  return room
    ? client.department.findFirst({
        where: { name: { equals: room, mode: 'insensitive' }, status: 'Active' },
      })
    : null;
};

const buildApprovalAssignments = async (client, plan, actor, request, decisionNote = '') => {
  const split = buildShiftChangeSegments({
    assignment: plan.assignment,
    targetShiftId: String(plan.targetShift.id),
    startDate: request.effectiveDate,
    endDate: request.endDate,
    workingDays: workingDaysOverride || request.workingDays,
  });
  if (split.error) throw new ShiftRequestConflictError(split.error);

  const user = await client.user.findUnique({
    where: { id: plan.staffId },
    select: userSelect,
  });
  if (!user || user.status !== 'Active' || !isEligibleStaff(user)) {
    throw new ShiftRequestConflictError(`${plan.staffName} is no longer an active clinic staff member.`);
  }
  const department = await getActiveDepartment(client, user);
  if (!department) {
    throw new ShiftRequestConflictError(`${plan.staffName} is not assigned to an active clinic room.`);
  }

  const time = new Date().toISOString();
  const originalHistory = addAssignmentHistory(plan.assignment, {
    action: 'request_approved',
    requestNumber: request.requestNumber,
    newShiftId: String(plan.targetShift.id),
    effectiveDate: dateKey(request.effectiveDate),
    changedBy: actorId(actor),
    changedAt: time,
    decisionNote,
    snapshot: assignmentSnapshot(plan.assignment),
  });
  await client.shiftAssignment.update({
    where: { id: plan.assignment.id },
    data: {
      status: 'Cancelled',
      updatedBy: actorId(actor),
      history: originalHistory,
    },
  });

  const createdAssignments = [];
  for (const segment of split.segments) {
    const created = await client.shiftAssignment.create({
      data: {
        assignmentId: uniqueAssignmentId(),
        staff: plan.staffId,
        staffModel: 'User',
        shiftId: segment.shiftId,
        departmentId: department.id,
        departmentName: department.name,
        startDate: segment.startDate,
        endDate: segment.endDate,
        workingDays: segment.workingDays,
        assignmentType: segment.assignmentType,
        notes: segment.notes,
        status: 'Active',
        assignedBy: actorId(actor),
        updatedBy: actorId(actor),
        history: [{
          action: 'request_approved',
          requestNumber: request.requestNumber,
          newShiftId: String(plan.targetShift.id),
          effectiveDate: dateKey(request.effectiveDate),
          changedBy: actorId(actor),
          changedAt: time,
          decisionNote,
          snapshot: assignmentSnapshot(plan.assignment),
        }],
      },
    });
    createdAssignments.push(created);
  }
  return { oldAssignment: plan.assignment, createdAssignments };
};

export const decideShiftRequest = async (req, res) => {
  const requestId = String(req.params?.id || '').trim();
  const decision = String(req.body?.decision || '').trim();
  const note = typeof req.body?.decisionNote === 'string' ? req.body.decisionNote.trim() : '';
  if (!requestId || requestId.length > 128) {
    return res.status(404).json({ success: false, message: 'Shift request not found.' });
  }
  if (!['Approved', 'Rejected'].includes(decision)) {
    return res.status(400).json({ success: false, message: 'Select Approve or Reject.' });
  }
  if (note.length > 1000) {
    return res.status(400).json({ success: false, message: 'Decision notes must be 1000 characters or fewer.' });
  }
  if (decision === 'Approved' && typeof req.body?.confirmCoverageGaps !== 'boolean') {
    return res.status(400).json({ success: false, message: 'Confirm that the coverage warning was reviewed.' });
  }

  const reviewerId = actorId(req.user);
  let result;
  try {
    result = await prisma.$transaction(async (tx) => {
      const request = await tx.shiftRequest.findUnique({
        where: { id: requestId },
        include: requestInclude,
      });
      if (!request || request.status !== 'Pending') {
        return { error: 'This request is no longer pending.', status: 409 };
      }

      let context = null;
      if (decision === 'Approved') {
        context = await loadCheckContext(tx, request);
        if (context.checks.conflicts.length) {
          return {
            error: 'Resolve the listed shift conflicts before approving this request.',
            status: 409,
            checks: context.checks,
          };
        }
        if (context.checks.coverageGaps.length && req.body.confirmCoverageGaps !== true) {
          return {
            error: 'Review and explicitly confirm the room coverage warning before approving.',
            status: 409,
            checks: context.checks,
          };
        }
      }

      const claimed = await tx.shiftRequest.updateMany({
        where: { id: request.id, status: 'Pending' },
        data: { status: 'Processing' },
      });
      if (claimed.count !== 1) {
        return { error: 'This request was already reviewed. Refresh the request list.', status: 409 };
      }

      const decisionAt = new Date().toISOString();
      const decisionEntry = {
        action: decision.toLowerCase(),
        changedBy: reviewerId,
        changedByName: staffLabel(req.user),
        changedAt: decisionAt,
        decisionNote: note,
        coverageGaps: context?.checks.coverageGaps || [],
        currentShiftSnapshot: shiftLabel(request.currentShift),
        requestedShiftSnapshot: shiftLabel(request.requestedShift),
        swapPartnerShiftSnapshot: shiftLabel(request.swapPartnerShift),
      };
      const createdAssignments = [];
      if (decision === 'Approved') {
        const { plans } = buildPlans(request, context.usersById, context.shiftsById);
        for (const plan of plans) {
          const applied = await buildApprovalAssignments(tx, plan, req.user, request, note);
          createdAssignments.push(...applied.createdAssignments);
        }
      } else {
        const affected = [
          request.currentAssignment,
          ...(request.swapPartnerAssignment ? [request.swapPartnerAssignment] : []),
        ].filter((assignment) => assignment?.status === 'Active');
        for (const assignment of affected) {
          await tx.shiftAssignment.update({
            where: { id: assignment.id },
            data: {
              updatedBy: reviewerId,
              history: addAssignmentHistory(assignment, {
                action: 'request_rejected',
                requestNumber: request.requestNumber,
                newShiftId: String(assignment.shiftId),
                effectiveDate: dateKey(request.effectiveDate),
                changedBy: reviewerId,
                changedAt: decisionAt,
                decisionNote: note,
                snapshot: assignmentSnapshot(assignment),
              }),
            },
          });
        }
      }

      const updatedRequest = await tx.shiftRequest.update({
        where: { id: request.id },
        data: {
          status: decision,
          decisionNote: note,
          reviewedById: reviewerId,
          reviewedByName: staffLabel(req.user),
          reviewedAt: new Date(decisionAt),
          history: serializeDecision(request.history, decisionEntry),
        },
        include: requestInclude,
      });
      return { request: updatedRequest, createdAssignments, checks: context?.checks };
    }, { isolationLevel: 'Serializable' });
  } catch (error) {
    if (error?.code === 'P2034') {
      return res.status(409).json({
        success: false,
        message: 'The schedule changed while this request was being reviewed. Refresh and check it again.',
      });
    }
    if (error instanceof ShiftRequestConflictError) {
      return res.status(409).json({ success: false, message: error.message });
    }
    console.error('Unable to decide shift request:', error);
    return res.status(500).json({ success: false, message: 'Unable to update the shift request.' });
  }

  if (result?.error) {
    return res.status(result.status || 409).json({
      success: false,
      message: result.error,
      checks: result.checks,
    });
  }

  emitRequestUpdated(req, decision.toLowerCase(), result.request);
  for (const assignment of result.createdAssignments || []) {
    emitAssignmentUpdated(req, 'request-approved', assignment);
  }
  if (decision === 'Rejected') {
    emitAssignmentUpdated(req, 'request-rejected', result.request.currentAssignment);
  }

  return res.status(200).json({
    success: true,
    message: `Shift request ${result.request.requestNumber} ${decision.toLowerCase()}.`,
    data: mapRequest(result.request, result.checks || null),
  });
};

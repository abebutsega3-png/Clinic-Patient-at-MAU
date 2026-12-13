import prisma from '../db/db.js';
import { findStaffMembers } from './Staff and rosterController.js';
import {
  isValidAssignmentDate,
  sharesScheduledDate,
  shiftsOverlap,
  validateAssignmentPayload,
} from '../utils/shiftAssignmentRules.js';

const dayNumbers = new Map([
  ['Monday', 0],
  ['Tuesday', 1],
  ['Wednesday', 2],
  ['Thursday', 3],
  ['Friday', 4],
  ['Saturday', 5],
  ['Sunday', 6],
]);

const isValidRecordId = (value) =>
  typeof value === 'string' && value.trim().length > 0 && value.trim().length <= 128;

const attachIdAliases = (record) => {
  if (!record || typeof record !== 'object') return record;
  const rawId = record.id ?? record._id;
  return rawId !== undefined ? { ...record, id: String(rawId), _id: String(rawId) } : record;
};

const toDate = (value) => new Date(`${value}T00:00:00.000Z`);
const dateKey = (value) => (value ? new Date(value).toISOString().slice(0, 10) : '');

const normalizeStaff = (member) => {
  const rawId = String(member?._id ?? member?.id ?? '');
  const role = member?.roleLabel || member?.role || member?.position || 'Clinic staff';
  const department = String(member?.department || '').trim();
  return {
    id: rawId,
    _id: rawId,
    staffCode: member?.employeeId || member?.username || rawId,
    name: member?.name || member?.username || 'Unnamed staff member',
    role,
    position: role,
    department,
    assignedRoom: department,
    email: member?.email || '',
    username: member?.username || '',
    status: member?.status || 'Inactive',
  };
};

const roleIsEligible = (member) => {
  const role = String(member?.roleLabel || member?.role || member?.position || '')
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, ' ');
  return !['student', 'admin', 'system admin'].includes(role) && !role.includes('clinic head');
};

const getDirectory = async () => {
  const [members, departments] = await Promise.all([
    findStaffMembers({ includeStudents: false, usersOnly: true }),
    prisma.department.findMany({
      where: { status: 'Active' },
      select: { name: true },
    }),
  ]);
  const activeDepartments = new Set(
    departments.map((item) => String(item.name || '').trim().toLowerCase())
  );
  return members
    .map(normalizeStaff)
    .filter(roleIsEligible)
    .map((member) => ({
      ...member,
      departmentActive: activeDepartments.has(member.department.toLowerCase()),
    }));
};

const getShiftMap = async (ids) => {
  const cleanIds = Array.isArray(ids)
    ? [...new Set(ids.map((id) => String(id || '').trim()).filter(isValidRecordId))]
    : [];
  const shifts = cleanIds.length
    ? await prisma.shift.findMany({ where: { id: { in: cleanIds } } })
    : await prisma.shift.findMany();
  return new Map(shifts.map((shift) => [String(shift.id), attachIdAliases(shift)]));
};

const resolveAssignmentStaffId = (assignment) =>
  String(assignment?.staff ?? assignment?.staffId ?? '');

const resolveAssignmentShiftId = (assignment) =>
  String(assignment?.shiftId ?? assignment?.shift ?? '');

const emitShiftAssignmentUpdated = (req, action, assignment) => {
  req.app?.get?.('io')?.emit('clinic:shift-assignment-updated', {
    action,
    assignmentId: String(assignment?.assignmentId || ''),
    staffId: resolveAssignmentStaffId(assignment),
    shiftId: resolveAssignmentShiftId(assignment),
  });
};

const mapAssignment = (assignment, staffMap, shiftMap) => {
  const a = attachIdAliases(assignment);
  const staffKey = resolveAssignmentStaffId(a);
  const shiftKey = resolveAssignmentShiftId(a);
  const member = staffMap.get(staffKey);
  const shift = shiftMap.get(shiftKey);
  const history = Array.isArray(a.history) ? a.history : [];

  return {
    id: String(a.id),
    _id: String(a.id),
    assignmentId: a.assignmentId,
    staffId: staffKey,
    staffCode: member?.staffCode || staffKey,
    staffName: member?.name || 'Staff member unavailable',
    position: member?.position || '—',
    role: member?.role || member?.position || '—',
    department: a.departmentName,
    assignedRoom: a.departmentName,
    shiftId: shiftKey,
    shiftName: shift?.shiftName || 'Shift unavailable',
    startTime: shift?.startTime || '',
    endTime: shift?.endTime || '',
    startDate: dateKey(a.startDate),
    endDate: dateKey(a.endDate),
    workingDays: Array.isArray(a.workingDays) ? a.workingDays : [],
    assignmentType: a.assignmentType || 'Regular',
    notes: a.notes || '',
    status: a.status,
    createdAt: a.createdAt,
    updatedAt: a.updatedAt,
    history,
  };
};

const snapshot = (assignment) => ({
  staff: resolveAssignmentStaffId(assignment),
  staffModel: assignment.staffModel,
  shift: resolveAssignmentShiftId(assignment),
  department: String(assignment.departmentId ?? assignment.department ?? ''),
  departmentName: assignment.departmentName,
  startDate: assignment.startDate,
  endDate: assignment.endDate,
  workingDays: [...(assignment.workingDays || [])],
  assignmentType: assignment.assignmentType,
  notes: assignment.notes,
  status: assignment.status,
});

const ensureNoConflict = async ({
  staffId,
  shift,
  startDate,
  endDate,
  workingDays,
  excludeId,
}) => {
  const sid = String(staffId || '').trim();
  const shiftObj = attachIdAliases(shift);
  const effectiveEnd = endDate || new Date('9999-12-31T00:00:00.000Z');

  const current = await prisma.shiftAssignment.findMany({
    where: {
      staff: sid,
      status: 'Active',
      startDate: { lte: effectiveEnd },
      OR: [{ endDate: null }, { endDate: { gte: startDate } }],
      ...(excludeId ? { NOT: { id: String(excludeId) } } : {}),
    },
  });

  if (!current.length) return null;

  const relatedShiftIds = [
    ...new Set([
      ...current.map(resolveAssignmentShiftId).filter(Boolean),
      String(shiftObj.id),
    ]),
  ];
  const shifts = await getShiftMap(relatedShiftIds);

  const conflicting = current.find((assignment) => {
    const existingShift = shifts.get(resolveAssignmentShiftId(assignment));
    return (
      sharesScheduledDate(
        startDate,
        endDate,
        workingDays,
        assignment.startDate,
        assignment.endDate,
        assignment.workingDays
      ) && shiftsOverlap(shiftObj, existingShift)
    );
  });

  return conflicting
    ? 'This staff member already has an overlapping shift assignment on one or more selected working days.'
    : null;
};

const ensureNoApprovedLeave = async ({
  member,
  staffId,
  startDate,
  endDate,
  workingDays,
}) => {
  const sid = String(staffId || '').trim();
  const effectiveEnd = endDate || new Date('9999-12-31T00:00:00.000Z');
  const identifiers = new Set(
    [member?.id, member?.staffCode, member?.name, member?.email, member?.username]
      .map((item) => String(item || '').trim())
      .filter(Boolean)
  );

  const requests = await prisma.clinicApproval.findMany({
    where: {
      requestType: { in: ['leave_request', 'staff_leave'] },
      applicantRole: 'staff',
      status: 'approved',
    },
    select: {
      id: true,
      requesterUserId: true,
      applicantId: true,
      leave: true,
    },
  });

  for (const request of requests) {
    const matchesRequester = sid && String(request.requesterUserId || '') === sid;
    const matchesApplicant = request.applicantId && identifiers.has(String(request.applicantId).trim());
    if (!matchesRequester && !matchesApplicant) continue;

    const leave = request.leave && typeof request.leave === 'object' ? request.leave : null;
    if (!leave?.startDate || !leave?.endDate) continue;

    const lStart = new Date(leave.startDate);
    const lEnd = new Date(leave.endDate);
    if (lStart > effectiveEnd || lEnd < startDate) continue;

    const from = new Date(Math.max(startDate.getTime(), lStart.getTime()));
    const through = new Date(
      Math.min(endDate ? endDate.getTime() : Infinity, lEnd.getTime())
    );

    for (const day of workingDays) {
      const targetDayNum = dayNumbers.get(day);
      if (targetDayNum === undefined) continue;
      const offset = (targetDayNum - ((from.getUTCDay() + 6) % 7) + 7) % 7;
      const nextMatchingDay = new Date(from);
      nextMatchingDay.setUTCDate(nextMatchingDay.getUTCDate() + offset);
      if (nextMatchingDay <= through) {
        return 'This staff member has approved leave during the selected assignment period.';
      }
    }
  }

  return null;
};

const getStaffModel = async (staffId) => {
  const id = String(staffId || '').trim();
  if (!isValidRecordId(id)) return null;
  const [userMatch, staffMatch] = await Promise.all([
    prisma.user.findUnique({ where: { id }, select: { id: true } }),
    prisma.staff.findUnique({ where: { id }, select: { id: true } }),
  ]);
  if (userMatch) return 'User';
  if (staffMatch) return 'Staff';
  return null;
};

const makeAssignmentId = async () => {
  const rows = await prisma.shiftAssignment.findMany({
    where: { assignmentId: { startsWith: 'SA-' } },
    select: { assignmentId: true },
  });
  let maxNum = 0;
  for (const row of rows) {
    const match = /^SA-(\d{4,})$/.exec(String(row.assignmentId || '').trim());
    if (match) {
      const num = Number.parseInt(match[1], 10);
      if (Number.isFinite(num) && num > maxNum) maxNum = num;
    }
  }
  return `SA-${String(maxNum + 1).padStart(4, '0')}`;
};

const loadAssignment = async (id) => {
  const cleanId = typeof id === 'string' ? id.trim() : '';
  if (!isValidRecordId(cleanId)) return null;
  const found = await prisma.shiftAssignment.findUnique({ where: { id: cleanId } });
  return found ? attachIdAliases(found) : null;
};

export const getAvailableStaff = async (req, res) => {
  try {
    const directory = await getDirectory();
    const data = directory
      .filter((member) => member.status === 'Active' && member.departmentActive)
      .map(({ id, _id, staffCode, name, role, position, department, assignedRoom, status }) => ({
        id,
        _id,
        staffCode,
        name,
        role,
        position,
        department,
        assignedRoom,
        status,
      }));
    return res.status(200).json({ success: true, data });
  } catch (error) {
    console.error('Unable to load eligible shift staff:', error);
    return res.status(500).json({ success: false, message: 'Unable to load eligible staff.' });
  }
};

export const getAvailableShifts = async (req, res) => {
  try {
    const shifts = await prisma.shift.findMany({
      where: { status: 'Active' },
      orderBy: { shiftName: 'asc' },
    });
    return res.status(200).json({
      success: true,
      data: shifts.map((rawShift) => {
        const shift = attachIdAliases(rawShift);
        return {
          id: shift.id,
          _id: shift._id,
          shiftId: shift.shiftId,
          name: shift.shiftName,
          shiftName: shift.shiftName,
          startTime: shift.startTime,
          endTime: shift.endTime,
          workingDays: shift.workingDays,
          status: shift.status,
        };
      }),
    });
  } catch (error) {
    console.error('Unable to load active shifts for assignments:', error);
    return res.status(500).json({ success: false, message: 'Unable to load active shifts.' });
  }
};

export const listShiftAssignments = async (req, res) => {
  try {
    const page = Math.max(1, Number.parseInt(req.query?.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(req.query?.limit, 10) || 10));
    const status = String(req.query?.status || 'All');
    const department = String(req.query?.department || 'All');
    const shiftId = String(req.query?.shift || 'All').trim();
    const staffId = String(req.query?.staffId || '').trim();
    const search = String(req.query?.search || '').trim().toLowerCase();
    const sortField = ['staffName', 'assignmentId', 'startDate'].includes(req.query?.sort)
      ? req.query.sort
      : 'startDate';
    const direction = String(req.query?.direction).toLowerCase() === 'asc' ? 1 : -1;

    const total = await prisma.shiftAssignment.count();

    if (status !== 'All' && !['Active', 'Cancelled'].includes(status)) {
      return res
        .status(400)
        .json({ success: false, message: 'Invalid assignment status filter.' });
    }

    let selectedDepartmentId = '';
    if (department !== 'All') {
      const selectedDepartment = await prisma.department.findFirst({
        where: { name: department },
        select: { id: true },
      });
      if (!selectedDepartment) {
        return res.status(200).json({
          success: true,
          data: [],
          pagination: { page, limit, total, filteredCount: 0, totalPages: 0 },
        });
      }
      selectedDepartmentId = String(selectedDepartment.id);
    }

    if (shiftId !== 'All' && !isValidRecordId(shiftId)) {
      return res.status(400).json({ success: false, message: 'Invalid shift filter.' });
    }
    if (staffId && !isValidRecordId(staffId)) {
      return res.status(400).json({ success: false, message: 'Invalid staff filter.' });
    }

    let fromBound = null;
    let toBound = null;
    if (req.query?.fromDate || req.query?.toDate) {
      if (
        (req.query.fromDate && !isValidAssignmentDate(req.query.fromDate)) ||
        (req.query.toDate && !isValidAssignmentDate(req.query.toDate))
      ) {
        return res
          .status(400)
          .json({ success: false, message: 'Date filters must use YYYY-MM-DD format.' });
      }
      toBound = req.query.toDate
        ? toDate(req.query.toDate)
        : new Date('9999-12-31T00:00:00.000Z');
      fromBound = req.query.fromDate
        ? toDate(req.query.fromDate)
        : new Date('0001-01-01T00:00:00.000Z');
    }

    const [directory, allShifts, allRecords] = await Promise.all([
      getDirectory(),
      prisma.shift.findMany(),
      prisma.shiftAssignment.findMany({
        where: {
          ...(status !== 'All' ? { status } : {}),
          ...(selectedDepartmentId ? { departmentId: selectedDepartmentId } : {}),
          ...(shiftId !== 'All' ? { shiftId } : {}),
          ...(staffId ? { staff: staffId } : {}),
          ...(fromBound && toBound
            ? {
                startDate: { lte: toBound },
                OR: [{ endDate: null }, { endDate: { gte: fromBound } }],
              }
            : {}),
        },
      }),
    ]);

    const staffMap = new Map(directory.map((member) => [member.id, member]));
    const shiftMap = new Map(allShifts.map((shift) => [String(shift.id), attachIdAliases(shift)]));

    let rows = allRecords.map((item) => mapAssignment(item, staffMap, shiftMap));

    if (search) {
      rows = rows.filter((item) =>
        [item.assignmentId, item.staffCode, item.staffName, item.shiftName].some((val) =>
          String(val || '').toLowerCase().includes(search)
        )
      );
    }

    rows.sort(
      (first, second) =>
        String(first[sortField] || '').localeCompare(String(second[sortField] || '')) *
        direction
    );

    const filteredCount = rows.length;
    const pageItems = rows.slice((page - 1) * limit, page * limit);

    return res.status(200).json({
      success: true,
      data: pageItems,
      pagination: {
        page,
        limit,
        total,
        filteredCount,
        totalPages: Math.ceil(filteredCount / limit),
      },
    });
  } catch (error) {
    console.error('Unable to list shift assignments:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Unable to load shift assignments.' });
  }
};

export const getShiftAssignment = async (req, res) => {
  try {
    const assignment = await loadAssignment(req.params?.id);
    if (!assignment) {
      return res.status(404).json({ success: false, message: 'Assignment not found.' });
    }
    const [directory, shiftMap] = await Promise.all([
      getDirectory(),
      getShiftMap([resolveAssignmentShiftId(assignment)]),
    ]);
    const staffMap = new Map(directory.map((member) => [member.id, member]));
    return res
      .status(200)
      .json({ success: true, data: mapAssignment(assignment, staffMap, shiftMap) });
  } catch (error) {
    console.error('Unable to load shift assignment:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Unable to load assignment details.' });
  }
};

export const createShiftAssignment = async (req, res) => {
  try {
    const body = req.body || {};
    const validationError = validateAssignmentPayload(body);
    if (validationError) {
      return res.status(400).json({ success: false, message: validationError });
    }

    const cleanStaffId = String(body.staffId || '').trim();
    const cleanShiftId = String(body.shiftId || '').trim();
    const actorId = String(req.user?.id ?? req.user?._id ?? '');

    const [directory, rawShift] = await Promise.all([
      getDirectory(),
      prisma.shift.findFirst({ where: { id: cleanShiftId, status: 'Active' } }),
    ]);

    const shift = rawShift ? attachIdAliases(rawShift) : null;
    const member = directory.find((item) => item.id === cleanStaffId);

    if (!member || member.status !== 'Active' || !member.departmentActive) {
      return res.status(400).json({
        success: false,
        message: 'Select an active staff member assigned to an active department.',
      });
    }
    if (!shift) {
      return res.status(400).json({ success: false, message: 'Select an active shift.' });
    }

    const activeDepts = await prisma.department.findMany({
      where: { status: 'Active' },
      select: { id: true, name: true },
    });
    const department = activeDepts.find(
      (d) => String(d.name || '').trim().toLowerCase() === member.department.toLowerCase()
    );
    if (!department) {
      return res.status(400).json({
        success: false,
        message: 'The staff member’s department is not active.',
      });
    }

    const staffModel = await getStaffModel(cleanStaffId);
    if (!staffModel) {
      return res.status(404).json({ success: false, message: 'Staff member not found.' });
    }

    const startDate = toDate(body.startDate);
    const endDate = body.endDate ? toDate(body.endDate) : null;
    const workingDays = [...new Set(body.workingDays)];

    const leaveError = await ensureNoApprovedLeave({
      member,
      staffId: cleanStaffId,
      startDate,
      endDate,
      workingDays,
    });
    if (leaveError) {
      return res.status(409).json({ success: false, message: leaveError });
    }

    const conflictError = await ensureNoConflict({
      staffId: cleanStaffId,
      shift,
      startDate,
      endDate,
      workingDays,
    });
    if (conflictError) {
      return res.status(409).json({ success: false, message: conflictError });
    }

    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        const assignmentId = await makeAssignmentId();
        const baseRecord = {
          assignmentId,
          staff: cleanStaffId,
          staffModel,
          shiftId: String(shift.id),
          departmentId: String(department.id),
          departmentName: member.department,
          startDate,
          endDate,
          workingDays,
          assignmentType: body.assignmentType || 'Regular',
          notes: String(body.notes || '').trim(),
          status: 'Active',
          ...(actorId ? { assignedBy: actorId, updatedBy: actorId } : {}),
        };

        const initialHistory = [
          {
            action: 'created',
            changedBy: actorId || null,
            changedAt: new Date().toISOString(),
            snapshot: snapshot(baseRecord),
            shiftSnapshot: {
              id: String(shift.id),
              name: shift.shiftName,
              startTime: shift.startTime,
              endTime: shift.endTime,
              workingDays: shift.workingDays || [],
            },
          },
        ];

        const created = await prisma.shiftAssignment.create({
          data: {
            ...baseRecord,
            history: initialHistory,
          },
        });

        const formattedAssignment = attachIdAliases(created);
        emitShiftAssignmentUpdated(req, 'created', formattedAssignment);
        const shiftMap = new Map([[String(shift.id), shift]]);
        const staffMap = new Map([[member.id, member]]);

        return res.status(201).json({
          success: true,
          message: 'Staff assigned successfully.',
          data: mapAssignment(formattedAssignment, staffMap, shiftMap),
        });
      } catch (error) {
        if (error?.code === 'P2002') continue;
        throw error;
      }
    }

    return res.status(409).json({
      success: false,
      message: 'Unable to generate a unique assignment ID.',
    });
  } catch (error) {
    console.error('Unable to create shift assignment:', error);
    return res.status(500).json({ success: false, message: 'Unable to create assignment.' });
  }
};

export const updateShiftAssignment = async (req, res) => {
  try {
    const id = typeof req.params?.id === 'string' ? req.params.id.trim() : '';
    if (!isValidRecordId(id)) {
      return res.status(404).json({ success: false, message: 'Assignment not found.' });
    }

    const body = req.body || {};
    const validationError = validateAssignmentPayload(body);
    if (validationError) {
      return res.status(400).json({ success: false, message: validationError });
    }

    const existingRaw = await prisma.shiftAssignment.findUnique({ where: { id } });
    if (!existingRaw) {
      return res.status(404).json({ success: false, message: 'Assignment not found.' });
    }
    const assignment = attachIdAliases(existingRaw);
    if (assignment.status !== 'Active') {
      return res
        .status(409)
        .json({ success: false, message: 'Cancelled assignments cannot be updated.' });
    }

    const cleanStaffId = String(body.staffId || '').trim();
    const cleanShiftId = String(body.shiftId || '').trim();
    const actorId = String(req.user?.id ?? req.user?._id ?? '');

    const [directory, rawShift] = await Promise.all([
      getDirectory(),
      prisma.shift.findFirst({ where: { id: cleanShiftId, status: 'Active' } }),
    ]);

    const shift = rawShift ? attachIdAliases(rawShift) : null;
    const member = directory.find((item) => item.id === cleanStaffId);

    if (!member || member.status !== 'Active' || !member.departmentActive) {
      return res.status(400).json({
        success: false,
        message: 'Select an active staff member assigned to an active department.',
      });
    }
    if (!shift) {
      return res.status(400).json({ success: false, message: 'Select an active shift.' });
    }

    const activeDepts = await prisma.department.findMany({
      where: { status: 'Active' },
      select: { id: true, name: true },
    });
    const department = activeDepts.find(
      (d) => String(d.name || '').trim().toLowerCase() === member.department.toLowerCase()
    );
    if (!department) {
      return res.status(400).json({
        success: false,
        message: 'The staff member’s department is not active.',
      });
    }

    const staffModel = await getStaffModel(cleanStaffId);
    if (!staffModel) {
      return res.status(404).json({ success: false, message: 'Staff member not found.' });
    }

    const startDate = toDate(body.startDate);
    const endDate = body.endDate ? toDate(body.endDate) : null;
    const workingDays = [...new Set(body.workingDays)];

    const leaveError = await ensureNoApprovedLeave({
      member,
      staffId: cleanStaffId,
      startDate,
      endDate,
      workingDays,
    });
    if (leaveError) {
      return res.status(409).json({ success: false, message: leaveError });
    }

    const conflictError = await ensureNoConflict({
      staffId: cleanStaffId,
      shift,
      startDate,
      endDate,
      workingDays,
      excludeId: assignment.id,
    });
    if (conflictError) {
      return res.status(409).json({ success: false, message: conflictError });
    }

    const previous = snapshot(assignment);
    const reassigning =
      resolveAssignmentStaffId(assignment) !== cleanStaffId ||
      resolveAssignmentShiftId(assignment) !== String(shift.id);

    const existingHistory = Array.isArray(assignment.history) ? assignment.history : [];
    const changedAt = new Date().toISOString();
    const nextState = {
      ...assignment,
      staff: cleanStaffId,
      staffModel,
      shiftId: String(shift.id),
      departmentId: String(department.id),
      departmentName: member.department,
      startDate,
      endDate,
      workingDays,
      assignmentType: body.assignmentType || 'Regular',
      notes: String(body.notes || '').trim(),
      status: assignment.status,
    };
    const nextHistory = [
      ...existingHistory,
      {
        action: reassigning ? 'reassigned' : 'updated',
        changedBy: actorId || null,
        changedByName: req.user?.name || req.user?.username || '',
        changedByRole: req.user?.activeRole || req.user?.role || '',
        changedAt,
        snapshot: previous,
        stateSnapshot: snapshot(nextState),
        shiftSnapshot: {
          id: String(shift.id),
          name: shift.shiftName,
          startTime: shift.startTime,
          endTime: shift.endTime,
          workingDays: shift.workingDays || [],
        },
      },
    ];

    const updated = await prisma.shiftAssignment.update({
      where: { id: assignment.id },
      data: {
        staff: cleanStaffId,
        staffModel,
        shiftId: String(shift.id),
        departmentId: String(department.id),
        departmentName: member.department,
        startDate,
        endDate,
        workingDays,
        assignmentType: body.assignmentType || 'Regular',
        notes: String(body.notes || '').trim(),
        ...(actorId ? { updatedBy: actorId } : {}),
        history: nextHistory,
      },
    });

    const formattedAssignment = attachIdAliases(updated);
    emitShiftAssignmentUpdated(req, reassigning ? 'reassigned' : 'updated', formattedAssignment);
    const shiftMap = new Map([[String(shift.id), shift]]);
    const staffMap = new Map([[member.id, member]]);

    return res.status(200).json({
      success: true,
      message: 'Assignment updated successfully.',
      data: mapAssignment(formattedAssignment, staffMap, shiftMap),
    });
  } catch (error) {
    console.error('Unable to update shift assignment:', error);
    return res.status(500).json({ success: false, message: 'Unable to update assignment.' });
  }
};

export const cancelShiftAssignment = async (req, res) => {
  try {
    const id = typeof req.params?.id === 'string' ? req.params.id.trim() : '';
    if (!isValidRecordId(id)) {
      return res.status(404).json({ success: false, message: 'Assignment not found.' });
    }

    const existingRaw = await prisma.shiftAssignment.findUnique({ where: { id } });
    if (!existingRaw) {
      return res.status(404).json({ success: false, message: 'Assignment not found.' });
    }
    const assignment = attachIdAliases(existingRaw);
    if (assignment.status === 'Cancelled') {
      return res
        .status(409)
        .json({ success: false, message: 'Assignment is already cancelled.' });
    }

    const actorId = String(req.user?.id ?? req.user?._id ?? '');
    const existingHistory = Array.isArray(assignment.history) ? assignment.history : [];
    const nextHistory = [
      ...existingHistory,
      {
        action: 'cancelled',
        changedBy: actorId || null,
        changedAt: new Date().toISOString(),
        snapshot: snapshot(assignment),
        stateSnapshot: snapshot({ ...assignment, status: 'Cancelled' }),
      },
    ];

    const updated = await prisma.shiftAssignment.update({
      where: { id: assignment.id },
      data: {
        status: 'Cancelled',
        ...(actorId ? { updatedBy: actorId } : {}),
        history: nextHistory,
      },
    });

    const formattedAssignment = attachIdAliases(updated);
    emitShiftAssignmentUpdated(req, 'cancelled', formattedAssignment);
    const [directory, shiftMap] = await Promise.all([
      getDirectory(),
      getShiftMap([resolveAssignmentShiftId(formattedAssignment)]),
    ]);
    const staffMap = new Map(directory.map((member) => [member.id, member]));

    return res.status(200).json({
      success: true,
      message: 'Assignment cancelled; its history was preserved.',
      data: mapAssignment(formattedAssignment, staffMap, shiftMap),
    });
  } catch (error) {
    console.error('Unable to cancel shift assignment:', error);
    return res.status(500).json({ success: false, message: 'Unable to cancel assignment.' });
  }
};
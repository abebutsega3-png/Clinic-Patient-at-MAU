import prisma from '../db/db.js';
import { countUniqueStaffPerShift } from '../utils/shiftAssignmentRules.js';

const validDays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

const isValidRecordId = (value) =>
  typeof value === 'string' && value.trim().length > 0 && value.trim().length <= 128;

const getActorId = (user) => String(user?.id ?? user?._id ?? '').trim();

const shiftSnapshot = (shift) => ({
  shiftId: shift.shiftId,
  shiftName: shift.shiftName,
  startTime: shift.startTime,
  endTime: shift.endTime,
  workingDays: Array.isArray(shift.workingDays) ? shift.workingDays : [],
  description: shift.description || '',
  status: shift.status,
});

const emitShiftUpdated = (req, action, shift) => {
  req.app?.get?.('io')?.emit('clinic:shift-updated', {
    action,
    shiftId: String(shift?.id || ''),
    shiftCode: shift?.shiftId || '',
  });
};

const withLegacyShiftCreation = (shift) => {
  if (Array.isArray(shift.history) && shift.history.length) return shift.history;
  return [{
    action: 'created',
    changedBy: shift.createdBy,
    changedAt: shift.createdAt.toISOString(),
    snapshot: shiftSnapshot(shift),
  }];
};

const attachIdAliases = (record) => {
  if (!record || typeof record !== 'object') return record;
  const rawId = record.id ?? record._id;
  return rawId !== undefined ? { ...record, id: String(rawId), _id: String(rawId) } : record;
};

const parseClock = (value) => {
  if (typeof value !== 'string') return null;
  const match = /^([1-9]|1[0-2]):([0-5]\d)$/.exec(value.trim());
  if (!match) return null;
  const hour = Number(match[1]) % 12;
  return hour * 60 + Number(match[2]);
};

const getDurationMinutes = (startTime, endTime) => {
  const start = parseClock(startTime);
  const end = parseClock(endTime);
  if (start === null || end === null) return null;
  if (start === end) return null;
  return (end - start + 720) % 720;
};

const formatDuration = (minutes) => {
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return `${hours ? `${hours} hour${hours === 1 ? '' : 's'}` : ''}${
    hours && remainder ? ' ' : ''
  }${remainder ? `${remainder} minutes` : ''}`;
};

const validateShift = ({
  shiftName,
  startTime,
  endTime,
  breakDuration,
  gracePeriod,
  workingDays,
  status,
}) => {
  if (!String(shiftName || '').trim()) return 'Shift name is required.';
  if (parseClock(startTime) === null) {
    return 'Start time must use Ethiopian clock notation (1:00–12:59).';
  }
  if (parseClock(endTime) === null) {
    return 'End time must use Ethiopian clock notation (1:00–12:59).';
  }
  if (getDurationMinutes(startTime, endTime) === null) {
    return 'Start time and end time must be different.';
  }
  const breakValue = Number(breakDuration);
  const graceValue = Number(gracePeriod);
  if (!Number.isFinite(breakValue) || breakValue < 0) {
    return 'Break duration cannot be negative.';
  }
  if (!Number.isFinite(graceValue) || graceValue < 0) {
    return 'Grace period cannot be negative.';
  }
  if (!Array.isArray(workingDays) || !workingDays.length) {
    return 'Select at least one working day.';
  }
  if (workingDays.some((day) => !validDays.includes(day))) {
    return 'A working day is invalid.';
  }
  if (status && !['Active', 'Inactive'].includes(status)) {
    return 'Status must be Active or Inactive.';
  }
  return null;
};

const toClientShift = (shift, assignedStaff = 0) => {
  const s = attachIdAliases(shift);
  return {
    id: s.id,
    _id: s._id,
    shiftId: s.shiftId,
    shiftName: s.shiftName,
    startTime: s.startTime,
    endTime: s.endTime,
    durationMinutes: s.durationMinutes,
    duration: formatDuration(s.durationMinutes),
    breakDuration: s.breakDuration,
    gracePeriod: s.gracePeriod,
    workingDays: s.workingDays,
    description: s.description || '',
    assignedStaff,
    status: s.status,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
  };
};

const getAssignedCounts = async (shifts) => {
  if (!shifts.length) return new Map();
  const shiftIds = shifts.map((s) => String(s.id ?? s._id ?? '')).filter(Boolean);
  if (!shiftIds.length) return new Map();

  const assignments = await prisma.shiftAssignment.findMany({
    where: {
      shiftId: { in: shiftIds },
      status: 'Active',
    },
    select: { shiftId: true, staff: true },
  });

  return countUniqueStaffPerShift(assignments);
};

export const getShifts = async (req, res) => {
  try {
    const page = Math.max(1, Number.parseInt(req.query?.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(req.query?.limit, 10) || 10));
    const search = String(req.query?.search || '').trim();
    const status = String(req.query?.status || 'All');
    const sort = String(req.query?.sort || 'name');
    const direction =
      String(req.query?.direction || 'asc').toLowerCase() === 'desc' ? 'desc' : 'asc';

    if (status !== 'All' && !['Active', 'Inactive'].includes(status)) {
      return res.status(400).json({ success: false, message: 'Invalid status filter.' });
    }

    const where = {
      ...(status !== 'All' ? { status } : {}),
      ...(search
        ? {
            OR: [
              { shiftId: { contains: search, mode: 'insensitive' } },
              { shiftName: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const sortMap = { name: 'shiftName', startTime: 'startTime', id: 'shiftId' };
    const sortField = sortMap[sort] || 'shiftName';

    const [shifts, total] = await Promise.all([
      prisma.shift.findMany({
        where,
        orderBy: [{ [sortField]: direction }, { id: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.shift.count({ where }),
    ]);

    const counts = await getAssignedCounts(shifts);
    return res.status(200).json({
      success: true,
      data: shifts.map((shift) => toClientShift(shift, counts.get(String(shift.id)) || 0)),
      pagination: {
        page,
        limit,
        total,
        filteredCount: total,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (error) {
    console.error('Unable to list shifts:', error);
    return res.status(500).json({ success: false, message: 'Unable to load shifts.' });
  }
};

export const getShiftById = async (req, res) => {
  try {
    const id = typeof req.params?.id === 'string' ? req.params.id.trim() : '';
    if (!isValidRecordId(id)) {
      return res.status(404).json({ success: false, message: 'Shift not found.' });
    }

    const shift = await prisma.shift.findUnique({ where: { id } });
    if (!shift) {
      return res.status(404).json({ success: false, message: 'Shift not found.' });
    }

    const counts = await getAssignedCounts([shift]);
    return res.status(200).json({
      success: true,
      data: toClientShift(shift, counts.get(String(shift.id)) || 0),
    });
  } catch (error) {
    console.error('Unable to load shift:', error);
    return res.status(500).json({ success: false, message: 'Unable to load shift details.' });
  }
};

const nextShiftId = async () => {
  const rows = await prisma.shift.findMany({
    where: { shiftId: { startsWith: 'SH-' } },
    select: { shiftId: true },
  });
  let maxNumber = 0;
  for (const row of rows) {
    const match = /^SH-(\d{3,})$/.exec(String(row.shiftId || '').trim());
    if (match) {
      const parsed = Number.parseInt(match[1], 10);
      if (Number.isFinite(parsed) && parsed > maxNumber) maxNumber = parsed;
    }
  }
  return `SH-${String(maxNumber + 1).padStart(3, '0')}`;
};

export const createShift = async (req, res) => {
  try {
    const body = req.body || {};
    const validationError = validateShift(body);
    if (validationError) {
      return res.status(400).json({ success: false, message: validationError });
    }

    const shiftName = String(body.shiftName || '').trim();
    const existingShifts = await prisma.shift.findMany({
      select: { id: true, shiftName: true },
    });
    const duplicate = existingShifts.find(
      (s) => String(s.shiftName || '').trim().toLowerCase() === shiftName.toLowerCase()
    );
    if (duplicate) {
      return res
        .status(409)
        .json({ success: false, message: 'A shift with this name already exists.' });
    }

    const actorId = getActorId(req.user);
    if (!actorId) {
      return res.status(401).json({
        success: false,
        message: 'Authentication is required to create a shift.',
      });
    }
    let shiftId = await nextShiftId();

    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        const created = await prisma.shift.create({
          data: {
            shiftId,
            shiftName,
            startTime: String(body.startTime).trim(),
            endTime: String(body.endTime).trim(),
            durationMinutes: getDurationMinutes(body.startTime, body.endTime),
            breakDuration: Number(body.breakDuration),
            gracePeriod: Number(body.gracePeriod),
            workingDays: [...new Set(body.workingDays)],
            description: String(body.description || '').trim(),
            status: body.status || 'Active',
            createdBy: actorId,
            updatedBy: actorId,
            history: [{
              action: 'created',
              changedBy: actorId,
              changedAt: new Date().toISOString(),
              snapshot: {
                shiftId,
                shiftName,
                startTime: String(body.startTime).trim(),
                endTime: String(body.endTime).trim(),
                workingDays: [...new Set(body.workingDays)],
                description: String(body.description || '').trim(),
                status: body.status || 'Active',
              },
            }],
          },
        });

        emitShiftUpdated(req, 'created', created);
        return res.status(201).json({
          success: true,
          message: 'Shift created successfully.',
          data: toClientShift(created, 0),
        });
      } catch (error) {
        if (error?.code === 'P2002') {
          shiftId = await nextShiftId();
        } else {
          throw error;
        }
      }
    }

    return res
      .status(409)
      .json({ success: false, message: 'Unable to generate a unique Shift ID.' });
  } catch (error) {
    console.error('Unable to create shift:', error);
    return res.status(500).json({ success: false, message: 'Unable to create shift.' });
  }
};

export const updateShift = async (req, res) => {
  try {
    const id = typeof req.params?.id === 'string' ? req.params.id.trim() : '';
    if (!isValidRecordId(id)) {
      return res.status(404).json({ success: false, message: 'Shift not found.' });
    }

    const existing = await prisma.shift.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Shift not found.' });
    }

    const body = req.body || {};
    const validationError = validateShift(body);
    if (validationError) {
      return res.status(400).json({ success: false, message: validationError });
    }

    const shiftName = String(body.shiftName || '').trim();
    const otherShifts = await prisma.shift.findMany({
      where: { NOT: { id: existing.id } },
      select: { id: true, shiftName: true },
    });
    const duplicate = otherShifts.find(
      (s) => String(s.shiftName || '').trim().toLowerCase() === shiftName.toLowerCase()
    );
    if (duplicate) {
      return res
        .status(409)
        .json({ success: false, message: 'A shift with this name already exists.' });
    }

    const actorId = getActorId(req.user);
    if (!actorId) {
      return res.status(401).json({
        success: false,
        message: 'Authentication is required to update a shift.',
      });
    }

    const updatedSnapshot = {
      shiftId: existing.shiftId,
      shiftName,
      startTime: String(body.startTime).trim(),
      endTime: String(body.endTime).trim(),
      workingDays: [...new Set(body.workingDays)],
      description: String(body.description || '').trim(),
      status: body.status || existing.status,
    };
    const updatedAt = new Date().toISOString();
    const updated = await prisma.shift.update({
      where: { id: existing.id },
      data: {
        ...updatedSnapshot,
        durationMinutes: getDurationMinutes(body.startTime, body.endTime),
        breakDuration: Number(body.breakDuration),
        gracePeriod: Number(body.gracePeriod),
        updatedBy: actorId,
        history: [
          ...withLegacyShiftCreation(existing),
          {
            action: 'updated',
            changedBy: actorId,
            changedAt: updatedAt,
            snapshot: updatedSnapshot,
          },
        ],
      },
    });

    emitShiftUpdated(req, 'updated', updated);
    const counts = await getAssignedCounts([updated]);
    return res.status(200).json({
      success: true,
      message: 'Shift updated successfully.',
      data: toClientShift(updated, counts.get(String(updated.id)) || 0),
    });
  } catch (error) {
    console.error('Unable to update shift:', error);
    return res.status(500).json({ success: false, message: 'Unable to update shift.' });
  }
};

export const updateShiftStatus = async (req, res) => {
  try {
    const id = typeof req.params?.id === 'string' ? req.params.id.trim() : '';
    if (!isValidRecordId(id)) {
      return res.status(404).json({ success: false, message: 'Shift not found.' });
    }
    if (!['Active', 'Inactive'].includes(req.body?.status)) {
      return res
        .status(400)
        .json({ success: false, message: 'Status must be Active or Inactive.' });
    }

    const existing = await prisma.shift.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Shift not found.' });
    }

    const actorId = getActorId(req.user);
    if (!actorId) {
      return res.status(401).json({
        success: false,
        message: 'Authentication is required to update shift status.',
      });
    }

    const updatedSnapshot = {
      ...shiftSnapshot(existing),
      status: req.body.status,
    };
    const updatedAt = new Date().toISOString();
    const updated = await prisma.shift.update({
      where: { id: existing.id },
      data: {
        status: req.body.status,
        updatedBy: actorId,
        history: [
          ...withLegacyShiftCreation(existing),
          {
            action: 'updated',
            changedBy: actorId,
            changedAt: updatedAt,
            snapshot: updatedSnapshot,
          },
        ],
      },
    });

    emitShiftUpdated(req, 'updated', updated);
    const counts = await getAssignedCounts([updated]);
    return res.status(200).json({
      success: true,
      message: `Shift ${
        req.body.status === 'Active' ? 'activated' : 'deactivated'
      } successfully.`,
      data: toClientShift(updated, counts.get(String(updated.id)) || 0),
    });
  } catch (error) {
    console.error('Unable to update shift status:', error);
    return res.status(500).json({ success: false, message: 'Unable to update shift status.' });
  }
};
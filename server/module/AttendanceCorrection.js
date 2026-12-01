import prisma from '../db/db.js';

const VALID_STATUSES = new Set(['pending', 'approved', 'rejected']);

function normalizeAttendanceValues(values = {}) {
  const src = values && typeof values === 'object' ? values : {};
  const workingMinutes = Number(src.workingMinutes ?? 0);
  return {
    timeIn: typeof src.timeIn === 'string' ? src.timeIn : '',
    timeOut: typeof src.timeOut === 'string' ? src.timeOut : '',
    checkInTime: src.checkInTime ? new Date(src.checkInTime).toISOString() : null,
    checkOutTime: src.checkOutTime ? new Date(src.checkOutTime).toISOString() : null,
    workingMinutes: Number.isFinite(workingMinutes) && workingMinutes >= 0 ? workingMinutes : 0,
    status: typeof src.status === 'string' ? src.status : '',
    lateArrival: Boolean(src.lateArrival),
  };
}

function formatRecord(record) {
  if (!record) return null;
  return {
    ...record,
    _id: record.id,
  };
}

const AttendanceCorrection = {
  async create(data) {
    const status = data.status || 'pending';
    if (!VALID_STATUSES.has(status)) {
      throw new Error(`Invalid status: ${status}. Expected one of: pending, approved, rejected`);
    }

    const reason = typeof data.reason === 'string' ? data.reason.trim() : data.reason;
    if (!reason) {
      throw new Error('Reason is required');
    }
    if (reason.length > 1000) {
      throw new Error('Reason cannot exceed 1000 characters');
    }

    // የ Mongoose partial unique index (ለአንድ attendanceId ከአንድ በላይ 'pending' እንዳይኖር) ለማስጠበቅ
    if (status === 'pending') {
      const existingPending = await prisma.attendanceCorrection.findFirst({
        where: {
          attendanceId: data.attendanceId,
          status: 'pending',
        },
        select: { id: true },
      });
      if (existingPending) {
        const err = new Error('A pending correction already exists for this attendance record');
        err.code = 'P2002';
        throw err;
      }
    }

    const created = await prisma.attendanceCorrection.create({
      data: {
        attendanceId: data.attendanceId,
        staffId: data.staffId,
        date: data.date,
        previousValues: normalizeAttendanceValues(data.previousValues),
        proposedValues: normalizeAttendanceValues(data.proposedValues),
        attendanceUpdatedAt: new Date(data.attendanceUpdatedAt),
        reason,
        status,
        requestedBy: data.requestedBy,
        reviewedBy: data.reviewedBy || null,
        reviewedAt: data.reviewedAt ? new Date(data.reviewedAt) : null,
        reviewReason: typeof data.reviewReason === 'string'
          ? data.reviewReason.trim().slice(0, 1000)
          : '',
      },
    });

    return formatRecord(created);
  },

  async find(filter = {}, options = {}) {
    const { orderBy = { createdAt: 'desc' }, limit, skip } = options;
    const rows = await prisma.attendanceCorrection.findMany({
      where: filter,
      orderBy,
      ...(limit ? { take: limit } : {}),
      ...(skip ? { skip } : {}),
      include: {
        attendance: true,
        staff: {
          select: { id: true, name: true, role: true, department: true },
        },
        requester: {
          select: { id: true, name: true, role: true, department: true },
        },
        reviewer: {
          select: { id: true, name: true, role: true, department: true },
        },
      },
    });

    return rows.map(formatRecord);
  },

  async findOne(filter = {}) {
    const row = await prisma.attendanceCorrection.findFirst({
      where: filter,
      include: {
        attendance: true,
        staff: {
          select: { id: true, name: true, role: true, department: true },
        },
        requester: {
          select: { id: true, name: true, role: true, department: true },
        },
        reviewer: {
          select: { id: true, name: true, role: true, department: true },
        },
      },
    });

    return formatRecord(row);
  },

  async findById(id) {
    const row = await prisma.attendanceCorrection.findUnique({
      where: { id },
      include: {
        attendance: true,
        staff: {
          select: { id: true, name: true, role: true, department: true },
        },
        requester: {
          select: { id: true, name: true, role: true, department: true },
        },
        reviewer: {
          select: { id: true, name: true, role: true, department: true },
        },
      },
    });

    return formatRecord(row);
  },

  async findByIdAndUpdate(id, updateData = {}) {
    const payload = updateData.$set ? updateData.$set : updateData;
    const data = { ...payload };

    if (data.status && !VALID_STATUSES.has(data.status)) {
      throw new Error(`Invalid status: ${data.status}`);
    }
    if (data.previousValues) {
      data.previousValues = normalizeAttendanceValues(data.previousValues);
    }
    if (data.proposedValues) {
      data.proposedValues = normalizeAttendanceValues(data.proposedValues);
    }
    if (data.attendanceUpdatedAt) {
      data.attendanceUpdatedAt = new Date(data.attendanceUpdatedAt);
    }
    if (data.reviewedAt) {
      data.reviewedAt = new Date(data.reviewedAt);
    }
    if (typeof data.reason === 'string') {
      data.reason = data.reason.trim().slice(0, 1000);
    }
    if (typeof data.reviewReason === 'string') {
      data.reviewReason = data.reviewReason.trim().slice(0, 1000);
    }

    const updated = await prisma.attendanceCorrection.update({
      where: { id },
      data,
    });

    return formatRecord(updated);
  },

  async countDocuments(filter = {}) {
    return await prisma.attendanceCorrection.count({ where: filter });
  },
};

export default AttendanceCorrection;
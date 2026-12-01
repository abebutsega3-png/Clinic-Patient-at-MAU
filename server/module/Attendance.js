import prisma from '../db/db.js';

// የ Mongoose enum strings ወደ Prisma AttendanceStatus enum ለመቀየር የሚረዳ helper
const STATUS_TO_PRISMA = {
  Present: 'Present',
  Absent: 'Absent',
  Late: 'Late',
  'On Leave': 'OnLeave',
  OnLeave: 'OnLeave',
  'Pending Approval': 'PendingApproval',
  PendingApproval: 'PendingApproval',
};

const PRISMA_TO_STATUS = {
  Present: 'Present',
  Absent: 'Absent',
  Late: 'Late',
  OnLeave: 'On Leave',
  PendingApproval: 'Pending Approval',
};

function normalizeStatus(status) {
  if (!status) return undefined;
  return STATUS_TO_PRISMA[status] || status;
}

function formatRecord(record) {
  if (!record) return null;
  return {
    ...record,
    _id: record.id,
    status: PRISMA_TO_STATUS[record.status] || record.status,
  };
}

const Attendance = {
  async create(data) {
    const created = await prisma.attendance.create({
      data: {
        staffId: data.staffId,
        staffName: data.staffName,
        role: data.role,
        department: data.department,
        date: data.date,
        checkInTime: data.checkInTime ? new Date(data.checkInTime) : null,
        status: normalizeStatus(data.status) || 'Absent',
        reason: data.reason ?? '',
      },
    });
    return formatRecord(created);
  },

  async find(filter = {}, options = {}) {
    const { orderBy = { createdAt: 'desc' }, limit, skip } = options;
    const where = { ...filter };
    if (where.status) {
      where.status = normalizeStatus(where.status);
    }

    const rows = await prisma.attendance.findMany({
      where,
      orderBy,
      ...(limit ? { take: limit } : {}),
      ...(skip ? { skip } : {}),
      include: {
        staff: {
          select: { id: true, name: true, role: true, department: true },
        },
      },
    });
    return rows.map(formatRecord);
  },

  async findOne(filter = {}) {
    const where = { ...filter };
    if (where.status) {
      where.status = normalizeStatus(where.status);
    }
    const row = await prisma.attendance.findFirst({
      where,
      include: {
        staff: {
          select: { id: true, name: true, role: true, department: true },
        },
      },
    });
    return formatRecord(row);
  },

  async findById(id) {
    const row = await prisma.attendance.findUnique({
      where: { id },
      include: {
        staff: {
          select: { id: true, name: true, role: true, department: true },
        },
      },
    });
    return formatRecord(row);
  },

  async findByIdAndUpdate(id, updateData = {}) {
    const payload = updateData.$set ? updateData.$set : updateData;
    const data = { ...payload };
    if (data.status) {
      data.status = normalizeStatus(data.status);
    }
    if (data.checkInTime) {
      data.checkInTime = new Date(data.checkInTime);
    }

    const updated = await prisma.attendance.update({
      where: { id },
      data,
    });
    return formatRecord(updated);
  },

  async findByIdAndDelete(id) {
    const deleted = await prisma.attendance.delete({
      where: { id },
    });
    return formatRecord(deleted);
  },

  async countDocuments(filter = {}) {
    const where = { ...filter };
    if (where.status) {
      where.status = normalizeStatus(where.status);
    }
    return await prisma.attendance.count({ where });
  },
};

export default Attendance;
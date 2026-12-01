import prisma from '../db/db.js';

const VALID_ACTIONS = new Set(['submitted', 'approved', 'rejected']);

function formatRecord(record) {
  if (!record) return null;
  return {
    ...record,
    _id: record.id,
  };
}

const AttendanceAuditLog = {
  async create(data) {
    if (data.action && !VALID_ACTIONS.has(data.action)) {
      throw new Error(`Invalid action: ${data.action}. Expected one of: submitted, approved, rejected`);
    }

    const created = await prisma.attendanceAuditLog.create({
      data: {
        correctionId: data.correctionId,
        attendanceId: data.attendanceId,
        staffId: data.staffId,
        date: data.date,
        action: data.action,
        modifiedBy: data.modifiedBy,
        modificationDate: data.modificationDate ? new Date(data.modificationDate) : new Date(),
        previousValues: data.previousValues ?? {},
        newValues: data.newValues ?? {},
        reason: typeof data.reason === 'string' ? data.reason.trim() : data.reason,
      },
    });

    return formatRecord(created);
  },

  async find(filter = {}, options = {}) {
    const { orderBy = [{ date: 'desc' }, { createdAt: 'desc' }], limit, skip } = options;

    const rows = await prisma.attendanceAuditLog.findMany({
      where: filter,
      orderBy,
      ...(limit ? { take: limit } : {}),
      ...(skip ? { skip } : {}),
      include: {
        correction: true,
        attendance: true,
        staff: {
          select: { id: true, name: true, role: true, department: true },
        },
        modifier: {
          select: { id: true, name: true, role: true, department: true },
        },
      },
    });

    return rows.map(formatRecord);
  },

  async findOne(filter = {}) {
    const row = await prisma.attendanceAuditLog.findFirst({
      where: filter,
      include: {
        correction: true,
        attendance: true,
        staff: {
          select: { id: true, name: true, role: true, department: true },
        },
        modifier: {
          select: { id: true, name: true, role: true, department: true },
        },
      },
    });

    return formatRecord(row);
  },

  async findById(id) {
    const row = await prisma.attendanceAuditLog.findUnique({
      where: { id },
      include: {
        correction: true,
        attendance: true,
        staff: {
          select: { id: true, name: true, role: true, department: true },
        },
        modifier: {
          select: { id: true, name: true, role: true, department: true },
        },
      },
    });

    return formatRecord(row);
  },

  async countDocuments(filter = {}) {
    return await prisma.attendanceAuditLog.count({ where: filter });
  },
};

export default AttendanceAuditLog;
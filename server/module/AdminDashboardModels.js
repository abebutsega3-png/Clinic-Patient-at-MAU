import prisma from '../db/db.js';

// 1. Audit Log Model (ለ Recent Activity - PostgreSQL via Prisma)
export const AuditLog = {
  // አዲስ Audit Log ለመመዝገብ
  async create(data) {
    return await prisma.auditLog.create({
      data: {
        userId: data.userId || null,
        userName: data.userName,
        userRole: data.userRole || 'Unknown',
        action: data.action,
        result: data.result || 'success',
        details: data.details || null,
        ipAddress: data.ipAddress || null,
        entityType: data.entityType || null,
        entityId: data.entityId || null,
        changes: data.changes || [],
      },
    });
  },

  // Audit Logs ለማግኘት (ከFilter እና Pagination ጋር)
  async find(filter = {}, options = {}) {
    const { limit = 50, skip = 0, orderBy = { createdAt: 'desc' } } = options;
    return await prisma.auditLog.findMany({
      where: filter,
      take: limit,
      skip: skip,
      orderBy,
      include: {
        user: {
          select: { id: true, name: true, role: true, department: true },
        },
      },
    });
  },

  // በ ID ለመፈለግ
  async findById(id) {
    return await prisma.auditLog.findUnique({
      where: { id },
      include: { user: true },
    });
  },

  // ብዛት ለመቁጠር
  async countDocuments(filter = {}) {
    return await prisma.auditLog.count({ where: filter });
  },
};

// 2. Queue Model (ለ Live Department Status እና Summary Cards - PostgreSQL via Prisma)
export const Queue = {
  // አዲስ ወረፋ (Queue) ለመፍጠር
  async create(data) {
    return await prisma.queue.create({
      data: {
        patientId: data.patientId,
        patientName: data.patientName || '',
        visitId: data.visitId || null,
        queueNumber: data.queueNumber || null,
        clinicDate: data.clinicDate || null,
        visitType: data.visitType || '',
        priority: data.priority || 'Normal',
        cancellationReason: data.cancellationReason || '',
        cancelledBy: data.cancelledBy || null,
        cancelledAt: data.cancelledAt || null,
        createdBy: data.createdBy || null,
        department: data.department,
        status: data.status || 'waiting',
        labReturn: data.labReturn ?? false,
        arrivedAt: data.arrivedAt || new Date(),
        calledAt: data.calledAt || null,
        inProgressAt: data.inProgressAt || null,
        completedAt: data.completedAt || null,
        isEmergency: data.isEmergency ?? false,
      },
    });
  },

  // ወረፋዎችን ለመፈለግ (Filter እና Sort ጨምሮ)
  async find(filter = {}, options = {}) {
    const { orderBy = [{ isEmergency: 'desc' }, { arrivedAt: 'asc' }], limit } = options;
    return await prisma.queue.findMany({
      where: filter,
      orderBy,
      ...(limit ? { take: limit } : {}),
      include: {
        visit: true,
        creator: { select: { id: true, name: true } },
      },
    });
  },

  // አንድ ወረፋ በ ID ለመፈለግ
  async findById(id) {
    return await prisma.queue.findUnique({
      where: { id },
      include: {
        visit: true,
        creator: { select: { id: true, name: true } },
        canceller: { select: { id: true, name: true } },
      },
    });
  },

  // የወረፋ ሁኔታ (Status) ወይም መረጃ ለማሻሻል
  async findByIdAndUpdate(id, updateData) {
    return await prisma.queue.update({
      where: { id },
      data: updateData,
    });
  },

  // ወረፋ ለማጥፋት
  async findByIdAndDelete(id) {
    return await prisma.queue.delete({
      where: { id },
    });
  },

  // ብዛት ለመቁጠር (Summary Cards ላይ የሚያገለግል)
  async countDocuments(filter = {}) {
    return await prisma.queue.count({ where: filter });
  },
};
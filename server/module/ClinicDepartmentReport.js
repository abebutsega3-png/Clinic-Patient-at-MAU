import prisma from '../db/db.js';

const VALID_PERIOD_TYPES = new Set(['daily', 'weekly', 'monthly']);
const VALID_DELIVERY_STATUSES = new Set(['SENT', '']);
const VALID_STATUSES = new Set([
  'draft',
  'submitted',
  'under_review',
  'approved',
  'returned',
  'rejected',
  'new',
  'reviewed',
]);
const VALID_REVIEW_ACTIONS = new Set([
  'draft_saved',
  'submitted',
  'under_review',
  'approved',
  'returned',
  'rejected',
  'commented',
  'resubmitted',
  'reviewed',
]);

function normalizeNonNegativeInt(val, fallback = 0) {
  const num = Number(val ?? fallback);
  if (!Number.isFinite(num) || num < 0) return fallback;
  return Math.trunc(num);
}

function normalizeReviewHistory(history) {
  if (!Array.isArray(history)) return [];
  return history.map((item) => {
    const src = item && typeof item === 'object' ? item : {};
    if (src.action && !VALID_REVIEW_ACTIONS.has(src.action)) {
      throw new Error(`Invalid reviewHistory action: ${src.action}`);
    }
    return {
      action: src.action || 'submitted',
      status: src.status || 'submitted',
      comment: typeof src.comment === 'string' ? src.comment.slice(0, 2000) : '',
      actorId: src.actorId || null,
      actorName: typeof src.actorName === 'string' ? src.actorName : '',
      actedAt: src.actedAt ? new Date(src.actedAt).toISOString() : new Date().toISOString(),
    };
  });
}

function formatRecord(record) {
  if (!record) return null;
  return {
    ...record,
    _id: record.id,
  };
}

const ClinicDepartmentReport = {
  async create(data) {
    const periodType = data.periodType || 'daily';
    if (!VALID_PERIOD_TYPES.has(periodType)) {
      throw new Error(`Invalid periodType: ${periodType}`);
    }

    const deliveryStatus = data.deliveryStatus ?? '';
    if (!VALID_DELIVERY_STATUSES.has(deliveryStatus)) {
      throw new Error(`Invalid deliveryStatus: ${deliveryStatus}`);
    }

    const status = data.status || 'submitted';
    if (!VALID_STATUSES.has(status)) {
      throw new Error(`Invalid status: ${status}`);
    }

    const created = await prisma.clinicDepartmentReport.create({
      data: {
        reportType:
          typeof data.reportType === 'string' && data.reportType.trim()
            ? data.reportType.trim()
            : 'Department Report',
        periodType,
        reportDate: data.reportDate ? new Date(data.reportDate) : null,
        periodStart: data.periodStart ? new Date(data.periodStart) : null,
        periodEnd: data.periodEnd ? new Date(data.periodEnd) : null,
        department: typeof data.department === 'string' ? data.department.trim() : data.department,
        title: typeof data.title === 'string' ? data.title.trim() : data.title,
        content: typeof data.content === 'string' ? data.content : '',
        patientsServed: normalizeNonNegativeInt(data.patientsServed, 0),
        completedServices: normalizeNonNegativeInt(data.completedServices, 0),
        staffPresent: normalizeNonNegativeInt(data.staffPresent, 0),
        staffAbsent: normalizeNonNegativeInt(data.staffAbsent, 0),
        pendingCases: normalizeNonNegativeInt(data.pendingCases, 0),
        problemsIncidents:
          typeof data.problemsIncidents === 'string'
            ? data.problemsIncidents.slice(0, 5000)
            : '',
        medicineSupplyStatus:
          typeof data.medicineSupplyStatus === 'string'
            ? data.medicineSupplyStatus.slice(0, 3000)
            : '',
        additionalNotes:
          typeof data.additionalNotes === 'string' ? data.additionalNotes.slice(0, 5000) : '',
        reportFilters: data.reportFilters ?? null,
        reportSummary: data.reportSummary ?? null,
        reportRecords: data.reportRecords ?? null,
        deliveryStatus,
        submittedBy: data.submittedBy || null,
        submittedAt: data.submittedAt ? new Date(data.submittedAt) : new Date(),
        status,
        reviewedBy: data.reviewedBy || null,
        reviewedAt: data.reviewedAt ? new Date(data.reviewedAt) : null,
        reviewHistory: normalizeReviewHistory(data.reviewHistory),
      },
    });

    return formatRecord(created);
  },

  async find(filter = {}, options = {}) {
    const { orderBy = { submittedAt: 'desc' }, limit, skip } = options;
    const rows = await prisma.clinicDepartmentReport.findMany({
      where: filter,
      orderBy,
      ...(limit ? { take: limit } : {}),
      ...(skip ? { skip } : {}),
      include: {
        submitter: {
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
    const row = await prisma.clinicDepartmentReport.findFirst({
      where: filter,
      include: {
        submitter: {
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
    const row = await prisma.clinicDepartmentReport.findUnique({
      where: { id },
      include: {
        submitter: {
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

    if (data.periodType && !VALID_PERIOD_TYPES.has(data.periodType)) {
      throw new Error(`Invalid periodType: ${data.periodType}`);
    }
    if (data.deliveryStatus !== undefined && !VALID_DELIVERY_STATUSES.has(data.deliveryStatus)) {
      throw new Error(`Invalid deliveryStatus: ${data.deliveryStatus}`);
    }
    if (data.status && !VALID_STATUSES.has(data.status)) {
      throw new Error(`Invalid status: ${data.status}`);
    }

    if (typeof data.reportType === 'string') data.reportType = data.reportType.trim();
    if (typeof data.department === 'string') data.department = data.department.trim();
    if (typeof data.title === 'string') data.title = data.title.trim();

    for (const key of [
      'patientsServed',
      'completedServices',
      'staffPresent',
      'staffAbsent',
      'pendingCases',
    ]) {
      if (data[key] !== undefined) {
        data[key] = normalizeNonNegativeInt(data[key], 0);
      }
    }

    if (typeof data.problemsIncidents === 'string') {
      data.problemsIncidents = data.problemsIncidents.slice(0, 5000);
    }
    if (typeof data.medicineSupplyStatus === 'string') {
      data.medicineSupplyStatus = data.medicineSupplyStatus.slice(0, 3000);
    }
    if (typeof data.additionalNotes === 'string') {
      data.additionalNotes = data.additionalNotes.slice(0, 5000);
    }

    for (const dateField of ['reportDate', 'periodStart', 'periodEnd', 'submittedAt', 'reviewedAt']) {
      if (data[dateField]) {
        data[dateField] = new Date(data[dateField]);
      }
    }

    if (data.reviewHistory) {
      data.reviewHistory = normalizeReviewHistory(data.reviewHistory);
    }

    const updated = await prisma.clinicDepartmentReport.update({
      where: { id },
      data,
    });

    return formatRecord(updated);
  },

  async findByIdAndDelete(id) {
    const deleted = await prisma.clinicDepartmentReport.delete({
      where: { id },
    });
    return formatRecord(deleted);
  },

  async countDocuments(filter = {}) {
    return await prisma.clinicDepartmentReport.count({ where: filter });
  },
};

export default ClinicDepartmentReport;
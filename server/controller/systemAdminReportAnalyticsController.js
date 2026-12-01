import prisma from '../db/db.js';
import {
  CLINIC_REPORT_TYPES,
  getAuditLogsReport as queryAuditLogsReport,
  getClinicOperationalReport,
  getSystemAdminOverview,
  resolveReportFilters,
} from '../services/systemAdminReportAnalyticsService.js';

const asyncHandler = (handler) => (req, res, next) => {
  Promise.resolve(handler(req, res, next)).catch((error) => {
    if (Number.isInteger(error?.statusCode)) {
      res.status(error.statusCode).json({ success: false, message: error.message });
      return;
    }
    next(error);
  });
};

const normalizeRole = (role) => String(role || '')
  .trim()
  .toLowerCase()
  .replace(/[_-]+/g, ' ');

const userRoles = (user) => [
  user?.role,
  user?.activeRole,
  ...(Array.isArray(user?.roles) ? user.roles : []),
].filter(Boolean).map(normalizeRole);

const isClinicHeadUser = (user) => userRoles(user).includes('clinic head');
const isAdminUser = (user) => userRoles(user).includes('admin');
const canReadSentReports = (user) => (
  !user?.mustChangePassword && (isAdminUser(user) || isClinicHeadUser(user))
);
const toJsonValue = (value) => JSON.parse(JSON.stringify(value));

const reportSelect = {
  id: true,
  reportType: true,
  title: true,
  periodStart: true,
  periodEnd: true,
  reportData: true,
  filters: true,
  status: true,
  sentAt: true,
  viewedAt: true,
  createdAt: true,
  generatedBy: { select: { id: true, name: true } },
  recipient: { select: { id: true, name: true, department: true } },
};
const sentReportListSelect = {
  id: true,
  reportType: true,
  title: true,
  periodStart: true,
  periodEnd: true,
  status: true,
  sentAt: true,
  viewedAt: true,
  createdAt: true,
  generatedBy: { select: { id: true, name: true } },
  recipient: { select: { id: true, name: true, department: true } },
};

export const getDepartments = asyncHandler(async (_req, res) => {
  const data = await prisma.department.findMany({
    where: { status: 'Active' },
    select: { id: true, name: true },
    orderBy: { name: 'asc' },
  });
  res.json({ success: true, data });
});

export const getClinicHeads = asyncHandler(async (_req, res) => {
  const users = await prisma.user.findMany({
    where: { status: 'Active' },
    select: { id: true, name: true, department: true, role: true, activeRole: true, roles: true },
    orderBy: { name: 'asc' },
  });
  res.json({ success: true, data: users.filter(isClinicHeadUser) });
});

export const getUserActivityReport = asyncHandler(async (req, res) => {
  const filters = resolveReportFilters(req.query);
  const data = await getSystemAdminOverview(filters);
  res.json({ success: true, data });
});

export const getAuditLogsReport = asyncHandler(async (req, res) => {
  const filters = resolveReportFilters(req.query);
  const data = await queryAuditLogsReport(filters, req.query);
  res.json({ success: true, ...data });
});

export const getClinicReportBySlug = asyncHandler(async (req, res) => {
  const reportType = {
    'patient-visits': 'DAILY_PATIENT_VISITS',
    'department-performance': 'DEPARTMENT_PERFORMANCE',
    'queue-waiting-time': 'QUEUE_WAITING_TIME',
    'patient-flow': 'PATIENT_FLOW_ROUTING',
    laboratory: 'LABORATORY_ACTIVITY',
    'emergency-referrals': 'EMERGENCY_REFERRALS',
    inventory: 'INVENTORY_MEDICINE',
    'staff-workload': 'STAFF_WORKLOAD',
  }[req.params.slug];
  const filters = resolveReportFilters(req.query);
  const data = await getClinicOperationalReport(reportType || '', filters);
  res.json({ success: true, data });
});

const getValidatedClinicHead = async (recipientId) => {
  if (!recipientId) {
    const error = new Error('Select an active Clinic Head before sending this report.');
    error.statusCode = 400;
    throw error;
  }
  const recipient = await prisma.user.findUnique({
    where: { id: recipientId },
    select: { id: true, name: true, role: true, activeRole: true, roles: true, status: true },
  });
  if (!recipient || recipient.status !== 'Active' || !isClinicHeadUser(recipient)) {
    const error = new Error('The selected recipient is not an active Clinic Head.');
    error.statusCode = 400;
    throw error;
  }
  return recipient;
};

const reportSnapshot = async (reportType, query) => {
  if (!CLINIC_REPORT_TYPES[reportType]) {
    const error = new Error('Select a supported clinic report type.');
    error.statusCode = 400;
    throw error;
  }
  const filters = resolveReportFilters(query);
  const reportData = await getClinicOperationalReport(reportType, filters);
  return {
    filters,
    reportData: toJsonValue(reportData),
    title: CLINIC_REPORT_TYPES[reportType],
  };
};

export const generateReport = asyncHandler(async (req, res) => {
  const reportType = typeof req.body.reportType === 'string' ? req.body.reportType : '';
  const snapshot = await reportSnapshot(reportType, req.body);
  const report = await prisma.$transaction(async (transaction) => {
    const created = await transaction.systemAdminGeneratedClinicReport.create({
      data: {
        reportType,
        title: (typeof req.body.title === 'string' && req.body.title.trim()
          ? req.body.title.trim()
          : snapshot.title).slice(0, 180),
        periodStart: snapshot.filters.start,
        periodEnd: snapshot.filters.end,
        reportData: snapshot.reportData,
        filters: {
          range: snapshot.filters.range,
          startDate: snapshot.filters.startDate,
          endDate: snapshot.filters.endDate,
          departmentId: snapshot.filters.departmentId || null,
        },
        status: 'GENERATED',
        generatedById: req.user.id,
      },
      select: reportSelect,
    });
    await transaction.auditLog.create({
      data: {
        userId: req.user.id,
        userName: req.user.name || req.user.username || 'System Admin',
        username: req.user.username || null,
        userRole: req.user.activeRole || req.user.role || 'Admin',
        action: 'REPORT_GENERATED',
        module: 'reports_analytics',
        result: 'success',
        details: `Generated ${created.title}.`,
        entityType: 'system_admin_report',
        entityId: created.id,
        ipAddress: req.ip || '',
        userAgent: req.get('user-agent') || null,
        department: req.user.department || null,
        departmentId: req.user.departmentId || null,
        metadata: {
          httpMethod: req.method,
          route: req.originalUrl.split('?')[0].slice(0, 240),
          source: 'report_generation',
        },
      },
    });
    return created;
  });
  req.auditEventRecorded = true;
  res.status(201).json({ success: true, data: report });
});

export const sendReportToClinicHead = asyncHandler(async (req, res) => {
  const recipient = await getValidatedClinicHead(req.body.recipientId);
  const reportId = typeof req.body.reportId === 'string' ? req.body.reportId.trim() : '';
  let report;

  if (reportId) {
    report = await prisma.systemAdminGeneratedClinicReport.findUnique({ where: { id: reportId } });
    if (!report || report.generatedById !== req.user.id || report.status !== 'GENERATED') {
      const error = new Error('Generate a report before sending it, or refresh the report list.');
      error.statusCode = 404;
      throw error;
    }
  } else {
    const reportType = typeof req.body.reportType === 'string' ? req.body.reportType : '';
    const snapshot = await reportSnapshot(reportType, req.body);
    report = await prisma.systemAdminGeneratedClinicReport.create({
      data: {
        reportType,
        title: (typeof req.body.title === 'string' && req.body.title.trim()
          ? req.body.title.trim()
          : snapshot.title).slice(0, 180),
        periodStart: snapshot.filters.start,
        periodEnd: snapshot.filters.end,
        reportData: snapshot.reportData,
        filters: {
          range: snapshot.filters.range,
          startDate: snapshot.filters.startDate,
          endDate: snapshot.filters.endDate,
          departmentId: snapshot.filters.departmentId || null,
        },
        status: 'GENERATED',
        generatedById: req.user.id,
      },
    });
  }

  const sentAt = new Date();
  const updated = await prisma.$transaction(async (transaction) => {
    const savedReport = await transaction.systemAdminGeneratedClinicReport.update({
      where: { id: report.id },
      data: { recipientId: recipient.id, status: 'SENT', sentAt },
      select: reportSelect,
    });
    await transaction.clinicNotification.create({
      data: {
        recipient: recipient.id,
        title: savedReport.title,
        message: `A ${savedReport.title.toLowerCase()} for ${savedReport.periodStart.toISOString().slice(0, 10)} to ${savedReport.periodEnd.toISOString().slice(0, 10)} is available.`,
        notificationType: 'system_admin_report',
        channel: 'in_app',
        priority: 'normal',
        deliveryStatus: 'created',
        recipientRole: 'Clinic Head',
        recipientDepartment: recipient.department || '',
        targetPath: `/clinic-head/reports?systemAdminReportId=${encodeURIComponent(savedReport.id)}`,
        sender: req.user.id,
      },
    });
    await transaction.auditLog.create({
      data: {
        userId: req.user.id,
        userName: req.user.name || req.user.username || 'System Admin',
        username: req.user.username || null,
        userRole: req.user.activeRole || req.user.role || 'Admin',
        action: 'REPORT_SENT',
        module: 'reports_analytics',
        result: 'success',
        details: `Sent ${savedReport.title} to ${recipient.name}.`,
        entityType: 'system_admin_report',
        entityId: savedReport.id,
        ipAddress: req.ip || '',
        userAgent: req.get('user-agent') || null,
        department: req.user.department || null,
        departmentId: req.user.departmentId || null,
        metadata: {
          httpMethod: req.method,
          route: req.originalUrl.split('?')[0].slice(0, 240),
          source: 'report_delivery',
        },
      },
    });
    return savedReport;
  });
  req.auditEventRecorded = true;

  res.status(201).json({
    success: true,
    message: 'Report sent to Clinic Head.',
    data: updated,
  });
});

export const listSentReports = asyncHandler(async (req, res) => {
  if (!canReadSentReports(req.user)) {
    return res.status(403).json({ success: false, message: 'Clinic Head or System Admin access is required.' });
  }
  const where = isAdminUser(req.user)
    ? { sentAt: { not: null } }
    : { recipientId: req.user.id, sentAt: { not: null } };
  const reports = await prisma.systemAdminGeneratedClinicReport.findMany({
    where,
    orderBy: { createdAt: 'desc' },
    take: 100,
    select: sentReportListSelect,
  });
  res.json({ success: true, data: reports });
});

export const getSentReportById = asyncHandler(async (req, res) => {
  if (!canReadSentReports(req.user)) {
    return res.status(403).json({ success: false, message: 'Clinic Head or System Admin access is required.' });
  }
  const report = await prisma.systemAdminGeneratedClinicReport.findUnique({
    where: { id: req.params.id },
    select: reportSelect,
  });
  if (!report || !report.sentAt) {
    return res.status(404).json({ success: false, message: 'Sent report not found.' });
  }
  if (isClinicHeadUser(req.user) && report.recipient?.id !== req.user.id) {
    return res.status(403).json({ success: false, message: 'You cannot access this report.' });
  }
  if (isClinicHeadUser(req.user)) {
    const viewedAt = new Date();
    const updated = await prisma.$transaction(async (transaction) => {
      const viewedReport = report.status === 'SENT'
        ? await transaction.systemAdminGeneratedClinicReport.update({
          where: { id: report.id },
          data: { status: 'VIEWED', viewedAt },
          select: reportSelect,
        })
        : report;
      await transaction.clinicNotification.updateMany({
        where: {
          recipient: req.user.id,
          notificationType: 'system_admin_report',
          targetPath: `/clinic-head/reports?systemAdminReportId=${encodeURIComponent(report.id)}`,
          readAt: null,
        },
        data: { readAt: viewedAt },
      });
      return viewedReport;
    });
    return res.json({ success: true, data: updated });
  }
  res.json({ success: true, data: report });
});

import prisma from '../db/db.js';

export const CLINIC_REPORT_TYPES = {
  DAILY_PATIENT_VISITS: 'Daily Patient Visit Report',
  DEPARTMENT_PERFORMANCE: 'Department Performance Report',
  QUEUE_WAITING_TIME: 'Queue & Waiting Time Report',
  PATIENT_FLOW_ROUTING: 'Patient Flow & Routing Report',
  LABORATORY_ACTIVITY: 'Laboratory Activity Report',
  EMERGENCY_REFERRALS: 'Emergency & Referral Report',
  INVENTORY_MEDICINE: 'Inventory & Medicine Report',
  STAFF_WORKLOAD: 'Staff Workload Report',
};

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_ROWS = 5000;

const parseDate = (value, endOfDay = false) => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T${endOfDay ? '23:59:59.999' : '00:00:00.000'}Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? null : date;
};

const dateKey = (date) => new Date(date).toISOString().slice(0, 10);
const within = (value, start, end) => value >= start && value <= end;
const countRows = (rows, selector) => {
  const counts = new Map();
  for (const row of rows) {
    const key = selector(row) || 'Unassigned';
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return [...counts].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count);
};
const average = (values) => values.length
  ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length)
  : null;

export function resolveReportFilters(query = {}) {
  const range = typeof query.range === 'string' ? query.range : 'this_month';
  const now = new Date();
  let start;
  let end;

  if (range === 'custom') {
    start = parseDate(query.startDate);
    end = parseDate(query.endDate, true);
    if (!start || !end || start > end) {
      const error = new Error('Choose a valid custom date range with both dates.');
      error.statusCode = 400;
      throw error;
    }
  } else {
    const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    end = new Date(today.getTime() + DAY_MS - 1);
    if (range === 'today') {
      start = today;
    } else if (range === 'this_week') {
      const mondayOffset = (today.getUTCDay() + 6) % 7;
      start = new Date(today.getTime() - mondayOffset * DAY_MS);
    } else if (range === 'this_month') {
      start = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
    } else if (range === 'this_year') {
      start = new Date(Date.UTC(today.getUTCFullYear(), 0, 1));
    } else {
      const error = new Error('Select a supported report date range.');
      error.statusCode = 400;
      throw error;
    }
  }

  if ((end.getTime() - start.getTime()) / DAY_MS > 366) {
    const error = new Error('Report date ranges cannot exceed 366 days.');
    error.statusCode = 400;
    throw error;
  }

  const departmentId = typeof query.departmentId === 'string' ? query.departmentId.trim() : '';
  return {
    range,
    start,
    end,
    startDate: dateKey(start),
    endDate: dateKey(end),
    departmentId,
  };
}

async function getDepartmentName(departmentId) {
  if (!departmentId) return '';
  const department = await prisma.department.findUnique({
    where: { id: departmentId },
    select: { name: true },
  });
  if (!department) {
    const error = new Error('The selected department was not found.');
    error.statusCode = 404;
    throw error;
  }
  return department.name;
}

export async function getSystemAdminOverview(filters) {
  const userWhere = filters.departmentId ? { departmentId: filters.departmentId } : {};
  const period = { gte: filters.start, lte: filters.end };
  const departmentName = await getDepartmentName(filters.departmentId);
  const auditWhere = {
    createdAt: period,
    ...(filters.departmentId ? { user: { is: { departmentId: filters.departmentId } } } : {}),
  };
  const [users, departments, patients, visits, staffCount, auditEventCount, auditLogs, loginCounts] = await Promise.all([
    prisma.user.findMany({
      where: userWhere,
      select: {
        role: true,
        activeRole: true,
        department: true,
        status: true,
        createdAt: true,
      },
    }),
    prisma.department.count({ where: filters.departmentId ? { id: filters.departmentId } : {} }),
    filters.departmentId
      ? Promise.resolve(null)
      : prisma.patient.count({ where: { createdAt: period } }),
    prisma.clinicVisit.count({
      where: { visitDate: period, ...(departmentName ? { department: departmentName } : {}) },
    }),
    prisma.staff.count({ where: departmentName ? { department: departmentName } : {} }),
    prisma.auditLog.count({ where: auditWhere }),
    prisma.auditLog.findMany({
      where: auditWhere,
      select: { action: true, entityType: true, result: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
      take: MAX_ROWS,
    }),
    prisma.auditLog.groupBy({
      by: ['action', 'result'],
      where: {
        ...auditWhere,
        action: { in: ['AUTH_LOGIN_SUCCESS', 'AUTH_LOGIN_FAILED'] },
      },
      _count: { _all: true },
    }),
  ]);

  const byStatus = countRows(users, (user) => user.status);
  const byRole = countRows(users, (user) => user.activeRole || user.role);
  const byDepartment = countRows(users, (user) => user.department);
  const registrationsByDay = new Map();
  for (const user of users) {
    if (!within(user.createdAt, filters.start, filters.end)) continue;
    const key = dateKey(user.createdAt);
    registrationsByDay.set(key, (registrationsByDay.get(key) || 0) + 1);
  }
  const activityByDay = new Map();
  for (const log of auditLogs) {
    const key = dateKey(log.createdAt);
    activityByDay.set(key, (activityByDay.get(key) || 0) + 1);
  }
  const dailySeries = (counts) => {
    const rows = [];
    for (let cursor = new Date(filters.start); cursor <= filters.end; cursor.setUTCDate(cursor.getUTCDate() + 1)) {
      const key = dateKey(cursor);
      rows.push({ date: key, label: key.slice(5), count: counts.get(key) || 0 });
    }
    return rows;
  };
  const loginTotal = loginCounts.reduce((sum, item) => sum + item._count._all, 0);
  const failedLogins = loginCounts
    .filter((item) => item.action === 'AUTH_LOGIN_FAILED')
    .reduce((sum, item) => sum + item._count._all, 0);
  const reportsByModule = countRows(auditLogs, (log) => log.entityType || 'system');
  const scopeNotes = [];
  if (filters.departmentId) {
    scopeNotes.push('Users, staff, visits, and audit events are filtered by the selected department. Patient registration totals are unavailable by department because patient records do not store a department.');
  }
  if (auditEventCount > MAX_ROWS) {
    scopeNotes.push(`Activity charts use the most recent ${MAX_ROWS.toLocaleString()} audit records; the audit event KPI includes all matching records.`);
  }

  return {
    generatedAt: new Date().toISOString(),
    period: { startDate: filters.startDate, endDate: filters.endDate },
    scopeNote: scopeNotes.join(' '),
    kpis: {
      totalUsers: users.length,
      activeUsers: users.filter((user) => user.status === 'Active').length,
      inactiveUsers: users.filter((user) => user.status === 'Inactive').length,
      registeredPatients: patients,
      clinicVisits: visits,
      totalDepartments: departments,
      totalStaff: staffCount,
      loginAttempts: loginTotal,
      failedLoginAttempts: failedLogins,
      auditEvents: auditEventCount,
    },
    charts: {
      usersByRole: byRole,
      usersByDepartment: byDepartment,
      usersByStatus: byStatus,
      registrationTrend: dailySeries(registrationsByDay),
      activityTrend: dailySeries(activityByDay),
      reportsByModule,
    },
    health: {
      database: 'Connected',
      api: 'Operational',
      uptimeSeconds: Math.floor(process.uptime()),
      backups: {
        available: false,
        message: 'Backup history is not stored in the application database.',
      },
      loginHistory: loginTotal > 0
        ? 'Counts include recorded successful and failed authentication audit events.'
        : 'No authentication events were recorded in the selected period.',
    },
  };
}

export function resolveAuditLogPagination(query = {}) {
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const limit = Math.min(100, Math.max(5, Number.parseInt(query.limit, 10) || 25));
  return { page, limit };
}

export async function getAuditLogsReport(filters, query = {}) {
  const { page, limit } = resolveAuditLogPagination(query);
  const search = typeof query.search === 'string' ? query.search.trim().slice(0, 100) : '';
  const and = [{ createdAt: { gte: filters.start, lte: filters.end } }];
  if (filters.departmentId) {
    and.push({ user: { is: { departmentId: filters.departmentId } } });
  }
  if (search) {
    and.push({
      OR: [
        { userName: { contains: search, mode: 'insensitive' } },
        { userRole: { contains: search, mode: 'insensitive' } },
        { action: { contains: search, mode: 'insensitive' } },
        { details: { contains: search, mode: 'insensitive' } },
        { entityType: { contains: search, mode: 'insensitive' } },
        { ipAddress: { contains: search, mode: 'insensitive' } },
      ],
    });
  }
  const where = { AND: and };
  const [total, logs] = await Promise.all([
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
      select: {
        id: true,
        userName: true,
        userRole: true,
        action: true,
        entityType: true,
        ipAddress: true,
        createdAt: true,
      },
    }),
  ]);
  return {
    items: logs.map((log) => ({
      id: log.id,
      user: log.userName,
      role: log.userRole,
      action: log.action,
      entity: log.entityType || 'system',
      ipAddress: log.ipAddress || 'Not recorded',
      createdAt: log.createdAt,
    })),
    pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
  };
}

export async function getClinicOperationalReport(reportType, filters) {
  if (!CLINIC_REPORT_TYPES[reportType]) {
    const error = new Error('Unknown clinic report type.');
    error.statusCode = 404;
    throw error;
  }

  const departmentName = await getDepartmentName(filters.departmentId);
  const departmentFilter = departmentName ? { department: departmentName } : {};
  const dateFilter = { gte: filters.start, lte: filters.end };
  const base = {
    reportType,
    title: CLINIC_REPORT_TYPES[reportType],
    period: { startDate: filters.startDate, endDate: filters.endDate },
    department: departmentName || 'All Departments',
    kpis: {},
    departmentPerformance: [],
    records: [],
    dataNote: '',
  };

  if (reportType === 'DAILY_PATIENT_VISITS' || reportType === 'DEPARTMENT_PERFORMANCE' || reportType === 'PATIENT_FLOW_ROUTING' || reportType === 'EMERGENCY_REFERRALS') {
    const visitWhere = { visitDate: dateFilter, ...departmentFilter };
    const [visits, totalVisits, completedVisits, emergencyVisitCount, referredVisitCount, waitAggregate] = await Promise.all([
      prisma.clinicVisit.findMany({
        where: visitWhere,
        select: {
          visitDate: true,
          department: true,
          status: true,
          visitType: true,
          emergency: true,
          referred: true,
          waitTimeMinutes: true,
        },
        orderBy: { visitDate: 'asc' },
        take: MAX_ROWS,
      }),
      prisma.clinicVisit.count({ where: visitWhere }),
      prisma.clinicVisit.count({ where: { ...visitWhere, status: 'Completed' } }),
      prisma.clinicVisit.count({
        where: { ...visitWhere, OR: [{ emergency: true }, { visitType: 'EmergencyVisit' }] },
      }),
      prisma.clinicVisit.count({ where: { ...visitWhere, referred: true } }),
      prisma.clinicVisit.aggregate({ where: visitWhere, _avg: { waitTimeMinutes: true } }),
    ]);
    const groups = new Map();
    for (const visit of visits) {
      const key = reportType === 'DAILY_PATIENT_VISITS'
        ? dateKey(visit.visitDate)
        : reportType === 'PATIENT_FLOW_ROUTING'
          ? String(visit.status)
          : visit.department || 'Unassigned';
      const group = groups.get(key) || { label: key, visits: 0, completed: 0, emergency: 0, referred: 0, waitTimes: [] };
      group.visits += 1;
      if (visit.status === 'Completed') group.completed += 1;
      if (visit.emergency || visit.visitType === 'EmergencyVisit') group.emergency += 1;
      if (visit.referred) group.referred += 1;
      if (Number.isFinite(visit.waitTimeMinutes)) group.waitTimes.push(visit.waitTimeMinutes);
      groups.set(key, group);
    }
    const rows = [...groups.values()].map(({ waitTimes, ...group }) => ({
      ...group,
      averageWaitMinutes: average(waitTimes),
    }));
    base.departmentPerformance = reportType === 'DAILY_PATIENT_VISITS' || reportType === 'PATIENT_FLOW_ROUTING'
      ? []
      : rows.sort((a, b) => b.visits - a.visits);
    base.records = rows;
    base.kpis = {
      totalVisits,
      completedVisits,
      emergencyVisits: emergencyVisitCount,
      referredVisits: referredVisitCount,
      averageWaitMinutes: waitAggregate._avg.waitTimeMinutes === null
        ? null
        : Math.round(waitAggregate._avg.waitTimeMinutes),
    };
    if (visits.length === MAX_ROWS) {
      base.dataNote = `Detailed visit breakdown is limited to ${MAX_ROWS.toLocaleString()} matching records; KPI totals include all matching visits.`;
    }
    if (reportType === 'PATIENT_FLOW_ROUTING') {
      base.dataNote = [
        base.dataNote,
        'The report summarizes recorded visit statuses and referral flags; historical unit-to-unit transition events are not stored for these visits.',
      ].filter(Boolean).join(' ');
    }

    if (reportType === 'EMERGENCY_REFERRALS') {
      const referralWhere = {
        date: dateFilter,
        ...(departmentName ? { examinationVisit: { is: { department: departmentName } } } : {}),
      };
      const [referrals, referralLogCount] = await Promise.all([
        prisma.referralLog.findMany({
          where: referralWhere,
          select: { examinationVisit: { select: { department: true } } },
          orderBy: { date: 'desc' },
          take: MAX_ROWS,
        }),
        prisma.referralLog.count({ where: referralWhere }),
      ]);
      base.records = [
        ...rows.map((row) => ({ category: 'Clinic visits', ...row })),
        ...countRows(referrals, (referral) => referral.examinationVisit?.department || 'Unassigned')
          .map((row) => ({ category: 'Referral logs', department: row.label, referrals: row.count })),
      ];
      base.kpis.referralLogs = referralLogCount;
      if (referrals.length === MAX_ROWS) {
        base.dataNote = [base.dataNote, `Referral breakdown is limited to ${MAX_ROWS.toLocaleString()} records; the referral KPI includes all matching referrals.`].filter(Boolean).join(' ');
      }
    }
    return base;
  }

  if (reportType === 'QUEUE_WAITING_TIME') {
    const queueWhere = { arrivedAt: dateFilter, ...departmentFilter };
    const [queues, queueCount, waitingCount, completedCount, emergencyCount] = await Promise.all([
      prisma.queue.findMany({
        where: queueWhere,
        select: { department: true, status: true, arrivedAt: true, calledAt: true, completedAt: true, isEmergency: true },
        orderBy: { arrivedAt: 'asc' },
        take: MAX_ROWS,
      }),
      prisma.queue.count({ where: queueWhere }),
      prisma.queue.count({ where: { ...queueWhere, status: { in: ['waiting', 'called', 'routed'] } } }),
      prisma.queue.count({ where: { ...queueWhere, status: 'completed' } }),
      prisma.queue.count({ where: { ...queueWhere, isEmergency: true } }),
    ]);
    const now = Date.now();
    const rows = queues.map((queue) => {
      const endTime = queue.calledAt || queue.completedAt || new Date(now);
      return {
        department: queue.department,
        status: queue.status,
        waitingMinutes: Math.max(0, Math.round((endTime.getTime() - queue.arrivedAt.getTime()) / 60000)),
        emergency: queue.isEmergency,
      };
    });
    base.departmentPerformance = countRows(rows, (row) => row.department).map(({ label }) => {
      const matching = rows.filter((row) => row.department === label);
      return {
        department: label,
        queueEntries: matching.length,
        waiting: matching.filter((row) => ['waiting', 'called', 'routed'].includes(row.status)).length,
        completed: matching.filter((row) => row.status === 'completed').length,
        averageWaitMinutes: average(matching.map((row) => row.waitingMinutes)),
      };
    });
    base.records = base.departmentPerformance;
    base.kpis = {
      queueEntries: queueCount,
      currentlyWaiting: waitingCount,
      completed: completedCount,
      averageWaitMinutes: average(rows.map((row) => row.waitingMinutes)),
      emergencyQueueEntries: emergencyCount,
    };
    base.dataNote = 'Wait time is elapsed time from arrival until called/completed, or until this report was generated for entries still waiting.';
    if (queues.length === MAX_ROWS) {
      base.dataNote += ` Wait-time details and the average use up to ${MAX_ROWS.toLocaleString()} records; entry and status KPIs include all matching records.`;
    }
    return base;
  }

  if (reportType === 'LABORATORY_ACTIVITY') {
    const [requests, totalRequests, statusGroups] = await Promise.all([
      prisma.labRequest.findMany({
        where: { date: dateFilter },
        select: { tests: true },
        orderBy: { date: 'asc' },
        take: MAX_ROWS,
      }),
      prisma.labRequest.count({ where: { date: dateFilter } }),
      prisma.labRequest.groupBy({
        by: ['status'],
        where: { date: dateFilter },
        _count: { _all: true },
      }),
    ]);
    const statuses = statusGroups.map(({ status, _count }) => ({ label: status, count: _count._all }));
    const pending = statuses
      .filter(({ label }) => String(label).toLowerCase() === 'pending')
      .reduce((sum, item) => sum + item.count, 0);
    const completed = statuses
      .filter(({ label }) => String(label).toLowerCase() === 'completed')
      .reduce((sum, item) => sum + item.count, 0);
    base.departmentPerformance = statuses.map(({ label, count }) => ({ status: label, requests: count }));
    base.records = base.departmentPerformance;
    base.kpis = {
      totalRequests,
      pendingRequests: pending,
      completedRequests: completed,
      otherStatusRequests: totalRequests - pending - completed,
      requestedTests: requests.reduce((sum, request) => sum + (Array.isArray(request.tests) ? request.tests.length : request.tests ? 1 : 0), 0),
    };
    if (requests.length === MAX_ROWS) {
      base.dataNote = `Requested test counts are based on the first ${MAX_ROWS.toLocaleString()} matching requests; request and status totals include all matching records.`;
    }
    if (departmentName) {
      base.dataNote = [base.dataNote, 'Laboratory request records do not store a department, so this dataset is clinic-wide and is not narrowed by the department filter.'].filter(Boolean).join(' ');
    }
    return base;
  }

  if (reportType === 'INVENTORY_MEDICINE') {
    const now = new Date();
    const [inventory, dispensing, inventoryStats] = await Promise.all([
      prisma.clinicInventory.findMany({
        select: { itemName: true, category: true, quantity: true, reorderLevel: true, unit: true, expiryDate: true },
        orderBy: { itemName: 'asc' },
        take: MAX_ROWS,
      }),
      prisma.clinicDispensingLog.count({
        where: { dispensedAt: dateFilter, ...(departmentName ? { department: departmentName } : {}) },
      }),
      prisma.clinicInventory.findMany({
        select: { quantity: true, reorderLevel: true, expiryDate: true },
      }),
    ]);
    base.records = inventory.map((item) => ({
      itemName: item.itemName,
      category: item.category,
      quantity: item.quantity,
      unit: item.unit,
      reorderLevel: item.reorderLevel,
      stockStatus: item.quantity <= 0 ? 'Out of stock' : item.quantity < item.reorderLevel ? 'Low stock' : 'Available',
      expiryDate: item.expiryDate,
    }));
    base.departmentPerformance = countRows(inventory, (item) => item.category).map(({ label, count }) => ({ category: label, items: count }));
    base.kpis = {
      inventoryItems: inventoryStats.length,
      lowStockItems: inventoryStats.filter((item) => item.quantity > 0 && item.quantity < item.reorderLevel).length,
      outOfStockItems: inventoryStats.filter((item) => item.quantity <= 0).length,
      expiredItems: inventoryStats.filter((item) => item.expiryDate && item.expiryDate < now).length,
      dispensingTransactions: dispensing,
    };
    base.dataNote = departmentName
      ? 'Inventory quantities are a current clinic-wide stock snapshot because inventory records do not store a department. Dispensing transactions are filtered by the selected department and date range.'
      : 'Inventory quantities are the current stock snapshot. Dispensing transactions use the selected date range.';
    if (inventory.length === MAX_ROWS) {
      base.dataNote += ` The item list is limited to ${MAX_ROWS.toLocaleString()} records; stock KPIs include the full inventory table.`;
    }
    return base;
  }

  const attendanceWhere = {
    date: { gte: filters.startDate, lte: filters.endDate },
    ...(departmentName ? { staff: { is: { department: departmentName } } } : {}),
  };
  const [attendance, attendanceCount, attendanceStatuses, lateCount, workingAggregate] = await Promise.all([
    prisma.staffAttendance.findMany({
      where: attendanceWhere,
      select: { status: true, staff: { select: { department: true, role: true } } },
      take: MAX_ROWS,
    }),
    prisma.staffAttendance.count({ where: attendanceWhere }),
    prisma.staffAttendance.groupBy({
      by: ['status'],
      where: attendanceWhere,
      _count: { _all: true },
    }),
    prisma.staffAttendance.count({ where: { ...attendanceWhere, OR: [{ lateArrival: true }, { status: 'late' }] } }),
    prisma.staffAttendance.aggregate({ where: attendanceWhere, _avg: { workingMinutes: true } }),
  ]);
  const statusCount = (status) => attendanceStatuses
    .filter((entry) => entry.status === status)
    .reduce((sum, entry) => sum + entry._count._all, 0);
  base.departmentPerformance = countRows(attendance, (row) => `${row.staff.department || 'Unassigned'} — ${row.staff.role || 'Unassigned'}`)
    .map(({ label, count }) => ({ roleAndDepartment: label, attendanceRecords: count }));
  base.records = base.departmentPerformance;
  base.kpis = {
    attendanceRecords: attendanceCount,
    present: statusCount('present'),
    absent: statusCount('absent'),
    late: lateCount,
    averageWorkingMinutes: workingAggregate._avg.workingMinutes === null
      ? null
      : Math.round(workingAggregate._avg.workingMinutes),
  };
  if (attendance.length === MAX_ROWS) {
    base.dataNote = `Workload breakdown is limited to ${MAX_ROWS.toLocaleString()} attendance records; attendance status and duration KPIs include all matching records.`;
  }
  return base;
}

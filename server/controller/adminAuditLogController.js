import prisma from '../db/db.js';
import {
  inferAuditModule,
  sanitizeAuditChanges,
  sanitizeAuditMetadata,
  sanitizeAuditText,
  writeAuditEvent,
} from '../utils/auditLogger.js';

const MAX_PAGE_SIZE = 100;
const MAX_EXPORT_ROWS = 10000;
const VALID_MODULES = new Set([
  'authentication',
  'user_management',
  'roles_permissions',
  'department_management',
  'clinic_configuration',
  'patient_management',
  'patient_visits',
  'queue_management',
  'clinic_workflow',
  'examination',
  'laboratory',
  'referral',
  'inventory',
  'dispensary',
  'reports_analytics',
  'notifications',
  'system_settings',
  'staff_management',
  'emergency',
  'system',
]);
const SORTABLE_FIELDS = new Set([
  'createdAt',
  'userName',
  'username',
  'userRole',
  'department',
  'action',
  'module',
  'entityType',
  'entityId',
  'result',
  'ipAddress',
]);
const SECURITY_ACTIONS = [
  'AUTH_LOGIN_FAILED',
  'UNAUTHORIZED_ACCESS',
  'ACCESS_DENIED',
  'AUTH_TOKEN_REJECTED',
  'USER_ACCOUNT_LOCKED',
  'USER_ACCOUNT_UNLOCKED',
];

const stringParam = (value, limit = 120) => (
  typeof value === 'string' ? value.trim().slice(0, limit) : ''
);

const parseDate = (value, endOfDay = false) => {
  if (!value) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T${endOfDay ? '23:59:59.999' : '00:00:00.000'}Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? null : date;
};

function getFilters(query = {}) {
  const startDate = stringParam(query.startDate, 10);
  const endDate = stringParam(query.endDate, 10);
  const start = parseDate(startDate);
  const end = parseDate(endDate, true);
  if ((startDate && !start) || (endDate && !end) || (start && end && start > end)) {
    return { error: 'Enter a valid date range with the start on or before the end.' };
  }
  if (start && end && (end.getTime() - start.getTime()) / 86400000 > 366) {
    return { error: 'Audit date ranges cannot exceed 366 days.' };
  }

  const status = stringParam(query.status || query.result, 20).toLowerCase();
  const normalizedStatus = status === 'failed' ? 'failure' : status;
  const module = stringParam(query.module, 80).toLowerCase();
  if (normalizedStatus && !['success', 'failure', 'warning'].includes(normalizedStatus)) {
    return { error: 'Select a valid event status.' };
  }
  if (module && !VALID_MODULES.has(module)) {
    return { error: 'Select a valid audit module.' };
  }

  return {
    filters: {
      start,
      end,
      startDate,
      endDate,
      search: stringParam(query.search),
      userId: stringParam(query.userId, 128),
      role: stringParam(query.role, 80),
      departmentId: stringParam(query.departmentId, 128),
      action: stringParam(query.action, 80),
      module,
      status: normalizedStatus,
      sortBy: SORTABLE_FIELDS.has(stringParam(query.sortBy, 30))
        ? stringParam(query.sortBy, 30)
        : 'createdAt',
      sortOrder: (query.sortOrder || query.sortDirection) === 'asc' ? 'asc' : 'desc',
      page: Math.max(1, Number.parseInt(query.page, 10) || 1),
      limit: Math.min(MAX_PAGE_SIZE, Math.max(1, Number.parseInt(query.limit, 10) || 20)),
    },
  };
}

function buildWhere(filters) {
  const conditions = [];
  if (filters.start || filters.end) {
    conditions.push({
      createdAt: {
        ...(filters.start ? { gte: filters.start } : {}),
        ...(filters.end ? { lte: filters.end } : {}),
      },
    });
  }
  if (filters.userId) conditions.push({ userId: filters.userId });
  if (filters.role) conditions.push({ userRole: filters.role });
  if (filters.departmentId) {
    conditions.push({
      OR: [
        { departmentId: filters.departmentId },
        { user: { is: { departmentId: filters.departmentId } } },
      ],
    });
  }
  if (filters.action) conditions.push({ action: filters.action });
  if (filters.module) conditions.push({ module: filters.module });
  if (filters.status) conditions.push({ result: filters.status });
  if (filters.search) {
    conditions.push({
      OR: [
        { id: { contains: filters.search, mode: 'insensitive' } },
        { userName: { contains: filters.search, mode: 'insensitive' } },
        { username: { contains: filters.search, mode: 'insensitive' } },
        { userRole: { contains: filters.search, mode: 'insensitive' } },
        { action: { contains: filters.search, mode: 'insensitive' } },
        { module: { contains: filters.search, mode: 'insensitive' } },
        { entityType: { contains: filters.search, mode: 'insensitive' } },
        { entityId: { contains: filters.search, mode: 'insensitive' } },
        { details: { contains: filters.search, mode: 'insensitive' } },
        { ipAddress: { contains: filters.search, mode: 'insensitive' } },
      ],
    });
  }
  return conditions.length ? { AND: conditions } : {};
}

const extendWhere = (where, condition) => ({
  AND: [where, condition],
});

const auditUserSelect = {
  username: true,
  department: true,
  departmentDepartment: { select: { name: true } },
};

const auditSelect = {
  id: true,
  userId: true,
  userName: true,
  username: true,
  userRole: true,
  department: true,
  departmentId: true,
  action: true,
  module: true,
  result: true,
  details: true,
  ipAddress: true,
  userAgent: true,
  entityType: true,
  entityId: true,
  changes: true,
  metadata: true,
  createdAt: true,
  user: { select: auditUserSelect },
};

function publicAuditRecord(row) {
  const result = ['success', 'failure', 'warning'].includes(String(row.result).toLowerCase())
    ? String(row.result).toLowerCase()
    : 'warning';
  return {
    id: row.id,
    auditId: row.id,
    timestamp: row.createdAt,
    actor: row.userName || 'Unknown user',
    actorId: row.userId || null,
    username: row.username || row.user?.username || 'Not Available',
    role: row.userRole || 'Not Available',
    department: row.department || row.user?.departmentDepartment?.name || row.user?.department || 'Not Available',
    departmentId: row.departmentId || null,
    action: row.action || 'Not Available',
    module: row.module || inferAuditModule({ action: row.action, entityType: row.entityType }),
    entityType: row.entityType || 'Not Available',
    recordReference: row.entityId || 'Not Available',
    description: sanitizeAuditText(row.details || '', 500) || 'Not Available',
    details: sanitizeAuditText(row.details || '', 500) || 'Not Available',
    status: result,
    result,
    ipAddress: row.ipAddress || 'Not Available',
    userAgent: row.userAgent || 'Not Available',
    changes: sanitizeAuditChanges(Array.isArray(row.changes) ? row.changes : []),
    metadata: sanitizeAuditMetadata(row.metadata),
    createdAt: row.createdAt,
  };
}

async function getSummary(where) {
  const securityWhere = extendWhere(where, {
    OR: [
      { module: 'authentication' },
      { action: { in: SECURITY_ACTIONS } },
      { action: { startsWith: 'UNAUTHORIZED' } },
      { action: { startsWith: 'ACCESS_DENIED' } },
      { action: { startsWith: 'USER_ACCOUNT_LOCK' } },
    ],
  });
  const [
    totalActivities,
    successfulActivities,
    failedActivities,
    warningActivities,
    securityEvents,
    activeUserRows,
  ] = await Promise.all([
    prisma.auditLog.count({ where }),
    prisma.auditLog.count({ where: extendWhere(where, { result: 'success' }) }),
    prisma.auditLog.count({ where: extendWhere(where, { result: 'failure' }) }),
    prisma.auditLog.count({ where: extendWhere(where, { result: 'warning' }) }),
    prisma.auditLog.count({ where: securityWhere }),
    prisma.auditLog.groupBy({
      by: ['userId'],
      where: extendWhere(where, { userId: { not: null } }),
    }),
  ]);
  return {
    totalActivities,
    successfulActivities,
    failedActivities,
    warningActivities,
    securityEvents,
    activeUsers: activeUserRows.length,
    totalEvents: totalActivities,
    security: securityEvents,
  };
}

async function getFilterOptions() {
  const [users, roles, actions, modules, departments] = await Promise.all([
    prisma.auditLog.groupBy({
      by: ['userId', 'userName', 'username'],
      where: { userId: { not: null } },
      orderBy: { userName: 'asc' },
      take: 1000,
    }),
    prisma.auditLog.groupBy({
      by: ['userRole'],
      where: { userRole: { not: '' } },
      orderBy: { userRole: 'asc' },
    }),
    prisma.auditLog.groupBy({
      by: ['action'],
      where: { action: { not: '' } },
      orderBy: { action: 'asc' },
    }),
    prisma.auditLog.groupBy({
      by: ['module'],
      where: { module: { not: null } },
      orderBy: { module: 'asc' },
    }),
    prisma.auditLog.groupBy({
      by: ['departmentId', 'department'],
      where: { departmentId: { not: null } },
      orderBy: { department: 'asc' },
      take: 1000,
    }),
  ]);
  return {
    users: users.map((item) => ({
      id: item.userId,
      name: item.userName || item.username || 'Unknown user',
    })),
    roles: roles.map((item) => item.userRole).filter(Boolean),
    actions: actions.map((item) => item.action).filter(Boolean),
    modules: modules.map((item) => item.module).filter(Boolean),
    departments: departments.map((item) => ({
      id: item.departmentId,
      name: item.department || 'Not Available',
    })),
  };
}

const filtersFromRequest = (req, res) => {
  const parsed = getFilters(req.query);
  if (parsed.error) {
    res.status(400).json({ success: false, message: parsed.error });
    return null;
  }
  return parsed.filters;
};

export const getAdminAuditLogs = async (req, res) => {
  const filters = filtersFromRequest(req, res);
  if (!filters) return;

  const where = buildWhere(filters);
  try {
    const [total, events, summary, options] = await Promise.all([
      prisma.auditLog.count({ where }),
      prisma.auditLog.findMany({
        where,
        orderBy: [{ [filters.sortBy]: filters.sortOrder }, { id: filters.sortOrder }],
        skip: (filters.page - 1) * filters.limit,
        take: filters.limit,
        select: auditSelect,
      }),
      getSummary(where),
      getFilterOptions(),
    ]);

    return res.status(200).json({
      success: true,
      data: {
        summary,
        events: events.map(publicAuditRecord),
        pagination: {
          page: filters.page,
          limit: filters.limit,
          total,
          pages: Math.max(1, Math.ceil(total / filters.limit)),
          sortBy: filters.sortBy,
          sortOrder: filters.sortOrder,
        },
        options,
      },
    });
  } catch (error) {
    console.error('Failed to load System Admin audit logs:', error?.code || error?.name || 'Unknown error');
    return res.status(500).json({ success: false, message: 'Unable to load audit logs.' });
  }
};

export const getAdminAuditLogSummary = async (req, res) => {
  const filters = filtersFromRequest(req, res);
  if (!filters) return;
  try {
    const summary = await getSummary(buildWhere(filters));
    return res.status(200).json({ success: true, data: summary });
  } catch (error) {
    console.error('Failed to load audit log summary:', error?.code || error?.name || 'Unknown error');
    return res.status(500).json({ success: false, message: 'Unable to load audit log summary.' });
  }
};

export const getAdminAuditLogDetails = async (req, res) => {
  const id = stringParam(req.params.id, 128);
  if (!id) return res.status(400).json({ success: false, message: 'A valid audit ID is required.' });
  try {
    const row = await prisma.auditLog.findUnique({
      where: { id },
      select: auditSelect,
    });
    if (!row) return res.status(404).json({ success: false, message: 'Audit record not found.' });
    return res.status(200).json({ success: true, data: publicAuditRecord(row) });
  } catch (error) {
    console.error('Failed to load audit record details:', error?.code || error?.name || 'Unknown error');
    return res.status(500).json({ success: false, message: 'Unable to load audit record details.' });
  }
};

export const exportAdminAuditLogs = async (req, res) => {
  const filters = filtersFromRequest(req, res);
  if (!filters) return;
  const where = buildWhere(filters);
  try {
    const [total, rows] = await Promise.all([
      prisma.auditLog.count({ where }),
      prisma.auditLog.findMany({
        where,
        orderBy: [{ [filters.sortBy]: filters.sortOrder }, { id: filters.sortOrder }],
        take: MAX_EXPORT_ROWS,
        select: auditSelect,
      }),
    ]);
    await writeAuditEvent({
      req,
      action: 'AUDIT_LOG_EXPORT',
      module: 'reports_analytics',
      entityType: 'audit_log_export',
      details: `System Admin exported ${rows.length} audit log records.`,
      metadata: {
        httpMethod: req.method,
        route: '/api/admin/audit-logs/export',
        source: 'audit_log_export',
      },
    });
    return res.status(200).json({
      success: true,
      data: {
        rows: rows.map(publicAuditRecord),
        total,
        truncated: total > MAX_EXPORT_ROWS,
        maximumRows: MAX_EXPORT_ROWS,
      },
    });
  } catch (error) {
    console.error('Failed to export audit logs:', error?.code || error?.name || 'Unknown error');
    return res.status(500).json({ success: false, message: 'Unable to export audit logs.' });
  }
};

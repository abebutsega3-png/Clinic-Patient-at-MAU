import prisma from '../db/db.js';

const masterDataReportCategories = [
  { value: 'department', label: 'Department' },
  { value: 'job_title', label: 'Staff Job Title' },
  { value: 'service', label: 'Clinic Service' },
  { value: 'patient_category', label: 'Patient Category' },
  { value: 'visit_type', label: 'Visit Type' },
  { value: 'lab_test', label: 'Laboratory Test' },
  { value: 'medicine', label: 'Medicine Catalog Item' },
  { value: 'campus_location', label: 'Campus / Location' },
];

const parseDate = (value, endOfDay = false) => {
  if (!value) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T${endOfDay ? '23:59:59.999' : '00:00:00.000'}Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? null : date;
};

const normalizeGroupRowsFromMap = (countsMap) =>
  [...countsMap.entries()]
    .map(([label, count]) => ({ label: label || 'Unassigned', count }))
    .sort((a, b) => b.count - a.count);

const createDailyTrend = (start, end, countsByDay) => {
  const days = [];
  const cursor = new Date(start);
  const last = new Date(end);
  cursor.setUTCHours(0, 0, 0, 0);
  last.setUTCHours(0, 0, 0, 0);
  while (cursor <= last && days.length < 367) {
    const key = cursor.toISOString().slice(0, 10);
    days.push({ date: key, label: key.slice(5), count: countsByDay.get(key) || 0 });
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return days;
};

const matchesUserFilters = (user, { role, department }) => {
  const userRole = String(user.role || '').trim();
  const userDept = String(user.department || '').trim();

  if (role === '__unassigned__' && userRole !== '') return false;
  else if (role && role !== '__unassigned__' && userRole !== role) return false;

  if (department === '__unassigned__' && userDept !== '') return false;
  else if (department && department !== '__unassigned__' && userDept !== department) return false;

  return true;
};

const matchesAuditFilters = (
  log,
  {
    start,
    end,
    hasUserConstraint,
    allowedUserId,
    matchingUserIds,
    actionFilter,
    moduleFilter,
    search,
  }
) => {
  if (start || end) {
    const createdAt = log.createdAt ? new Date(log.createdAt) : null;
    if (!createdAt || Number.isNaN(createdAt.getTime())) return false;
    if (start && createdAt < start) return false;
    if (end && createdAt > end) return false;
  }

  if (hasUserConstraint) {
    const logUserId = log.userId ? String(log.userId) : '';
    if (allowedUserId) {
      if (logUserId !== allowedUserId) return false;
    } else if (!logUserId || !matchingUserIds.has(logUserId)) {
      return false;
    }
  }

  if (actionFilter && log.action !== actionFilter) {
    return false;
  }

  if (moduleFilter) {
    const entityType = String(log.entityType || '');
    const action = String(log.action || '');
    const escapedModule = moduleFilter.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const actionPrefixRegex = new RegExp(`^${escapedModule}[_:]`, 'i');
    if (entityType !== moduleFilter && !actionPrefixRegex.test(action)) {
      return false;
    }
  }

  if (search) {
    const q = search.toLowerCase();
    const haystacks = [
      log.userName,
      log.action,
      log.entityType,
      log.details,
    ].map((v) => String(v || '').toLowerCase());
    if (!haystacks.some((v) => v.includes(q))) {
      return false;
    }
  }

  return true;
};

export const getAdminReports = async (req, res) => {
  const startDate = typeof req.query.startDate === 'string' ? req.query.startDate.trim() : '';
  const endDate = typeof req.query.endDate === 'string' ? req.query.endDate.trim() : '';
  const start = parseDate(startDate);
  const end = parseDate(endDate, true);

  if ((startDate && !start) || (endDate && !end) || (start && end && start > end)) {
    return res.status(400).json({
      success: false,
      message: 'Enter a valid date range with the start on or before the end.',
    });
  }
  if (start && end && (end.getTime() - start.getTime()) / 86400000 > 366) {
    return res.status(400).json({
      success: false,
      message: 'Report date ranges cannot exceed 366 days.',
    });
  }

  const role = typeof req.query.role === 'string' ? req.query.role.trim() : '';
  const department = typeof req.query.department === 'string' ? req.query.department.trim() : '';
  const userId = typeof req.query.userId === 'string' ? req.query.userId.trim() : '';
  const moduleFilter = typeof req.query.module === 'string' ? req.query.module.trim() : '';
  const actionFilter = typeof req.query.action === 'string' ? req.query.action.trim() : '';
  const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 100) : '';

  try {
    const actualEnd = end || new Date();
    const actualStart = start || new Date(actualEnd.getTime() - 29 * 86400000);
    const now = new Date();

    const [
      allUsers,
      patientCount,
      clinicVisits,
      departmentRecords,
      roleOptions,
      masterDataRecords,
      allAuditLogs,
    ] = await Promise.all([
      prisma.user.findMany({
        select: {
          id: true,
          name: true,
          username: true,
          role: true,
          department: true,
          status: true,
          createdAt: true,
          lastLogin: true,
          failedLoginAttempts: true,
          loginLockedUntil: true,
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.patient.count(),
      prisma.clinicVisit.count({
        where:
          start || end
            ? {
                visitDate: {
                  ...(start ? { gte: start } : {}),
                  ...(end ? { lte: end } : {}),
                },
              }
            : undefined,
      }),
      prisma.department.findMany({
        select: {
          id: true,
          name: true,
          status: true,
        },
      }),
      prisma.rolePermission.findMany({
        select: {
          roleName: true,
          displayName: true,
        },
        orderBy: { displayName: 'asc' },
      }),
      prisma.masterDataRecord.findMany({
        select: {
          category: true,
          status: true,
        },
      }),
      prisma.auditLog.findMany({
        select: {
          id: true,
          userId: true,
          userName: true,
          action: true,
          details: true,
          entityType: true,
          entityId: true,
          changes: true,
          createdAt: true,
        },
        orderBy: { createdAt: 'desc' },
        take: 5000,
      }),
    ]);

    const filteredUsers = allUsers.filter((user) =>
      matchesUserFilters(user, { role, department })
    );

    const matchingUserIds = new Set(filteredUsers.map((u) => String(u.id)));
    const hasUserConstraint = Boolean(userId || role || department);
    const allowedUserId = userId
      ? (!role && !department) || matchingUserIds.has(userId)
        ? userId
        : '__none__'
      : '';

    let totalUsers = 0;
    let activeUsers = 0;
    let inactiveUsers = 0;
    let onLeaveUsers = 0;
    let loginCountersSum = 0;
    let lockedAccountsCount = 0;

    const roleCountsMap = new Map();
    const departmentCountsMap = new Map();
    const trendCountsByDay = new Map();

    for (const user of filteredUsers) {
      totalUsers += 1;
      if (user.status === 'Active') activeUsers += 1;
      else if (user.status === 'Inactive') inactiveUsers += 1;
      else if (user.status === 'On Leave') onLeaveUsers += 1;

      const roleLabel = user.role || 'Unassigned';
      roleCountsMap.set(roleLabel, (roleCountsMap.get(roleLabel) || 0) + 1);

      const deptLabel = user.department || 'Unassigned';
      departmentCountsMap.set(deptLabel, (departmentCountsMap.get(deptLabel) || 0) + 1);

      loginCountersSum += Number(user.failedLoginAttempts || 0);
      if (user.loginLockedUntil && new Date(user.loginLockedUntil) > now) {
        lockedAccountsCount += 1;
      }

      if (user.createdAt) {
        const createdAt = new Date(user.createdAt);
        if (createdAt >= actualStart && createdAt <= actualEnd) {
          const dayKey = createdAt.toISOString().slice(0, 10);
          trendCountsByDay.set(dayKey, (trendCountsByDay.get(dayKey) || 0) + 1);
        }
      }
    }

    const totalDepartments = departmentRecords.length;
    const activeDepartments = departmentRecords.filter((d) => d.status === 'Active').length;
    const inactiveDepartments = departmentRecords.filter((d) => d.status === 'Inactive').length;

    const dateScopedAuditLogs =
      start || end
        ? allAuditLogs.filter((log) => {
            if (!log.createdAt) return false;
            const dt = new Date(log.createdAt);
            if (start && dt < start) return false;
            if (end && dt > end) return false;
            return true;
          })
        : allAuditLogs;

    const auditActionOptions = [
      ...new Set(dateScopedAuditLogs.map((l) => l.action).filter(Boolean)),
    ]
      .sort()
      .slice(0, 100);

    const visibleAuditLogs = allAuditLogs
      .filter((log) =>
        matchesAuditFilters(log, {
          start,
          end,
          hasUserConstraint,
          allowedUserId,
          matchingUserIds,
          actionFilter,
          moduleFilter,
          search,
        })
      )
      .slice(0, 1000);

    const auditTotalCount = allAuditLogs.filter((log) =>
      matchesAuditFilters(log, {
        start,
        end,
        hasUserConstraint,
        allowedUserId,
        matchingUserIds,
        actionFilter,
        moduleFilter,
        search,
      })
    ).length;

    const failedLoginEvents = visibleAuditLogs.filter((log) =>
      ['LOGIN_FAILED', 'AUTH_LOGIN_FAILED'].includes(log.action)
    ).length;

    const unauthorizedEvents = visibleAuditLogs.filter((log) =>
      ['UNAUTHORIZED_ACCESS', 'ACCESS_DENIED'].includes(log.action)
    ).length;

    const masterCountsByCat = new Map();
    for (const rec of masterDataRecords) {
      const cat = rec.category || 'uncategorized';
      const entry = masterCountsByCat.get(cat) || { total: 0, active: 0, inactive: 0 };
      entry.total += 1;
      if (rec.status === 'Active') entry.active += 1;
      else if (rec.status === 'Inactive') entry.inactive += 1;
      masterCountsByCat.set(cat, entry);
    }

    const departmentStatusSummary = {
      total: totalDepartments,
      active: activeDepartments,
      inactive: inactiveDepartments,
    };

    const masterData = masterDataReportCategories.map(({ value, label }) => {
      const item =
        value === 'department'
          ? departmentStatusSummary
          : masterCountsByCat.get(value) || { total: 0, active: 0, inactive: 0 };
      return {
        category: value,
        label,
        total: item.total || 0,
        active: item.active || 0,
        inactive: item.inactive || 0,
      };
    });

    const securityActions = new Set([
      'ROLE_CREATED',
      'ROLE_DELETED',
      'ROLE_PERMISSIONS_UPDATED',
      'ROLE_PERMISSIONS_RESET',
      'USER_STATUS_CHANGED',
    ]);
    const securityEvents = visibleAuditLogs.filter((log) => securityActions.has(log.action));

    const roleFilterOptions = new Map(
      roleOptions.map(({ roleName, displayName }) => [
        roleName,
        { value: roleName, label: displayName || roleName },
      ])
    );
    for (const label of roleCountsMap.keys()) {
      const value = label === 'Unassigned' ? '__unassigned__' : label;
      if (!roleFilterOptions.has(value)) {
        roleFilterOptions.set(value, { value, label });
      }
    }
    roleFilterOptions.set('__unassigned__', { value: '__unassigned__', label: 'Unassigned' });

    const usersForTable = filteredUsers.slice(0, 1000);

    return res.status(200).json({
      success: true,
      generatedAt: new Date().toISOString(),
      data: {
        overview: {
          totalUsers,
          activeUsers,
          inactiveUsers,
          registeredPatients: patientCount,
          clinicVisits,
          totalDepartments,
          activeDepartments,
        },
        userAnalytics: {
          byRole: normalizeGroupRowsFromMap(roleCountsMap),
          byDepartment: normalizeGroupRowsFromMap(departmentCountsMap),
          byStatus: [
            { label: 'Active', count: activeUsers },
            { label: 'Inactive', count: inactiveUsers },
            { label: 'On Leave', count: onLeaveUsers },
          ],
          registrationTrend: createDailyTrend(actualStart, actualEnd, trendCountsByDay),
          users: usersForTable.map((user) => ({
            id: user.id,
            _id: user.id,
            name: user.name,
            username: user.username,
            role: user.role || 'Unassigned',
            department: user.department || 'Unassigned',
            status: user.status,
            createdAt: user.createdAt,
            lastLogin: user.lastLogin,
          })),
          loginActivity: {
            available: false,
            message:
              'Login timestamps are stored as a latest-login snapshot only; historical login events are not recorded.',
          },
        },
        audit: {
          totalCount: auditTotalCount,
          rows: visibleAuditLogs.map((log) => ({
            id: log.id,
            _id: log.id,
            user: log.userName || 'Unknown user',
            action: log.action,
            module: log.entityType || (log.action.split(/[_:]/)[0] || 'system'),
            record: log.details || '—',
            date: log.createdAt,
            status: null,
          })),
          options: {
            users: allUsers
              .map(({ id, name, username }) => ({ id, _id: id, name, username }))
              .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')))
              .slice(0, 2000),
            roles: [...roleFilterOptions.values()],
            departments: [...departmentCountsMap.keys()],
            actions: auditActionOptions,
            modules: [
              ...new Set(
                visibleAuditLogs
                  .map((log) => log.entityType || log.action.split(/[_:]/)[0])
                  .filter(Boolean)
              ),
            ].sort(),
          },
        },
        masterData,
        security: {
          failedLoginAttempts: {
            available: failedLoginEvents > 0,
            events: failedLoginEvents,
            currentAccountCounters: loginCountersSum,
            lockedAccounts: lockedAccountsCount,
            message: failedLoginEvents
              ? 'Login failure event counts are based on recorded audit events.'
              : 'Historical failed-login events are not recorded. User account records expose only a resettable failed-attempt counter and current lockout state.',
          },
          unauthorizedAccess: {
            available: unauthorizedEvents > 0,
            events: unauthorizedEvents,
            message: unauthorizedEvents
              ? 'Events reflect matching records in the audit log.'
              : 'Unauthorized-access events are not currently written to the audit log.',
          },
          roleAndPermissionChanges: securityEvents
            .filter((log) => String(log.action || '').startsWith('ROLE_'))
            .map((log) => ({
              id: log.id,
              _id: log.id,
              user: log.userName || 'Unknown user',
              action: log.action,
              details: log.details || '—',
              date: log.createdAt,
            })),
          accountStatusChanges: securityEvents
            .filter((log) => log.action === 'USER_STATUS_CHANGED')
            .map((log) => ({
              id: log.id,
              _id: log.id,
              user: log.userName || 'Unknown user',
              action: log.action,
              details: log.details || '—',
              date: log.createdAt,
            })),
        },
      },
    });
  } catch (error) {
    console.error('Failed to generate System Admin reports:', error);
    return res.status(500).json({
      success: false,
      message: 'Unable to load System Admin reports.',
    });
  }
};
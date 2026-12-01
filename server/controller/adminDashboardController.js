import prisma from '../db/db.js';

const securityActionRegex = /^(AUTH_LOGIN_FAILED|UNAUTHORIZED_ACCESS|ACCESS_DENIED)/i;
const recentActivityLimit = 8;
const securityAlertPeriodDays = 30;

const getActivityModule = (event) => {
  const entity = String(event.entityType || '').toLowerCase();
  if (entity.includes('user') || /^USER_/i.test(event.action)) return 'User Management';
  if (entity.includes('role') || /^ROLE_/i.test(event.action)) return 'Roles & Permissions';
  if (entity.includes('department') || /^DEPARTMENT_/i.test(event.action)) return 'Departments';
  if (entity.includes('master_data') || /^MASTER_DATA_/i.test(event.action)) return 'Master Data';
  if (
    entity === 'authentication' ||
    /^(AUTH|LOGIN|LOGOUT|UNAUTHORIZED|ACCESS_DENIED)/i.test(event.action)
  ) {
    return 'Security';
  }
  if (entity === 'system_settings') return 'System Settings';
  return entity ? entity.replaceAll('_', ' ') : 'System';
};

export const getAdminDashboardData = async (req, res) => {
  try {
    const alertSince = new Date(Date.now() - securityAlertPeriodDays * 24 * 60 * 60 * 1000);

    const [
      allUsers,
      departmentRecords,
      recentActivities,
      recentAuditEvents,
    ] = await Promise.all([
      prisma.user.findMany({
        select: {
          id: true,
          role: true,
          roles: true,
          status: true,
          departmentId: true,
          department: true,
        },
      }),
      prisma.department.findMany({
        select: {
          id: true,
          name: true,
          code: true,
          status: true,
        },
        orderBy: { name: 'asc' },
      }),
      prisma.auditLog.findMany({
        select: {
          id: true,
          userName: true,
          userRole: true,
          action: true,
          result: true,
          entityType: true,
          createdAt: true,
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: recentActivityLimit,
      }),
      prisma.auditLog.findMany({
        where: {
          createdAt: { gte: alertSince },
        },
        select: {
          action: true,
        },
      }),
    ]);

    let totalUsers = 0;
    let activeUsers = 0;
    const staffCountsById = new Map();
    const staffCountsByName = new Map();
    const roleStats = new Map();

    for (const user of allUsers) {
      totalUsers += 1;
      if (user.status === 'Active') {
        activeUsers += 1;
      }

      const roleName = user.role || 'Unassigned';
      const stats = roleStats.get(roleName) || {
        role: roleName,
        total: 0,
        active: 0,
        inactive: 0,
        onLeave: 0,
      };
      stats.total += 1;
      if (user.status === 'Active') stats.active += 1;
      else if (user.status === 'Inactive') stats.inactive += 1;
      else if (user.status === 'On Leave') stats.onLeave += 1;
      roleStats.set(roleName, stats);

      const rolesArray = Array.isArray(user.roles) ? user.roles : [];
      const isAdminUser =
        String(user.role || '').toLowerCase() === 'admin' ||
        rolesArray.some((r) => String(r).toLowerCase() === 'admin');

      if (user.status === 'Active' && !isAdminUser) {
        if (user.departmentId) {
          const key = String(user.departmentId);
          staffCountsById.set(key, (staffCountsById.get(key) || 0) + 1);
        } else if (user.department) {
          staffCountsByName.set(
            String(user.department),
            (staffCountsByName.get(String(user.department)) || 0) + 1
          );
        }
      }
    }

    const totalDepartments = departmentRecords.length;
    const securityAlerts = recentAuditEvents.filter((event) =>
      securityActionRegex.test(String(event.action || ''))
    ).length;

    return res.status(200).json({
      success: true,
      data: {
        summary: {
          totalUsers,
          activeUsers,
          totalDepartments,
          securityAlerts,
          securityAlertPeriodDays,
        },
        departments: departmentRecords.map((department) => ({
          id: department.id,
          _id: department.id,
          name: department.name,
          code: department.code,
          status: department.status || 'Unknown',
          activeStaffCount:
            (staffCountsById.get(String(department.id)) || 0) +
            (staffCountsByName.get(department.name) || 0),
        })),
        userRoleStats: [...roleStats.values()].sort((left, right) => right.total - left.total),
        recentActivities: recentActivities.map((event) => ({
          id: event.id,
          _id: event.id,
          action: event.action,
          actor: event.userName || 'Unknown user',
          role: event.userRole || 'Not recorded',
          module: getActivityModule(event),
          result: event.result || 'success',
          createdAt: event.createdAt,
        })),
      },
    });
  } catch (error) {
    console.error('Failed to load System Admin dashboard data:', error);
    return res.status(500).json({
      success: false,
      message: 'Unable to load System Admin dashboard data.',
    });
  }
};
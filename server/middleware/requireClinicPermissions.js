import prisma from '../db/db.js';

const normalizeForCompare = (value) =>
  String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ');

export const requireClinicPermissions = (...requiredPermissions) => async (req, res, next) => {
  const activeRole = String(req.user?.activeRole || req.user?.role || '').trim();
  if (!activeRole || !requiredPermissions.length) {
    return res.status(403).json({ success: false, message: 'Required role permissions are unavailable.' });
  }

  try {
    const normalizedRoleName = normalizeForCompare(activeRole);
    const normalizedRoleCode = activeRole.toUpperCase().replace(/[\s-]+/g, '_');

    const candidates = await prisma.rolePermission.findMany({
      where: {
        OR: [
          { roleCode: normalizedRoleCode },
          { roleCode: activeRole },
          { roleName: { equals: activeRole, mode: 'insensitive' } },
          { roleName: { equals: normalizedRoleName, mode: 'insensitive' } },
          { displayName: { equals: activeRole, mode: 'insensitive' } },
          { displayName: { equals: normalizedRoleName, mode: 'insensitive' } },
        ],
      },
      select: {
        status: true,
        permissions: true,
      },
    });

    const role = candidates.find(
      (item) => item.status === null || item.status === undefined || item.status === 'Active'
    );

    const permissionsList = Array.isArray(role?.permissions) ? role.permissions : [];
    const granted = new Set(permissionsList);
    const missing = requiredPermissions.filter((permission) => !granted.has(permission));

    if (missing.length) {
      return res.status(403).json({
        success: false,
        message: 'Your active role does not grant the required patient-record permissions.',
      });
    }

    return next();
  } catch (error) {
    console.error('Unable to verify clinic permissions:', error);
    return res.status(503).json({ success: false, message: 'Unable to verify your role permissions. Please try again.' });
  }
};
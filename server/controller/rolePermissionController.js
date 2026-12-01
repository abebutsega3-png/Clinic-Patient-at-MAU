import prisma from '../db/db.js';
import { writeAuditEvent } from '../utils/auditLogger.js';
import {
  allClinicPermissions,
  getDefaultRolePermissions,
} from '../module/seedRolesAndPermissions.js';

const allowedPermissions = new Set(allClinicPermissions);
const clinicalDeletePermissions = new Set([
  'clinical_records:delete',
  'prescriptions:delete',
  'lab_results:delete',
]);
const privilegedPermissionPrefixes = new Set([
  'users',
  'roles',
  'master_data',
  'audit_logs',
  'system_settings',
]);

const isSystemRoleName = (roleName) =>
  ['admin', 'system_admin'].includes(
    roleName.trim().toLowerCase().replace(/[\s-]+/g, '_')
  );

const isReservedSystemRole = (roleName, displayName, roleCode) =>
  isSystemRoleName(roleName) ||
  (typeof displayName === 'string' && isSystemRoleName(displayName)) ||
  (typeof roleCode === 'string' && isSystemRoleName(roleCode));

const normalizeRoleCode = (value) =>
  value.trim().toUpperCase().replace(/[\s-]+/g, '_');

const hasSystemManagementPermissions = (permissions) =>
  permissions.some((permission) => {
    const [moduleName, action] = permission.split(':');
    return (
      privilegedPermissionPrefixes.has(moduleName) ||
      (moduleName === 'departments' && action !== 'view')
    );
  });

const hasValidRoleId = (id) =>
  typeof id === 'string' && id.trim().length > 0 && id.trim().length <= 128;

const attachIdAliases = (record) => {
  if (!record || typeof record !== 'object') return record;
  const rawId = record.id ?? record._id;
  return rawId !== undefined ? { ...record, id: String(rawId), _id: String(rawId) } : record;
};

const permissionsAreValid = (permissions) =>
  Array.isArray(permissions) &&
  permissions.every(
    (permission) =>
      typeof permission === 'string' &&
      allowedPermissions.has(permission) &&
      !clinicalDeletePermissions.has(permission)
  ) &&
  permissions.every((permission) => {
    const separator = permission.lastIndexOf(':');
    if (separator < 0 || permission.slice(separator + 1) === 'view') return true;
    return permissions.includes(`${permission.slice(0, separator)}:view`);
  });

export const getRoles = async (req, res) => {
  try {
    const [roles, allUsers] = await Promise.all([
      prisma.rolePermission.findMany({
        orderBy: [{ createdAt: 'asc' }, { roleName: 'asc' }],
      }),
      prisma.user.findMany({
        select: { role: true },
      }),
    ]);

    const countByRole = new Map();
    for (const u of allUsers) {
      if (u.role) {
        countByRole.set(u.role, (countByRole.get(u.role) || 0) + 1);
      }
    }

    const rolesWithCounts = roles.map((role) => {
      const formatted = attachIdAliases(role);
      return {
        ...formatted,
        userCount: countByRole.get(formatted.roleName) || 0,
        hasDefaults: Boolean(getDefaultRolePermissions(formatted.roleName)),
      };
    });

    return res.status(200).json({ success: true, data: rolesWithCounts });
  } catch (error) {
    console.error('Failed to load roles and permissions:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Unable to load roles and permissions.' });
  }
};

export const createRole = async (req, res) => {
  const {
    roleName,
    roleCode,
    displayName,
    description = '',
    departmentId,
    permissions = [],
    status = 'Active',
    isClearanceOffice = false,
  } = req.body || {};

  const normalizedName = typeof roleName === 'string' ? roleName.trim().toLowerCase() : '';
  const normalizedCode = typeof roleCode === 'string' ? roleCode.trim().toUpperCase() : '';
  const normalizedDisplayName = typeof displayName === 'string' ? displayName.trim() : '';
  const cleanDeptId = typeof departmentId === 'string' ? departmentId.trim() : '';

  if (
    !/^[a-z][a-z0-9_-]{1,39}$/.test(normalizedName) ||
    !/^[A-Z][A-Z0-9_-]{1,39}$/.test(normalizedCode) ||
    normalizedName !== normalizedCode.toLowerCase() ||
    isReservedSystemRole(normalizedName, normalizedDisplayName, normalizedCode) ||
    !normalizedDisplayName ||
    typeof description !== 'string' ||
    !['Active', 'Inactive'].includes(status) ||
    typeof isClearanceOffice !== 'boolean' ||
    !permissionsAreValid(permissions) ||
    hasSystemManagementPermissions(permissions) ||
    (cleanDeptId && !hasValidRoleId(cleanDeptId))
  ) {
    return res.status(400).json({
      success: false,
      message:
        'Provide a valid role name, unique role code, department, status, and permissions.',
    });
  }

  try {
    const existingRoles = await prisma.rolePermission.findMany({
      select: {
        id: true,
        roleName: true,
        roleCode: true,
        displayName: true,
        displayNameKey: true,
      },
    });

    const codePattern = new RegExp(
      `^${normalizedCode.replace(/[-_]+/g, '[_\\s-]+')}$`,
      'i'
    );
    const displayRegex = new RegExp(
      `^${normalizedDisplayName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`,
      'i'
    );
    const normalizedCodeUpper = normalizeRoleCode(normalizedCode);

    const duplicateRole = existingRoles.find(
      (r) =>
        String(r.roleName || '').toLowerCase() === normalizedName ||
        codePattern.test(String(r.roleName || '')) ||
        String(r.roleCode || '').toUpperCase() === normalizedCode ||
        String(r.roleCode || '').toUpperCase() === normalizedCodeUpper ||
        String(r.displayNameKey || '').toLowerCase() ===
          normalizedDisplayName.toLowerCase() ||
        displayRegex.test(String(r.displayName || ''))
    );

    if (duplicateRole) {
      return res
        .status(409)
        .json({ success: false, message: 'A role with this name or code already exists.' });
    }

    let department = null;
    if (cleanDeptId) {
      department = await prisma.department.findFirst({
        where: { id: cleanDeptId, status: 'Active' },
        select: { id: true, name: true },
      });
      if (!department) {
        return res
          .status(400)
          .json({ success: false, message: 'Select an active department or unit.' });
      }
    }

    const created = await prisma.rolePermission.create({
      data: {
        roleName: normalizedName,
        roleCode: normalizedCode,
        displayName: normalizedDisplayName,
        displayNameKey: normalizedDisplayName.toLowerCase(),
        description: description.trim(),
        department: department?.name || '',
        departmentId: department ? String(department.id) : null,
        status,
        isClearanceOffice,
        permissions: [...new Set(permissions)],
        isLocked: false,
      },
    });

    const role = attachIdAliases(created);

    await writeAuditEvent({
      req,
      action: 'ROLE_CREATED',
      details: `Created role ${role.roleName} (${role.roleCode}) for ${
        role.department || 'no department'
      }.`,
      entityType: 'roles',
      entityId: role.id,
      changes: [
        { field: 'roleName', from: '', to: role.roleName },
        { field: 'roleCode', from: '', to: role.roleCode },
        { field: 'permissions', from: '', to: role.permissions.join(', ') },
      ],
    });

    return res.status(201).json({
      success: true,
      message: 'Role created.',
      data: { ...role, userCount: 0, hasDefaults: false },
    });
  } catch (error) {
    if (error?.code === 'P2002') {
      return res
        .status(409)
        .json({ success: false, message: 'A role with this name or code already exists.' });
    }
    console.error('Failed to create role:', error);
    return res.status(500).json({ success: false, message: 'Unable to create role.' });
  }
};

export const getRoleUsers = async (req, res) => {
  const id = typeof req.params?.id === 'string' ? req.params.id.trim() : '';
  if (!hasValidRoleId(id)) {
    return res.status(400).json({ success: false, message: 'Role ID is invalid.' });
  }

  try {
    const role = await prisma.rolePermission.findUnique({
      where: { id },
      select: { roleName: true },
    });
    if (!role) {
      return res.status(404).json({ success: false, message: 'Role not found.' });
    }

    const users = await prisma.user.findMany({
      where: { role: role.roleName },
      select: {
        id: true,
        name: true,
        username: true,
        department: true,
        status: true,
        lastLogin: true,
      },
      orderBy: { name: 'asc' },
      take: 100,
    });

    return res.status(200).json({ success: true, data: users.map(attachIdAliases) });
  } catch (error) {
    console.error('Failed to load users for role:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Unable to load users for this role.' });
  }
};

export const updateRolePermissions = async (req, res) => {
  const id = typeof req.params?.id === 'string' ? req.params.id.trim() : '';
  const { permissions, displayName, description } = req.body || {};

  if (!hasValidRoleId(id)) {
    return res.status(400).json({ success: false, message: 'Role ID is invalid.' });
  }
  if (!permissionsAreValid(permissions)) {
    return res.status(400).json({
      success: false,
      message:
        'Every permission must be valid, must include View before other actions, and cannot delete clinical records.',
    });
  }

  try {
    const role = await prisma.rolePermission.findUnique({ where: { id } });
    if (!role) {
      return res.status(404).json({ success: false, message: 'Role not found.' });
    }
    if (String(role.roleName || '').toLowerCase() === 'admin') {
      return res.status(403).json({
        success: false,
        message: 'The System Admin role is locked and cannot be edited.',
      });
    }
    if (hasSystemManagementPermissions(permissions)) {
      return res.status(403).json({
        success: false,
        message:
          'System management permissions can only be assigned to the locked System Admin role.',
      });
    }

    const previousPermissions = Array.isArray(role.permissions) ? role.permissions : [];
    const grantedPermissions = permissions.filter(
      (permission) => !previousPermissions.includes(permission)
    );
    const removedPermissions = previousPermissions.filter(
      (permission) => !permissions.includes(permission)
    );
    const previousDisplayName = role.displayName;
    const previousDescription = role.description;

    const nextPermissions = [...new Set(permissions)];
    let nextDisplayName = role.displayName;
    let nextDisplayNameKey = role.displayNameKey;

    if (typeof displayName === 'string' && displayName.trim()) {
      const cleanDisplayName = displayName.trim();
      if (isSystemRoleName(cleanDisplayName)) {
        return res
          .status(403)
          .json({ success: false, message: 'System Admin is a reserved role.' });
      }
      const displayNameKey = cleanDisplayName.toLowerCase();
      const displayRegex = new RegExp(
        `^${cleanDisplayName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`,
        'i'
      );

      const otherRoles = await prisma.rolePermission.findMany({
        where: { NOT: { id: role.id } },
        select: { id: true, displayName: true, displayNameKey: true },
      });

      const duplicateName = otherRoles.find(
        (r) =>
          String(r.displayNameKey || '').toLowerCase() === displayNameKey ||
          displayRegex.test(String(r.displayName || ''))
      );

      if (duplicateName) {
        return res
          .status(409)
          .json({ success: false, message: 'That role name is already in use.' });
      }

      nextDisplayName = cleanDisplayName;
      nextDisplayNameKey = displayNameKey;
    }

    const nextDescription =
      typeof description === 'string' ? description.trim() : role.description;

    const updated = await prisma.rolePermission.update({
      where: { id: role.id },
      data: {
        permissions: nextPermissions,
        displayName: nextDisplayName,
        displayNameKey: nextDisplayNameKey,
        description: nextDescription,
      },
    });

    const savedRole = attachIdAliases(updated);

    await writeAuditEvent({
      req,
      action: 'ROLE_PERMISSIONS_UPDATED',
      details: `Updated permissions for role ${savedRole.roleName}. Granted: ${
        grantedPermissions.join(', ') || 'none'
      }. Removed: ${removedPermissions.join(', ') || 'none'}.`,
      entityType: 'roles',
      entityId: savedRole.id,
      changes: [
        ...(grantedPermissions.length || removedPermissions.length
          ? [
              {
                field: 'permissions',
                from: previousPermissions.join(', '),
                to: savedRole.permissions.join(', '),
              },
            ]
          : []),
        ...(previousDisplayName !== savedRole.displayName
          ? [
              {
                field: 'displayName',
                from: previousDisplayName,
                to: savedRole.displayName,
              },
            ]
          : []),
        ...(previousDescription !== savedRole.description
          ? [
              {
                field: 'description',
                from: previousDescription,
                to: savedRole.description,
              },
            ]
          : []),
      ],
    });

    return res.status(200).json({
      success: true,
      message: 'Role permissions updated.',
      data: savedRole,
    });
  } catch (error) {
    console.error('Failed to update role permissions:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Unable to update role permissions.' });
  }
};

export const resetRolePermissions = async (req, res) => {
  const id = typeof req.params?.id === 'string' ? req.params.id.trim() : '';
  if (!hasValidRoleId(id)) {
    return res.status(400).json({ success: false, message: 'Role ID is invalid.' });
  }

  try {
    const role = await prisma.rolePermission.findUnique({ where: { id } });
    if (!role) {
      return res.status(404).json({ success: false, message: 'Role not found.' });
    }
    if (String(role.roleName || '').toLowerCase() === 'admin') {
      return res
        .status(403)
        .json({ success: false, message: 'The System Admin role is locked.' });
    }

    const defaults = getDefaultRolePermissions(role.roleName);
    if (!defaults) {
      return res.status(400).json({
        success: false,
        message: 'This custom role has no default permissions to restore.',
      });
    }

    const previousPermissions = Array.isArray(role.permissions) ? role.permissions : [];

    const updated = await prisma.rolePermission.update({
      where: { id: role.id },
      data: {
        permissions: defaults.permissions,
        displayName: defaults.displayName,
        description: defaults.description,
        responsibilities: defaults.responsibilities,
        reports: defaults.reports,
      },
    });

    const savedRole = attachIdAliases(updated);

    await writeAuditEvent({
      req,
      action: 'ROLE_PERMISSIONS_RESET',
      details: `Restored default permissions for role ${savedRole.roleName}.`,
      entityType: 'roles',
      entityId: savedRole.id,
      changes: [
        {
          field: 'permissions',
          from: previousPermissions.join(', '),
          to: savedRole.permissions.join(', '),
        },
      ],
    });

    return res.status(200).json({
      success: true,
      message: 'Role restored to its default permissions.',
      data: savedRole,
    });
  } catch (error) {
    console.error('Failed to reset role permissions:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Unable to restore default permissions.' });
  }
};

export const deleteRole = async (req, res) => {
  const id = typeof req.params?.id === 'string' ? req.params.id.trim() : '';
  if (!hasValidRoleId(id)) {
    return res.status(400).json({ success: false, message: 'Role ID is invalid.' });
  }

  try {
    const role = await prisma.rolePermission.findUnique({ where: { id } });
    if (!role) {
      return res.status(404).json({ success: false, message: 'Role not found.' });
    }
    if (role.isLocked || String(role.roleName || '').toLowerCase() === 'admin') {
      return res
        .status(403)
        .json({ success: false, message: 'System roles cannot be deleted.' });
    }

    const matchingUsers = await prisma.user.findMany({
      select: { role: true, roles: true },
    });
    const assignedUsers = matchingUsers.filter(
      (u) =>
        u.role === role.roleName ||
        (Array.isArray(u.roles) && u.roles.includes(role.roleName))
    ).length;

    if (assignedUsers) {
      return res.status(409).json({
        success: false,
        message: `This role is assigned to ${assignedUsers} user(s). Reassign them before deleting it.`,
      });
    }

    await prisma.rolePermission.delete({ where: { id: role.id } });

    await writeAuditEvent({
      req,
      action: 'ROLE_DELETED',
      details: `Deleted role ${role.roleName}.`,
      entityType: 'roles',
      entityId: String(role.id),
      changes: [
        { field: 'roleName', from: role.roleName, to: '' },
        { field: 'roleCode', from: role.roleCode, to: '' },
      ],
    });

    return res.status(200).json({ success: true, message: 'Role deleted.' });
  } catch (error) {
    console.error('Failed to delete role:', error);
    return res.status(500).json({ success: false, message: 'Unable to delete role.' });
  }
};
import prisma from '../db/db.js';
import { writeAuditEvent } from '../utils/auditLogger.js';

const isValidRecordId = (value) =>
  typeof value === 'string' && value.trim().length > 0 && value.trim().length <= 128;

const attachIdAliases = (record) => {
  if (!record || typeof record !== 'object') return record;
  const rawId = record.id ?? record._id;
  return rawId !== undefined ? { ...record, id: String(rawId), _id: String(rawId) } : record;
};

const auditDepartmentChange = (req, department, action, changes) =>
  writeAuditEvent({
    req,
    action,
    details: `${action.replaceAll('_', ' ')}: ${department.name} (${department.code}).`,
    entityType: 'department',
    entityId: String(department.id ?? department._id),
    changes,
  });

// Get all departments with filters & search
export const getDepartments = async (req, res) => {
  try {
    const search = typeof req.query?.search === 'string' ? req.query.search.trim() : '';
    const status = typeof req.query?.status === 'string' ? req.query.status.trim() : '';

    const where = {
      ...(status && status !== 'All Status' ? { status } : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: 'insensitive' } },
              { code: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const departments = await prisma.department.findMany({
      where,
      orderBy: { name: 'asc' },
    });

    const formatted = departments.map(attachIdAliases);
    return res.status(200).json({ success: true, count: formatted.length, data: formatted });
  } catch (error) {
    console.error('Failed to load departments:', error);
    return res.status(500).json({ success: false, message: 'Unable to load departments.' });
  }
};

export const getShiftAssignmentDepartments = async (req, res) => {
  try {
    const departments = await prisma.department.findMany({
      where: { status: 'Active' },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });

    return res.status(200).json({ success: true, data: departments.map(attachIdAliases) });
  } catch (error) {
    console.error('Failed to load active shift assignment departments:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Unable to load active departments.' });
  }
};

export const getDepartmentStaff = async (req, res) => {
  try {
    const users = await prisma.user.findMany({
      where: {
        status: 'Active',
        NOT: { role: { equals: 'Admin', mode: 'insensitive' } },
      },
      select: { id: true, name: true, role: true, roles: true, position: true },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });

    const staff = users
      .filter((u) => {
        const rolesList = Array.isArray(u.roles) ? u.roles : [];
        return !rolesList.some((r) => String(r).trim().toLowerCase() === 'admin');
      })
      .map((u) => attachIdAliases({ id: u.id, name: u.name, role: u.role, position: u.position }));

    return res.status(200).json({ success: true, data: staff });
  } catch (error) {
    console.error('Failed to load department staff:', error);
    return res.status(500).json({ success: false, message: 'Unable to load registered staff.' });
  }
};

// Create a new department
export const createDepartment = async (req, res) => {
  try {
    const body = req.body || {};
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const code = typeof body.code === 'string' ? body.code.trim().toUpperCase() : '';

    if (
      name.length < 2 ||
      name.length > 120 ||
      !/^[A-Z0-9][A-Z0-9_-]{1,39}$/.test(code)
    ) {
      return res
        .status(400)
        .json({ success: false, message: 'Provide a department name and a valid unique code.' });
    }

    if (
      (body.status !== undefined && !['Active', 'Inactive'].includes(body.status)) ||
      (body.description !== undefined && typeof body.description !== 'string') ||
      (body.location !== undefined && typeof body.location !== 'string') ||
      (body.departmentType !== undefined && typeof body.departmentType !== 'string')
    ) {
      return res.status(400).json({
        success: false,
        message: 'Department description, location, type, or status is invalid.',
      });
    }

    const existing = await prisma.department.findFirst({
      where: {
        OR: [{ code }, { name: { equals: name, mode: 'insensitive' } }],
      },
      select: { id: true },
    });

    if (existing) {
      return res
        .status(409)
        .json({ success: false, message: 'A department with this name or code already exists.' });
    }

    let departmentHead = { name: '', role: '' };
    if (body.departmentHeadUserId) {
      const headId = String(body.departmentHeadUserId).trim();
      const candidateUser = isValidRecordId(headId)
        ? await prisma.user.findUnique({
            where: { id: headId },
            select: { id: true, name: true, role: true, roles: true, status: true },
          })
        : null;

      const hasAdminRole =
        String(candidateUser?.role || '').trim().toLowerCase() === 'admin' ||
        (Array.isArray(candidateUser?.roles) &&
          candidateUser.roles.some((r) => String(r).trim().toLowerCase() === 'admin'));

      if (!candidateUser || candidateUser.status !== 'Active' || hasAdminRole) {
        return res
          .status(400)
          .json({ success: false, message: 'Select an active registered staff member.' });
      }

      departmentHead = {
        userId: String(candidateUser.id),
        name: candidateUser.name,
        role: candidateUser.role,
      };
    }

    const {
      id: _ignoredId,
      _id: _ignoredMongoId,
      departmentHeadUserId,
      ...departmentData
    } = body;

    const createdDept = await prisma.department.create({
      data: {
        ...departmentData,
        name,
        code,
        ...(typeof departmentData.description === 'string'
          ? { description: departmentData.description.trim() }
          : {}),
        ...(typeof departmentData.location === 'string'
          ? { location: departmentData.location.trim() }
          : {}),
        ...(typeof departmentData.departmentType === 'string'
          ? { departmentType: departmentData.departmentType.trim() }
          : {}),
        status: departmentData.status || 'Active',
        departmentHead,
      },
    });

    const newDept = attachIdAliases(createdDept);

    await auditDepartmentChange(req, newDept, 'DEPARTMENT_CREATED', [
      { field: 'name', from: '', to: newDept.name },
      { field: 'code', from: '', to: newDept.code },
      { field: 'description', from: '', to: newDept.description || '' },
      { field: 'location', from: '', to: newDept.location || '' },
      { field: 'status', from: '', to: newDept.status },
    ]);

    return res.status(201).json({ success: true, data: newDept });
  } catch (error) {
    if (error?.code === 'P2002') {
      return res
        .status(409)
        .json({ success: false, message: 'A department with this name or code already exists.' });
    }
    console.error('Failed to create department:', error);
    return res.status(500).json({ success: false, message: 'Unable to create department.' });
  }
};

export const updateDepartment = async (req, res) => {
  const id = typeof req.params?.id === 'string' ? req.params.id.trim() : '';
  if (!isValidRecordId(id)) {
    return res.status(400).json({ success: false, message: 'Department ID is invalid.' });
  }

  const { name, code, description = '', location = '' } = req.body || {};
  const normalizedName = typeof name === 'string' ? name.trim() : '';
  const normalizedCode = typeof code === 'string' ? code.trim().toUpperCase() : '';

  if (
    normalizedName.length < 2 ||
    normalizedName.length > 120 ||
    !/^[A-Z0-9][A-Z0-9_-]{1,39}$/.test(normalizedCode) ||
    typeof description !== 'string' ||
    typeof location !== 'string'
  ) {
    return res.status(400).json({
      success: false,
      message: 'Provide a valid department name, code, description, and location.',
    });
  }

  try {
    const department = await prisma.department.findUnique({ where: { id } });
    if (!department) {
      return res.status(404).json({ success: false, message: 'Department not found.' });
    }

    const duplicate = await prisma.department.findFirst({
      where: {
        NOT: { id: department.id },
        OR: [{ code: normalizedCode }, { name: { equals: normalizedName, mode: 'insensitive' } }],
      },
      select: { id: true },
    });

    if (duplicate) {
      return res
        .status(409)
        .json({ success: false, message: 'A department with this name or code already exists.' });
    }

    const nextDescription = description.trim();
    const nextLocation = location.trim();

    const before = {
      name: department.name,
      code: department.code,
      description: department.description || '',
      location: department.location || '',
    };

    const nextValues = {
      name: normalizedName,
      code: normalizedCode,
      description: nextDescription,
      location: nextLocation,
    };

    const changes = Object.keys(before)
      .filter((field) => before[field] !== nextValues[field])
      .map((field) => ({ field, from: before[field], to: nextValues[field] }));

    const saved = await prisma.department.update({
      where: { id: department.id },
      data: nextValues,
    });

    const updatedDept = attachIdAliases(saved);
    if (changes.length) {
      await auditDepartmentChange(req, updatedDept, 'DEPARTMENT_UPDATED', changes);
    }

    return res
      .status(200)
      .json({ success: true, message: 'Department updated.', data: updatedDept });
  } catch (error) {
    if (error?.code === 'P2002') {
      return res
        .status(409)
        .json({ success: false, message: 'A department with this name or code already exists.' });
    }
    console.error('Failed to update department:', error);
    return res.status(500).json({ success: false, message: 'Unable to update department.' });
  }
};

export const updateDepartmentStatus = async (req, res) => {
  const id = typeof req.params?.id === 'string' ? req.params.id.trim() : '';
  if (!isValidRecordId(id)) {
    return res.status(400).json({ success: false, message: 'Department ID is invalid.' });
  }

  const { status } = req.body || {};
  if (!['Active', 'Inactive'].includes(status)) {
    return res.status(400).json({ success: false, message: 'Status must be Active or Inactive.' });
  }

  try {
    const department = await prisma.department.findUnique({ where: { id } });
    if (!department) {
      return res.status(404).json({ success: false, message: 'Department not found.' });
    }

    if (department.status === status) {
      return res.status(200).json({
        success: true,
        message: `Department is already ${status.toLowerCase()}.`,
        data: attachIdAliases(department),
      });
    }

    const previousStatus = department.status;
    const saved = await prisma.department.update({
      where: { id: department.id },
      data: { status },
    });

    const updatedDept = attachIdAliases(saved);
    await auditDepartmentChange(req, updatedDept, 'DEPARTMENT_STATUS_CHANGED', [
      { field: 'status', from: previousStatus, to: status },
    ]);

    return res.status(200).json({
      success: true,
      message: `Department ${status.toLowerCase()} successfully.`,
      data: updatedDept,
    });
  } catch (error) {
    console.error('Failed to update department status:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Unable to update department status.' });
  }
};

// Keep the legacy delete route safe for records already referenced elsewhere.
export const deleteDepartment = async (req, res) => {
  const id = typeof req.params?.id === 'string' ? req.params.id.trim() : '';
  if (!isValidRecordId(id)) {
    return res.status(400).json({ success: false, message: 'Department ID is invalid.' });
  }

  try {
    const department = await prisma.department.findUnique({ where: { id } });
    if (!department) {
      return res.status(404).json({ success: false, message: 'Department not found.' });
    }

    let finalDept = department;
    if (department.status !== 'Inactive') {
      finalDept = await prisma.department.update({
        where: { id: department.id },
        data: { status: 'Inactive' },
      });
      await auditDepartmentChange(req, attachIdAliases(finalDept), 'DEPARTMENT_STATUS_CHANGED', [
        { field: 'status', from: 'Active', to: 'Inactive' },
      ]);
    }

    return res.status(200).json({
      success: true,
      message: 'Department deactivated successfully.',
      data: attachIdAliases(finalDept),
    });
  } catch (error) {
    console.error('Failed to delete department:', error);
    return res.status(500).json({ success: false, message: 'Unable to delete department.' });
  }
};
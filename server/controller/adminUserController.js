import { randomInt } from 'node:crypto';
import bcrypt from 'bcrypt';
import nodemailer from 'nodemailer';
import prisma from '../db/db.js';
import { writeAuditEvent } from '../utils/auditLogger.js';
import { getSecurityPolicy, validatePasswordAgainstPolicy } from '../utils/securityPolicy.js';

const managedUserSelect = {
  id: true,
  name: true,
  username: true,
  email: true,
  employeeId: true,
  phoneNumber: true,
  alternativePhone: true,
  gender: true,
  dateOfBirth: true,
  role: true,
  activeRole: true,
  roles: true,
  department: true,
  departmentId: true,
  status: true,
  dateJoined: true,
  lastLogin: true,
  createdAt: true,
  failedLoginAttempts: true,
  loginLockedUntil: true,
  mustChangePassword: true,
  position: true,
  qualification: true,
  registration: true,
  registrationNo: true,
  licenseNumber: true,
  tokenVersion: true,
};

const formatManagedUser = (user) => {
  if (!user) return null;
  const { tokenVersion: _tv, ...rest } = user;
  return {
    ...rest,
    _id: rest.id,
  };
};

const isNonEmptyId = (value) => typeof value === 'string' && value.trim().length > 0;

const isSmtpConfigured = () => Boolean(
  process.env.SMTP_HOST
  && process.env.SMTP_USER
  && process.env.SMTP_PASS
  && (process.env.SMTP_FROM || process.env.SMTP_USER)
);

const generateTemporaryPassword = (policy) => {
  const characterSets = [
    'abcdefghijkmnopqrstuvwxyz',
    'ABCDEFGHJKLMNPQRSTUVWXYZ',
    '23456789',
    '!@#$%&*?',
  ];
  const requiredSets = [
    policy.requireLetter ? characterSets[0] + characterSets[1] : '',
    policy.requireUppercase ? characterSets[1] : '',
    policy.requireNumber ? characterSets[2] : '',
    policy.requireSpecialCharacter ? characterSets[3] : '',
  ].filter(Boolean);
  const allowedCharacters = [...new Set(characterSets.join(''))].join('');
  const characters = requiredSets.map((set) => set[randomInt(set.length)]);
  while (characters.length < Math.max(policy.minimumPasswordLength, 16)) {
    characters.push(allowedCharacters[randomInt(allowedCharacters.length)]);
  }
  for (let index = characters.length - 1; index > 0; index -= 1) {
    const swapIndex = randomInt(index + 1);
    [characters[index], characters[swapIndex]] = [characters[swapIndex], characters[index]];
  }
  return characters.join('');
};

const sendWelcomeCredentials = async ({ email, name, username, password, mustChangePassword = true }) => {
  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === 'true' || Number(process.env.SMTP_PORT) === 465,
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 20000,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  });
  const loginUrl = process.env.CLIENT_URL || 'http://localhost:5173/login';
  await transporter.sendMail({
    from: process.env.SMTP_FROM || process.env.SMTP_USER,
    to: email,
    subject: 'Your MAU Clinic System account',
    text: [
      `Hello ${name},`,
      '',
      'A clinic system account has been created for you.',
      `Username: ${username}`,
      `Temporary password: ${password}`,
      `Sign in: ${loginUrl}`,
      '',
      mustChangePassword
        ? 'You must change this temporary password immediately after your first sign-in. Do not share it.'
        : 'You may keep this password after your first sign-in. Do not share it.',
    ].join('\n'),
  });
};

const writeAuditLog = async (req, action, details, entityId, changes = []) => {
  try {
    await writeAuditEvent({
      req,
      action,
      details,
      entityType: 'users',
      entityId,
      changes,
    });
    return true;
  } catch (error) {
    console.error(`User change ${action} succeeded, but its audit event could not be recorded:`, error);
    return false;
  }
};

const getActiveAdminCount = async () => {
  const activeUsers = await prisma.user.findMany({
    where: { status: 'Active' },
    select: { id: true, role: true, roles: true },
  });
  return activeUsers.filter((u) => {
    const roleMatch = String(u.role || '').toLowerCase() === 'admin';
    const rolesArrayMatch = Array.isArray(u.roles)
      && u.roles.some((r) => String(r).toLowerCase() === 'admin');
    return roleMatch || rolesArrayMatch;
  }).length;
};

const validateRole = async (role) => {
  if (typeof role !== 'string' || !role.trim()) return false;
  const trimmed = role.trim();
  const matches = await prisma.rolePermission.findMany({
    where: {
      roleName: { equals: trimmed, mode: 'insensitive' },
    },
    select: { status: true },
  });
  return matches.some((r) => r.status === null || r.status === undefined || r.status === 'Active');
};

export const getUserManagementOptions = async (req, res) => {
  try {
    const [allDepartments, allRoles, passwordPolicy] = await Promise.all([
      prisma.department.findMany({
        select: { id: true, name: true, code: true, status: true },
        orderBy: { name: 'asc' },
      }),
      prisma.rolePermission.findMany({
        select: { roleName: true, displayName: true, status: true },
        orderBy: [{ displayName: 'asc' }, { roleName: 'asc' }],
      }),
      getSecurityPolicy(),
    ]);

    const departments = allDepartments
      .filter((d) => d.status === null || d.status === undefined || d.status === 'Active')
      .map(({ id, name, code }) => ({ id, _id: id, name, code }));

    const roles = allRoles
      .filter((r) => r.status === null || r.status === undefined || r.status === 'Active')
      .map(({ roleName, displayName }) => ({
        roleName,
        displayName: displayName || roleName,
      }));

    return res.status(200).json({
      success: true,
      data: {
        roles,
        departments,
        passwordPolicy,
      },
    });
  } catch (error) {
    console.error('Failed to load user-management options:', error);
    return res.status(500).json({ success: false, message: 'Unable to load roles and departments.' });
  }
};

export const listManagedUsers = async (req, res) => {
  const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 10));
  const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 100) : '';
  const { role, department, status } = req.query;
  const sortBy = ['name', 'username', 'employeeId', 'role', 'department', 'status', 'createdAt'].includes(req.query.sortBy)
    ? req.query.sortBy
    : 'name';
  const sortDirection = req.query.sortDirection === 'desc' ? 'desc' : 'asc';

  const andConditions = [];
  if (search) {
    andConditions.push({
      OR: [
        { name: { contains: search, mode: 'insensitive' } },
        { username: { contains: search, mode: 'insensitive' } },
        { email: { contains: search, mode: 'insensitive' } },
        { employeeId: { contains: search, mode: 'insensitive' } },
      ],
    });
  }
  if (typeof role === 'string' && role) andConditions.push({ role });
  if (typeof department === 'string' && department) andConditions.push({ department });
  if (['Active', 'Inactive', 'On Leave'].includes(status)) andConditions.push({ status });

  const where = andConditions.length ? { AND: andConditions } : {};

  try {
    const [users, total, allStatuses] = await Promise.all([
      prisma.user.findMany({
        where,
        select: managedUserSelect,
        orderBy: [{ [sortBy]: sortDirection }, { id: sortDirection }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.user.count({ where }),
      prisma.user.findMany({
        select: { status: true },
      }),
    ]);

    const summary = {
      total: allStatuses.length,
      active: allStatuses.filter((u) => u.status === 'Active').length,
      inactive: allStatuses.filter((u) => u.status === 'Inactive').length,
      onLeave: allStatuses.filter((u) => u.status === 'On Leave').length,
      pending: null,
      pendingSupported: false,
    };

    return res.status(200).json({
      success: true,
      data: users.map(formatManagedUser),
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
      summary,
    });
  } catch (error) {
    console.error('Failed to list managed users:', error);
    return res.status(500).json({ success: false, message: 'Unable to load users.' });
  }
};

export const getManagedUserDetails = async (req, res) => {
  try {
    const id = typeof req.params.id === 'string' ? req.params.id.trim() : '';
    if (!isNonEmptyId(id)) {
      return res.status(400).json({ success: false, message: 'User ID is invalid.' });
    }
    const user = await prisma.user.findUnique({
      where: { id },
      select: managedUserSelect,
    });
    if (!user) return res.status(404).json({ success: false, message: 'User not found.' });

    const recentActivities = await prisma.auditLog.findMany({
      where: {
        entityId: user.id,
        entityType: { in: ['users', 'authentication'] },
      },
      orderBy: { createdAt: 'desc' },
      take: 10,
      select: {
        id: true,
        action: true,
        details: true,
        result: true,
        userName: true,
        userRole: true,
        createdAt: true,
      },
    });

    return res.status(200).json({
      success: true,
      data: {
        ...formatManagedUser(user),
        recentActivities: recentActivities.map((a) => ({ ...a, _id: a.id })),
      },
    });
  } catch (error) {
    console.error('Failed to load managed user details:', error);
    return res.status(500).json({ success: false, message: 'Unable to load user details.' });
  }
};

export const createManagedUser = async (req, res) => {
  const {
    name, username, password, email = '', employeeId = '', phoneNumber = '', gender = '', dateOfBirth = '',
    role, departmentId, status = 'Active', qualification = '', registrationNo = '', sendWelcomeEmail: shouldSendWelcomeEmail = false,
    mustChangePassword = true,
  } = req.body || {};
  const cleanName = typeof name === 'string' ? name.trim() : '';
  const cleanUsername = typeof username === 'string' ? username.trim() : '';
  const cleanPassword = typeof password === 'string' ? password : '';
  const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  const cleanEmployeeId = typeof employeeId === 'string' ? employeeId.trim() : '';
  const cleanPhone = typeof phoneNumber === 'string' ? phoneNumber.trim() : '';
  const cleanRole = typeof role === 'string' ? role.trim() : '';
  const cleanGender = typeof gender === 'string' ? gender.trim() : '';
  const cleanDateOfBirth = typeof dateOfBirth === 'string' ? dateOfBirth.trim() : '';
  const cleanQualification = typeof qualification === 'string' ? qualification.trim() : '';
  const cleanRegistrationNo = typeof registrationNo === 'string' ? registrationNo.trim() : '';

  const validDateOfBirth = !cleanDateOfBirth
    || (/^\d{4}-\d{2}-\d{2}$/.test(cleanDateOfBirth)
      && !Number.isNaN(Date.parse(`${cleanDateOfBirth}T00:00:00.000Z`))
      && new Date(`${cleanDateOfBirth}T00:00:00.000Z`).toISOString().slice(0, 10) === cleanDateOfBirth
      && new Date(`${cleanDateOfBirth}T00:00:00.000Z`) <= new Date());
  const adultBirthDateLimit = new Date();
  adultBirthDateLimit.setUTCHours(0, 0, 0, 0);
  adultBirthDateLimit.setUTCFullYear(adultBirthDateLimit.getUTCFullYear() - 18);
  const meetsMinimumAge = cleanDateOfBirth <= adultBirthDateLimit.toISOString().slice(0, 10);

  if (!/^\p{L}+(?:\s+\p{L}+)*$/u.test(cleanName) || cleanName.length < 3 || cleanName.length > 120) {
    return res.status(400).json({ success: false, message: 'Full name must be at least 3 letters and contain only letters and spaces.' });
  }
  if (!/^MAU_\d+$/.test(cleanEmployeeId)) {
    return res.status(400).json({ success: false, message: 'Employee ID must use the format MAU_ followed by digits (for example, MAU_1234).' });
  }
  if (cleanEmail && !/^[A-Za-z0-9]+(?:[._%+-][A-Za-z0-9]+)*@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$/.test(cleanEmail)) {
    return res.status(400).json({ success: false, message: 'Enter a valid email address with letters or numbers before @ and a valid domain.' });
  }
  if (cleanPhone && !/^(?:09\d{8}|\+2519\d{8})$/.test(cleanPhone)) {
    return res.status(400).json({ success: false, message: 'Phone number must be 09 followed by 8 digits, or +2519 followed by 8 digits.' });
  }
  if (cleanDateOfBirth && validDateOfBirth && !meetsMinimumAge) {
    return res.status(400).json({ success: false, message: 'The user must be at least 18 years old.' });
  }
  if (cleanName.length < 2 || cleanName.length > 120
    || !/^[A-Za-z0-9._-]{3,50}$/.test(cleanUsername)
    || cleanPassword.length > 128
    || (!cleanEmail && !cleanPhone) || cleanEmail.length > 254
    || cleanEmployeeId.length > 50
    || cleanQualification.length > 120 || cleanRegistrationNo.length > 120
    || !['Male', 'Female', 'Other'].includes(cleanGender) || !cleanDateOfBirth || !validDateOfBirth || !meetsMinimumAge
    || typeof shouldSendWelcomeEmail !== 'boolean'
    || typeof mustChangePassword !== 'boolean'
    || (shouldSendWelcomeEmail && !cleanEmail)
    || !['Active', 'Inactive', 'On Leave'].includes(status)
    || !isNonEmptyId(departmentId)) {
    return res.status(400).json({
      success: false,
      message: 'Provide valid account details, an active department, and an email address when sending the welcome message.',
    });
  }

  try {
    const passwordPolicy = await getSecurityPolicy();
    const passwordError = validatePasswordAgainstPolicy(cleanPassword, passwordPolicy);
    if (passwordError) {
      return res.status(400).json({ success: false, message: passwordError });
    }
    if (!(await validateRole(cleanRole))) {
      return res.status(400).json({ success: false, message: 'Choose a role from Roles & Permissions.' });
    }

    const department = await prisma.department.findUnique({
      where: { id: departmentId.trim() },
      select: { id: true, name: true, status: true },
    });
    if (!department || (department.status !== null && department.status !== undefined && department.status !== 'Active')) {
      return res.status(400).json({ success: false, message: 'Choose an active department.' });
    }

    const existingUsername = await prisma.user.findFirst({
      where: { username: { equals: cleanUsername, mode: 'insensitive' } },
      select: { id: true },
    });
    if (existingUsername) {
      return res.status(409).json({ success: false, message: 'That username is already in use.' });
    }

    if (cleanEmployeeId) {
      const existingEmployeeId = await prisma.user.findFirst({
        where: { employeeId: { equals: cleanEmployeeId, mode: 'insensitive' } },
        select: { id: true },
      });
      if (existingEmployeeId) {
        return res.status(409).json({ success: false, message: 'That staff ID is already in use.' });
      }
    }

    if (cleanEmail) {
      const existingEmail = await prisma.user.findFirst({
        where: { email: cleanEmail },
        select: { id: true },
      });
      if (existingEmail) {
        return res.status(409).json({ success: false, message: 'That email address is already in use.' });
      }
    }

    const createdUser = await prisma.user.create({
      data: {
        name: cleanName,
        username: cleanUsername,
        usernameNormalized: cleanUsername.toLowerCase(),
        email: cleanEmail || null,
        employeeId: cleanEmployeeId,
        phoneNumber: cleanPhone,
        qualification: cleanQualification,
        registration: cleanRegistrationNo,
        registrationNo: cleanRegistrationNo,
        gender: cleanGender,
        dateOfBirth: cleanDateOfBirth,
        dateJoined: new Date(),
        role: cleanRole,
        roles: [cleanRole],
        activeRole: cleanRole,
        department: department.name,
        departmentId: department.id,
        status,
        password: await bcrypt.hash(cleanPassword, 12),
        mustChangePassword,
      },
      select: managedUserSelect,
    });

    let emailSent = false;
    if (shouldSendWelcomeEmail) {
      try {
        await sendWelcomeCredentials({
          email: cleanEmail,
          name: cleanName,
          username: cleanUsername,
          password: cleanPassword,
          mustChangePassword,
        });
        emailSent = true;
      } catch (mailError) {
        console.error(`Welcome email delivery failed for newly created user ${createdUser.id}:`, mailError);
      }
    }

    const auditLogRecorded = await writeAuditLog(
      req,
      'USER_CREATED',
      `Created account for ${createdUser.name} (${createdUser.username}). First-login password change ${mustChangePassword ? 'required' : 'not required'}. Welcome email ${shouldSendWelcomeEmail ? (emailSent ? 'sent' : 'failed') : 'not requested'}.`,
      createdUser.id,
      [
        { field: 'name', from: '', to: createdUser.name },
        { field: 'username', from: '', to: createdUser.username },
        { field: 'employeeId', from: '', to: createdUser.employeeId || '' },
        { field: 'email', from: '', to: createdUser.email || '' },
        { field: 'role', from: '', to: createdUser.role },
        { field: 'department', from: '', to: createdUser.department },
        { field: 'status', from: '', to: createdUser.status },
      ]
    );

    return res.status(201).json({
      success: true,
      message: [
        'User account created.',
        shouldSendWelcomeEmail ? (emailSent ? 'Welcome email sent.' : 'Welcome email could not be delivered. Share the password you entered through a secure channel.') : '',
        auditLogRecorded ? '' : 'The audit event could not be recorded.',
      ].filter(Boolean).join(' '),
      auditLogRecorded,
      emailRequested: shouldSendWelcomeEmail,
      emailSent,
      data: formatManagedUser(createdUser),
    });
  } catch (error) {
    if (error?.code === 'P2002') {
      const targetMeta = JSON.stringify(error?.meta?.target || '');
      const field = targetMeta.toLowerCase().includes('username') ? 'username' : 'email address';
      return res.status(409).json({ success: false, message: `That ${field} is already in use.` });
    }
    console.error('Failed to create managed user:', error);
    return res.status(500).json({ success: false, message: 'Unable to create user account.' });
  }
};

export const updateManagedUser = async (req, res) => {
  const { name, username, email = '', employeeId = '', phoneNumber = '', gender = '', dateOfBirth = '', role, departmentId, status, qualification = '', registrationNo = '' } = req.body || {};
  const cleanName = typeof name === 'string' ? name.trim() : '';
  const cleanUsername = typeof username === 'string' ? username.trim() : '';
  const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  const cleanEmployeeId = typeof employeeId === 'string' ? employeeId.trim() : '';
  const cleanPhone = typeof phoneNumber === 'string' ? phoneNumber.trim() : '';
  const cleanGender = typeof gender === 'string' ? gender.trim() : '';
  const cleanDateOfBirth = typeof dateOfBirth === 'string' ? dateOfBirth.trim() : '';
  const cleanQualification = typeof qualification === 'string' ? qualification.trim() : '';
  const cleanRegistrationNo = typeof registrationNo === 'string' ? registrationNo.trim() : '';
  const validDateOfBirth = !cleanDateOfBirth
    || (/^\d{4}-\d{2}-\d{2}$/.test(cleanDateOfBirth)
      && !Number.isNaN(Date.parse(`${cleanDateOfBirth}T00:00:00.000Z`))
      && new Date(`${cleanDateOfBirth}T00:00:00.000Z`).toISOString().slice(0, 10) === cleanDateOfBirth
      && new Date(`${cleanDateOfBirth}T00:00:00.000Z`) <= new Date());
  const cleanRole = typeof role === 'string' ? role.trim() : '';

  if (cleanName.length < 2 || cleanName.length > 120 || !/^[A-Za-z0-9._-]{3,50}$/.test(cleanUsername)
    || (!cleanEmail && !cleanPhone) || cleanEmail.length > 254
    || (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail))
    || cleanEmployeeId.length > 50 || cleanPhone.length > 30
    || cleanQualification.length > 120 || cleanRegistrationNo.length > 120
    || !['', 'Male', 'Female', 'Other'].includes(cleanGender) || !validDateOfBirth
    || !isNonEmptyId(departmentId)
    || !['Active', 'Inactive', 'On Leave'].includes(status)) {
    return res.status(400).json({ success: false, message: 'Provide valid user details, an active department, and account status.' });
  }

  try {
    const targetId = typeof req.params.id === 'string' ? req.params.id.trim() : '';
    if (!isNonEmptyId(targetId)) return res.status(400).json({ success: false, message: 'User ID is invalid.' });
    if (!(await validateRole(cleanRole))) {
      return res.status(400).json({ success: false, message: 'Choose a role from Roles & Permissions.' });
    }

    const target = await prisma.user.findUnique({
      where: { id: targetId },
      select: managedUserSelect,
    });
    if (!target) return res.status(404).json({ success: false, message: 'User not found.' });

    const department = await prisma.department.findUnique({
      where: { id: departmentId.trim() },
      select: { id: true, name: true, status: true },
    });
    if (!department || (department.status !== null && department.status !== undefined && department.status !== 'Active')) {
      return res.status(400).json({ success: false, message: 'Choose an active department.' });
    }

    const currentReqUserId = String(req.user?.id ?? req.user?._id ?? '');
    const isSelf = String(target.id) === currentReqUserId;
    const isAdmin = String(target.role || '').toLowerCase() === 'admin'
      || (Array.isArray(target.roles) && target.roles.some((r) => String(r).toLowerCase() === 'admin'));

    if (isSelf && (cleanRole !== target.role || status !== target.status)) {
      return res.status(403).json({ success: false, message: 'You cannot change your own role or account status.' });
    }
    if (isAdmin && target.status === 'Active' && (cleanRole !== 'Admin' || status !== 'Active')
      && await getActiveAdminCount() <= 1) {
      return res.status(409).json({ success: false, message: 'The last active administrator cannot be demoted or deactivated.' });
    }

    const duplicateUsername = await prisma.user.findFirst({
      where: {
        NOT: { id: target.id },
        username: { equals: cleanUsername, mode: 'insensitive' },
      },
      select: { id: true },
    });
    if (duplicateUsername) return res.status(409).json({ success: false, message: 'That username is already in use.' });

    if (cleanEmployeeId) {
      const duplicateEmployeeId = await prisma.user.findFirst({
        where: {
          NOT: { id: target.id },
          employeeId: { equals: cleanEmployeeId, mode: 'insensitive' },
        },
        select: { id: true },
      });
      if (duplicateEmployeeId) {
        return res.status(409).json({ success: false, message: 'That staff ID is already in use.' });
      }
    }

    const before = {
      name: target.name,
      username: target.username,
      email: target.email || '',
      employeeId: target.employeeId || '',
      phoneNumber: target.phoneNumber || '',
      qualification: target.qualification || '',
      registrationNo: target.registrationNo || target.registration || target.licenseNumber || '',
      gender: target.gender || '',
      dateOfBirth: target.dateOfBirth || '',
      role: target.role,
      department: target.department || '',
      status: target.status,
    };

    const nextTokenVersion = (status !== 'Active' || cleanRole !== before.role || cleanUsername !== before.username)
      ? (target.tokenVersion || 0) + 1
      : (target.tokenVersion || 0);

    const updatedUser = await prisma.user.update({
      where: { id: target.id },
      data: {
        name: cleanName,
        username: cleanUsername,
        usernameNormalized: cleanUsername.toLowerCase(),
        email: cleanEmail || null,
        employeeId: cleanEmployeeId,
        phoneNumber: cleanPhone,
        qualification: cleanQualification,
        registration: cleanRegistrationNo,
        registrationNo: cleanRegistrationNo,
        gender: cleanGender,
        dateOfBirth: cleanDateOfBirth,
        role: cleanRole,
        roles: [cleanRole],
        activeRole: cleanRole,
        department: department.name,
        departmentId: department.id,
        status,
        tokenVersion: nextTokenVersion,
      },
      select: managedUserSelect,
    });

    const changes = Object.entries(before)
      .filter(([field, value]) => String(value) !== String(updatedUser[field] || ''))
      .map(([field, from]) => ({
        field,
        from: ['gender', 'dateOfBirth'].includes(field) ? '[redacted]' : from,
        to: ['gender', 'dateOfBirth'].includes(field) ? '[redacted]' : String(updatedUser[field] || ''),
      }));

    const auditAction = status !== before.status
      ? 'USER_STATUS_CHANGED'
      : cleanRole !== before.role
        ? 'USER_ROLE_CHANGED'
        : department.name !== before.department
          ? 'USER_DEPARTMENT_CHANGED'
          : 'USER_UPDATED';

    const auditLogRecorded = await writeAuditLog(
      req,
      auditAction,
      `Updated account for ${updatedUser.name} (${updatedUser.username}).`,
      updatedUser.id,
      changes
    );

    return res.status(200).json({
      success: true,
      message: auditLogRecorded ? 'User account updated.' : 'User account updated, but the audit event could not be recorded.',
      auditLogRecorded,
      data: formatManagedUser(updatedUser),
    });
  } catch (error) {
    if (error?.code === 'P2002') {
      const targetMeta = JSON.stringify(error?.meta?.target || '');
      const field = targetMeta.toLowerCase().includes('username') ? 'username' : 'email address';
      return res.status(409).json({ success: false, message: `That ${field} is already in use.` });
    }
    console.error('Failed to update managed user:', error);
    return res.status(500).json({ success: false, message: 'Unable to update user account.' });
  }
};

export const setManagedUserStatus = async (req, res) => {
  const { status } = req.body || {};
  if (!['Active', 'Inactive', 'On Leave'].includes(status)) {
    return res.status(400).json({ success: false, message: 'Choose a valid account status.' });
  }

  try {
    const targetId = typeof req.params.id === 'string' ? req.params.id.trim() : '';
    if (!isNonEmptyId(targetId)) return res.status(400).json({ success: false, message: 'User ID is invalid.' });

    const target = await prisma.user.findUnique({
      where: { id: targetId },
      select: managedUserSelect,
    });
    if (!target) return res.status(404).json({ success: false, message: 'User not found.' });

    const currentReqUserId = String(req.user?.id ?? req.user?._id ?? '');
    if (String(target.id) === currentReqUserId) {
      return res.status(403).json({ success: false, message: 'You cannot change your own account status.' });
    }

    const isAdmin = String(target.role || '').toLowerCase() === 'admin'
      || (Array.isArray(target.roles) && target.roles.some((r) => String(r).toLowerCase() === 'admin'));
    if (isAdmin && target.status === 'Active' && status !== 'Active' && await getActiveAdminCount() <= 1) {
      return res.status(409).json({ success: false, message: 'The last active administrator cannot be deactivated.' });
    }

    const previousStatus = target.status;
    const nextTokenVersion = status !== 'Active'
      ? (target.tokenVersion || 0) + 1
      : (target.tokenVersion || 0);

    const updatedUser = await prisma.user.update({
      where: { id: target.id },
      data: {
        status,
        tokenVersion: nextTokenVersion,
      },
      select: managedUserSelect,
    });

    const auditLogRecorded = await writeAuditLog(
      req,
      'USER_STATUS_CHANGED',
      `Changed ${updatedUser.username} status to ${status}.`,
      updatedUser.id,
      [{ field: 'status', from: previousStatus, to: status }]
    );

    return res.status(200).json({
      success: true,
      message: auditLogRecorded
        ? `User account set to ${status}.`
        : `User account set to ${status}, but the audit event could not be recorded.`,
      auditLogRecorded,
      data: formatManagedUser(updatedUser),
    });
  } catch (error) {
    console.error('Failed to change managed user status:', error);
    return res.status(500).json({ success: false, message: 'Unable to change user status.' });
  }
};

export const resetManagedUserPassword = async (req, res) => {
  const { sendWelcomeEmail: shouldSendWelcomeEmail = true } = req.body || {};
  try {
    const targetId = typeof req.params.id === 'string' ? req.params.id.trim() : '';
    if (!isNonEmptyId(targetId)) return res.status(400).json({ success: false, message: 'User ID is invalid.' });
    if (typeof shouldSendWelcomeEmail !== 'boolean') {
      return res.status(400).json({ success: false, message: 'Choose whether to email the temporary password.' });
    }

    const target = await prisma.user.findUnique({
      where: { id: targetId },
      select: {
        id: true,
        name: true,
        username: true,
        email: true,
        tokenVersion: true,
      },
    });
    if (!target) return res.status(404).json({ success: false, message: 'User not found.' });

    if (shouldSendWelcomeEmail && (!target.email || !isSmtpConfigured())) {
      return res.status(503).json({
        success: false,
        message: target.email
          ? 'Email delivery is not configured. Turn off email delivery to show the temporary password once.'
          : 'This account has no email address. Turn off email delivery to show the temporary password once.',
      });
    }

    const passwordPolicy = await getSecurityPolicy();
    const temporaryPassword = generateTemporaryPassword(passwordPolicy);
    const passwordError = validatePasswordAgainstPolicy(temporaryPassword, passwordPolicy);
    if (passwordError) {
      console.error('Generated reset password does not satisfy the configured security policy:', passwordError);
      return res.status(500).json({ success: false, message: 'Unable to generate a password that satisfies the current security policy.' });
    }

    await prisma.user.update({
      where: { id: target.id },
      data: {
        password: await bcrypt.hash(temporaryPassword, 12),
        passwordChangedAt: new Date(),
        mustChangePassword: true,
        failedLoginAttempts: 0,
        loginLockedUntil: null,
        tokenVersion: (target.tokenVersion || 0) + 1,
      },
    });

    let emailSent = false;
    if (shouldSendWelcomeEmail) {
      try {
        await sendWelcomeCredentials({
          email: target.email,
          name: target.name,
          username: target.username,
          password: temporaryPassword,
        });
        emailSent = true;
      } catch (mailError) {
        console.error(`Password reset email delivery failed for user ${target.id}:`, mailError);
      }
    }

    const auditLogRecorded = await writeAuditLog(
      req,
      'USER_PASSWORD_RESET',
      `Reset password for ${target.username}. Email ${shouldSendWelcomeEmail ? (emailSent ? 'sent' : 'failed') : 'not requested'}.`,
      target.id
    );

    return res.status(200).json({
      success: true,
      message: auditLogRecorded
        ? `Temporary password set and existing sessions revoked. ${shouldSendWelcomeEmail ? (emailSent ? 'Email sent.' : 'Email could not be delivered; provide the password securely.') : 'Share it securely.'}`
        : 'Temporary password set and sessions revoked, but the audit event could not be recorded.',
      auditLogRecorded,
      emailRequested: shouldSendWelcomeEmail,
      emailSent,
      ...(!emailSent ? { temporaryPassword } : {}),
    });
  } catch (error) {
    console.error('Failed to reset managed user password:', error);
    return res.status(500).json({ success: false, message: 'Unable to reset user password.' });
  }
};
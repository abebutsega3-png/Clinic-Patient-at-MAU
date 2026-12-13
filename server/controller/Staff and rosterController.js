import prisma from '../db/db.js';
import { notifyClinicHeads } from '../utils/clinicHeadAlert.js';
import { writeAuditEvent } from '../utils/auditLogger.js';

const normalizeRoleName = (value) => String(value || '').trim().toLowerCase();

const isValidRecordId = (value) =>
  typeof value === 'string' && value.trim().length > 0 && value.trim().length <= 128;

const normalizeDepartmentName = (value) => String(value || '').trim().toLowerCase();

const clinicRoomOptions = [
  { name: 'Card Room', departmentNames: ['Card Room'] },
  { name: 'Examination Room', departmentNames: ['Examination Room'] },
  { name: 'Emergency Room', departmentNames: ['Emergency Room'] },
  { name: 'Laboratory Room', departmentNames: ['Laboratory Room'] },
  { name: 'Dispensary', departmentNames: ['Dispensary', 'Dispensary Room'] },
  { name: 'Drug Store', departmentNames: ['Drug Store'] },
  { name: 'Injection & Dressing Room', departmentNames: ['Injection & Dressing Room'] },
];

const resolveClinicRooms = (departments) =>
  clinicRoomOptions.map((option) => ({
    ...option,
    department: departments.find((department) =>
      option.departmentNames.some(
        (name) => normalizeDepartmentName(name) === normalizeDepartmentName(department.name)
      )
    ) || null,
  }));

const attachIdAliases = (record) => {
  if (!record || typeof record !== 'object') return record;
  const rawId = record.id ?? record._id;
  return rawId !== undefined ? { ...record, id: String(rawId), _id: String(rawId) } : record;
};

const isSystemAdminRole = (role) =>
  ['admin', 'system admin', 'system_admin'].includes(normalizeRoleName(role?.roleName)) ||
  ['admin', 'system admin', 'system_admin'].includes(normalizeRoleName(role?.displayName || ''));

const getClinicDate = () => {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Africa/Addis_Ababa',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const dateParts = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${dateParts.year}-${dateParts.month}-${dateParts.day}`;
};

const isValidRosterDate = (value) => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

const addRosterDays = (value, days) => {
  const date = new Date(`${value}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

const isWeeklyDateRange = (startDate, endDate) =>
  isValidRosterDate(startDate) &&
  isValidRosterDate(endDate) &&
  addRosterDays(startDate, 6) === endDate;

const getClockMinutes = (value) => {
  if (typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value)) {
    const [hour, minute] = value.split(':').map(Number);
    return hour * 60 + minute;
  }
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Africa/Addis_Ababa',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(date)
      .map(({ type, value: part }) => [type, part])
  );
  return Number(parts.hour) * 60 + Number(parts.minute);
};

const getActiveStaffRoles = async () => {
  const roles = await prisma.rolePermission.findMany({
    select: { id: true, roleName: true, displayName: true, status: true },
    orderBy: [{ displayName: 'asc' }, { roleName: 'asc' }],
  });
  const activeRoles = roles.filter((r) => !r.status || r.status === 'Active');
  const staffRoles = activeRoles.filter((role) => role.roleName && !isSystemAdminRole(role));
  if (!staffRoles.some((role) => normalizeRoleName(role.roleName) === 'student')) {
    staffRoles.push({ roleName: 'Student', displayName: 'Student' });
  }
  return staffRoles;
};

export const findStaffMembers = async ({
  department,
  role,
  search,
  status,
  includeStudents = false,
  usersOnly = false,
} = {}) => {
  const activeRoles = (await getActiveStaffRoles()).filter(
    (staffRole) => includeStudents || normalizeRoleName(staffRole.roleName) !== 'student'
  );
  const rolesByName = new Map();
  activeRoles.forEach((staffRole) => {
    rolesByName.set(normalizeRoleName(staffRole.roleName), staffRole);
    if (staffRole.displayName) {
      rolesByName.set(normalizeRoleName(staffRole.displayName), staffRole);
    }
  });

  const findAssignedRole = (user) =>
    [user.activeRole, user.role, ...(Array.isArray(user.roles) ? user.roles : []), user.position]
      .filter((assignedRole) => typeof assignedRole === 'string' && assignedRole.trim())
      .map((assignedRole) => rolesByName.get(normalizeRoleName(assignedRole)))
      .find(Boolean);

  if (!activeRoles.length) return [];

  const roleFilter =
    role && role !== 'All'
      ? activeRoles.find(
          (staffRole) => normalizeRoleName(staffRole.roleName) === normalizeRoleName(role)
        )
      : null;
  if (role && role !== 'All' && !roleFilter) return [];

  const isStudentRole = roleFilter && normalizeRoleName(roleFilter.roleName) === 'student';
  const searchLower = typeof search === 'string' && search.trim() ? search.trim().toLowerCase() : '';

  const [storedStaffRows, allUsers] = await Promise.all([
    usersOnly ? Promise.resolve([]) : prisma.staff.findMany({ orderBy: { name: 'asc' } }),
    prisma.user.findMany({
      select: {
        id: true,
        name: true,
        username: true,
        employeeId: true,
        email: true,
        phoneNumber: true,
        profileImage: true,
        role: true,
        activeRole: true,
        roles: true,
        position: true,
        department: true,
        departmentId: true,
        dateJoined: true,
        status: true,
      },
      orderBy: { name: 'asc' },
    }),
  ]);

  const matchingUsers = allUsers.filter((user) => {
    if (department && department !== 'All' && user.department !== department) return false;
    if (status && status !== 'All' && user.status !== status) return false;
    if (searchLower && !String(user.name || '').toLowerCase().includes(searchLower)) return false;

    const assigned = findAssignedRole(user);
    const hasStudentLiteral = [
      user.role,
      user.activeRole,
      ...(Array.isArray(user.roles) ? user.roles : []),
      user.position,
    ].some((v) => typeof v === 'string' && v.trim().toLowerCase() === 'student');

    if (roleFilter) {
      if (isStudentRole) {
        return (assigned && normalizeRoleName(assigned.roleName) === 'student') || hasStudentLiteral;
      }
      return assigned && normalizeRoleName(assigned.roleName) === normalizeRoleName(roleFilter.roleName);
    }

    if (includeStudents) {
      return Boolean(assigned) || hasStudentLiteral;
    }
    return Boolean(assigned) && normalizeRoleName(assigned.roleName) !== 'student';
  });

  const userStaffMembers = matchingUsers
    .map((user) => {
      const assignedRole = findAssignedRole(user) || (isStudentRole ? { roleName: 'Student', displayName: 'Student' } : null);
      const uid = String(user.id);
      return {
        id: uid,
        _id: uid,
        name: user.name,
        email: user.email,
        phone: user.phoneNumber,
        employeeId: user.employeeId || user.username || '',
        profileImage: user.profileImage || '',
        role: assignedRole?.roleName,
        roleLabel: assignedRole?.displayName,
        department: user.department || '',
        joinedDate: user.dateJoined,
        status: user.status,
        ...(usersOnly ? { userId: uid, departmentId: user.departmentId || '' } : {}),
      };
    })
    .filter(
      (staff) =>
        staff.role &&
        (!roleFilter || normalizeRoleName(staff.role) === normalizeRoleName(roleFilter.roleName)) &&
        (!status || status === 'All' || staff.status === status)
    );

  if (usersOnly) return userStaffMembers;

  const usersByEmail = new Map(
    allUsers
      .filter((user) => user.email)
      .map((user) => [String(user.email).toLowerCase(), user])
  );

  const storedStaffMembers = storedStaffRows
    .map((rawStaff) => {
      const staff = attachIdAliases(rawStaff);
      const linkedUser = staff.email ? usersByEmail.get(String(staff.email).toLowerCase()) : null;
      const assignedRole = linkedUser
        ? findAssignedRole(linkedUser)
        : rolesByName.get(normalizeRoleName(staff.role));

      const member = assignedRole
        ? {
            ...staff,
            id: staff.id,
            _id: staff._id,
            name: linkedUser?.name || staff.name,
            email: linkedUser?.email || staff.email,
            phone: linkedUser?.phoneNumber || staff.phone,
            profileImage: linkedUser?.profileImage || '',
            employeeId: linkedUser?.employeeId || linkedUser?.username || '',
            role: assignedRole.roleName,
            roleLabel: assignedRole.displayName,
            department: linkedUser?.department || staff.department,
            status: linkedUser?.status || staff.status,
          }
        : null;

      if (
        !member ||
        (!linkedUser && normalizeRoleName(member.name) === normalizeRoleName(member.role)) ||
        (roleFilter && normalizeRoleName(member.role) !== normalizeRoleName(roleFilter.roleName)) ||
        (department && department !== 'All' && member.department !== department) ||
        (status && status !== 'All' && member.status !== status) ||
        (searchLower && !String(member.name || '').toLowerCase().includes(searchLower))
      ) {
        return null;
      }
      return member;
    })
    .filter(Boolean);

  const storedEmails = new Set(
    storedStaffMembers.map((staff) => staff.email?.toLowerCase()).filter(Boolean)
  );
  const storedIds = new Set(storedStaffMembers.map((staff) => String(staff.id)));

  return [
    ...storedStaffMembers,
    ...userStaffMembers.filter(
      (staff) =>
        !storedIds.has(String(staff.id)) &&
        (!staff.email || !storedEmails.has(String(staff.email).toLowerCase()))
    ),
  ];
};

export const getClinicRoomAssignments = async (req, res) => {
  try {
    const [staffMembers, departments] = await Promise.all([
      findStaffMembers({ usersOnly: true }),
      prisma.department.findMany({
        where: { status: 'Active' },
        select: { id: true, name: true, status: true },
        orderBy: { name: 'asc' },
      }),
    ]);

    const rooms = resolveClinicRooms(departments).map(({ name, department }) => ({
      name,
      departmentId: department?.id || null,
      available: Boolean(department),
      assignedCount: 0,
    }));
    const roomsByDepartmentId = new Map(
      rooms.filter((room) => room.departmentId).map((room) => [room.departmentId, room])
    );
    const roomsByDepartmentName = new Map();
    resolveClinicRooms(departments).forEach(({ name, departmentNames, department }) => {
      if (!department) return;
      departmentNames.forEach((departmentName) => {
        roomsByDepartmentName.set(normalizeDepartmentName(departmentName), name);
      });
      roomsByDepartmentName.set(normalizeDepartmentName(department.name), name);
    });

    const staff = staffMembers.map((member) => {
      const room = roomsByDepartmentId.get(member.departmentId)
        || roomsByDepartmentName.get(normalizeDepartmentName(member.department));
      const roomName = typeof room === 'string' ? room : room?.name || '';
      const roomRecord = typeof room === 'string' ? rooms.find((item) => item.name === room) : room;
      if (roomRecord && member.status === 'Active') roomRecord.assignedCount += 1;
      return {
        ...member,
        roomName,
        roomDepartmentId: roomRecord?.departmentId || '',
      };
    });

    return res.status(200).json({ success: true, data: staff, rooms });
  } catch (error) {
    console.error('Failed to load clinic room assignments:', error);
    return res.status(500).json({
      success: false,
      message: 'Unable to load clinic room assignments.',
    });
  }
};

export const updateClinicRoomAssignment = async (req, res) => {
  const staffId = typeof req.params?.staffId === 'string' ? req.params.staffId.trim() : '';
  const departmentId = typeof req.body?.departmentId === 'string' ? req.body.departmentId.trim() : '';

  if (!isValidRecordId(staffId) || !isValidRecordId(departmentId)) {
    return res.status(400).json({
      success: false,
      message: 'Choose a staff account and a clinic room.',
    });
  }

  try {
    const staffMember = (await findStaffMembers({ usersOnly: true })).find(
      (member) => member.userId === staffId
    );
    if (!staffMember) {
      return res.status(404).json({ success: false, message: 'Staff account not found.' });
    }
    if (staffMember.status !== 'Active') {
      return res.status(409).json({
        success: false,
        message: 'Only active staff accounts can be assigned to a clinical room.',
      });
    }

    const [target, departments] = await Promise.all([
      prisma.user.findUnique({
        where: { id: staffId },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          activeRole: true,
          roles: true,
          department: true,
          departmentId: true,
          status: true,
        },
      }),
      prisma.department.findMany({
        where: { status: 'Active' },
        select: { id: true, name: true, status: true },
      }),
    ]);

    if (!target) {
      return res.status(404).json({ success: false, message: 'Staff account not found.' });
    }
    const assignedRoles = [target.role, target.activeRole, ...(Array.isArray(target.roles) ? target.roles : [])]
      .map(normalizeDepartmentName);
    if (assignedRoles.some((role) => ['admin', 'system admin', 'system_admin'].includes(role))) {
      return res.status(403).json({ success: false, message: 'System Admin accounts cannot be assigned here.' });
    }

    const room = resolveClinicRooms(departments).find(
      (option) => option.department?.id === departmentId
    );
    if (!room?.department) {
      return res.status(400).json({
        success: false,
        message: 'Choose an active clinical room from the room list.',
      });
    }

    await prisma.$transaction(async (transaction) => {
      await transaction.user.update({
        where: { id: staffId },
        data: {
          department: room.department.name,
          departmentId: room.department.id,
        },
      });
      if (target.email) {
        await transaction.staff.updateMany({
          where: { email: target.email },
          data: { department: room.department.name },
        });
      }
    });

    let auditLogRecorded = true;
    try {
      await writeAuditEvent({
        req,
        action: 'STAFF_ROOM_ASSIGNED',
        details: `Assigned ${target.name} to ${room.name}.`,
        entityType: 'staff',
        entityId: target.id,
        changes: [{ field: 'department', from: target.department || '', to: room.department.name }],
      });
    } catch (auditError) {
      auditLogRecorded = false;
      console.error(`Failed to audit clinic room assignment for staff ${target.id}:`, auditError);
    }

    req.app.get('io')?.emit('clinic:staff-room-assignment-updated', {
      staffId: target.id,
      departmentId: room.department.id,
      room: room.name,
    });

    return res.status(200).json({
      success: true,
      message: auditLogRecorded
        ? `${target.name} assigned to ${room.name}.`
        : `${target.name} assigned to ${room.name}, but the audit event could not be recorded.`,
      auditLogRecorded,
    });
  } catch (error) {
    console.error('Failed to update clinic room assignment:', error);
    return res.status(500).json({
      success: false,
      message: 'Unable to update the clinic room assignment.',
    });
  }
};

const findCurrentStaffMembers = async () =>
  (await findStaffMembers()).filter((staff) => staff.status !== 'Inactive');

// 1. የሰራተኞች ዝርዝር ማምጫ (View Only)
export const getAllStaff = async (req, res) => {
  try {
    const { department, role, search, status } = req.query || {};
    const [staffList, roles, allDepartments] = await Promise.all([
      findStaffMembers({ department, role, search, status, includeStudents: true }),
      getActiveStaffRoles(),
      prisma.department.findMany({
        select: { name: true, status: true },
        orderBy: { name: 'asc' },
      }),
    ]);
    const departments = allDepartments.filter((d) => !d.status || d.status === 'Active');

    return res.status(200).json({
      success: true,
      data: staffList,
      roles: roles.map(({ roleName, displayName }) => ({
        value: roleName,
        label: displayName || roleName,
      })),
      departments: departments.map(({ name }) => ({ value: name, label: name })),
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

export const getStaffProfile = async (req, res) => {
  try {
    const staffId = typeof req.params?.staffId === 'string' ? req.params.staffId.trim() : '';
    if (!isValidRecordId(staffId)) {
      return res
        .status(400)
        .json({ success: false, message: 'Provide a valid staff member ID.' });
    }

    const staff = (await findStaffMembers({ includeStudents: true })).find(
      (member) => String(member.id) === staffId
    );
    if (!staff) {
      return res.status(404).json({ success: false, message: 'Staff member not found.' });
    }

    const today = getClinicDate();
    const historyStart = new Date(`${today}T00:00:00.000Z`);
    historyStart.setUTCDate(historyStart.getUTCDate() - 89);
    const fromDate = historyStart.toISOString().slice(0, 10);
    const historyFrom = new Date(`${fromDate}T00:00:00.000Z`);
    const historyThrough = new Date(`${today}T23:59:59.999Z`);

    const [rosterRows, attendanceRows, completedVisitCount] = await Promise.all([
      prisma.roster.findMany({
        where: {
          staffId,
          date: { gte: fromDate, lte: today },
        },
        orderBy: { date: 'desc' },
        take: 90,
      }),
      prisma.staffAttendance.findMany({
        where: {
          staffId,
          date: { gte: fromDate, lte: today },
        },
        orderBy: { date: 'desc' },
        take: 90,
      }),
      prisma.clinicVisit.count({
        where: {
          attendedByStaffId: staffId,
          status: 'Completed',
          visitDate: { gte: historyFrom, lte: historyThrough },
        },
      }),
    ]);

    return res.status(200).json({
      success: true,
      data: {
        staff,
        roster: rosterRows.map(attachIdAliases),
        attendance: attendanceRows.map(attachIdAliases),
        completedVisitCount,
        historyFrom: fromDate,
        historyThrough: today,
      },
    });
  } catch (error) {
    console.error('Failed to load staff profile:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Unable to load staff profile history.' });
  }
};

// 2. የተመረጠው ሳምንት Roster ዳታ ማምጫ
export const getWeeklyRoster = async (req, res) => {
  try {
    const { startDate, endDate, department, role } = req.query || {};
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(startDate || '') ||
      !/^\d{4}-\d{2}-\d{2}$/.test(endDate || '') ||
      startDate > endDate
    ) {
      return res
        .status(400)
        .json({ success: false, message: 'Provide a valid roster date range.' });
    }

    const [staffMembers, allStaffMembers, roles, allDepartments] = await Promise.all([
      findStaffMembers({ department, role }),
      findCurrentStaffMembers(),
      getActiveStaffRoles(),
      prisma.department.findMany({
        select: { name: true, status: true },
        orderBy: { name: 'asc' },
      }),
    ]);
    const departments = allDepartments.filter((d) => !d.status || d.status === 'Active');

    const staffIds = staffMembers.map((staff) => String(staff.id));
    const allStaffIds = allStaffMembers.map((staff) => String(staff.id));

    const [rosterRows, staffingRows, settings] = await Promise.all([
      prisma.roster.findMany({
        where: {
          staffId: { in: staffIds },
          date: { gte: startDate, lte: endDate },
        },
      }),
      prisma.roster.findMany({
        where: {
          staffId: { in: allStaffIds },
          date: { gte: startDate, lte: endDate },
          shift: { in: ['morning', 'afternoon', 'night'] },
        },
        select: { id: true, staffId: true, date: true, shift: true, publishedAt: true },
      }),
      prisma.clinicOperationalSettings.findFirst({
        where: { key: 'clinic' },
        select: { rosterRules: true },
      }),
    ]);

    const rosterEntries = rosterRows.map(attachIdAliases);
    const allStaffById = new Map(allStaffMembers.map((staff) => [String(staff.id), staff]));
    const staffingCounts = {};

    for (const entry of staffingRows) {
      const staff = allStaffById.get(String(entry.staffId));
      if (!staff?.department) continue;
      const key = `${staff.department}_${entry.date}_${entry.shift}`;
      staffingCounts[key] = (staffingCounts[key] || 0) + 1;
    }

    return res.status(200).json({
      success: true,
      staff: staffMembers,
      roster: rosterEntries,
      rosterRules: settings?.rosterRules || null,
      staffingCounts,
      roles: roles
        .filter((item) => normalizeRoleName(item.roleName) !== 'student')
        .map(({ roleName, displayName }) => ({
          value: roleName,
          label: displayName || roleName,
        })),
      departments: departments.map(({ name }) => ({ value: name, label: name })),
      isPublished: staffingRows.length > 0 && staffingRows.every((entry) => entry.publishedAt),
    });
  } catch (error) {
    console.error('Failed to load weekly staff roster:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Unable to load staff and roster data.' });
  }
};

export const saveWeeklyRoster = async (req, res) => {
  try {
    const rosterUpdates = req.body?.rosterUpdates;
    const validShifts = new Set(['morning', 'afternoon', 'night', 'off', 'leave']);
    if (!Array.isArray(rosterUpdates) || rosterUpdates.length > 7000) {
      return res.status(400).json({
        success: false,
        message: 'Provide a valid list of roster updates.',
      });
    }

    const updates = [];
    const updateKeys = new Set();
    for (const item of rosterUpdates) {
      const staffId = typeof item?.staffId === 'string' ? item.staffId.trim() : '';
      const date = item?.date;
      const shift = item?.shift;
      if (
        !isValidRecordId(staffId) ||
        !isValidRosterDate(date) ||
        !validShifts.has(shift)
      ) {
        return res.status(400).json({
          success: false,
          message: 'Each roster update must include a valid staff member, date, and shift.',
        });
      }

      const key = `${staffId}_${date}`;
      if (updateKeys.has(key)) {
        return res.status(400).json({
          success: false,
          message: 'A roster can only contain one shift per staff member and date.',
        });
      }
      updateKeys.add(key);
      updates.push({ staffId, date, shift });
    }

    if (!updates.length) {
      return res.status(200).json({
        success: true,
        message: 'No roster changes to save.',
        savedCount: 0,
        skippedCount: 0,
      });
    }

    const staffIds = [...new Set(updates.map(({ staffId }) => staffId))];
    const staffRows = await prisma.staff.findMany({
      where: { id: { in: staffIds } },
      select: { id: true },
    });
    const knownStaffIds = new Set(staffRows.map(({ id }) => id));
    if (staffIds.some((staffId) => !knownStaffIds.has(staffId))) {
      return res.status(404).json({
        success: false,
        message: 'One or more staff members were not found.',
      });
    }

    const dates = [...new Set(updates.map(({ date }) => date))];
    const existingRows = await prisma.roster.findMany({
      where: { staffId: { in: staffIds }, date: { in: dates } },
      select: { staffId: true, date: true, shift: true, isLocked: true, publishedAt: true },
    });
    const existingByKey = new Map(
      existingRows.map((row) => [`${row.staffId}_${row.date}`, row])
    );
    const actorName =
      typeof req.user?.name === 'string' && req.user.name.trim()
        ? req.user.name.trim()
        : 'Clinic Head';
    const writableUpdates = updates.filter(({ staffId, date }) => {
      const existing = existingByKey.get(`${staffId}_${date}`);
      return !existing?.isLocked && !existing?.publishedAt && existing?.shift !== 'leave';
    });

    if (writableUpdates.length) {
      await prisma.$transaction(
        writableUpdates.map(({ staffId, date, shift }) =>
          prisma.roster.upsert({
            where: { staffId_date: { staffId, date } },
            create: {
              staffId,
              date,
              shift,
              isLocked: shift === 'leave',
              assignedBy: actorName,
            },
            update: {
              shift,
              isLocked: shift === 'leave',
              assignedBy: actorName,
            },
          })
        )
      );
    }

    return res.status(200).json({
      success: true,
      message: `Roster saved for ${writableUpdates.length} staff shift${
        writableUpdates.length === 1 ? '' : 's'
      }.`,
      savedCount: writableUpdates.length,
      skippedCount: updates.length - writableUpdates.length,
    });
  } catch (error) {
    console.error('Failed to save weekly staff roster:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Unable to save the duty roster.' });
  }
};

export const publishWeeklyRoster = async (req, res) => {
  try {
    const { startDate, endDate } = req.body || {};
    if (!isWeeklyDateRange(startDate, endDate)) {
      return res.status(400).json({
        success: false,
        message: 'Provide a valid seven-day roster date range.',
      });
    }

    const rosterCount = await prisma.roster.count({
      where: { date: { gte: startDate, lte: endDate } },
    });
    if (!rosterCount) {
      return res.status(400).json({
        success: false,
        message: 'Save at least one roster shift before publishing.',
      });
    }

    const publishedAt = new Date();
    const result = await prisma.roster.updateMany({
      where: { date: { gte: startDate, lte: endDate } },
      data: { publishedAt },
    });

    return res.status(200).json({
      success: true,
      message: 'Roster published successfully.',
      publishedCount: result.count,
    });
  } catch (error) {
    console.error('Failed to publish weekly staff roster:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Unable to publish the duty roster.' });
  }
};

export const copyLastWeekRoster = async (req, res) => {
  try {
    const { currentStartDate, prevStartDate, prevEndDate, staffIds } = req.body || {};
    if (
      !isWeeklyDateRange(prevStartDate, prevEndDate) ||
      !isValidRosterDate(currentStartDate) ||
      addRosterDays(prevEndDate, 1) !== currentStartDate
    ) {
      return res.status(400).json({
        success: false,
        message: 'Provide valid, consecutive roster weeks to copy.',
      });
    }
    if (
      !Array.isArray(staffIds) ||
      staffIds.length > 1000 ||
      staffIds.some((id) => !isValidRecordId(typeof id === 'string' ? id.trim() : ''))
    ) {
      return res.status(400).json({
        success: false,
        message: 'Provide a valid list of staff members.',
      });
    }

    const uniqueStaffIds = [...new Set(staffIds.map((id) => id.trim()))];
    if (!uniqueStaffIds.length) {
      return res.status(200).json({
        success: true,
        message: 'No staff members were selected to copy.',
        copiedCount: 0,
        skippedCount: 0,
      });
    }

    const staffRows = await prisma.staff.findMany({
      where: { id: { in: uniqueStaffIds } },
      select: { id: true },
    });
    const knownStaffIds = new Set(staffRows.map(({ id }) => id));
    if (uniqueStaffIds.some((staffId) => !knownStaffIds.has(staffId))) {
      return res.status(404).json({
        success: false,
        message: 'One or more staff members were not found.',
      });
    }

    const sourceRows = await prisma.roster.findMany({
      where: {
        staffId: { in: uniqueStaffIds },
        date: { gte: prevStartDate, lte: prevEndDate },
      },
    });
    const sourceByTargetKey = new Map(
      sourceRows.map((row) => {
        const offset = Math.round(
          (new Date(`${row.date}T00:00:00.000Z`).getTime() -
            new Date(`${prevStartDate}T00:00:00.000Z`).getTime()) /
            86400000
        );
        return [`${row.staffId}_${addRosterDays(currentStartDate, offset)}`, row];
      })
    );
    const targetRows = await prisma.roster.findMany({
      where: {
        staffId: { in: uniqueStaffIds },
        date: { gte: currentStartDate, lte: addRosterDays(currentStartDate, 6) },
      },
      select: { staffId: true, date: true, shift: true, isLocked: true, publishedAt: true },
    });
    const targetByKey = new Map(targetRows.map((row) => [`${row.staffId}_${row.date}`, row]));
    const actorName =
      typeof req.user?.name === 'string' && req.user.name.trim()
        ? req.user.name.trim()
        : 'Clinic Head';
    const copyOperations = [];

    for (const [key, source] of sourceByTargetKey) {
      const target = targetByKey.get(key);
      if (target?.isLocked || target?.publishedAt || target?.shift === 'leave') continue;
      const [staffId, date] = [source.staffId, key.slice(source.staffId.length + 1)];
      const isLocked = source.isLocked || source.shift === 'leave';
      copyOperations.push(
        prisma.roster.upsert({
          where: { staffId_date: { staffId, date } },
          create: {
            staffId,
            date,
            shift: source.shift,
            isLocked,
            assignedBy: actorName,
          },
          update: {
            shift: source.shift,
            isLocked,
            assignedBy: actorName,
          },
        })
      );
    }

    if (copyOperations.length) await prisma.$transaction(copyOperations);

    return res.status(200).json({
      success: true,
      message: `Copied ${copyOperations.length} roster shift${
        copyOperations.length === 1 ? '' : 's'
      } from last week.`,
      copiedCount: copyOperations.length,
      skippedCount: sourceRows.length - copyOperations.length,
    });
  } catch (error) {
    console.error('Failed to copy last week staff roster:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Unable to copy last week roster.' });
  }
};

export const getTodayAttendance = async (req, res) => {
  try {
    const { department, role, search, status } = req.query || {};
    const requestedDate = typeof req.query?.date === 'string' ? req.query.date : '';
    const date = requestedDate || getClinicDate();
    const parsedDate = new Date(`${date}T00:00:00.000Z`);
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      Number.isNaN(parsedDate.getTime()) ||
      parsedDate.toISOString().slice(0, 10) !== date
    ) {
      return res
        .status(400)
        .json({ success: false, message: 'Choose a valid attendance date.' });
    }

    const historyStartDate = new Date(parsedDate);
    historyStartDate.setUTCDate(historyStartDate.getUTCDate() - 4);
    const historyStart = historyStartDate.toISOString().slice(0, 10);

    const staffMembers = (await findStaffMembers({ department, role, search })).filter(
      (staff) => staff.status !== 'Inactive'
    );
    const staffIds = staffMembers.map((staff) => String(staff.id));

    const [
      attendanceRows,
      leaveRows,
      rosterRows,
      roles,
      allDepartments,
      operationalSettings,
      historyAttendanceRows,
      historyLeaveRows,
      allApprovalRequests,
    ] = await Promise.all([
      prisma.staffAttendance.findMany({
        where: { staffId: { in: staffIds }, date },
      }),
      prisma.roster.findMany({
        where: { staffId: { in: staffIds }, date, shift: 'leave' },
      }),
      prisma.roster.findMany({
        where: { staffId: { in: staffIds }, date },
      }),
      getActiveStaffRoles(),
      prisma.department.findMany({
        select: { name: true, status: true },
        orderBy: { name: 'asc' },
      }),
      prisma.clinicOperationalSettings.findFirst({
        where: { key: 'clinic' },
        select: { workingHours: true, rosterRules: true },
      }),
      prisma.staffAttendance.findMany({
        where: { staffId: { in: staffIds }, date: { gte: historyStart, lte: date } },
        select: { date: true, status: true },
      }),
      prisma.roster.findMany({
        where: {
          staffId: { in: staffIds },
          date: { gte: historyStart, lte: date },
          shift: 'leave',
        },
        select: { date: true },
      }),
      prisma.clinicApproval.findMany({
        where: {
          requestType: { in: ['leave_request', 'staff_leave'] },
          applicantRole: 'staff',
          ...(department && department !== 'All' ? { department } : {}),
        },
        select: {
          id: true,
          applicantName: true,
          department: true,
          leave: true,
          status: true,
          createdAt: true,
        },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    const departments = allDepartments.filter((d) => !d.status || d.status === 'Active');
    const attendanceEntries = attendanceRows.map(attachIdAliases);
    const leaveEntries = leaveRows.map(attachIdAliases);
    const rosterEntries = rosterRows.map(attachIdAliases);

    const attendanceByStaff = new Map(
      attendanceEntries.map((entry) => [String(entry.staffId), entry])
    );
    const leaveStaffIds = new Set(leaveEntries.map((entry) => String(entry.staffId)));
    const rosterByStaff = new Map(
      rosterEntries.map((entry) => [String(entry.staffId), entry])
    );

    const replacementIds = attendanceEntries
      .map((entry) => entry.replacementStaffId && String(entry.replacementStaffId))
      .filter(Boolean);
    const replacementDirectory = replacementIds.length
      ? await findCurrentStaffMembers()
      : staffMembers;
    const staffById = new Map(replacementDirectory.map((staff) => [String(staff.id), staff]));

    const weekday = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Africa/Addis_Ababa',
      weekday: 'long',
    }).format(new Date(`${date}T12:00:00+03:00`));

    const workingDays = Array.isArray(operationalSettings?.workingHours?.days)
      ? operationalSettings.workingHours.days
      : [];
    const clinicDay = workingDays.find((day) => day.day === weekday);
    const clinicOpen = clinicDay ? !clinicDay.closed : weekday !== 'Sunday';

    const records = staffMembers
      .map((staff) => {
        const sid = String(staff.id);
        const attendance = attendanceByStaff.get(sid);
        const roster = rosterByStaff.get(sid);
        const replacement = attendance?.replacementStaffId
          ? staffById.get(String(attendance.replacementStaffId))
          : null;
        const onLeave =
          leaveStaffIds.has(sid) || staff.status === 'On Leave' || roster?.shift === 'leave';
        const rosterShift = roster?.shift || (clinicOpen ? 'clinic-hours' : 'off');
        const isScheduled =
          !onLeave &&
          (['morning', 'afternoon', 'night'].includes(rosterShift) || (!roster && clinicOpen));

        return {
          ...staff,
          attendanceStatus: onLeave ? 'on_leave' : attendance?.status || 'unrecorded',
          timeIn: attendance?.timeIn || '',
          timeOut: attendance?.timeOut || '',
          attendanceNote: attendance?.note || '',
          rosterShift: onLeave ? 'leave' : rosterShift,
          isScheduled,
          checkInTime: attendance?.checkInTime || null,
          checkOutTime: attendance?.checkOutTime || null,
          attendanceRecordedAt: attendance?.updatedAt || attendance?.createdAt || null,
          replacementStaffId: attendance?.replacementStaffId
            ? String(attendance.replacementStaffId)
            : '',
          replacementName: replacement?.name || '',
        };
      })
      .filter((staff) => !status || status === 'All' || staff.attendanceStatus === status);

    const shiftTimes = operationalSettings?.rosterRules?.shiftTimes || {};
    const earlyLeaveRecords = records
      .filter((staff) => {
        if (!staff.isScheduled || (!staff.timeOut && !staff.checkOutTime)) return false;
        const roster = rosterByStaff.get(String(staff.id));
        const shiftEnd = shiftTimes[roster?.shift]?.end || clinicDay?.close || '';
        const expectedEnd = getClockMinutes(shiftEnd);
        let actualEnd = getClockMinutes(staff.timeOut || staff.checkOutTime);
        if (expectedEnd == null || actualEnd == null) return false;
        if (roster?.shift === 'night' && actualEnd < 12 * 60) actualEnd += 24 * 60;
        const normalizedExpectedEnd =
          roster?.shift === 'night' && expectedEnd < 12 * 60
            ? expectedEnd + 24 * 60
            : expectedEnd;
        return actualEnd < normalizedExpectedEnd;
      })
      .map((staff) => ({
        staffId: String(staff.id),
        name: staff.name,
        department: staff.department || '',
        time: staff.timeOut || staff.checkOutTime,
      }));

    const leaveCountsByDate = new Map();
    for (const entry of historyLeaveRows) {
      leaveCountsByDate.set(entry.date, (leaveCountsByDate.get(entry.date) || 0) + 1);
    }

    const attByDateStatus = new Map();
    for (const row of historyAttendanceRows) {
      const dateMap = attByDateStatus.get(row.date) || new Map();
      dateMap.set(row.status, (dateMap.get(row.status) || 0) + 1);
      attByDateStatus.set(row.date, dateMap);
    }

    const historyDates = [
      ...new Set([...attByDateStatus.keys(), ...leaveCountsByDate.keys()]),
    ]
      .sort((left, right) => right.localeCompare(left))
      .slice(0, 5);

    const history = historyDates.map((historyDate) => {
      const countsMap = attByDateStatus.get(historyDate) || new Map();
      const present = countsMap.get('present') || 0;
      const absent = countsMap.get('absent') || 0;
      const late = countsMap.get('late') || 0;
      const recorded = [...countsMap.values()].reduce((total, c) => total + c, 0);
      return {
        date: historyDate,
        present,
        absent,
        late,
        onLeave: leaveCountsByDate.get(historyDate) || 0,
        recorded,
      };
    });

    const leaveApprovalSummary = { pending: 0, approved: 0, rejected: 0, returned: 0 };
    for (const reqItem of allApprovalRequests) {
      if (reqItem.status && Object.prototype.hasOwnProperty.call(leaveApprovalSummary, reqItem.status)) {
        leaveApprovalSummary[reqItem.status] += 1;
      }
    }

    const leaveRequests = allApprovalRequests.slice(0, 5).map((request) => {
      const leaveObj = request.leave && typeof request.leave === 'object' ? request.leave : {};
      return {
        id: String(request.id),
        _id: String(request.id),
        staffName: request.applicantName,
        department: request.department || '',
        leaveType: leaveObj.leaveType || '',
        startDate: leaveObj.startDate || null,
        endDate: leaveObj.endDate || null,
        totalDays: leaveObj.totalDays || 0,
        status: request.status,
        createdAt: request.createdAt,
      };
    });

    const correctionRecords = records
      .filter((staff) => staff.isScheduled && staff.attendanceStatus === 'unrecorded')
      .slice(0, 10)
      .map((staff) => ({
        staffId: String(staff.id),
        name: staff.name,
        department: staff.department || '',
      }));

    return res.status(200).json({
      success: true,
      date,
      data: records,
      history,
      leaveRequests,
      leaveApprovalSummary: {
        ...leaveApprovalSummary,
        total: Object.values(leaveApprovalSummary).reduce((total, count) => total + count, 0),
      },
      earlyLeaveRecords,
      correctionRecords,
      roles: roles
        .filter((item) => normalizeRoleName(item.roleName) !== 'student')
        .map(({ roleName, displayName }) => ({
          value: roleName,
          label: displayName || roleName,
        })),
      departments: departments.map(({ name }) => ({ value: name, label: name })),
    });
  } catch (error) {
    console.error('Failed to load today attendance:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Unable to load today attendance.' });
  }
};

export const saveTodayAttendance = async (req, res) => {
  try {
    const { attendanceUpdates } = req.body || {};
    const validStatuses = ['present', 'absent', 'late', 'unrecorded'];
    if (
      !Array.isArray(attendanceUpdates) ||
      attendanceUpdates.length > 1000 ||
      attendanceUpdates.some(
        (item) =>
          !item ||
          typeof item.staffId !== 'string' ||
          !isValidRecordId(item.staffId) ||
          !validStatuses.includes(item.status) ||
          (item.timeIn != null &&
            item.timeIn !== '' &&
            !/^([01]\d|2[0-3]):[0-5]\d$/.test(item.timeIn)) ||
          (item.timeOut != null &&
            item.timeOut !== '' &&
            !/^([01]\d|2[0-3]):[0-5]\d$/.test(item.timeOut)) ||
          (item.note != null && typeof item.note !== 'string')
      )
    ) {
      return res.status(400).json({
        success: false,
        message: 'Attendance updates contain invalid staff or status values.',
      });
    }

    const attendanceKeys = attendanceUpdates.map((item) => item.staffId.trim());
    if (new Set(attendanceKeys).size !== attendanceKeys.length) {
      return res.status(400).json({
        success: false,
        message: 'Only one attendance record per staff member is allowed each day.',
      });
    }

    const staffDirectory = await findCurrentStaffMembers();
    const staffById = new Map(staffDirectory.map((staff) => [String(staff.id), staff]));
    const validStaffIds = new Set(staffById.keys());
    if (attendanceUpdates.some((item) => !validStaffIds.has(item.staffId.trim()))) {
      return res.status(400).json({
        success: false,
        message: 'Attendance includes a staff member not in the directory.',
      });
    }

    const date = getClinicDate();
    const staffIds = [...new Set(attendanceKeys)];

    const [leaveEntries, scheduledEntries, operationalSettings] = await Promise.all([
      prisma.roster.findMany({
        where: { staffId: { in: staffIds }, date, shift: 'leave' },
        select: { staffId: true },
      }),
      prisma.roster.findMany({
        where: {
          staffId: { in: staffIds },
          date,
          shift: { in: ['morning', 'afternoon', 'night'] },
        },
        select: { staffId: true, shift: true },
      }),
      prisma.clinicOperationalSettings.findFirst({
        where: { key: 'clinic' },
        select: { rosterRules: true, workingHours: true },
      }),
    ]);

    const leaveStaffIds = new Set(leaveEntries.map((entry) => String(entry.staffId)));
    const scheduledStaffIds = new Set(scheduledEntries.map((entry) => String(entry.staffId)));
    const shiftByStaffId = new Map(
      scheduledEntries.map((entry) => [String(entry.staffId), entry.shift])
    );

    const weekday = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Africa/Addis_Ababa',
      weekday: 'long',
    }).format(new Date(`${date}T12:00:00+03:00`));

    const workingDays = Array.isArray(operationalSettings?.workingHours?.days)
      ? operationalSettings.workingHours.days
      : [];
    const clinicDay = workingDays.find((day) => day.day === weekday);
    const clinicOpen = clinicDay ? !clinicDay.closed : weekday !== 'Sunday';

    if (
      attendanceUpdates.some((item) => {
        const sid = item.staffId.trim();
        return !leaveStaffIds.has(sid) && !scheduledStaffIds.has(sid) && !clinicOpen;
      })
    ) {
      return res.status(409).json({
        success: false,
        message: 'Attendance can only be recorded for staff members scheduled to work today.',
      });
    }

    const eligibleUpdates = attendanceUpdates.filter((item) => {
      const sid = item.staffId.trim();
      return (
        !leaveStaffIds.has(sid) &&
        staffById.get(sid)?.status !== 'On Leave' &&
        (scheduledStaffIds.has(sid) || clinicOpen)
      );
    });

    const updates = eligibleUpdates.filter((item) => item.status !== 'unrecorded');
    const clearIds = eligibleUpdates
      .filter((item) => item.status === 'unrecorded')
      .map((item) => item.staffId.trim());

    const rosterRules =
      operationalSettings?.rosterRules && typeof operationalSettings.rosterRules === 'object'
        ? operationalSettings.rosterRules
        : {};
    const gracePeriodMinutes = rosterRules.gracePeriodMinutes ?? 15;
    const lateAlertTriggerMinutes = rosterRules.lateAlertTriggerMinutes ?? 30;
    const shiftTimes = rosterRules.shiftTimes || {};
    const recordedById = String(req.user?.id ?? req.user?._id ?? '');
    const alertableAttendance = [];

    for (const item of updates) {
      const sid = item.staffId.trim();
      let status = item.status;
      if (status === 'present' && item.timeIn) {
        const shiftStart =
          shiftTimes[shiftByStaffId.get(sid)]?.start || clinicDay?.open || '08:00';
        if (shiftStart) {
          const [startHour, startMinute] = shiftStart.split(':').map(Number);
          const [inHour, inMinute] = item.timeIn.split(':').map(Number);
          const startAt = startHour * 60 + startMinute;
          let timeInAt = inHour * 60 + inMinute;
          if (startAt >= 12 * 60 && timeInAt < 12 * 60) timeInAt += 24 * 60;
          if (timeInAt > startAt + gracePeriodMinutes) status = 'late';
        }
      }

      let lateAlertTriggered = false;
      if (status === 'late' && item.timeIn) {
        const shiftStart =
          shiftTimes[shiftByStaffId.get(sid)]?.start || clinicDay?.open || '08:00';
        if (shiftStart) {
          const [startHour, startMinute] = shiftStart.split(':').map(Number);
          const [inHour, inMinute] = item.timeIn.split(':').map(Number);
          const startAt = startHour * 60 + startMinute;
          let timeInAt = inHour * 60 + inMinute;
          if (startAt >= 12 * 60 && timeInAt < 12 * 60) timeInAt += 24 * 60;
          lateAlertTriggered =
            timeInAt > startAt + gracePeriodMinutes + lateAlertTriggerMinutes;
        }
      }

      if (status === 'absent' || lateAlertTriggered) {
        const staff = staffById.get(sid);
        alertableAttendance.push({
          batchId: `staff-attendance:${date}:${sid}:${status}`,
          title: status === 'late' ? 'Staff member arrived late' : 'Staff member marked absent',
          message: `${staff?.name || 'A staff member'} in ${
            staff?.department || 'an unlisted department'
          } was marked ${status}${item.timeIn ? ` at ${item.timeIn}` : ''}${
            item.note?.trim() ? `. Note: ${item.note.trim()}` : '.'
          }`,
          targetPath: `/clinic-head/staff?staff=${encodeURIComponent(staff?.name || '')}`,
          priority: status === 'absent' ? 'urgent' : 'high',
        });
      }

      const payloadData = {
        status,
        timeIn: status === 'absent' ? '' : item.timeIn || '',
        timeOut: status === 'absent' ? '' : item.timeOut || '',
        note: item.note?.trim() || '',
        ...(recordedById ? { recordedById } : {}),
      };

      const existingAttendance = await prisma.staffAttendance.findFirst({
        where: { staffId: sid, date },
        select: { id: true },
      });

      if (existingAttendance) {
        await prisma.staffAttendance.update({
          where: { id: existingAttendance.id },
          data: payloadData,
        });
      } else {
        await prisma.staffAttendance.create({
          data: {
            staffId: sid,
            date,
            ...payloadData,
          },
        });
      }
    }

    const deleteResult = clearIds.length
      ? await prisma.staffAttendance.deleteMany({
          where: { staffId: { in: clearIds }, date },
        })
      : { count: 0 };

    let notificationWarning = '';
    try {
      await Promise.all(alertableAttendance.map((alert) => notifyClinicHeads(alert)));
    } catch (notificationError) {
      console.error('Attendance saved, but Clinic Head alert delivery failed:', notificationError);
      notificationWarning =
        'Attendance was saved, but one or more Clinic Head alerts could not be created.';
    }

    const affectedCount = updates.length + (deleteResult.count || 0);
    if (attendanceKeys.length) {
      req.app.get('io')?.emit('staff-attendance-updated', {
        staffIds: attendanceKeys,
        date,
      });
    }

    return res.status(200).json({
      success: true,
      message: `Attendance saved for ${affectedCount} staff member${
        affectedCount === 1 ? '' : 's'
      }.`,
      ...(notificationWarning ? { warning: notificationWarning } : {}),
      savedCount: updates.length,
      clearedCount: deleteResult.count || 0,
      skippedLeaveCount: attendanceUpdates.length - eligibleUpdates.length,
    });
  } catch (error) {
    console.error('Failed to save today attendance:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Unable to save today attendance.' });
  }
};

export const assignAttendanceReplacement = async (req, res) => {
  try {
    const body = req.body || {};
    const absentStaffId =
      typeof body.absentStaffId === 'string' ? body.absentStaffId.trim() : '';
    const replacementStaffId =
      typeof body.replacementStaffId === 'string' ? body.replacementStaffId.trim() : '';

    if (
      !isValidRecordId(absentStaffId) ||
      !isValidRecordId(replacementStaffId) ||
      absentStaffId === replacementStaffId
    ) {
      return res.status(400).json({
        success: false,
        message: 'Select a valid, different replacement staff member.',
      });
    }

    const staffDirectory = await findCurrentStaffMembers();
    const staffById = new Map(staffDirectory.map((staff) => [String(staff.id), staff]));
    const absentStaff = staffById.get(absentStaffId);
    const replacementStaff = staffById.get(replacementStaffId);

    if (!absentStaff || !replacementStaff) {
      return res.status(404).json({
        success: false,
        message:
          'The absent staff member or replacement was not found in the active directory.',
      });
    }
    if (absentStaff.department !== replacementStaff.department) {
      return res.status(400).json({
        success: false,
        message: 'Choose a replacement from the same department.',
      });
    }

    const date = getClinicDate();
    const recordedById = String(req.user?.id ?? req.user?._id ?? '');

    const existingAttendance = await prisma.staffAttendance.findFirst({
      where: { staffId: absentStaffId, date },
    });

    const updatedRecord = existingAttendance
      ? await prisma.staffAttendance.update({
          where: { id: existingAttendance.id },
          data: {
            replacementStaffId,
            ...(recordedById ? { recordedById } : {}),
          },
        })
      : await prisma.staffAttendance.create({
          data: {
            staffId: absentStaffId,
            date,
            status: 'absent',
            replacementStaffId,
            ...(recordedById ? { recordedById } : {}),
          },
        });

    const formatted = attachIdAliases(updatedRecord);
    req.app.get('io')?.emit('staff-attendance-updated', {
      staffIds: [absentStaffId, replacementStaffId],
      date,
    });

    return res.status(200).json({
      success: true,
      message: `Replacement ${replacementStaff.name} assigned for ${absentStaff.name}.`,
      data: {
        ...formatted,
        replacementName: replacementStaff.name,
      },
    });
  } catch (error) {
    console.error('Failed to assign attendance replacement:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Unable to assign attendance replacement.' });
  }
};
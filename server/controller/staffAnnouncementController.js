import { prisma } from '../db/db.js';
import { writeAuditEvent } from '../utils/auditLogger.js';

const normalizeRole = (role) =>
  String(role || '')
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, ' ');

const priorities = new Set(['normal', 'important', 'urgent']);
const audienceTypes = new Set(['all', 'role', 'department']);

const parseDate = (value, endOfDay = false) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return null;
  const date = new Date(`${value}T${endOfDay ? '23:59:59.999' : '00:00:00.000'}Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? null : date;
};

const userRoles = (user) =>
  [user?.activeRole, user?.role, ...(Array.isArray(user?.roles) ? user.roles : [])]
    .map(normalizeRole)
    .filter(Boolean);

const isClinicHead = (user) => userRoles(user).includes('clinic head');
const isEligibleStaff = (user) =>
  !userRoles(user).some((role) => ['admin', 'system admin'].includes(role));
const isValidId = (id) =>
  typeof id === 'string' && id.trim().length > 0 && id.trim().length <= 128;

const actorUserId = (user) => String(user?.id ?? user?._id ?? '').trim();

const recipientUserId = (user) => {
  if (typeof user === 'string') return user;
  return String(user?.id ?? user?._id ?? '');
};

const attachIdAliases = (record) => {
  if (!record || typeof record !== 'object') return record;
  const rawId = record.id ?? record._id;
  return rawId !== undefined ? { ...record, id: String(rawId), _id: String(rawId) } : record;
};

const getRecipients = async ({ audienceType, targetRole, targetDepartment }) => {
  const [activeUsers, department] = await Promise.all([
    prisma.user.findMany({
      where: { status: 'Active' },
      select: {
        id: true,
        activeRole: true,
        role: true,
        roles: true,
        department: true,
        departmentId: true,
      },
    }),
    audienceType === 'department' && targetDepartment
      ? prisma.department.findUnique({
          where: { id: targetDepartment },
          select: { id: true, name: true },
        })
      : Promise.resolve(null),
  ]);

  return activeUsers.filter((user) => {
    if (!isEligibleStaff(user)) return false;
    if (audienceType === 'all') return true;
    if (audienceType === 'role') {
      return userRoles(user).includes(normalizeRole(targetRole));
    }
    return (
      String(user.departmentId || '') === String(targetDepartment) ||
      Boolean(department && normalizeRole(user.department) === normalizeRole(department.name))
    );
  });
};

const parseAnnouncementInput = async (body) => {
  const title = typeof body?.title === 'string' ? body.title.trim() : '';
  const message = typeof body?.message === 'string' ? body.message.trim() : '';
  const audienceType =
    typeof body?.audienceType === 'string' ? body.audienceType.trim() : '';
  const targetRole =
    typeof body?.targetRole === 'string' ? body.targetRole.trim() : '';
  const targetDepartment =
    typeof body?.targetDepartment === 'string' ? body.targetDepartment.trim() : '';
  const priority = typeof body?.priority === 'string' ? body.priority.trim() : 'normal';

  if (!title || title.length > 160 || !message || message.length > 10000) {
    return {
      error:
        'Enter a title (up to 160 characters) and message (up to 10,000 characters).',
    };
  }
  if (!audienceTypes.has(audienceType) || !priorities.has(priority)) {
    return { error: 'Choose a valid audience and priority.' };
  }
  if (audienceType === 'role' && !targetRole) {
    return { error: 'Choose the recipient role.' };
  }
  if (audienceType === 'department' && !isValidId(targetDepartment)) {
    return { error: 'Choose a valid department.' };
  }

  if (audienceType === 'role') {
    const activeRoles = await prisma.rolePermission.findMany({
      where: { status: 'Active' },
      select: { roleName: true },
    });
    const matchedRole = activeRoles.find(
      (r) => normalizeRole(r.roleName) === normalizeRole(targetRole)
    );
    if (!matchedRole) {
      return { error: 'The selected role is not active.' };
    }
    return {
      value: {
        title,
        message,
        audienceType,
        targetRole: matchedRole.roleName,
        targetDepartmentId: null,
        priority,
      },
    };
  }

  if (audienceType === 'department') {
    const department = await prisma.department.findFirst({
      where: { id: targetDepartment, status: 'Active' },
      select: { id: true },
    });
    if (!department) {
      return { error: 'The selected department is not active.' };
    }
    return {
      value: {
        title,
        message,
        audienceType,
        targetRole: '',
        targetDepartmentId: String(department.id),
        priority,
      },
    };
  }

  return {
    value: {
      title,
      message,
      audienceType,
      targetRole: '',
      targetDepartmentId: null,
      priority,
    },
  };
};

const serializeAnnouncement = (announcement, includeReadStatus) => {
  const a = attachIdAliases(announcement);
  const recipients = Array.isArray(a.recipients) ? a.recipients : [];
  const currentUid = String(a.currentUserId || '');

  const serializeRecipient = (recipient) => {
    const user = recipient?.user && typeof recipient.user === 'object' ? recipient.user : {};
    return {
      id: recipientUserId(recipient?.user),
      _id: recipientUserId(recipient?.user),
      name: user.name || 'Unknown staff member',
      role: user.activeRole || user.role || '',
      department: user.department || '',
      readAt: recipient?.readAt || null,
      acknowledgedAt: recipient?.acknowledgedAt || null,
    };
  };

  const readCount = recipients.filter((recipient) => recipient?.readAt).length;
  const targetDeptRaw = a.targetDepartment;
  const targetDeptObj =
    targetDeptRaw && typeof targetDeptRaw === 'object' ? attachIdAliases(targetDeptRaw) : null;
  const targetDeptId = targetDeptObj
    ? String(targetDeptObj.id || '')
    : typeof targetDeptRaw === 'string' && targetDeptRaw
      ? targetDeptRaw
      : '';

  const currentRecipient = includeReadStatus
    ? null
    : recipients.find((recipient) => recipientUserId(recipient?.user) === currentUid);

  return {
    id: String(a.id),
    _id: String(a.id),
    title: a.title,
    message: a.message,
    audienceType: a.audienceType,
    targetRole: a.targetRole || '',
    targetDepartment: targetDeptId
      ? {
          id: targetDeptId,
          _id: targetDeptId,
          name: targetDeptObj?.name || '',
        }
      : null,
    priority: a.priority,
    status: a.status,
    createdAt: a.createdAt,
    createdBy: a.createdByUser?.name || a.createdBy?.name || '',
    readCount,
    recipientCount: recipients.length,
    unreadRecipients: includeReadStatus
      ? recipients.filter((recipient) => !recipient?.readAt).map(serializeRecipient)
      : [],
    recipients: includeReadStatus ? recipients.map(serializeRecipient) : [],
    readAt: currentRecipient?.readAt || null,
    acknowledgedAt: currentRecipient?.acknowledgedAt || null,
  };
};

const populateAnnouncements = async (announcements, currentUserId) => {
  const recipients = announcements.flatMap((announcement) =>
    Array.isArray(announcement.recipients) ? announcement.recipients : []
  );
  const userIds = [
    ...new Set(recipients.map((recipient) => recipientUserId(recipient?.user)).filter(Boolean)),
  ];
  const deptIds = [
    ...new Set(
      announcements
        .map((a) => String(a.targetDepartmentId ?? a.targetDepartment ?? '').trim())
        .filter(Boolean)
    ),
  ];
  const creatorIds = [
    ...new Set(
      announcements
        .map((a) => String(a.createdById ?? a.createdBy ?? '').trim())
        .filter(Boolean)
    ),
  ];

  const [users, departments, creators] = await Promise.all([
    userIds.length
      ? prisma.user.findMany({
          where: { id: { in: userIds } },
          select: { id: true, name: true, role: true, activeRole: true, department: true },
        })
      : Promise.resolve([]),
    deptIds.length
      ? prisma.department.findMany({
          where: { id: { in: deptIds } },
          select: { id: true, name: true },
        })
      : Promise.resolve([]),
    creatorIds.length
      ? prisma.user.findMany({
          where: { id: { in: creatorIds } },
          select: { id: true, name: true },
        })
      : Promise.resolve([]),
  ]);

  const usersById = new Map(users.map((user) => [String(user.id), user]));
  const deptsById = new Map(departments.map((dept) => [String(dept.id), dept]));
  const creatorsById = new Map(creators.map((creator) => [String(creator.id), creator]));

  return announcements.map((rawAnnouncement) => {
    const announcement = attachIdAliases(rawAnnouncement);
    const deptKey = String(
      announcement.targetDepartmentId ?? announcement.targetDepartment ?? ''
    ).trim();
    const creatorKey = String(
      announcement.createdById ?? announcement.createdBy ?? ''
    ).trim();

    return {
      ...announcement,
      targetDepartment:
        announcement.targetDepartmentRelation ||
        (deptKey ? deptsById.get(deptKey) || deptKey : null),
      createdBy:
        announcement.createdByUser ||
        (creatorKey ? creatorsById.get(creatorKey) || null : null),
      currentUserId: String(currentUserId || ''),
      recipients: (Array.isArray(announcement.recipients)
        ? announcement.recipients
        : []
      ).map((recipient) => ({
        ...recipient,
        user: usersById.get(recipientUserId(recipient?.user)) || recipient?.user,
      })),
    };
  });
};

export const getAnnouncementOptions = async (req, res) => {
  try {
    const [roles, departments] = await Promise.all([
      prisma.rolePermission.findMany({
        where: { status: 'Active' },
        select: { roleName: true, displayName: true },
        orderBy: { displayName: 'asc' },
      }),
      prisma.department.findMany({
        where: { status: 'Active' },
        select: { id: true, name: true },
        orderBy: { name: 'asc' },
      }),
    ]);
    return res.status(200).json({
      success: true,
      data: {
        roles: roles.filter(
          ({ roleName }) => !['admin', 'system admin'].includes(normalizeRole(roleName))
        ),
        departments: departments.map(attachIdAliases),
      },
    });
  } catch (error) {
    console.error('Failed to load announcement audience options:', error);
    return res.status(500).json({
      success: false,
      message: 'Unable to load announcement audience options.',
    });
  }
};

export const listAnnouncements = async (req, res) => {
  const manager = isClinicHead(req.user);
  const currentUid = actorUserId(req.user);
  const search =
    typeof req.query?.search === 'string' ? req.query.search.trim().slice(0, 100) : '';
  const priority =
    typeof req.query?.priority === 'string' ? req.query.priority.trim() : '';
  const audienceType =
    typeof req.query?.audienceType === 'string' ? req.query.audienceType.trim() : '';
  const startDate =
    typeof req.query?.startDate === 'string' ? req.query.startDate.trim() : '';
  const endDate = typeof req.query?.endDate === 'string' ? req.query.endDate.trim() : '';
  const start = startDate ? parseDate(startDate) : null;
  const end = endDate ? parseDate(endDate, true) : null;

  if (priority && !priorities.has(priority)) {
    return res
      .status(400)
      .json({ success: false, message: 'Choose a valid priority filter.' });
  }
  if (audienceType && !audienceTypes.has(audienceType)) {
    return res
      .status(400)
      .json({ success: false, message: 'Choose a valid audience filter.' });
  }
  if ((startDate && !start) || (endDate && !end) || (start && end && start > end)) {
    return res
      .status(400)
      .json({ success: false, message: 'Enter a valid announcement date range.' });
  }

  const conditions = [{ status: 'sent' }];
  if (priority) conditions.push({ priority });
  if (audienceType) conditions.push({ audienceType });
  if (start || end) {
    conditions.push({
      createdAt: {
        ...(start ? { gte: start } : {}),
        ...(end ? { lte: end } : {}),
      },
    });
  }
  if (search) {
    conditions.push({
      OR: [
        { title: { contains: search, mode: 'insensitive' } },
        { message: { contains: search, mode: 'insensitive' } },
      ],
    });
  }

  try {
    const rows = await prisma.staffAnnouncement.findMany({
      where: { AND: conditions },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });

    const filteredRows = manager
      ? rows
      : rows.filter((announcement) =>
          (Array.isArray(announcement.recipients) ? announcement.recipients : []).some(
            (recipient) => recipientUserId(recipient?.user) === currentUid
          )
        );

    const announcements = await populateAnnouncements(filteredRows, currentUid);
    return res.status(200).json({
      success: true,
      data: announcements.map((announcement) => serializeAnnouncement(announcement, manager)),
    });
  } catch (error) {
    console.error('Failed to load staff announcements:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Unable to load announcements.' });
  }
};

export const createAnnouncement = async (req, res) => {
  if (!isClinicHead(req.user)) {
    return res.status(403).json({
      success: false,
      message: 'Clinic Head access is required to publish announcements.',
    });
  }

  try {
    const parsed = await parseAnnouncementInput(req.body);
    if (parsed.error) {
      return res.status(400).json({ success: false, message: parsed.error });
    }

    const recipients = await getRecipients({
      ...parsed.value,
      targetDepartment: parsed.value.targetDepartmentId,
    });
    if (!recipients.length) {
      return res.status(409).json({
        success: false,
        message: 'The selected audience has no active staff members.',
      });
    }

    const creatorId = actorUserId(req.user);
    const announcement = await prisma.staffAnnouncement.create({
      data: {
        title: parsed.value.title,
        message: parsed.value.message,
        audienceType: parsed.value.audienceType,
        targetRole: parsed.value.targetRole,
        ...(parsed.value.targetDepartmentId
          ? { targetDepartmentId: parsed.value.targetDepartmentId }
          : {}),
        priority: parsed.value.priority,
        status: 'sent',
        ...(creatorId ? { createdById: creatorId } : {}),
        recipients: recipients.map(({ id }) => ({
          user: String(id),
          readAt: null,
          acknowledgedAt: null,
        })),
      },
    });

    await writeAuditEvent({
      req,
      action: 'STAFF_ANNOUNCEMENT_CREATED',
      entityType: 'staff_announcement',
      entityId: announcement.id,
      details: `Published ${parsed.value.priority} announcement "${parsed.value.title}" to ${recipients.length} staff members.`,
    });

    req.app.get('io')?.emit('clinic:announcement-updated');
    return res.status(201).json({
      success: true,
      message: 'Announcement published.',
      data: { id: String(announcement.id), _id: String(announcement.id) },
    });
  } catch (error) {
    console.error('Failed to publish staff announcement:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Unable to publish announcement.' });
  }
};

export const updateAnnouncement = async (req, res) => {
  if (!isClinicHead(req.user)) {
    return res.status(403).json({
      success: false,
      message: 'Clinic Head access is required to edit announcements.',
    });
  }

  const id = typeof req.params?.id === 'string' ? req.params.id.trim() : '';
  if (!isValidId(id)) {
    return res.status(400).json({ success: false, message: 'Choose a valid announcement.' });
  }

  try {
    const parsed = await parseAnnouncementInput(req.body);
    if (parsed.error) {
      return res.status(400).json({ success: false, message: parsed.error });
    }

    const announcement = await prisma.staffAnnouncement.findUnique({ where: { id } });
    if (!announcement) {
      return res.status(404).json({ success: false, message: 'Announcement not found.' });
    }

    const users = await getRecipients({
      ...parsed.value,
      targetDepartment: parsed.value.targetDepartmentId,
    });
    if (!users.length) {
      return res.status(409).json({
        success: false,
        message: 'The selected audience has no active staff members.',
      });
    }

    const previousRecipients = new Map(
      (Array.isArray(announcement.recipients) ? announcement.recipients : []).map(
        (recipient) => [recipientUserId(recipient?.user), recipient]
      )
    );

    const recipients = users.map(({ id: uid }) => {
      const previous = previousRecipients.get(String(uid));
      return {
        user: String(uid),
        readAt: previous?.readAt || null,
        acknowledgedAt: previous?.acknowledgedAt || null,
      };
    });

    const updated = await prisma.staffAnnouncement.update({
      where: { id: announcement.id },
      data: {
        title: parsed.value.title,
        message: parsed.value.message,
        audienceType: parsed.value.audienceType,
        targetRole: parsed.value.targetRole,
        targetDepartmentId: parsed.value.targetDepartmentId || null,
        priority: parsed.value.priority,
        recipients,
      },
    });

    await writeAuditEvent({
      req,
      action: 'STAFF_ANNOUNCEMENT_UPDATED',
      entityType: 'staff_announcement',
      entityId: updated.id,
      details: `Updated staff announcement "${updated.title}".`,
    });

    req.app.get('io')?.emit('clinic:announcement-updated');
    return res.status(200).json({ success: true, message: 'Announcement updated.' });
  } catch (error) {
    console.error('Failed to update staff announcement:', error);
    if (error?.code === 'P2025') {
      return res.status(404).json({ success: false, message: 'Announcement not found.' });
    }
    return res
      .status(500)
      .json({ success: false, message: 'Unable to update announcement.' });
  }
};

export const deleteAnnouncement = async (req, res) => {
  if (!isClinicHead(req.user)) {
    return res.status(403).json({
      success: false,
      message: 'Clinic Head access is required to delete announcements.',
    });
  }

  const id = typeof req.params?.id === 'string' ? req.params.id.trim() : '';
  if (!isValidId(id)) {
    return res.status(400).json({ success: false, message: 'Choose a valid announcement.' });
  }

  try {
    const announcement = await prisma.staffAnnouncement.delete({ where: { id } });
    if (!announcement) {
      return res.status(404).json({ success: false, message: 'Announcement not found.' });
    }

    await writeAuditEvent({
      req,
      action: 'STAFF_ANNOUNCEMENT_DELETED',
      entityType: 'staff_announcement',
      entityId: announcement.id,
      details: `Deleted staff announcement "${announcement.title}".`,
    });

    req.app.get('io')?.emit('clinic:announcement-updated');
    return res.status(200).json({ success: true, message: 'Announcement deleted.' });
  } catch (error) {
    console.error('Failed to delete staff announcement:', error);
    if (error?.code === 'P2025') {
      return res.status(404).json({ success: false, message: 'Announcement not found.' });
    }
    return res
      .status(500)
      .json({ success: false, message: 'Unable to delete announcement.' });
  }
};

export const updateAnnouncementReadStatus = async (req, res) => {
  const requestedAction = req.body?.action;
  if (!['read', 'acknowledge'].includes(requestedAction)) {
    return res.status(400).json({
      success: false,
      message: 'Choose read or acknowledge as the announcement action.',
    });
  }

  const action = requestedAction === 'acknowledge' ? 'acknowledgedAt' : 'readAt';
  const id = typeof req.params?.id === 'string' ? req.params.id.trim() : '';
  if (!isValidId(id)) {
    return res.status(400).json({ success: false, message: 'Choose a valid announcement.' });
  }

  try {
    const announcement = await prisma.staffAnnouncement.findUnique({ where: { id } });
    if (!announcement) {
      return res
        .status(404)
        .json({ success: false, message: 'Announcement not found for this account.' });
    }

    const recipients = Array.isArray(announcement.recipients) ? announcement.recipients : [];
    const currentUserId = actorUserId(req.user);
    const recipient = recipients.find(
      (entry) => recipientUserId(entry?.user) === currentUserId
    );
    if (!recipient) {
      return res
        .status(404)
        .json({ success: false, message: 'Announcement not found for this account.' });
    }

    const now = new Date().toISOString();
    const updatedRecipients = recipients.map((entry) => {
      if (recipientUserId(entry?.user) !== currentUserId) return entry;
      const updatedRecipient = { ...entry };
      if (!updatedRecipient[action]) updatedRecipient[action] = now;
      if (action === 'acknowledgedAt' && !updatedRecipient.readAt) {
        updatedRecipient.readAt = now;
      }
      return updatedRecipient;
    });

    await prisma.staffAnnouncement.update({
      where: { id: announcement.id },
      data: { recipients: updatedRecipients },
    });

    req.app.get('io')?.emit('clinic:announcement-updated');
    return res.status(200).json({
      success: true,
      message:
        action === 'readAt'
          ? 'Announcement marked as read.'
          : 'Announcement acknowledged.',
    });
  } catch (error) {
    console.error('Failed to update announcement read status:', error);
    if (error?.code === 'P2025') {
      return res
        .status(404)
        .json({ success: false, message: 'Announcement not found for this account.' });
    }
    return res
      .status(500)
      .json({ success: false, message: 'Unable to update announcement status.' });
  }
};
import prisma from '../db/db.js';
import { writeAuditEvent } from '../utils/auditLogger.js';

const notificationTypes = new Set([
  'system_announcement',
  'user_account_update',
  'security_alert',
  'maintenance_announcement',
]);
const priorities = new Set(['low', 'normal', 'high', 'urgent']);

const parseDate = (value, endOfDay = false) => {
  if (!value) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T${endOfDay ? '23:59:59.999' : '00:00:00.000'}Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? null : date;
};

const defaultNotificationSettings = () => ({
  inAppEnabled: true,
  categories: Object.fromEntries([...notificationTypes].map((type) => [type, true])),
});

const notificationSettingsForApi = (settings) => ({
  inAppEnabled: settings?.notificationSettings?.inAppEnabled ?? true,
  categories: {
    ...defaultNotificationSettings().categories,
    ...(settings?.notificationSettings?.categories &&
    typeof settings.notificationSettings.categories === 'object' &&
    !Array.isArray(settings.notificationSettings.categories)
      ? settings.notificationSettings.categories
      : {}),
  },
  emailEnabled: false,
});

const getSettingsDocument = async () => {
  return prisma.systemSettings.upsert({
    where: { key: 'system' },
    create: { key: 'system' },
    update: {},
  });
};

const serializeNotification = (notification) => {
  const recipientObj =
    notification.recipient && typeof notification.recipient === 'object'
      ? notification.recipient
      : null;
  const recipientId = recipientObj
    ? recipientObj.id
    : notification.recipientId || notification.recipient || null;

  return {
    id: notification.id,
    _id: notification.id,
    title: notification.title,
    message: notification.message,
    notificationType: notification.notificationType || 'clinic_workflow',
    channel: notification.channel || 'in_app',
    priority: notification.priority || 'normal',
    deliveryStatus: notification.deliveryStatus || 'created',
    recipient: recipientId
      ? {
          id: recipientId,
          _id: recipientId,
          name: recipientObj?.name || 'Unknown user',
          username: recipientObj?.username || '',
          role: notification.recipientRole || recipientObj?.role || 'Not recorded',
          department:
            notification.recipientDepartment || recipientObj?.department || 'Not recorded',
        }
      : null,
    sender: notification.senderId || notification.sender || null,
    requestId: notification.requestId || notification.request || null,
    batchId: notification.batchId || '',
    createdAt: notification.createdAt,
    readAt: notification.readAt,
    deliveryAttempts: Array.isArray(notification.deliveryAttempts)
      ? notification.deliveryAttempts
      : [],
  };
};

const buildNotificationFilter = (query) => {
  const startDate = typeof query.startDate === 'string' ? query.startDate.trim() : '';
  const endDate = typeof query.endDate === 'string' ? query.endDate.trim() : '';
  const start = parseDate(startDate);
  const end = parseDate(endDate, true);

  if ((startDate && !start) || (endDate && !end) || (start && end && start > end)) {
    return { error: 'Enter a valid date range with the start on or before the end.' };
  }
  if (start && end && (end.getTime() - start.getTime()) / 86400000 > 366) {
    return { error: 'Notification date ranges cannot exceed 366 days.' };
  }

  const andConditions = [];

  if (start || end) {
    andConditions.push({
      createdAt: {
        ...(start ? { gte: start } : {}),
        ...(end ? { lte: end } : {}),
      },
    });
  }

  if (query.userId) {
    if (typeof query.userId !== 'string' || !query.userId.trim()) {
      return { error: 'Select a valid recipient.' };
    }
    andConditions.push({ recipientId: query.userId.trim() });
  }

  if (typeof query.role === 'string' && query.role) {
    andConditions.push({ recipientRole: query.role });
  }
  if (typeof query.department === 'string' && query.department) {
    andConditions.push({ recipientDepartment: query.department });
  }
  if (typeof query.type === 'string' && query.type) {
    andConditions.push({ notificationType: query.type });
  }

  if (typeof query.channel === 'string' && query.channel) {
    if (!['in_app', 'email'].includes(query.channel)) {
      return { error: 'Select a valid notification channel.' };
    }
    andConditions.push({ channel: query.channel });
  }

  if (typeof query.priority === 'string' && query.priority) {
    if (!priorities.has(query.priority)) {
      return { error: 'Select a valid notification priority.' };
    }
    andConditions.push({ priority: query.priority });
  }

  if (typeof query.status === 'string' && query.status) {
    if (query.status === 'unread') {
      andConditions.push({ readAt: null });
    } else if (query.status === 'read') {
      andConditions.push({ NOT: { readAt: null } });
    } else if (query.status === 'created') {
      andConditions.push({
        OR: [{ deliveryStatus: 'created' }, { deliveryStatus: null }],
      });
    } else if (['queued', 'sent', 'delivered', 'failed'].includes(query.status)) {
      andConditions.push({ deliveryStatus: query.status });
    } else {
      return { error: 'Select a valid notification status.' };
    }
  }

  if (typeof query.search === 'string' && query.search.trim()) {
    const searchText = query.search.trim().slice(0, 100);
    andConditions.push({
      OR: [
        { title: { contains: searchText, mode: 'insensitive' } },
        { message: { contains: searchText, mode: 'insensitive' } },
        { recipientRole: { contains: searchText, mode: 'insensitive' } },
        { recipientDepartment: { contains: searchText, mode: 'insensitive' } },
      ],
    });
  }

  return { where: andConditions.length ? { AND: andConditions } : {} };
};

const computeSummary = (rows) => {
  const summary = {
    total: rows.length,
    unread: 0,
    delivered: 0,
    failed: 0,
    created: 0,
    queued: 0,
    sent: 0,
    read: 0,
  };

  for (const row of rows) {
    if (row.readAt === null || row.readAt === undefined) {
      summary.unread += 1;
    } else {
      summary.read += 1;
    }

    const deliveryStatus = row.deliveryStatus || 'created';
    if (deliveryStatus === 'delivered') summary.delivered += 1;
    else if (deliveryStatus === 'failed') summary.failed += 1;
    else if (deliveryStatus === 'created') summary.created += 1;
    else if (deliveryStatus === 'queued') summary.queued += 1;
    else if (deliveryStatus === 'sent') summary.sent += 1;
  }

  return summary;
};

const attachRecipients = async (notifications) => {
  const ids = [
    ...new Set(
      notifications
        .map((n) => n.recipientId)
        .filter((id) => typeof id === 'string' && id.trim().length > 0)
    ),
  ];

  if (!ids.length) {
    return notifications.map((n) => ({ ...n, recipient: null }));
  }

  const users = await prisma.user.findMany({
    where: { id: { in: ids } },
    select: {
      id: true,
      name: true,
      username: true,
      role: true,
      department: true,
    },
  });

  const userMap = new Map(users.map((u) => [u.id, u]));
  return notifications.map((n) => ({
    ...n,
    recipient: n.recipientId ? userMap.get(n.recipientId) || n.recipientId : null,
  }));
};

export const getAdminNotifications = async (req, res) => {
  const parsed = buildNotificationFilter(req.query);
  if (parsed.error) return res.status(400).json({ success: false, message: parsed.error });

  const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(10, Number.parseInt(req.query.limit, 10) || 25));
  const allowedSortFields = [
    'createdAt',
    'title',
    'deliveryStatus',
    'priority',
    'notificationType',
    'channel',
    'recipientRole',
    'recipientDepartment',
  ];
  const sortBy = allowedSortFields.includes(req.query.sortBy) ? req.query.sortBy : 'createdAt';
  const direction = req.query.sortDirection === 'asc' ? 'asc' : 'desc';

  try {
    const [rawNotifications, total, allForSummaryAndChannels, recipients, roles, departments, settings] =
      await Promise.all([
        prisma.clinicNotification.findMany({
          where: parsed.where,
          orderBy: [{ [sortBy]: direction }, { id: direction }],
          skip: (page - 1) * limit,
          take: limit,
        }),
        prisma.clinicNotification.count({ where: parsed.where }),
        prisma.clinicNotification.findMany({
          select: {
            readAt: true,
            deliveryStatus: true,
            channel: true,
          },
          take: 10000,
        }),
        prisma.user.findMany({
          where: { status: 'Active' },
          select: {
            id: true,
            name: true,
            username: true,
            role: true,
            department: true,
          },
          orderBy: { name: 'asc' },
          take: 2000,
        }),
        prisma.rolePermission.findMany({
          where: { status: 'Active' },
          select: {
            roleName: true,
            displayName: true,
          },
          orderBy: { roleName: 'asc' },
        }),
        prisma.department.findMany({
          where: { status: 'Active' },
          select: {
            name: true,
          },
          orderBy: { name: 'asc' },
        }),
        prisma.systemSettings.findUnique({
          where: { key: 'system' },
          select: { notificationSettings: true },
        }),
      ]);

    const notificationsWithRecipients = await attachRecipients(rawNotifications);
    const channelSet = new Set(
      allForSummaryAndChannels.map((item) => item.channel).filter(Boolean)
    );

    return res.status(200).json({
      success: true,
      data: {
        summary: computeSummary(allForSummaryAndChannels),
        notifications: notificationsWithRecipients.map(serializeNotification),
        pagination: { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) },
        options: {
          recipients: recipients.map(({ id, name, username, role, department }) => ({
            id,
            _id: id,
            name,
            username: username || '',
            role: role || 'Unassigned',
            department: department || 'Unassigned',
          })),
          roles: roles.map(({ roleName, displayName }) => ({
            value: roleName,
            label: displayName || roleName,
          })),
          departments: departments.map(({ name }) => name),
          types: [...notificationTypes],
          priorities: [...priorities],
          channels: [...new Set(['in_app', ...channelSet])].map((value) => ({
            value,
            label: value === 'in_app' ? 'In-app' : value === 'email' ? 'Email (historical)' : value,
          })),
        },
        settings: notificationSettingsForApi(settings),
      },
    });
  } catch (error) {
    console.error('Failed to load System Admin notifications:', error);
    return res.status(500).json({ success: false, message: 'Unable to load notifications.' });
  }
};

export const getAdminNotificationDetails = async (req, res) => {
  const id = typeof req.params.id === 'string' ? req.params.id.trim() : '';
  if (!id) {
    return res.status(400).json({ success: false, message: 'Notification ID is invalid.' });
  }

  try {
    const notification = await prisma.clinicNotification.findUnique({
      where: { id },
    });
    if (!notification) {
      return res.status(404).json({ success: false, message: 'Notification not found.' });
    }

    const [enriched] = await attachRecipients([notification]);
    return res.status(200).json({ success: true, data: serializeNotification(enriched) });
  } catch (error) {
    console.error('Failed to load notification details:', error);
    return res.status(500).json({ success: false, message: 'Unable to load notification details.' });
  }
};

export const getAdminNotificationSettings = async (req, res) => {
  try {
    const settings = await prisma.systemSettings.findUnique({
      where: { key: 'system' },
      select: { notificationSettings: true },
    });
    return res.status(200).json({ success: true, data: notificationSettingsForApi(settings) });
  } catch (error) {
    console.error('Failed to load notification settings:', error);
    return res.status(500).json({ success: false, message: 'Unable to load notification settings.' });
  }
};

export const updateAdminNotificationSettings = async (req, res) => {
  const incoming = req.body?.settings;
  const categoryKeys = [...notificationTypes];
  if (
    !incoming ||
    typeof incoming.inAppEnabled !== 'boolean' ||
    !incoming.categories ||
    typeof incoming.categories !== 'object' ||
    categoryKeys.some((key) => typeof incoming.categories[key] !== 'boolean') ||
    Object.keys(incoming.categories).some((key) => !categoryKeys.includes(key)) ||
    Object.keys(incoming).some((key) => !['inAppEnabled', 'categories'].includes(key))
  ) {
    return res.status(400).json({
      success: false,
      message: 'Provide valid in-app notification settings for each supported category.',
    });
  }

  try {
    const currentSettings = await getSettingsDocument();
    const previous = notificationSettingsForApi(currentSettings);
    const settings = await prisma.systemSettings.update({
      where: { key: 'system' },
      data: {
        notificationSettings: {
          inAppEnabled: incoming.inAppEnabled,
          categories: incoming.categories,
        },
      },
    });

    await writeAuditEvent({
      req,
      action: 'NOTIFICATION_SETTINGS_UPDATED',
      details: 'Updated System Admin notification preferences.',
      entityType: 'system_settings',
      entityId: settings.id,
      changes: [
        {
          field: 'inAppEnabled',
          from: String(previous.inAppEnabled),
          to: String(incoming.inAppEnabled),
        },
        ...categoryKeys
          .map((key) => ({
            field: `categories.${key}`,
            from: String(previous.categories[key]),
            to: String(incoming.categories[key]),
          }))
          .filter((change) => change.from !== change.to),
      ],
    });

    return res.status(200).json({
      success: true,
      message: 'Notification settings saved.',
      data: notificationSettingsForApi(settings),
    });
  } catch (error) {
    console.error('Failed to save notification settings:', error);
    return res.status(500).json({ success: false, message: 'Unable to save notification settings.' });
  }
};

export const sendAdminNotification = async (req, res) => {
  const {
    title,
    message,
    recipientType,
    recipientId = '',
    notificationType,
    priority = 'normal',
    channel = 'in_app',
    idempotencyKey,
  } = req.body || {};

  if (
    typeof title !== 'string' ||
    !title.trim() ||
    title.trim().length > 160 ||
    typeof message !== 'string' ||
    !message.trim() ||
    message.trim().length > 4000
  ) {
    return res.status(400).json({
      success: false,
      message: 'Title (1–160 characters) and message (1–4,000 characters) are required.',
    });
  }
  if (!notificationTypes.has(notificationType)) {
    return res.status(400).json({ success: false, message: 'Choose a supported notification type.' });
  }
  if (!priorities.has(priority)) {
    return res.status(400).json({ success: false, message: 'Choose a supported priority.' });
  }
  if (channel !== 'in_app') {
    return res.status(400).json({
      success: false,
      message: 'Email delivery is not configured. Only in-app notifications can be sent.',
    });
  }
  if (!['user', 'role', 'department', 'all'].includes(recipientType)) {
    return res.status(400).json({ success: false, message: 'Choose a valid recipient type.' });
  }
  if (typeof idempotencyKey !== 'string' || !/^[a-zA-Z0-9_-]{16,80}$/.test(idempotencyKey)) {
    return res.status(400).json({
      success: false,
      message: 'A valid unique send request key is required.',
    });
  }

  try {
    const existingBatch = await prisma.clinicNotification.findMany({
      where: { batchId: idempotencyKey },
      select: { id: true },
    });

    if (existingBatch.length) {
      return res.status(200).json({
        success: true,
        duplicate: true,
        message: 'This send request was already processed; no duplicate notification was created.',
        data: { batchId: idempotencyKey, created: existingBatch.length },
      });
    }

    const systemSettings = await prisma.systemSettings.findUnique({
      where: { key: 'system' },
      select: { notificationSettings: true },
    });
    const notificationSettings = notificationSettingsForApi(systemSettings);

    if (!notificationSettings.inAppEnabled) {
      return res.status(409).json({
        success: false,
        message: 'In-app notifications are disabled by System Settings.',
      });
    }
    if (!notificationSettings.categories[notificationType]) {
      return res.status(409).json({
        success: false,
        message: 'This notification category is disabled by System Settings.',
      });
    }

    const currentUserId = req.user?.id ?? req.user?._id;
    let users = [];

    if (recipientType === 'user') {
      const targetUserId = typeof recipientId === 'string' ? recipientId.trim() : '';
      if (!targetUserId) {
        return res.status(400).json({ success: false, message: 'Select a valid user.' });
      }
      users = await prisma.user.findMany({
        where: { id: targetUserId, status: 'Active' },
        select: { id: true, name: true, username: true, role: true, department: true },
      });
    } else if (recipientType === 'role') {
      const role = await prisma.rolePermission.findFirst({
        where: { roleName: recipientId, status: 'Active' },
        select: { roleName: true },
      });
      if (!role) {
        return res.status(400).json({ success: false, message: 'Select an active role.' });
      }
      const activeUsers = await prisma.user.findMany({
        where: { status: 'Active' },
        select: { id: true, name: true, username: true, role: true, roles: true, department: true },
      });
      users = activeUsers.filter(
        (u) =>
          u.role === role.roleName ||
          (Array.isArray(u.roles) && u.roles.includes(role.roleName))
      );
    } else if (recipientType === 'department') {
      const department = await prisma.department.findFirst({
        where: { name: recipientId, status: 'Active' },
        select: { name: true },
      });
      if (!department) {
        return res.status(400).json({ success: false, message: 'Select an active department.' });
      }
      users = await prisma.user.findMany({
        where: { status: 'Active', department: department.name },
        select: { id: true, name: true, username: true, role: true, department: true },
      });
    } else {
      users = await prisma.user.findMany({
        where: {
          status: 'Active',
          ...(currentUserId ? { NOT: { id: String(currentUserId) } } : {}),
        },
        select: { id: true, name: true, username: true, role: true, department: true },
        take: 2001,
      });
    }

    const uniqueUsers = [...new Map(users.map((user) => [String(user.id), user])).values()];
    if (!uniqueUsers.length) {
      return res.status(404).json({
        success: false,
        message: 'No active eligible recipients matched this selection.',
      });
    }
    if (uniqueUsers.length > 2000) {
      return res.status(413).json({
        success: false,
        message:
          'This audience exceeds the 2,000-recipient limit. Select a smaller role or department audience.',
      });
    }

    try {
      const createdResult = await prisma.clinicNotification.createMany({
        data: uniqueUsers.map((user) => ({
          recipientId: user.id,
          title: title.trim(),
          message: message.trim(),
          notificationType,
          channel: 'in_app',
          priority,
          deliveryStatus: 'created',
          recipientRole: user.role || 'Unassigned',
          recipientDepartment: user.department || 'Unassigned',
          senderId: currentUserId ? String(currentUserId) : null,
          batchId: idempotencyKey,
          deliveryAttempts: [
            { channel: 'in_app', status: 'created', attemptedAt: new Date().toISOString() },
          ],
        })),
      });

      const createdRows = await prisma.clinicNotification.findMany({
        where: { batchId: idempotencyKey },
        select: { id: true },
      });
      const createdCount = createdRows.length || createdResult.count || uniqueUsers.length;

      let auditLogStatus = 'recorded';
      try {
        await writeAuditEvent({
          req,
          action: 'NOTIFICATION_SENT',
          details: `Created ${createdCount} in-app ${notificationType} notification(s) for ${recipientType} audience.`,
          entityType: 'notifications',
          entityId: createdRows[0]?.id,
        });
      } catch (auditError) {
        auditLogStatus = 'failed';
        console.error(
          'Notification batch was stored but its audit event could not be recorded:',
          auditError
        );
      }

      return res.status(201).json({
        success: true,
        message: `Notification stored for ${createdCount} eligible recipient(s). In-app availability is recorded; device delivery is not confirmed.${auditLogStatus === 'failed' ? ' The audit event could not be recorded.' : ''}`,
        data: {
          batchId: idempotencyKey,
          created: createdCount,
          deliveryStatus: 'created',
          auditLogStatus,
        },
      });
    } catch (error) {
      if (error?.code === 'P2002') {
        const duplicateBatch = await prisma.clinicNotification.findMany({
          where: { batchId: idempotencyKey },
          select: { id: true },
        });
        if (duplicateBatch.length) {
          return res.status(200).json({
            success: true,
            duplicate: true,
            message:
              'This send request was already processed; no duplicate notification was created.',
            data: { batchId: idempotencyKey, created: duplicateBatch.length },
          });
        }
      }
      throw error;
    }
  } catch (error) {
    console.error('Failed to create System Admin notifications:', error);
    return res.status(500).json({
      success: false,
      message: 'Unable to create notifications. Check delivery records before retrying.',
    });
  }
};

export const retryAdminNotification = async (req, res) => {
  const id = typeof req.params.id === 'string' ? req.params.id.trim() : '';
  if (!id) {
    return res.status(400).json({ success: false, message: 'Notification ID is invalid.' });
  }

  try {
    const notification = await prisma.clinicNotification.findUnique({
      where: { id },
      select: { channel: true, deliveryStatus: true },
    });
    if (!notification) {
      return res.status(404).json({ success: false, message: 'Notification not found.' });
    }
    if (notification.deliveryStatus !== 'failed') {
      return res.status(409).json({
        success: false,
        message: 'Only failed notification deliveries can be retried.',
      });
    }
    if (notification.channel !== 'email') {
      return res.status(409).json({
        success: false,
        message:
          'This in-app notification is already stored and is not eligible for delivery retry.',
      });
    }
    return res.status(503).json({
      success: false,
      message: 'Email delivery is not configured; this notification cannot be retried.',
    });
  } catch (error) {
    console.error('Failed to inspect notification retry:', error);
    return res.status(500).json({
      success: false,
      message: 'Unable to inspect notification retry eligibility.',
    });
  }
};
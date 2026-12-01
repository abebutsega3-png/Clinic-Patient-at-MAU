import prisma from '../db/db.js';

const isClinicHeadValue = (val) =>
  typeof val === 'string' && val.trim().toLowerCase() === 'clinic head';

const hasSystemNotificationEnabled = (user) => {
  const prefs = user?.notificationPreferences;
  if (!prefs || typeof prefs !== 'object') return true;
  return prefs.systemNotification !== false;
};

export const notifyClinicHeads = async ({
  batchId,
  title,
  message,
  targetPath = '',
  priority = 'high',
  notificationType = 'system_announcement',
  request = null
}) => {
  const users = await prisma.user.findMany({
    where: {
      NOT: {
        status: 'Inactive'
      }
    },
    select: {
      id: true,
      role: true,
      activeRole: true,
      roles: true,
      notificationPreferences: true
    }
  });

  const clinicHeadIds = users
    .filter((u) => {
      if (!hasSystemNotificationEnabled(u)) return false;
      const roleMatch = isClinicHeadValue(u.role);
      const activeRoleMatch = isClinicHeadValue(u.activeRole);
      const rolesArrayMatch = Array.isArray(u.roles) && u.roles.some(isClinicHeadValue);
      return roleMatch || activeRoleMatch || rolesArrayMatch;
    })
    .map((u) => u.id);

  if (!clinicHeadIds.length) return 0;

  let createdCount = 0;

  for (const recipientId of clinicHeadIds) {
    try {
      const existing = await prisma.clinicNotification.findFirst({
        where: {
          batchId,
          recipient: recipientId
        },
        select: { id: true }
      });

      if (existing) continue;

      await prisma.clinicNotification.create({
        data: {
          recipient: recipientId,
          request,
          title,
          message,
          notificationType,
          channel: 'in_app',
          priority,
          recipientRole: 'Clinic Head',
          targetPath,
          deliveryStatus: 'created',
          batchId
        }
      });

      createdCount += 1;
    } catch (error) {
      if (error?.code === 'P2002') {
        continue;
      }
      throw error;
    }
  }

  return createdCount;
};
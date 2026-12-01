import { createHash } from 'node:crypto';
import nodemailer from 'nodemailer';
import prisma from '../db/db.js';
import { notifyClinicHeads } from '../utils/clinicHeadAlert.js';

const clinicTimeZone = 'Africa/Addis_Ababa';
let smtpConfigurationWarningLogged = false;

const getClinicDate = (date) => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: clinicTimeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
};

const getClinicDateKey = (date) => getClinicDate(date);

const getClinicShiftStart = (date, time) => {
  const [year, month, day] = date.split('-').map(Number);
  const [hour, minute] = time.split(':').map(Number);
  return new Date(Date.UTC(year, month - 1, day, hour - 3, minute));
};

const getClinicDayBounds = (date) => {
  const [year, month, day] = date.split('-').map(Number);
  const start = new Date(Date.UTC(year, month - 1, day, -3));
  return { start, end: new Date(start.getTime() + 86400000) };
};

const getRecordId = (record) => record?.id ?? record?._id;

const isClinicHeadValue = (val) =>
  typeof val === 'string' && val.trim().toLowerCase() === 'clinic head';

const hasSystemNotificationEnabled = (user) => {
  const prefs = user?.notificationPreferences;
  if (!prefs || typeof prefs !== 'object') return true;
  return prefs.systemNotification !== false;
};

const getInventoryAlerts = (items, inventoryRules, now) => {
  const expiryWarningDate = new Date(now.getTime() + inventoryRules.expiryWarningDays * 86400000);
  const categoryThresholds = new Map(
    (inventoryRules.categoryThresholds || [])
      .filter((entry) => entry && entry.category)
      .map(({ category, threshold }) => [String(category).trim().toLocaleLowerCase(), threshold])
  );
  const alerts = [];

  for (const item of items) {
    const itemId = getRecordId(item);
    const quantity = Number(item.quantity);
    const categoryThreshold = categoryThresholds.get(
      String(item.category || '').trim().toLocaleLowerCase()
    );
    const threshold =
      categoryThreshold ?? inventoryRules.defaultThreshold ?? Number(item.reorderLevel);

    if (Number.isFinite(quantity) && quantity <= threshold) {
      const outOfStock = quantity <= 0;
      alerts.push({
        type: outOfStock ? 'out_of_stock' : 'low_stock',
        key: `${outOfStock ? 'out-of-stock' : 'low-stock'}:${itemId}`,
        targetPath: `/clinic-head/inventory?search=${encodeURIComponent(item.itemName)}&statusFilter=${outOfStock ? 'out_of_stock' : 'low_stock'}`,
        title: outOfStock ? 'Inventory item out of stock' : 'Low inventory stock',
        message: `${item.itemName}: ${Math.max(0, quantity)} remaining (alert threshold: ${threshold}).`,
        priority: outOfStock ? 'urgent' : 'high',
      });
    }

    const batches =
      Array.isArray(item.batches) && item.batches.length
        ? item.batches.filter((batch) => Number(batch.quantity) > 0 && batch.expiryDate)
        : Number(item.quantity) > 0 && item.expiryDate
          ? [{ batchNumber: '', quantity: item.quantity, expiryDate: item.expiryDate }]
          : [];

    for (const batch of batches) {
      const expiryDate = new Date(batch.expiryDate);
      if (Number.isNaN(expiryDate.getTime()) || expiryDate > expiryWarningDate) continue;

      const expired = expiryDate < now;
      const batchLabel = batch.batchNumber ? ` batch ${batch.batchNumber}` : '';
      alerts.push({
        type: expired ? 'expired' : 'expiring_soon',
        key: `${expired ? 'expired' : 'expiring'}:${itemId}:${batch.batchNumber || expiryDate.toISOString()}`,
        targetPath: `/clinic-head/inventory?search=${encodeURIComponent(item.itemName)}&statusFilter=${expired ? 'expired' : 'expiring_soon'}`,
        title: expired ? 'Expired inventory batch' : 'Inventory batch nearing expiry',
        message: `${item.itemName}${batchLabel} ${expired ? 'expired' : `expires on ${expiryDate.toLocaleDateString('en-US', { timeZone: clinicTimeZone })}`} (${batch.quantity} units).`,
        priority: expired ? 'urgent' : 'high',
      });
    }
  }

  return alerts;
};

const isSmtpConfigured = () =>
  Boolean(
    process.env.SMTP_HOST &&
      process.env.SMTP_USER &&
      process.env.SMTP_PASS &&
      (process.env.SMTP_FROM || process.env.SMTP_USER)
  );

const sendAlertEmail = async (notification, recipientEmail, alerts) => {
  const notificationId = getRecordId(notification);
  const attempts = Array.isArray(notification.deliveryAttempts)
    ? notification.deliveryAttempts
    : [];
  const lastAttempt = attempts.at(-1);

  if (attempts.filter(({ status }) => status === 'failed').length >= 3) return false;
  if (lastAttempt && Date.now() - new Date(lastAttempt.attemptedAt).getTime() < 14 * 60 * 1000) {
    return false;
  }

  await prisma.clinicNotification.update({
    where: { id: notificationId },
    data: {
      deliveryStatus: 'queued',
      deliveryAttempts: [
        ...attempts,
        { channel: 'email', status: 'queued', attemptedAt: new Date().toISOString() },
      ],
    },
  });

  try {
    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: process.env.SMTP_SECURE === 'true' || Number(process.env.SMTP_PORT) === 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    });

    const lines = alerts.map((alert) => `- ${alert.title}: ${alert.message}`).join('\n');
    await transporter.sendMail({
      from: process.env.SMTP_FROM || process.env.SMTP_USER,
      to: recipientEmail,
      subject: `Clinic inventory alerts (${alerts.length})`,
      text: `Inventory alerts detected on ${getClinicDate(new Date())}:\n\n${lines}`,
    });

    await prisma.clinicNotification.update({
      where: { id: notificationId },
      data: {
        deliveryStatus: 'sent',
        deliveryAttempts: [
          ...attempts,
          { channel: 'email', status: 'queued', attemptedAt: new Date().toISOString() },
          { channel: 'email', status: 'sent', attemptedAt: new Date().toISOString() },
        ],
      },
    });

    return true;
  } catch (error) {
    await prisma.clinicNotification.update({
      where: { id: notificationId },
      data: {
        deliveryStatus: 'failed',
        deliveryAttempts: [
          ...attempts,
          { channel: 'email', status: 'queued', attemptedAt: new Date().toISOString() },
          {
            channel: 'email',
            status: 'failed',
            attemptedAt: new Date().toISOString(),
            failureReason: error.message || 'SMTP delivery failed.',
          },
        ],
      },
    });
    console.error('Inventory alert email delivery failed:', error);
    return false;
  }
};

export const runInventoryAlertCheck = async () => {
  const now = new Date();
  const date = getClinicDateKey(now);

  const [inventoryItems, settings, allUsers] = await Promise.all([
    prisma.clinicInventory.findMany({
      select: {
        id: true,
        itemName: true,
        category: true,
        quantity: true,
        reorderLevel: true,
        expiryDate: true,
        batches: true,
      },
    }),
    prisma.clinicOperationalSettings.findUnique({
      where: { key: 'clinic' },
      select: { inventoryRules: true },
    }),
    prisma.user.findMany({
      where: { NOT: { status: 'Inactive' } },
      select: {
        id: true,
        role: true,
        activeRole: true,
        roles: true,
        notificationPreferences: true,
      },
    }),
  ]);

  const clinicHeads = allUsers.filter((u) => {
    if (!hasSystemNotificationEnabled(u)) return false;
    return (
      isClinicHeadValue(u.role) ||
      isClinicHeadValue(u.activeRole) ||
      (Array.isArray(u.roles) && u.roles.some(isClinicHeadValue))
    );
  });

  const inventoryRules = {
    defaultThreshold: settings?.inventoryRules?.defaultThreshold ?? 20,
    categoryThresholds: settings?.inventoryRules?.categoryThresholds || [],
    expiryWarningDays: settings?.inventoryRules?.expiryWarningDays ?? 90,
  };

  const alerts = getInventoryAlerts(inventoryItems, inventoryRules, now);
  await Promise.all(
    alerts.map(async (alert) => {
      try {
        await notifyClinicHeads({
          batchId: `inventory:${date}:${alert.key}`,
          title: alert.title,
          message: alert.message,
          targetPath: alert.targetPath,
          notificationType: 'system_announcement',
          priority: alert.priority,
        });
      } catch (error) {
        console.error('Failed to create Clinic Head inventory notification:', error);
      }
    })
  );

  const recipientEmail = settings?.inventoryRules?.alertEmail?.trim().toLowerCase();
  if (!recipientEmail || !alerts.length) return { alertCount: alerts.length };

  if (!isSmtpConfigured()) {
    if (!smtpConfigurationWarningLogged) {
      console.warn(
        'Inventory alert email is enabled, but SMTP is not configured. Configure SMTP_HOST, SMTP_USER, SMTP_PASS and SMTP_FROM on the server.'
      );
      smtpConfigurationWarningLogged = true;
    }
    return { alertCount: alerts.length, emailSent: false };
  }

  const alertFingerprint = createHash('sha256')
    .update(alerts.map(({ key }) => key).sort().join('|'))
    .digest('hex')
    .slice(0, 16);
  const batchId = `inventory-email:${date}:${alertFingerprint}`;

  let emailNotification = await prisma.clinicNotification.findFirst({
    where: { batchId, channel: 'email' },
  });

  if (!emailNotification) {
    try {
      emailNotification = await prisma.clinicNotification.create({
        data: {
          recipientId: clinicHeads[0]?.id || null,
          title: 'Daily inventory alert summary',
          message: `${alerts.length} low-stock or expiry alert(s) detected.`,
          notificationType: 'system_announcement',
          channel: 'email',
          priority: 'high',
          recipientRole: 'Clinic Head',
          deliveryStatus: 'queued',
          deliveryAttempts: [],
          batchId,
        },
      });
    } catch (error) {
      if (error?.code !== 'P2002') throw error;
      emailNotification = await prisma.clinicNotification.findFirst({
        where: { batchId, channel: 'email' },
      });
    }
  }

  const emailSent =
    emailNotification?.deliveryStatus === 'sent' ||
    (emailNotification ? await sendAlertEmail(emailNotification, recipientEmail, alerts) : false);

  return { alertCount: alerts.length, emailSent };
};

export const runClinicOperationsAlertCheck = async () => {
  const now = new Date();
  const date = getClinicDateKey(now);
  const { start, end } = getClinicDayBounds(date);

  const [rosterEntries, attendanceEntries, settings, waitingQueues] = await Promise.all([
    prisma.roster.findMany({
      where: {
        date,
        shift: { in: ['morning', 'afternoon', 'night'] },
      },
    }),
    prisma.staffAttendance.findMany({
      where: { date },
      select: { staffId: true, status: true, timeIn: true },
    }),
    prisma.clinicOperationalSettings.findUnique({
      where: { key: 'clinic' },
      select: { rosterRules: true },
    }),
    prisma.queue.findMany({
      where: {
        AND: [
          {
            OR: [{ clinicDate: date }, { arrivedAt: { gte: start, lt: end } }],
          },
          {
            status: { in: ['waiting', 'called'] },
          },
        ],
      },
      select: {
        department: true,
        status: true,
        arrivedAt: true,
        isEmergency: true,
        queueNumber: true,
      },
    }),
  ]);

  const attendanceByStaff = new Map(
    attendanceEntries.map((entry) => [String(entry.staffId), entry])
  );
  const rosterStaffIds = [...new Set(rosterEntries.map((entry) => String(entry.staffId)))];

  const staffMembers = rosterStaffIds.length
    ? await prisma.staff.findMany({
        where: { id: { in: rosterStaffIds } },
        select: { id: true, name: true, department: true, status: true },
      })
    : [];

  const knownStaffIds = new Set(staffMembers.map((staff) => String(staff.id)));
  const missingStaffIds = rosterStaffIds.filter((staffId) => !knownStaffIds.has(staffId));

  const fallbackUsers = missingStaffIds.length
    ? await prisma.user.findMany({
        where: {
          id: { in: missingStaffIds },
          NOT: { status: 'Inactive' },
        },
        select: { id: true, name: true, department: true, status: true },
      })
    : [];

  const staffById = new Map(
    [...staffMembers, ...fallbackUsers]
      .filter((staff) => !['Inactive', 'On Leave'].includes(staff.status))
      .map((staff) => [String(staff.id), staff])
  );

  const rosterRules = settings?.rosterRules || {};
  const shiftTimes = rosterRules.shiftTimes || {};
  const gracePeriodMinutes = rosterRules.gracePeriodMinutes ?? 15;
  const lateAlertTriggerMinutes = rosterRules.lateAlertTriggerMinutes ?? 30;

  const noShowNotifications = rosterEntries.flatMap((entry) => {
    const staffId = String(entry.staffId);
    const staff = staffById.get(staffId);
    if (!staff || attendanceByStaff.has(staffId)) return [];
    const shiftStart = shiftTimes[entry.shift]?.start;
    if (!shiftStart) return [];

    const alertAt = new Date(
      getClinicShiftStart(date, shiftStart).getTime() +
        (gracePeriodMinutes + lateAlertTriggerMinutes) * 60000
    );
    if (now < alertAt) return [];

    return [
      {
        batchId: `staff-no-show:${date}:${staffId}:${entry.shift}`,
        title: 'Scheduled staff no-show',
        message: `${staff.name || 'A staff member'} in ${staff.department || 'an unlisted department'} has no attendance record for the ${entry.shift} shift.`,
        targetPath: `/clinic-head/staff?staff=${encodeURIComponent(staff.name || '')}`,
        priority: 'urgent',
      },
    ];
  });

  await Promise.all(noShowNotifications.map((alert) => notifyClinicHeads(alert)));

  const queuesByDepartment = new Map();
  for (const queue of waitingQueues) {
    const department = String(queue.department || 'Unassigned').trim();
    const entries = queuesByDepartment.get(department) || [];
    entries.push(queue);
    queuesByDepartment.set(department, entries);
  }

  const configuredQueueThreshold = Number.parseInt(
    process.env.CLINIC_QUEUE_ALERT_THRESHOLD || '10',
    10
  );
  const configuredWaitThreshold = Number.parseInt(
    process.env.CLINIC_QUEUE_WAIT_ALERT_MINUTES || '30',
    10
  );
  const queueThreshold =
    Number.isFinite(configuredQueueThreshold) && configuredQueueThreshold > 0
      ? configuredQueueThreshold
      : 10;
  const waitThresholdMinutes =
    Number.isFinite(configuredWaitThreshold) && configuredWaitThreshold > 0
      ? configuredWaitThreshold
      : 30;

  const queueAlerts = [];
  for (const [department, entries] of queuesByDepartment) {
    const oldestArrival = entries.reduce(
      (oldest, queue) => (!oldest || queue.arrivedAt < oldest ? queue.arrivedAt : oldest),
      null
    );
    const oldestWaitMinutes = oldestArrival
      ? Math.floor((now.getTime() - new Date(oldestArrival).getTime()) / 60000)
      : 0;
    const reason =
      entries.length >= queueThreshold
        ? 'high-volume'
        : oldestWaitMinutes >= waitThresholdMinutes
          ? 'long-wait'
          : '';
    if (!reason) continue;

    queueAlerts.push(
      notifyClinicHeads({
        batchId: `queue-bottleneck:${date}:${department.toLowerCase()}:${reason}`,
        title: 'Patient queue bottleneck',
        message: `${department} has ${entries.length} patients waiting; the oldest has waited ${oldestWaitMinutes} minutes.`,
        targetPath: '/clinic-head',
        priority: 'urgent',
      })
    );
  }

  await Promise.all(queueAlerts);
  return {
    noShowAlertCount: noShowNotifications.length,
    queueAlertCount: queueAlerts.length,
  };
};

export const notifyEmergencyQueueArrival = async (queue) => {
  if (!queue?.isEmergency && queue?.priority !== 'Emergency') return 0;
  const queueId = getRecordId(queue);
  return notifyClinicHeads({
    batchId: `emergency-queue:${queueId}`,
    title: 'Emergency patient requires immediate assessment',
    message: `Emergency queue ${queue.queueNumber || ''} in ${queue.department || 'the clinic'} is awaiting assessment.`,
    targetPath: '/clinic-head',
    priority: 'urgent',
  });
};
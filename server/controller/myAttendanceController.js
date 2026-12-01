import prisma from '../db/db.js';
import { findStaffMembers } from './Staff and rosterController.js';

const normalizeRole = (role) =>
  String(role || '')
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, ' ');

const attachIdAliases = (record) => {
  if (!record || typeof record !== 'object') return record;
  const rawId = record.id ?? record._id;
  return rawId !== undefined ? { ...record, id: String(rawId), _id: String(rawId) } : record;
};

const getClinicDate = (date = new Date()) => {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Africa/Addis_Ababa',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const dateParts = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${dateParts.year}-${dateParts.month}-${dateParts.day}`;
};

const getClinicTime = (date = new Date()) =>
  new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Addis_Ababa',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(date);

const getPreviousClinicDate = (date) => {
  const previous = new Date(`${date}T00:00:00.000Z`);
  previous.setUTCDate(previous.getUTCDate() - 1);
  return previous.toISOString().slice(0, 10);
};

const toAttendanceClock = (ethiopianTime) => {
  const match = /^([1-9]|1[0-2]):([0-5]\d)$/.exec(ethiopianTime || '');
  if (!match) return '';
  const hour = ((Number(match[1]) % 12) + 6) % 24;
  return `${String(hour).padStart(2, '0')}:${match[2]}`;
};

const getEthiopianWeekday = (date) =>
  new Intl.DateTimeFormat('en-US', {
    timeZone: 'Africa/Addis_Ababa',
    weekday: 'long',
  }).format(new Date(`${date}T12:00:00+03:00`));

const getCurrentStaff = async (user) => {
  const members = await findStaffMembers();
  const userId = String(user?.id ?? user?._id ?? '');
  return members.find((member) => {
    const memberId = String(member?.id ?? member?._id ?? '');
    return (
      (userId && memberId === userId) ||
      (user?.email && member?.email?.toLowerCase() === user.email.toLowerCase())
    );
  });
};

const getShiftInfo = async (staffId, date) => {
  const staffIdStr = String(staffId ?? '');
  const weekday = getEthiopianWeekday(date);
  const dayStart = new Date(`${date}T00:00:00.000Z`);

  const [roster, operationalSettings, assignments] = await Promise.all([
    prisma.roster.findFirst({
      where: { staffId: staffIdStr, date },
      select: { shift: true },
    }),
    prisma.clinicOperationalSettings.findFirst({
      where: { key: 'clinic' },
      select: {
        rosterRules: true,
        workingHours: true,
      },
    }),
    prisma.shiftAssignment.findMany({
      where: {
        staffId: staffIdStr,
        status: 'Active',
        startDate: { lte: dayStart },
        OR: [{ endDate: null }, { endDate: { gte: dayStart } }],
      },
      orderBy: { startDate: 'desc' },
    }),
  ]);

  const assignment = assignments.find(
    (item) => Array.isArray(item.workingDays) && item.workingDays.includes(weekday)
  );

  const rosterRules =
    operationalSettings?.rosterRules && typeof operationalSettings.rosterRules === 'object'
      ? operationalSettings.rosterRules
      : {};
  const workingHours =
    operationalSettings?.workingHours && typeof operationalSettings.workingHours === 'object'
      ? operationalSettings.workingHours
      : {};

  const gracePeriodMinutes = rosterRules.gracePeriodMinutes ?? 15;
  const shift = roster?.shift;

  if (shift === 'off') {
    return {
      shift,
      shiftLabel: 'No shift assigned',
      isScheduled: false,
      shiftStart: '',
      shiftEnd: '',
      expectedMinutes: 0,
      gracePeriodMinutes,
    };
  }

  if (!roster && assignment) {
    const shiftKey = String(assignment.shiftId || assignment.shift || '');
    const assignedShift = shiftKey
      ? await prisma.shift.findUnique({
          where: { id: shiftKey },
          select: {
            shiftName: true,
            startTime: true,
            endTime: true,
            durationMinutes: true,
            gracePeriod: true,
          },
        })
      : null;

    if (assignedShift) {
      return {
        shift: assignedShift.shiftName,
        shiftLabel: assignedShift.shiftName,
        isScheduled: true,
        shiftStart: assignedShift.startTime,
        attendanceStartTime: toAttendanceClock(assignedShift.startTime),
        shiftEnd: assignedShift.endTime,
        expectedMinutes: assignedShift.durationMinutes,
        gracePeriodMinutes: assignedShift.gracePeriod ?? gracePeriodMinutes,
      };
    }
  }

  if (['morning', 'afternoon', 'night'].includes(shift)) {
    return {
      shift,
      shiftLabel: `${shift} shift`,
      isScheduled: true,
      shiftStart: rosterRules.shiftTimes?.[shift]?.start || '',
      shiftEnd: rosterRules.shiftTimes?.[shift]?.end || '',
      expectedMinutes: (rosterRules.shiftDurations?.[shift] || 8) * 60,
      gracePeriodMinutes,
    };
  }

  if (shift === 'leave') {
    return {
      shift,
      shiftLabel: 'On leave',
      isScheduled: false,
      shiftStart: '',
      shiftEnd: '',
      expectedMinutes: 0,
      gracePeriodMinutes,
    };
  }

  const daysList = Array.isArray(workingHours.days) ? workingHours.days : [];
  const clinicDay = daysList.find((day) => day?.day === weekday);
  const isClinicOpen = clinicDay ? !clinicDay.closed : weekday !== 'Sunday';
  const shiftStart = clinicDay?.open || '08:00';
  const shiftEnd = clinicDay?.close || '';
  const startMinutes = Number(shiftStart.slice(0, 2)) * 60 + Number(shiftStart.slice(3, 5));
  const endMinutes = shiftEnd
    ? Number(shiftEnd.slice(0, 2)) * 60 + Number(shiftEnd.slice(3, 5))
    : startMinutes + 8 * 60;

  return {
    shift: isClinicOpen ? 'clinic-hours' : 'off',
    shiftLabel: isClinicOpen ? 'Clinic hours' : 'No shift assigned',
    isScheduled: isClinicOpen,
    shiftStart,
    shiftEnd,
    expectedMinutes: Math.max(0, (endMinutes - startMinutes + 1440) % 1440),
    gracePeriodMinutes,
  };
};

const emitAttendanceUpdate = (req, staffId, date) => {
  req.app.get('io')?.emit('staff-attendance-updated', { staffId: String(staffId), date });
};

const getMonthRange = (month, today) => {
  const value = month || today.slice(0, 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) return null;
  const [year, monthNumber] = value.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  return {
    month: value,
    from: `${value}-01`,
    to: `${value}-${String(lastDay).padStart(2, '0')}`,
  };
};

export const getAttendanceSummary = async (req, res) => {
  const roles = [
    req.user?.activeRole,
    req.user?.role,
    ...(Array.isArray(req.user?.roles) ? req.user.roles : []),
  ].map(normalizeRole);
  const allowedRoles = ['pharmacist', 'drug store manager', 'dispensary room', 'clinic head'];
  if (!roles.some((role) => allowedRoles.includes(role))) {
    return res
      .status(403)
      .json({ success: false, message: 'Dispensary or Clinic Head access is required.' });
  }

  try {
    const date = getClinicDate();
    const staffMembers = (await findStaffMembers()).filter((staff) => staff.status !== 'Inactive');
    const staffIds = staffMembers.map((staff) => String(staff.id ?? staff._id));
    const weekday = getEthiopianWeekday(date);
    const dateStart = new Date(`${date}T00:00:00.000Z`);

    const [attendance, rosterEntries, operationalSettings, assignedShifts] = await Promise.all([
      prisma.staffAttendance.findMany({
        where: { staffId: { in: staffIds }, date },
        select: { id: true, staffId: true, status: true },
      }),
      prisma.roster.findMany({
        where: { staffId: { in: staffIds }, date },
        select: { staffId: true, shift: true },
      }),
      prisma.clinicOperationalSettings.findFirst({
        where: { key: 'clinic' },
        select: { workingHours: true },
      }),
      prisma.shiftAssignment.findMany({
        where: {
          staffId: { in: staffIds },
          status: 'Active',
          startDate: { lte: dateStart },
          OR: [{ endDate: null }, { endDate: { gte: dateStart } }],
        },
        select: { staffId: true, workingDays: true },
      }),
    ]);

    const rosterByStaff = new Map(rosterEntries.map((entry) => [String(entry.staffId), entry]));
    const assignedStaffIds = new Set(
      assignedShifts
        .filter((assignment) => Array.isArray(assignment.workingDays) && assignment.workingDays.includes(weekday))
        .map((assignment) => String(assignment.staffId))
    );

    const daysList = Array.isArray(operationalSettings?.workingHours?.days)
      ? operationalSettings.workingHours.days
      : [];
    const clinicDay = daysList.find((day) => day?.day === weekday);
    const clinicOpen = clinicDay ? !clinicDay.closed : weekday !== 'Sunday';

    const scheduledStaff = staffMembers.filter((staff) => {
      const sid = String(staff.id ?? staff._id);
      if (staff.status === 'On Leave') return false;
      const shift = rosterByStaff.get(sid)?.shift;
      if (shift === 'leave') return false;
      if (['morning', 'afternoon', 'night'].includes(shift)) return true;
      if (shift && shift !== 'off') return false;
      if (!shift && assignedStaffIds.has(sid)) return true;
      return clinicOpen;
    });

    const scheduledIds = new Set(scheduledStaff.map((staff) => String(staff.id ?? staff._id)));
    const present = attendance.filter(
      (entry) =>
        scheduledIds.has(String(entry.staffId)) &&
        ['present', 'late', 'half_day', 'early_leave'].includes(entry.status)
    ).length;
    const absent = attendance.filter(
      (entry) => scheduledIds.has(String(entry.staffId)) && entry.status === 'absent'
    ).length;
    const total = scheduledStaff.length;

    return res.status(200).json({
      success: true,
      date,
      data: {
        present,
        absent,
        unreported: Math.max(0, total - present - absent),
        total,
        percentage: total ? Math.round((present / total) * 100) : 0,
      },
    });
  } catch (error) {
    console.error('Failed to load attendance summary:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Unable to load attendance summary.' });
  }
};

export const getMyAttendance = async (req, res) => {
  try {
    const staff = await getCurrentStaff(req.user);
    if (!staff) {
      return res.status(403).json({
        success: false,
        message: 'Your account is not listed as active clinic staff.',
      });
    }

    const staffIdStr = String(staff.id ?? staff._id);
    const today = getClinicDate();
    const range = getMonthRange(req.query?.month, today);
    if (!range) {
      return res
        .status(400)
        .json({ success: false, message: 'Choose a valid attendance month.' });
    }

    const [todayAttendance, recentOpenRows, roster, historyRows] = await Promise.all([
      prisma.staffAttendance.findFirst({
        where: { staffId: staffIdStr, date: today },
      }),
      prisma.staffAttendance.findMany({
        where: {
          staffId: staffIdStr,
          date: { gte: getPreviousClinicDate(today), lte: today },
          NOT: { timeIn: '' },
          OR: [{ timeOut: '' }, { timeOut: null }],
        },
        orderBy: { date: 'desc' },
        take: 1,
      }),
      getShiftInfo(staffIdStr, today),
      prisma.staffAttendance.findMany({
        where: {
          staffId: staffIdStr,
          date: { gte: range.from, lte: range.to },
        },
        orderBy: { date: 'desc' },
      }),
    ]);

    const activeAttendance = recentOpenRows[0] ? attachIdAliases(recentOpenRows[0]) : null;
    const formattedToday = todayAttendance ? attachIdAliases(todayAttendance) : null;
    const history = historyRows.map(attachIdAliases);
    const isOnLeave = staff.status === 'On Leave' || roster.shift === 'leave';

    return res.status(200).json({
      success: true,
      date: today,
      month: range.month,
      staff: {
        name: staff.name,
        role: staff.roleLabel || staff.role,
        department: staff.department || '',
      },
      schedule: {
        shift: roster.shift,
        shiftLabel: roster.shiftLabel,
        isScheduled: roster.isScheduled && !isOnLeave && staff.status !== 'Inactive',
        shiftStart: roster.shiftStart,
        shiftEnd: roster.shiftEnd,
      },
      attendance: activeAttendance || formattedToday,
      history,
    });
  } catch (error) {
    console.error('Failed to load personal attendance:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Unable to load your attendance.' });
  }
};

export const checkInToWork = async (req, res) => {
  try {
    const staff = await getCurrentStaff(req.user);
    if (!staff || staff.status === 'Inactive') {
      return res.status(403).json({
        success: false,
        message: 'Your account is not listed as active clinic staff.',
      });
    }

    const staffIdStr = String(staff.id ?? staff._id);
    const actorId = String(req.user?.id ?? req.user?._id ?? '');
    const now = new Date();
    const date = getClinicDate(now);
    const timeIn = getClinicTime(now);

    const [schedule, existing] = await Promise.all([
      getShiftInfo(staffIdStr, date),
      prisma.staffAttendance.findFirst({
        where: { staffId: staffIdStr, date },
      }),
    ]);

    if (staff.status === 'On Leave' || schedule.shift === 'leave') {
      return res
        .status(409)
        .json({ success: false, message: 'You are marked as on leave today.' });
    }
    if (!schedule.isScheduled) {
      return res.status(409).json({
        success: false,
        message: 'You do not have a work shift assigned for today.',
      });
    }
    if (existing?.timeIn || existing?.checkInTime) {
      return res.status(409).json({
        success: false,
        message: 'You are already checked in today.',
        attendance: attachIdAliases(existing),
      });
    }

    const [startHour, startMinute] = (
      schedule.attendanceStartTime ||
      schedule.shiftStart ||
      '08:00'
    )
      .split(':')
      .map(Number);
    const [inHour, inMinute] = timeIn.split(':').map(Number);
    const startAt = startHour * 60 + startMinute;
    let timeInAt = inHour * 60 + inMinute;
    if (schedule.shift === 'night' && timeInAt < 12 * 60) timeInAt += 24 * 60;
    const status = timeInAt > startAt + schedule.gracePeriodMinutes ? 'late' : 'present';

    const attendanceFields = {
      staffName: staff.name,
      role: staff.roleLabel || staff.role || 'Staff',
      status,
      lateArrival: status === 'late',
      shift: schedule.shift,
      checkInTime: now,
      timeIn,
      timeOut: '',
      checkOutTime: null,
      workingMinutes: 0,
      ...(actorId ? { recordedById: actorId } : {}),
    };

    let attendance;
    if (existing) {
      const latest = await prisma.staffAttendance.findUnique({ where: { id: existing.id } });
      if (!latest || Boolean(latest.timeIn)) {
        return res.status(409).json({
          success: false,
          message: 'Your attendance changed. Refresh and try again.',
        });
      }
      const updated = await prisma.staffAttendance.update({
        where: { id: existing.id },
        data: attendanceFields,
      });
      attendance = attachIdAliases(updated);
    } else {
      try {
        const created = await prisma.staffAttendance.create({
          data: {
            staffId: staffIdStr,
            date,
            ...attendanceFields,
          },
        });
        attendance = attachIdAliases(created);
      } catch (error) {
        if (error?.code === 'P2002') {
          const current = await prisma.staffAttendance.findFirst({
            where: { staffId: staffIdStr, date },
          });
          return res.status(409).json({
            success: false,
            message: 'You are already checked in today.',
            attendance: current ? attachIdAliases(current) : null,
          });
        }
        throw error;
      }
    }

    emitAttendanceUpdate(req, staffIdStr, date);
    return res.status(200).json({
      success: true,
      message: 'Check-in recorded and reported to the Clinic Head.',
      syncStatus: 'sent',
      attendance,
    });
  } catch (error) {
    console.error('Failed to check in staff member:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Unable to record your check-in.' });
  }
};

export const checkOutFromWork = async (req, res) => {
  try {
    const staff = await getCurrentStaff(req.user);
    if (!staff) {
      return res.status(403).json({
        success: false,
        message: 'Your account is not listed as active clinic staff.',
      });
    }

    const staffIdStr = String(staff.id ?? staff._id);
    const now = new Date();
    const date = getClinicDate(now);
    const timeOut = getClinicTime(now);

    const openRows = await prisma.staffAttendance.findMany({
      where: {
        staffId: staffIdStr,
        date: { gte: getPreviousClinicDate(date), lte: date },
        NOT: { timeIn: '' },
        OR: [{ timeOut: '' }, { timeOut: null }],
      },
      orderBy: { date: 'desc' },
      take: 1,
    });

    const attendance = openRows[0] ? attachIdAliases(openRows[0]) : null;
    if (!attendance?.timeIn) {
      return res
        .status(409)
        .json({ success: false, message: 'Check in before checking out.' });
    }
    if (attendance.timeOut) {
      return res.status(409).json({
        success: false,
        message: 'You are already checked out today.',
        attendance,
      });
    }

    const checkInDate = attendance.checkInTime
      ? new Date(attendance.checkInTime)
      : new Date(`${attendance.date}T${attendance.timeIn}:00+03:00`);
    const workingMinutes = Math.round((now.getTime() - checkInDate.getTime()) / 60000);
    if (!Number.isFinite(workingMinutes) || workingMinutes <= 0) {
      return res.status(409).json({
        success: false,
        message: 'Check-out must occur after your check-in.',
      });
    }

    const schedule = await getShiftInfo(staffIdStr, attendance.date);
    const outMinutes = timeOut
      .split(':')
      .map(Number)
      .reduce((hours, value, index) => (index === 0 ? value * 60 : hours + value), 0);
    const endMinutes = schedule.shiftEnd
      .split(':')
      .map(Number)
      .reduce((hours, value, index) => (index === 0 ? value * 60 : hours + value), 0);
    const isOvernight = schedule.shift === 'night';
    const normalizedOutMinutes =
      isOvernight && outMinutes < 12 * 60 ? outMinutes + 1440 : outMinutes;
    const normalizedEndMinutes =
      isOvernight && endMinutes < 12 * 60 ? endMinutes + 1440 : endMinutes;

    let status = attendance.status;
    const lateArrival = attendance.lateArrival || attendance.status === 'late';
    if (workingMinutes <= schedule.expectedMinutes / 2) {
      status = 'half_day';
    } else if (schedule.shiftEnd && normalizedOutMinutes < normalizedEndMinutes) {
      status = 'early_leave';
    }

    const currentRecord = await prisma.staffAttendance.findUnique({
      where: { id: attendance.id },
    });
    if (!currentRecord || !currentRecord.timeIn || Boolean(currentRecord.timeOut)) {
      return res.status(409).json({
        success: false,
        message: 'Your attendance changed. Refresh and verify your check-out.',
        attendance: currentRecord ? attachIdAliases(currentRecord) : attendance,
      });
    }

    const updated = await prisma.staffAttendance.update({
      where: { id: attendance.id },
      data: {
        timeOut,
        checkOutTime: now,
        workingMinutes,
        status,
        lateArrival,
      },
    });

    const savedAttendance = attachIdAliases(updated);
    emitAttendanceUpdate(req, staffIdStr, attendance.date);

    return res.status(200).json({
      success: true,
      message: 'Check-out recorded and reported to the Clinic Head.',
      syncStatus: 'sent',
      attendance: savedAttendance,
    });
  } catch (error) {
    console.error('Failed to check out staff member:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Unable to record your check-out.' });
  }
};
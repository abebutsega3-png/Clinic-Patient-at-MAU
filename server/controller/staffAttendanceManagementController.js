import prisma from '../db/db.js';
import { findStaffMembers } from './Staff and rosterController.js';

const clinicTimeZone = 'Africa/Addis_Ababa';
const validDatePattern = /^\d{4}-\d{2}-\d{2}$/;
const validTimePattern = /^([01]\d|2[0-3]):[0-5]\d$/;
const attendanceStatuses = [
  'present',
  'late',
  'absent',
  'on_leave',
  'half_day',
  'early_leave',
  'unrecorded',
];

const isValidRecordId = (value) =>
  typeof value === 'string' && value.trim().length > 0 && value.trim().length <= 128;

const attachIdAliases = (record) => {
  if (!record || typeof record !== 'object') return record;
  const rawId = record.id ?? record._id;
  return rawId !== undefined ? { ...record, id: String(rawId), _id: String(rawId) } : record;
};

const getClinicDate = (date = new Date()) => {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: clinicTimeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const dateParts = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${dateParts.year}-${dateParts.month}-${dateParts.day}`;
};

const getClinicMinutes = (date = new Date()) => {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: clinicTimeZone,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(date)
      .map(({ type, value }) => [type, value])
  );
  return Number(parts.hour) * 60 + Number(parts.minute);
};

const isValidDate = (value) => {
  if (!validDatePattern.test(value || '')) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};

const getWeekday = (date) =>
  new Intl.DateTimeFormat('en-US', {
    timeZone: clinicTimeZone,
    weekday: 'long',
  }).format(new Date(`${date}T12:00:00+03:00`));

const getClockMinutes = (value) => {
  if (typeof value !== 'string' || !validTimePattern.test(value)) return null;
  const [hour, minute] = value.split(':').map(Number);
  return hour * 60 + minute;
};

const getDateList = (from, to) => {
  const dates = [];
  const start = new Date(`${from}T00:00:00.000Z`);
  const end = new Date(`${to}T00:00:00.000Z`);
  for (let cursor = start; cursor <= end; cursor.setUTCDate(cursor.getUTCDate() + 1)) {
    dates.push(cursor.toISOString().slice(0, 10));
  }
  return dates;
};

const validateDateRange = (from, to, maximumDays = 366) => {
  if (!isValidDate(from) || !isValidDate(to) || from > to) return false;
  const days =
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000 + 1;
  return days <= maximumDays;
};

const getPagination = (query) => {
  const page = Math.max(1, Number.parseInt(query?.page, 10) || 1);
  const pageSize = Math.min(100, Math.max(1, Number.parseInt(query?.pageSize, 10) || 20));
  return { page, pageSize };
};

const toAttendanceClock = (ethiopianTime) => {
  const match = /^([1-9]|1[0-2]):([0-5]\d)$/.exec(ethiopianTime || '');
  if (!match) return '';
  const hour = ((Number(match[1]) % 12) + 6) % 24;
  return `${String(hour).padStart(2, '0')}:${match[2]}`;
};

const getAssignedShiftMap = async (staffIds, from, to) => {
  const cleanStaffIds = (staffIds || []).map((id) => String(id || '').trim()).filter(Boolean);
  if (!cleanStaffIds.length) return new Map();

  const fromDateObj = new Date(`${from}T00:00:00.000Z`);
  const toDateObj = new Date(`${to}T00:00:00.000Z`);

  const rawAssignments = await prisma.shiftAssignment.findMany({
    where: {
      staffId: { in: cleanStaffIds },
      status: 'Active',
      startDate: { lte: toDateObj },
      OR: [{ endDate: null }, { endDate: { gte: fromDateObj } }],
    },
  });

  if (!rawAssignments.length) return new Map();

  const assignments = rawAssignments.map(attachIdAliases);
  const shiftIds = [
    ...new Set(assignments.map((item) => String(item.shiftId ?? item.shift ?? '')).filter(Boolean)),
  ];
  const rawShifts = shiftIds.length
    ? await prisma.shift.findMany({ where: { id: { in: shiftIds } } })
    : [];
  const shiftsById = new Map(rawShifts.map((s) => {
    const shift = attachIdAliases(s);
    return [String(shift.id), shift];
  }));

  const map = new Map();
  for (const assignment of assignments) {
    const shiftKey = String(assignment.shiftId ?? assignment.shift ?? '');
    const shift = shiftsById.get(shiftKey);
    if (!shift) continue;

    const aStart = new Date(assignment.startDate);
    const aEnd = assignment.endDate ? new Date(assignment.endDate) : null;
    const start = new Date(Math.max(aStart.getTime(), fromDateObj.getTime()));
    const end = new Date(
      Math.min(aEnd ? aEnd.getTime() : Infinity, toDateObj.getTime())
    );
    const workingDays = Array.isArray(assignment.workingDays) ? assignment.workingDays : [];
    const staffKey = String(assignment.staffId ?? assignment.staff ?? '');

    for (let cursor = new Date(start); cursor <= end; cursor.setUTCDate(cursor.getUTCDate() + 1)) {
      const date = cursor.toISOString().slice(0, 10);
      if (!workingDays.includes(getWeekday(date))) continue;
      map.set(`${date}:${staffKey}`, { assignment, shift });
    }
  }
  return map;
};

const getShiftForDate = (staff, roster, date, settings, staffAssignment) => {
  const weekday = getWeekday(date);
  const workingDays = Array.isArray(settings?.workingHours?.days)
    ? settings.workingHours.days
    : [];
  const clinicDay = workingDays.find((day) => day.day === weekday);
  const clinicOpen = clinicDay ? !clinicDay.closed : weekday !== 'Sunday';
  const assignedShift = roster?.shift;
  const onLeave =
    assignedShift === 'leave' || (date === getClinicDate() && staff.status === 'On Leave');
  const customShift = !roster && staffAssignment?.shift;
  const shift = onLeave
    ? 'leave'
    : assignedShift ||
      (customShift ? customShift.shiftName : clinicOpen ? 'clinic-hours' : 'off');
  const isScheduled =
    !onLeave &&
    (['morning', 'afternoon', 'night'].includes(shift) ||
      Boolean(customShift) ||
      (shift === 'clinic-hours' && clinicOpen));

  const rosterRules =
    settings?.rosterRules && typeof settings.rosterRules === 'object'
      ? settings.rosterRules
      : {};
  const shiftTimes = rosterRules.shiftTimes?.[shift];
  const shiftStart =
    customShift?.startTime ||
    shiftTimes?.start ||
    (shift === 'clinic-hours' ? clinicDay?.open : '') ||
    '';
  const shiftEnd =
    customShift?.endTime ||
    shiftTimes?.end ||
    (shift === 'clinic-hours' ? clinicDay?.close : '') ||
    '';

  const startMinutes = getClockMinutes(shiftStart);
  const endMinutes = getClockMinutes(shiftEnd);
  const clinicHoursMinutes =
    startMinutes == null || endMinutes == null
      ? 8 * 60
      : (endMinutes - startMinutes + 1440) % 1440;

  return {
    shift,
    shiftStart,
    shiftEnd,
    attendanceShiftStart: customShift ? toAttendanceClock(customShift.startTime) : shiftStart,
    isScheduled,
    onLeave,
    gracePeriodMinutes: customShift?.gracePeriod ?? rosterRules.gracePeriodMinutes ?? 15,
    absenceCutoffMinutes: rosterRules.attendanceCutoffMinutes ?? 120,
    expectedMinutes:
      customShift?.durationMinutes ??
      (shift === 'clinic-hours'
        ? clinicHoursMinutes
        : (rosterRules.shiftDurations?.[shift] || 8) * 60),
  };
};

const hasAbsenceCutoffPassed = (date, schedule, now = new Date()) => {
  const today = getClinicDate(now);
  if (date > today || !schedule.isScheduled) return false;
  const shiftStart = getClockMinutes(schedule.attendanceShiftStart || schedule.shiftStart);
  if (shiftStart == null) return false;
  const elapsedDays =
    (Date.parse(`${today}T00:00:00.000Z`) - Date.parse(`${date}T00:00:00.000Z`)) / 86400000;
  const elapsedMinutes = elapsedDays * 1440 + getClinicMinutes(now);
  return elapsedMinutes >= shiftStart + schedule.absenceCutoffMinutes;
};

const getEffectiveAttendanceStatus = (attendance, schedule, date) => {
  if (schedule.onLeave) return 'on_leave';
  const cutoffPassed = hasAbsenceCutoffPassed(date, schedule);
  if (attendance?.status === 'absent' && !cutoffPassed) return 'unrecorded';
  return attendance?.status || (schedule.isScheduled && cutoffPassed ? 'absent' : 'unrecorded');
};

const getWorkingMinutes = (attendance) => {
  if (Number.isFinite(attendance?.workingMinutes) && attendance.workingMinutes > 0) {
    return attendance.workingMinutes;
  }
  if (attendance?.checkInTime && attendance?.checkOutTime) {
    const minutes = Math.round(
      (new Date(attendance.checkOutTime) - new Date(attendance.checkInTime)) / 60000
    );
    return Math.max(0, minutes);
  }
  return 0;
};

const toValues = (attendance) => ({
  timeIn: attendance.timeIn || '',
  timeOut: attendance.timeOut || '',
  checkInTime: attendance.checkInTime ? new Date(attendance.checkInTime).toISOString() : null,
  checkOutTime: attendance.checkOutTime ? new Date(attendance.checkOutTime).toISOString() : null,
  workingMinutes: getWorkingMinutes(attendance),
  status: attendance.status || '',
  lateArrival: attendance.lateArrival || attendance.status === 'late',
});

const getAttendanceRows = async ({ date, department, role, search, staffId } = {}) => {
  const selectedDate = date || getClinicDate();
  if (!isValidDate(selectedDate)) return { error: 'Choose a valid attendance date.' };

  const targetStaffId = staffId ? String(staffId).trim() : '';
  const staffMembers = (
    await findStaffMembers({
      department: department && department !== 'All' ? department : undefined,
      role: role && role !== 'All' ? role : undefined,
    })
  ).filter(
    (staff) =>
      staff.status !== 'Inactive' && (!targetStaffId || String(staff.id) === targetStaffId)
  );

  const staffIds = staffMembers.map((staff) => String(staff.id));
  const [rawAttendance, rawRoster, settings, assignedShifts] = await Promise.all([
    prisma.staffAttendance.findMany({
      where: { staffId: { in: staffIds }, date: selectedDate },
    }),
    prisma.roster.findMany({
      where: { staffId: { in: staffIds }, date: selectedDate },
    }),
    prisma.clinicOperationalSettings.findFirst({
      where: { key: 'clinic' },
      select: { workingHours: true, rosterRules: true },
    }),
    getAssignedShiftMap(staffIds, selectedDate, selectedDate),
  ]);

  const attendanceEntries = rawAttendance.map(attachIdAliases);
  const rosterEntries = rawRoster.map(attachIdAliases);

  const attendanceByStaff = new Map(
    attendanceEntries.map((entry) => [String(entry.staffId), entry])
  );
  const rosterByStaff = new Map(
    rosterEntries.map((entry) => [String(entry.staffId), entry])
  );

  const query = String(search || '').trim().toLowerCase();
  const rows = staffMembers
    .map((rawStaff) => {
      const staff = attachIdAliases(rawStaff);
      const sid = String(staff.id);
      const attendance = attendanceByStaff.get(sid);
      const schedule = getShiftForDate(
        staff,
        rosterByStaff.get(sid),
        selectedDate,
        settings,
        assignedShifts.get(`${selectedDate}:${sid}`)
      );
      const attendanceStatus = getEffectiveAttendanceStatus(attendance, schedule, selectedDate);
      return {
        ...staff,
        date: selectedDate,
        attendanceId: attendance?.id ? String(attendance.id) : '',
        attendanceStatus,
        timeIn: attendance?.timeIn || '',
        timeOut: attendance?.timeOut || '',
        checkInTime: attendance?.checkInTime || null,
        checkOutTime: attendance?.checkOutTime || null,
        lateArrival: attendance?.lateArrival || attendance?.status === 'late',
        workingMinutes: getWorkingMinutes(attendance),
        attendanceNote: attendance?.note || '',
        attendanceRecordedAt: attendance?.updatedAt || attendance?.createdAt || null,
        rosterShift: schedule.shift,
        isScheduled: schedule.isScheduled,
        shiftStart: schedule.shiftStart,
        shiftEnd: schedule.shiftEnd,
      };
    })
    .filter(
      (staff) =>
        !query ||
        [staff.name, staff.employeeId, staff.username, staff.role, staff.department, staff.id].some(
          (value) => String(value || '').toLowerCase().includes(query)
        )
    );

  return { date: selectedDate, rows, settings };
};

const paginateRows = (rows, query) => {
  const { page, pageSize } = getPagination(query);
  const totalRecords = rows.length;
  const start = (page - 1) * pageSize;
  return {
    data: rows.slice(start, start + pageSize),
    pagination: {
      page,
      pageSize,
      totalRecords,
      totalPages: Math.ceil(totalRecords / pageSize),
    },
  };
};

export const getAttendanceDashboard = async (req, res) => {
  try {
    const result = await getAttendanceRows({
      date: req.query?.date,
      department: req.query?.department,
      role: req.query?.role,
    });
    if (result.error) {
      return res.status(400).json({ success: false, message: result.error });
    }

    const rows = result.rows;
    const scheduled = rows.filter(
      (row) => row.isScheduled || row.attendanceStatus === 'on_leave'
    );
    const counts = {
      totalStaff: rows.length,
      present: rows.filter(
        (row) =>
          row.isScheduled &&
          ['present', 'half_day', 'early_leave'].includes(row.attendanceStatus)
      ).length,
      absent: rows.filter(
        (row) => row.attendanceStatus === 'absent' && row.isScheduled
      ).length,
      late: rows.filter(
        (row) =>
          row.isScheduled && (row.lateArrival || row.attendanceStatus === 'late')
      ).length,
      onLeave: rows.filter((row) => row.attendanceStatus === 'on_leave').length,
      unrecorded: rows.filter(
        (row) => row.attendanceStatus === 'unrecorded' && row.isScheduled
      ).length,
      scheduled: scheduled.filter((row) => row.isScheduled).length,
    };

    const departments = new Map();
    rows
      .filter((row) => row.isScheduled || row.attendanceStatus === 'on_leave')
      .forEach((row) => {
        const name = row.department || 'Unassigned';
        const value = departments.get(name) || {
          department: name,
          total: 0,
          present: 0,
          late: 0,
          absent: 0,
          onLeave: 0,
        };
        value.total += 1;
        if (['present', 'half_day', 'early_leave'].includes(row.attendanceStatus)) {
          value.present += 1;
        }
        if (row.lateArrival || row.attendanceStatus === 'late') value.late += 1;
        if (row.attendanceStatus === 'absent') value.absent += 1;
        if (row.attendanceStatus === 'on_leave') value.onLeave += 1;
        departments.set(name, value);
      });

    const activityRows = rows
      .filter((row) => row.attendanceRecordedAt)
      .sort(
        (left, right) =>
          new Date(right.attendanceRecordedAt) - new Date(left.attendanceRecordedAt)
      )
      .slice(0, 8)
      .map((row) => ({
        staffId: String(row.id),
        name: row.name,
        department: row.department || '',
        status: row.attendanceStatus,
        timeIn: row.timeIn,
        timeOut: row.timeOut,
        recordedAt: row.attendanceRecordedAt,
      }));

    return res.status(200).json({
      success: true,
      date: result.date,
      data: {
        summary: counts,
        departments: [...departments.values()].sort((left, right) =>
          left.department.localeCompare(right.department)
        ),
        recentActivities: activityRows,
      },
    });
  } catch (error) {
    console.error('Failed to load attendance dashboard:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Unable to load attendance dashboard.' });
  }
};

export const getDailyAttendance = async (req, res) => {
  try {
    const query = req.query || {};
    const result = await getAttendanceRows({
      date: query.date,
      department: query.department,
      role: query.role,
      search: query.search,
    });
    if (result.error) {
      return res.status(400).json({ success: false, message: result.error });
    }

    let rows = result.rows;
    if (
      query.status &&
      query.status !== 'All' &&
      !attendanceStatuses.includes(query.status)
    ) {
      return res
        .status(400)
        .json({ success: false, message: 'Choose a valid attendance status.' });
    }
    if (query.status && query.status !== 'All') {
      rows = rows.filter((row) => row.attendanceStatus === query.status);
    }
    if (query.recordedOnly === 'true') {
      rows = rows.filter((row) => row.attendanceId);
    }

    const { data, pagination } = paginateRows(rows, query);
    const allDepartments = await prisma.department.findMany({
      select: { name: true, status: true },
      orderBy: { name: 'asc' },
    });
    const departments = allDepartments.filter((d) => !d.status || d.status === 'Active');

    return res.status(200).json({
      success: true,
      date: result.date,
      data,
      departments: departments.map(({ name }) => name),
      pagination,
    });
  } catch (error) {
    console.error('Failed to load daily attendance:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Unable to load daily attendance.' });
  }
};

const getHistoryRows = async ({
  from,
  to,
  department,
  role,
  search,
  status,
  staffId,
  includeInactive = false,
} = {}) => {
  const today = getClinicDate();
  const fromDate = from || today;
  const toDate = to || today;
  if (!validateDateRange(fromDate, toDate)) {
    return { error: 'Choose a valid date range no longer than 366 days.' };
  }

  const targetStaffId = staffId ? String(staffId).trim() : '';
  const staffMembers = (
    await findStaffMembers({
      department: department && department !== 'All' ? department : undefined,
      role: role && role !== 'All' ? role : undefined,
    })
  )
    .map(attachIdAliases)
    .filter(
      (staff) =>
        (includeInactive || staff.status !== 'Inactive') &&
        (!targetStaffId || String(staff.id) === targetStaffId)
    );

  const staffIds = staffMembers.map((staff) => String(staff.id));
  const [rawAttendance, rawRoster, settings, assignedShifts] = await Promise.all([
    prisma.staffAttendance.findMany({
      where: { staffId: { in: staffIds }, date: { gte: fromDate, lte: toDate } },
    }),
    prisma.roster.findMany({
      where: { staffId: { in: staffIds }, date: { gte: fromDate, lte: toDate } },
    }),
    prisma.clinicOperationalSettings.findFirst({
      where: { key: 'clinic' },
      select: { workingHours: true, rosterRules: true },
    }),
    getAssignedShiftMap(staffIds, fromDate, toDate),
  ]);

  const attendanceEntries = rawAttendance.map(attachIdAliases);
  const rosterEntries = rawRoster.map(attachIdAliases);

  const attendanceByKey = new Map(
    attendanceEntries.map((entry) => [`${entry.date}:${entry.staffId}`, entry])
  );
  const rosterByKey = new Map(
    rosterEntries.map((entry) => [`${entry.date}:${entry.staffId}`, entry])
  );

  const rows = [];
  for (const date of getDateList(fromDate, toDate)) {
    for (const staff of staffMembers) {
      const sid = String(staff.id);
      const key = `${date}:${sid}`;
      const attendance = attendanceByKey.get(key);
      const schedule = getShiftForDate(
        staff,
        rosterByKey.get(key),
        date,
        settings,
        assignedShifts.get(key)
      );
      const attendanceStatus = getEffectiveAttendanceStatus(attendance, schedule, date);
      if (!schedule.isScheduled && !schedule.onLeave && !attendance) continue;
      if (status && status !== 'All' && status !== attendanceStatus) continue;
      const workingMinutes = getWorkingMinutes(attendance);
      rows.push({
        ...staff,
        date,
        attendanceId: attendance?.id ? String(attendance.id) : '',
        attendanceStatus,
        timeIn: attendance?.timeIn || '',
        timeOut: attendance?.timeOut || '',
        checkInTime: attendance?.checkInTime || null,
        checkOutTime: attendance?.checkOutTime || null,
        lateArrival: attendance?.lateArrival || attendance?.status === 'late',
        workingMinutes,
        attendanceNote: attendance?.note || '',
        attendanceRecordedAt: attendance?.updatedAt || attendance?.createdAt || null,
        rosterShift: schedule.shift,
        isScheduled: schedule.isScheduled,
        shiftStart: schedule.shiftStart,
        shiftEnd: schedule.shiftEnd,
      });
    }
  }

  return { rows, staffMembers };
};

export const getAttendanceHistory = async (req, res) => {
  try {
    const query = req.query || {};
    const staffId = typeof query.staffId === 'string' ? query.staffId.trim() : '';
    if (staffId && !isValidRecordId(staffId)) {
      return res
        .status(400)
        .json({ success: false, message: 'Provide a valid staff member ID.' });
    }
    if (
      query.status &&
      query.status !== 'All' &&
      !attendanceStatuses.includes(query.status)
    ) {
      return res
        .status(400)
        .json({ success: false, message: 'Choose a valid attendance status.' });
    }

    const result = await getHistoryRows({
      from: query.from,
      to: query.to,
      department: query.department,
      role: query.role,
      search: query.search,
      status: query.status,
      staffId,
      includeInactive: true,
    });
    if (result.error) {
      return res.status(400).json({ success: false, message: result.error });
    }

    const searchText = String(query.search || '').trim().toLowerCase();
    const rows = result.rows.filter(
      (row) =>
        !searchText ||
        [row.name, row.employeeId, row.username, row.role, row.department, row.id].some(
          (value) => String(value || '').toLowerCase().includes(searchText)
        )
    );

    const totalWorkingMinutes = rows.reduce((total, row) => total + row.workingMinutes, 0);
    const { data, pagination } = paginateRows(rows, query);

    return res.status(200).json({
      success: true,
      data,
      pagination,
      summary: { totalRecords: rows.length, totalWorkingMinutes },
    });
  } catch (error) {
    console.error('Failed to load attendance history:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Unable to load attendance history.' });
  }
};

export const getMonthlyAttendanceReport = async (req, res) => {
  try {
    const query = req.query || {};
    const month = query.month || getClinicDate().slice(0, 7);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
      return res
        .status(400)
        .json({ success: false, message: 'Choose a valid report month.' });
    }

    const [year, monthNumber] = month.split('-').map(Number);
    const from = `${month}-01`;
    const monthEnd = `${month}-${String(
      new Date(Date.UTC(year, monthNumber, 0)).getUTCDate()
    ).padStart(2, '0')}`;
    const to = monthEnd < getClinicDate() ? monthEnd : getClinicDate();

    if (from > to) {
      return res.status(400).json({
        success: false,
        message: 'Monthly attendance reports are not available for future months.',
      });
    }

    const result = await getHistoryRows({
      from,
      to,
      department: query.department,
      role: query.role,
    });
    if (result.error) {
      return res.status(400).json({ success: false, message: result.error });
    }

    const summaryByStaff = new Map(
      result.staffMembers.map((staff) => {
        const sid = String(staff.id);
        return [
          sid,
          {
            staffId: sid,
            employeeId: staff.employeeId || '',
            name: staff.name || '',
            department: staff.department || '',
            position: staff.roleLabel || staff.role || '',
            totalWorkingDays: 0,
            presentDays: 0,
            absentDays: 0,
            lateDays: 0,
            leaveDays: 0,
            totalWorkingMinutes: 0,
          },
        ];
      })
    );

    for (const row of result.rows) {
      const summary = summaryByStaff.get(String(row.id));
      if (!summary) continue;
      if (row.attendanceStatus === 'on_leave') {
        summary.leaveDays += 1;
        continue;
      }
      if (row.isScheduled) summary.totalWorkingDays += 1;
      if (
        row.isScheduled &&
        ['present', 'half_day', 'early_leave'].includes(row.attendanceStatus)
      ) {
        summary.presentDays += 1;
      }
      if (row.isScheduled && (row.lateArrival || row.attendanceStatus === 'late')) {
        summary.lateDays += 1;
      }
      if (row.isScheduled && row.attendanceStatus === 'absent') {
        summary.absentDays += 1;
      }
      summary.totalWorkingMinutes += row.workingMinutes;
    }

    const data = [...summaryByStaff.values()].map((row) => ({
      ...row,
      totalWorkingHours: Math.round((row.totalWorkingMinutes / 60) * 100) / 100,
      attendancePercentage: row.totalWorkingDays
        ? Math.round(((row.presentDays + row.lateDays) / row.totalWorkingDays) * 1000) / 10
        : 0,
    }));

    return res.status(200).json({ success: true, month, data });
  } catch (error) {
    console.error('Failed to generate monthly attendance report:', error);
    return res.status(500).json({
      success: false,
      message: 'Unable to generate monthly attendance report.',
    });
  }
};

export const getStaffAttendanceDetails = async (req, res) => {
  try {
    const staffId =
      typeof req.params?.staffId === 'string' ? req.params.staffId.trim() : '';
    if (!isValidRecordId(staffId)) {
      return res
        .status(400)
        .json({ success: false, message: 'Provide a valid staff member ID.' });
    }

    const staff = (await findStaffMembers())
      .map(attachIdAliases)
      .find((member) => String(member.id) === staffId);
    if (!staff) {
      return res.status(404).json({ success: false, message: 'Staff member not found.' });
    }

    const today = getClinicDate();
    const defaultFromDate = new Date(`${today}T00:00:00.000Z`);
    defaultFromDate.setUTCDate(defaultFromDate.getUTCDate() - 89);
    const from = req.query?.from || defaultFromDate.toISOString().slice(0, 10);

    const result = await getHistoryRows({
      from,
      to: req.query?.to || today,
      staffId,
      includeInactive: true,
    });
    if (result.error) {
      return res.status(400).json({ success: false, message: result.error });
    }

    return res.status(200).json({
      success: true,
      data: {
        staff,
        attendance: result.rows,
        totalWorkingMinutes: result.rows.reduce(
          (total, row) => total + row.workingMinutes,
          0
        ),
      },
    });
  } catch (error) {
    console.error('Failed to load staff attendance details:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Unable to load staff attendance details.' });
  }
};

const getCorrectionRows = async ({ status, page, pageSize }) => {
  const where = status && status !== 'All' ? { status } : {};
  const [rawItems, totalRecords] = await Promise.all([
    prisma.attendanceCorrection.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.attendanceCorrection.count({ where }),
  ]);

  const items = rawItems.map(attachIdAliases);
  const staffMembers = (await findStaffMembers()).map(attachIdAliases);
  const staffById = new Map(staffMembers.map((staff) => [String(staff.id), staff]));

  const data = items.map((item) => {
    const prev =
      item.previousValues && typeof item.previousValues === 'object'
        ? item.previousValues
        : {};
    return {
      ...item,
      staff: staffById.get(String(item.staffId)) || {
        id: String(item.staffId),
        _id: String(item.staffId),
        name: prev.staffName || 'Staff member unavailable',
      },
    };
  });

  return {
    data,
    pagination: {
      page,
      pageSize,
      totalRecords,
      totalPages: Math.ceil(totalRecords / pageSize),
    },
  };
};

export const listAttendanceCorrections = async (req, res) => {
  try {
    const query = req.query || {};
    if (
      query.status &&
      !['All', 'pending', 'approved', 'rejected'].includes(query.status)
    ) {
      return res
        .status(400)
        .json({ success: false, message: 'Choose a valid correction status.' });
    }
    const { page, pageSize } = getPagination(query);
    const result = await getCorrectionRows({ status: query.status, page, pageSize });
    return res.status(200).json({ success: true, ...result });
  } catch (error) {
    console.error('Failed to load attendance corrections:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Unable to load attendance corrections.' });
  }
};

const getLocalDateTime = (date, time, addDay = false) => {
  const targetDate = addDay
    ? new Date(Date.parse(`${date}T00:00:00.000Z`) + 86400000).toISOString().slice(0, 10)
    : date;
  return new Date(`${targetDate}T${time}:00+03:00`);
};

const calculateCorrectedValues = (date, proposed, shift, settings) => {
  if (proposed.timeIn && !validTimePattern.test(proposed.timeIn)) return null;
  if (proposed.timeOut && !validTimePattern.test(proposed.timeOut)) return null;
  if (proposed.timeOut && !proposed.timeIn) return null;

  const checkInTime = proposed.timeIn ? getLocalDateTime(date, proposed.timeIn) : null;
  let checkOutTime = null;
  if (proposed.timeOut) {
    const overnight = shift === 'night' && proposed.timeOut < proposed.timeIn;
    if (!overnight && proposed.timeOut <= proposed.timeIn) return null;
    checkOutTime = getLocalDateTime(date, proposed.timeOut, overnight);
  }

  const workingMinutes =
    checkInTime && checkOutTime
      ? Math.round((checkOutTime.getTime() - checkInTime.getTime()) / 60000)
      : 0;

  const workingDays = Array.isArray(settings?.workingHours?.days)
    ? settings.workingHours.days
    : [];
  const clinicDay = workingDays.find((day) => day.day === getWeekday(date));
  const rosterRules =
    settings?.rosterRules && typeof settings.rosterRules === 'object'
      ? settings.rosterRules
      : {};

  const startTime =
    rosterRules.shiftTimes?.[shift]?.start ||
    (shift === 'clinic-hours' ? clinicDay?.open : '') ||
    '';
  const endTime =
    rosterRules.shiftTimes?.[shift]?.end ||
    (shift === 'clinic-hours' ? clinicDay?.close : '') ||
    '';

  const shiftStartMinutes = getClockMinutes(startTime);
  const shiftEndMinutes = getClockMinutes(endTime);
  const expectedMinutes =
    shift === 'clinic-hours' && shiftStartMinutes != null && shiftEndMinutes != null
      ? (shiftEndMinutes - shiftStartMinutes + 1440) % 1440
      : (rosterRules.shiftDurations?.[shift] || 8) * 60;

  let status = 'present';
  if (proposed.timeIn && startTime) {
    let inMinutes = getClockMinutes(proposed.timeIn);
    let startMinutes = getClockMinutes(startTime);
    if (shift === 'night' && inMinutes < 12 * 60) inMinutes += 1440;
    if (shift === 'night' && startMinutes < 12 * 60) startMinutes += 1440;
    status =
      inMinutes > startMinutes + (rosterRules.gracePeriodMinutes ?? 15)
        ? 'late'
        : 'present';
  }

  const lateArrival = status === 'late';
  if (proposed.timeOut && workingMinutes <= expectedMinutes / 2) {
    status = 'half_day';
  } else if (proposed.timeOut && endTime) {
    let outMinutes = getClockMinutes(proposed.timeOut);
    let endMinutes = getClockMinutes(endTime);
    if (shift === 'night' && outMinutes < 12 * 60) outMinutes += 1440;
    if (shift === 'night' && endMinutes < 12 * 60) endMinutes += 1440;
    if (outMinutes < endMinutes) status = 'early_leave';
  }

  return { checkInTime, checkOutTime, workingMinutes, status, lateArrival };
};

export const submitAttendanceCorrection = async (req, res) => {
  try {
    const body = req.body || {};
    const staffId = typeof body.staffId === 'string' ? body.staffId.trim() : '';
    const date = typeof body.date === 'string' ? body.date.trim() : '';
    const { correctedCheckInTime, correctedCheckOutTime, reason } = body;

    if (!isValidRecordId(staffId) || !isValidDate(date)) {
      return res.status(400).json({
        success: false,
        message: 'Provide a valid staff member and attendance date.',
      });
    }
    if (typeof reason !== 'string' || !reason.trim() || reason.trim().length > 1000) {
      return res.status(400).json({
        success: false,
        message: 'Enter a correction reason of 1–1000 characters.',
      });
    }
    if (
      (correctedCheckInTime && !validTimePattern.test(correctedCheckInTime)) ||
      (correctedCheckOutTime && !validTimePattern.test(correctedCheckOutTime)) ||
      (!correctedCheckInTime && !correctedCheckOutTime)
    ) {
      return res.status(400).json({
        success: false,
        message: 'Enter at least one corrected time in HH:MM format.',
      });
    }

    const [staffMembers, rawAttendance, rawRoster, settings] = await Promise.all([
      findStaffMembers(),
      prisma.staffAttendance.findFirst({ where: { staffId, date } }),
      prisma.roster.findFirst({ where: { staffId, date }, select: { shift: true } }),
      prisma.clinicOperationalSettings.findFirst({
        where: { key: 'clinic' },
        select: { workingHours: true, rosterRules: true },
      }),
    ]);

    const staff = staffMembers
      .map(attachIdAliases)
      .find((member) => String(member.id) === staffId);
    if (!staff) {
      return res.status(404).json({ success: false, message: 'Staff member not found.' });
    }

    const attendance = rawAttendance ? attachIdAliases(rawAttendance) : null;
    if (!attendance) {
      return res.status(409).json({
        success: false,
        message:
          'A correction can only be requested for an existing self-recorded attendance entry.',
      });
    }

    const proposedValues = {
      timeIn: correctedCheckInTime || attendance.timeIn || '',
      timeOut: correctedCheckOutTime || attendance.timeOut || '',
    };
    if (!proposedValues.timeIn) {
      return res
        .status(400)
        .json({ success: false, message: 'A corrected check-in time is required.' });
    }
    if (
      proposedValues.timeIn === attendance.timeIn &&
      proposedValues.timeOut === (attendance.timeOut || '')
    ) {
      return res.status(400).json({
        success: false,
        message: 'The proposed times do not change the existing attendance.',
      });
    }

    const shift = rawRoster?.shift || attendance.shift || 'clinic-hours';
    const calculated = calculateCorrectedValues(date, proposedValues, shift, settings);
    if (!calculated) {
      return res.status(400).json({
        success: false,
        message: 'Corrected times are invalid or checkout must follow check-in.',
      });
    }

    const correctionValues = {
      ...proposedValues,
      checkInTime: calculated.checkInTime?.toISOString() || null,
      checkOutTime: calculated.checkOutTime?.toISOString() || null,
      workingMinutes: calculated.workingMinutes,
      status: calculated.status,
      lateArrival: calculated.lateArrival,
    };

    const prevVals = toValues(attendance);
    const requesterId = String(req.user?.id ?? req.user?._id ?? '').trim();
    const cleanReason = reason.trim();

    const correction = await prisma.$transaction(async (tx) => {
      const existingPending = await tx.attendanceCorrection.findFirst({
        where: { attendanceId: String(attendance.id), status: 'pending' },
        select: { id: true },
      });
      if (existingPending) return null;

      const createdCorrection = await tx.attendanceCorrection.create({
        data: {
          attendanceId: String(attendance.id),
          staffId,
          date,
          previousValues: prevVals,
          proposedValues: correctionValues,
          attendanceUpdatedAt: attendance.updatedAt || null,
          reason: cleanReason,
          requestedBy: requesterId,
        },
      });

      await tx.attendanceAuditLog.create({
        data: {
          correctionId: String(createdCorrection.id),
          attendanceId: String(attendance.id),
          staffId,
          date,
          action: 'submitted',
          modifiedBy: requesterId,
          previousValues: prevVals,
          newValues: correctionValues,
          reason: cleanReason,
        },
      });

      return attachIdAliases(createdCorrection);
    });

    if (!correction) {
      return res.status(409).json({
        success: false,
        message: 'A pending correction already exists for this attendance record.',
      });
    }

    return res.status(201).json({
      success: true,
      message: 'Correction request submitted for review.',
      data: correction,
    });
  } catch (error) {
    console.error('Failed to submit attendance correction:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Unable to submit attendance correction.' });
  }
};

export const getAttendanceCorrectionDetails = async (req, res) => {
  try {
    const correctionId =
      typeof req.params?.correctionId === 'string' ? req.params.correctionId.trim() : '';
    if (!isValidRecordId(correctionId)) {
      return res
        .status(400)
        .json({ success: false, message: 'Provide a valid correction ID.' });
    }

    const rawCorrection = await prisma.attendanceCorrection.findUnique({
      where: { id: correctionId },
      include: {
        staff: {
          select: { id: true, name: true, email: true, role: true, department: true },
        },
        requestedByUser: {
          select: { id: true, name: true, email: true },
        },
        reviewedByUser: {
          select: { id: true, name: true, email: true },
        },
      },
    });
    if (!rawCorrection) {
      return res.status(404).json({ success: false, message: 'Correction request not found.' });
    }

    const rawAudit = await prisma.attendanceAuditLog.findMany({
      where: { correctionId },
      orderBy: [{ modificationDate: 'asc' }, { createdAt: 'asc' }],
      include: {
        modifiedByUser: {
          select: { id: true, name: true, email: true },
        },
      },
    });
    const {
      staff: rawStaff,
      requestedByUser: rawRequester,
      reviewedByUser: rawReviewer,
      ...correctionFields
    } = rawCorrection;
    const correction = attachIdAliases({
      ...correctionFields,
      requestedByUser: rawRequester ? attachIdAliases(rawRequester) : null,
      reviewedByUser: rawReviewer ? attachIdAliases(rawReviewer) : null,
    });
    const audit = rawAudit.map(({ modifiedByUser, ...entry }) => ({
      ...attachIdAliases(entry),
      modifiedBy: modifiedByUser ? attachIdAliases(modifiedByUser) : null,
    }));

    return res.status(200).json({
      success: true,
      data: {
        staff: rawStaff ? attachIdAliases(rawStaff) : null,
        attendance: [],
        totalWorkingMinutes: 0,
        correction,
        audit,
      },
    });
  } catch (error) {
    console.error('Failed to load attendance correction details:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Unable to load correction details.' });
  }
};

export const decideAttendanceCorrection = async (req, res) => {
  try {
    const correctionId =
      typeof req.params?.correctionId === 'string' ? req.params.correctionId.trim() : '';
    const body = req.body || {};
    const decision = body.decision;
    const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
    const reviewerId = String(req.user?.id ?? req.user?._id ?? '').trim();

    if (!isValidRecordId(correctionId)) {
      return res
        .status(400)
        .json({ success: false, message: 'Provide a valid correction ID.' });
    }
    if (!['approved', 'rejected'].includes(decision)) {
      return res.status(400).json({
        success: false,
        message: 'Choose approved or rejected as the correction decision.',
      });
    }
    if (
      (decision === 'rejected' && !reason) ||
      reason.length > 1000 ||
      (body.reason != null && typeof body.reason !== 'string')
    ) {
      return res.status(400).json({
        success: false,
        message:
          decision === 'rejected'
            ? 'Enter a rejection reason of 1–1000 characters.'
            : 'The review reason cannot exceed 1000 characters.',
      });
    }
    if (!isValidRecordId(reviewerId)) {
      return res.status(401).json({ success: false, message: 'A valid reviewer is required.' });
    }

    const reviewResult = await prisma.$transaction(async (tx) => {
      const correction = await tx.attendanceCorrection.findUnique({
        where: { id: correctionId },
      });
      if (!correction) return { conflict: 'not-found' };
      if (correction.status !== 'pending') return { conflict: 'already-reviewed' };

      const attendance = await tx.staffAttendance.findUnique({
        where: { id: correction.attendanceId },
      });
      if (!attendance) return { conflict: 'attendance-not-found' };

      const previousValues =
        correction.previousValues && typeof correction.previousValues === 'object'
          ? correction.previousValues
          : toValues(attendance);
      const proposedValues =
        correction.proposedValues && typeof correction.proposedValues === 'object'
          ? correction.proposedValues
          : {};
      let attendanceUpdate = null;

      if (decision === 'approved') {
        if (
          new Date(attendance.updatedAt).getTime() !==
          new Date(correction.attendanceUpdatedAt).getTime()
        ) {
          return { conflict: 'attendance-changed' };
        }

        const checkInTime =
          typeof proposedValues.checkInTime === 'string' && proposedValues.checkInTime
            ? new Date(proposedValues.checkInTime)
            : null;
        const checkOutTime =
          typeof proposedValues.checkOutTime === 'string' && proposedValues.checkOutTime
            ? new Date(proposedValues.checkOutTime)
            : null;
        if (
          typeof proposedValues.timeIn !== 'string' ||
          !validTimePattern.test(proposedValues.timeIn) ||
          !checkInTime ||
          Number.isNaN(checkInTime.getTime()) ||
          (proposedValues.timeOut &&
            (typeof proposedValues.timeOut !== 'string' ||
              !validTimePattern.test(proposedValues.timeOut))) ||
          (checkOutTime && Number.isNaN(checkOutTime.getTime())) ||
          Boolean(proposedValues.timeOut) !== Boolean(checkOutTime) ||
          !Number.isInteger(proposedValues.workingMinutes) ||
          proposedValues.workingMinutes < 0 ||
          !['present', 'late', 'half_day', 'early_leave'].includes(proposedValues.status)
        ) {
          return { conflict: 'invalid-proposal' };
        }
        attendanceUpdate = {
          timeIn: proposedValues.timeIn,
          timeOut: proposedValues.timeOut || '',
          checkInTime,
          checkOutTime,
          workingMinutes: proposedValues.workingMinutes,
          status: proposedValues.status,
          lateArrival: Boolean(proposedValues.lateArrival),
        };
      }

      const reviewedAt = new Date();
      const correctionUpdate = await tx.attendanceCorrection.updateMany({
        where: { id: correctionId, status: 'pending' },
        data: {
          status: decision,
          reviewedBy: reviewerId,
          reviewedAt,
          reviewReason: reason || null,
        },
      });
      if (correctionUpdate.count !== 1) return { conflict: 'already-reviewed' };

      if (attendanceUpdate) {
        const attendanceResult = await tx.staffAttendance.updateMany({
          where: {
            id: attendance.id,
            updatedAt: correction.attendanceUpdatedAt,
          },
          data: attendanceUpdate,
        });
        if (attendanceResult.count !== 1) {
          const error = new Error('Attendance changed while the correction was being reviewed.');
          error.code = 'ATTENDANCE_CORRECTION_STALE';
          throw error;
        }
      }

      const newValues =
        decision === 'approved'
          ? { ...proposedValues, correctionStatus: decision }
          : { ...previousValues, correctionStatus: decision };
      await tx.attendanceAuditLog.create({
        data: {
          correctionId,
          attendanceId: String(attendance.id),
          staffId: correction.staffId,
          date: correction.date,
          action: decision,
          modifiedBy: reviewerId,
          previousValues,
          newValues,
          reason: reason || 'Correction approved.',
        },
      });

      return {
        correction: await tx.attendanceCorrection.findUnique({
          where: { id: correctionId },
        }),
      };
    });

    if (reviewResult.conflict === 'not-found') {
      return res.status(404).json({ success: false, message: 'Correction request not found.' });
    }
    if (reviewResult.conflict === 'attendance-not-found') {
      return res.status(409).json({
        success: false,
        message: 'The attendance record for this correction is no longer available.',
      });
    }
    if (reviewResult.conflict === 'attendance-changed') {
      return res.status(409).json({
        success: false,
        message: 'Attendance changed after this request; the correction cannot be applied.',
      });
    }
    if (reviewResult.conflict === 'invalid-proposal') {
      return res.status(409).json({
        success: false,
        message: 'The proposed attendance values are invalid and cannot be applied.',
      });
    }
    if (reviewResult.conflict === 'already-reviewed') {
      return res.status(409).json({
        success: false,
        message: 'This correction request has already been reviewed.',
      });
    }

    const verb = decision === 'approved' ? 'approved and applied' : 'rejected';
    return res.status(200).json({
      success: true,
      message: `Attendance correction ${verb}.`,
      data: attachIdAliases(reviewResult.correction),
    });
  } catch (error) {
    if (error?.code === 'ATTENDANCE_CORRECTION_STALE') {
      return res.status(409).json({
        success: false,
        message: 'Attendance changed after this request; the correction cannot be applied.',
      });
    }
    console.error('Failed to review attendance correction:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Unable to process attendance correction.' });
  }
};
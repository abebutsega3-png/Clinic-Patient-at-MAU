import prisma from '../db/db.js';

const clinicTimeZone = 'Africa/Addis_Ababa';
const weekdays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const staffRoles = new Set([
  'Doctor',
  'Nurse',
  'Lab',
  'Lab Technician',
  'Pharmacy',
  'Pharmacist',
  'Registration',
  'Receptionist',
]);
const getClinicDateKey = (date = new Date()) => {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en', {
      timeZone: clinicTimeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
      .formatToParts(date)
      .map(({ type, value }) => [type, value])
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
};

const getClinicDayBounds = (date = new Date()) => {
  const [year, month, day] = getClinicDateKey(date).split('-').map(Number);
  const start = new Date(Date.UTC(year, month - 1, day) - 3 * 60 * 60 * 1000);
  return { start, end: new Date(start.getTime() + 24 * 60 * 60 * 1000) };
};

const defaultWorkingHours = {
  days: weekdays.map((day, index) => ({
    day,
    open: '08:00',
    close: index < 5 ? '17:00' : '12:00',
    closed: index === 6,
  })),
  allDayService: false,
  allDayDepartments: ['Emergency', 'Triage'],
};

const userMatchesStaffRole = (user) => {
  if (!user || typeof user !== 'object') return false;
  if (staffRoles.has(user.role) || staffRoles.has(user.activeRole) || staffRoles.has(user.position)) {
    return true;
  }
  return Array.isArray(user.roles) && user.roles.some((r) => staffRoles.has(r));
};

export const getPublicClinicOverview = async (req, res) => {
  try {
    const { start, end } = getClinicDayBounds();
    const [activeStaffCount, studentCount, todayPatientsCount, departmentCount] = await Promise.all([
      prisma.staff.count({
        where: { NOT: { status: 'Inactive' } },
      }),
      prisma.patient.count({
        where: { patientCategory: 'Student' },
      }),
      prisma.clinicVisit.count({
        where: { visitDate: { gte: start, lt: end } },
      }),
      prisma.department.count({
        where: { status: 'Active' },
      }),
    ]);
    let staffCount = activeStaffCount;

    if (staffCount === 0) {
      const activeUsers = await prisma.user.findMany({
        where: { NOT: { status: 'Inactive' } },
        select: { role: true, activeRole: true, roles: true, position: true },
      });
      staffCount = activeUsers.filter(userMatchesStaffRole).length;
    }

    const settings = await prisma.clinicOperationalSettings.findFirst({
      where: { key: 'clinic' },
      select: { workingHours: true, clinicProfile: true },
    });

    const clinicProfile =
      settings?.clinicProfile && typeof settings.clinicProfile === 'object'
        ? settings.clinicProfile
        : {};

    return res.status(200).json({
      success: true,
      data: {
        statistics: {
          staff: staffCount,
          students: studentCount,
          todayPatients: todayPatientsCount,
          departments: departmentCount,
        },
        workingHours: settings?.workingHours || defaultWorkingHours,
        workingHoursConfigured: Boolean(settings?.workingHours),
        emergencyPhone: clinicProfile.phone || '+251583209653',
      },
    });
  } catch (error) {
    console.error('Failed to load public clinic overview:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Unable to load clinic information.' });
  }
};
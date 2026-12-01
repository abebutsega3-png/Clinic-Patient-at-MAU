import prisma from '../db/db.js';
import {
  decidePendingMedicalCertificate,
  formatMedicalCertificate,
} from '../module/clinichead.js';

const isValidRecordId = (value) =>
  typeof value === 'string' && value.trim().length > 0 && value.trim().length <= 128;

const staffRoles = [
  'Doctor',
  'Nurse',
  'Pharmacist',
  'Pharmacy',
  'Lab Technician',
  'Lab',
  'Registration',
  'Receptionist',
];
const staffRolesLower = new Set(staffRoles.map((r) => r.toLowerCase()));
const clinicTimeZone = 'Africa/Addis_Ababa';

const attachIdAliases = (record) => {
  if (!record || typeof record !== 'object') return record;
  const rawId = record.id ?? record._id;
  return rawId !== undefined ? { ...record, id: String(rawId), _id: String(rawId) } : record;
};

const getClinicDateParts = (date) => {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: clinicTimeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
    .formatToParts(date)
    .map(({ type, value }) => [type, value]);
  return Object.fromEntries(parts);
};

const startOfClinicDay = (date) => {
  const { year, month, day } = getClinicDateParts(date);
  return new Date(
    Date.UTC(Number(year), Number(month) - 1, Number(day)) - 3 * 60 * 60 * 1000
  );
};

const startOfClinicWeek = (date) => {
  const start = startOfClinicDay(date);
  const clinicDate = new Date(start.getTime() + 3 * 60 * 60 * 1000);
  const daysSinceMonday = (clinicDate.getUTCDay() + 6) % 7;
  start.setUTCDate(start.getUTCDate() - daysSinceMonday);
  return start;
};

const startOfClinicMonth = (date, monthOffset = 0) => {
  const { year, month } = getClinicDateParts(date);
  return new Date(
    Date.UTC(Number(year), Number(month) - 1 + monthOffset, 1) - 3 * 60 * 60 * 1000
  );
};

const formatDateKey = (date) => {
  const { year, month, day } = getClinicDateParts(date);
  return `${year}-${month}-${day}`;
};

const getOutbreakNotice = (visits, now) => {
  const currentPeriodStart = new Date(now);
  currentPeriodStart.setDate(currentPeriodStart.getDate() - 7);
  const previousPeriodStart = new Date(currentPeriodStart);
  previousPeriodStart.setDate(previousPeriodStart.getDate() - 7);
  const counts = new Map();

  for (const visit of visits) {
    const diagnosis = visit.diagnosis?.trim();
    if (!diagnosis || !visit.visitDate) continue;
    const key = diagnosis.toLocaleLowerCase();
    const entry = counts.get(key) || { diagnosis, recent: 0, previous: 0 };
    if (visit.visitDate >= currentPeriodStart && visit.visitDate <= now) {
      entry.recent += 1;
    } else if (visit.visitDate >= previousPeriodStart && visit.visitDate < currentPeriodStart) {
      entry.previous += 1;
    }
    counts.set(key, entry);
  }

  const topIncrease = [...counts.values()]
    .filter(({ recent, previous }) => recent >= 2 && previous > 0)
    .map((entry) => ({
      ...entry,
      increasePercent: Math.round(((entry.recent - entry.previous) / previous) * 100),
    }))
    .filter(({ increasePercent }) => increasePercent >= 30)
    .sort((left, right) => right.increasePercent - left.increasePercent)[0];

  return {
    diagnosisRecords: visits.filter((visit) => visit.diagnosis?.trim()).length,
    notice: topIncrease
      ? {
          diagnosis: topIncrease.diagnosis,
          recentCases: topIncrease.recent,
          previousCases: topIncrease.previous,
          increasePercent: topIncrease.increasePercent,
        }
      : null,
  };
};

const activeTreatmentStatuses = new Set([
  'Registered',
  'Waiting',
  'Called',
  'In Service',
  'Routed',
  'Sent to Examination',
]);

export const getClinicHeadDashboardData = async (req, res) => {
  try {
    const now = new Date();
    const todayStart = startOfClinicDay(now);
    const tomorrowStart = new Date(todayStart);
    tomorrowStart.setUTCDate(tomorrowStart.getUTCDate() + 1);
    const weekStart = startOfClinicWeek(now);
    const twoWeeksAgo = new Date(weekStart);
    twoWeeksAgo.setUTCDate(twoWeeksAgo.getUTCDate() - 7);
    const sixMonthsAgo = startOfClinicMonth(now, -5);
    const currentMonthStart = startOfClinicMonth(now);
    const previousMonthStart = startOfClinicMonth(now, -1);
    const todayKey = formatDateKey(now);

    const inventorySettings = await prisma.clinicOperationalSettings.findUnique({
      where: { key: 'clinic' },
      select: { inventoryRules: true },
    });
    const expiryWarningDays = inventorySettings?.inventoryRules?.expiryWarningDays || 90;
    const expiryLimit = new Date(now.getTime() + expiryWarningDays * 24 * 60 * 60 * 1000);

    const [
      staffUsers,
      pendingCertificateCount,
      pendingCertificates,
      allApprovals,
      todayVisitsList,
      monthAndWeekVisits,
      sixMonthVisits,
      previousMonthVisits,
      outbreakVisits,
      recentVisitsList,
      recentCertificatesRows,
      todayAttendances,
      todayRosterCount,
      staffDirectoryCount,
      inventoryItems,
    ] = await Promise.all([
      prisma.user.findMany({
        select: { id: true, role: true, onDutyToday: true },
      }),
      prisma.medicalCertificate.count({ where: { status: 'pending' } }),
      prisma.medicalCertificate
        .findMany({
          where: { status: 'pending' },
          orderBy: { requestDate: 'desc' },
          take: 8,
        })
        .then((rows) => rows.map(formatMedicalCertificate)),
      prisma.clinicApproval.findMany({
        orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
        take: 500,
      }),
      prisma.clinicVisit.findMany({
        where: { visitDate: { gte: todayStart, lt: tomorrowStart } },
        select: {
          id: true,
          status: true,
          waitTimeMinutes: true,
          emergency: true,
          emergencyResolved: true,
          referred: true,
        },
      }),
      prisma.clinicVisit.findMany({
        where: {
          visitDate: {
            gte: twoWeeksAgo < currentMonthStart ? twoWeeksAgo : currentMonthStart,
            lt: tomorrowStart,
          },
        },
        select: {
          id: true,
          visitDate: true,
          department: true,
          diagnosis: true,
        },
      }),
      prisma.clinicVisit.findMany({
        where: { visitDate: { gte: sixMonthsAgo, lte: now } },
        select: { id: true, visitDate: true },
      }),
      prisma.clinicVisit.findMany({
        where: { visitDate: { gte: previousMonthStart, lt: currentMonthStart } },
        select: { id: true, visitDate: true },
      }),
      prisma.clinicVisit.findMany({
        where: { visitDate: { gte: twoWeeksAgo, lte: now } },
        select: { id: true, visitDate: true, diagnosis: true },
      }),
      prisma.clinicVisit.findMany({
        orderBy: { visitDate: 'desc' },
        take: 5,
        select: {
          id: true,
          patientName: true,
          visitDate: true,
          emergency: true,
          referred: true,
        },
      }),
      prisma.medicalCertificate
        .findMany({
          orderBy: { requestDate: 'desc' },
          take: 5,
          select: { id: true, studentName: true, status: true, requestDate: true },
        })
        .then((rows) => rows.map(formatMedicalCertificate)),
      prisma.staffAttendance.findMany({
        where: { date: todayKey },
        select: { id: true, status: true, timeIn: true, staffId: true },
      }),
      prisma.roster.count({
        where: {
          date: todayKey,
          shift: { in: ['morning', 'afternoon', 'night'] },
        },
      }),
      prisma.staff.count({
        where: { NOT: { status: 'Inactive' } },
      }),
      prisma.clinicInventory.findMany({
        select: {
          id: true,
          itemName: true,
          quantity: true,
          reorderLevel: true,
          unit: true,
          expiryDate: true,
        },
      }),
    ]);

    const filteredStaffUsers = staffUsers.filter((u) =>
      staffRolesLower.has(String(u.role || '').trim().toLowerCase())
    );
    const totalStaffCount = filteredStaffUsers.length;
    const staffOnDutyCount = filteredStaffUsers.filter((u) => Boolean(u.onDutyToday)).length;

    const staffCounts = new Map();
    const staffOnDutyCounts = new Map();
    for (const u of filteredStaffUsers) {
      const r = u.role;
      staffCounts.set(r, (staffCounts.get(r) || 0) + 1);
      if (u.onDutyToday) {
        staffOnDutyCounts.set(r, (staffOnDutyCounts.get(r) || 0) + 1);
      }
    }

    const pendingOtherApprovals = allApprovals
      .filter((a) => a.status === 'pending')
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      .slice(0, 8);
    const pendingOtherApprovalCount = allApprovals.filter((a) => a.status === 'pending').length;
    const pendingPurchaseApprovalCount = allApprovals.filter(
      (a) => a.status === 'pending' && a.requestType === 'purchase_request'
    ).length;
    const pendingMedicalApprovalCount = allApprovals.filter(
      (a) => a.status === 'pending' && a.requestType === 'medical_certificate'
    ).length;
    const pendingReferralCount = allApprovals.filter(
      (a) => a.status === 'pending' && a.requestType === 'referral'
    ).length;
    const pendingLeaveCount = allApprovals.filter(
      (a) => a.status === 'pending' && ['staff_leave', 'leave_request'].includes(a.requestType)
    ).length;

    const recentApprovals = allApprovals
      .slice()
      .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt))
      .slice(0, 5);

    const todayTotalPatients = todayVisitsList.length;
    const patientsInTreatment = todayVisitsList.filter((v) =>
      activeTreatmentStatuses.has(v.status)
    ).length;

    const visitStatusMap = new Map();
    const waitTimes = [];
    let activeEmergencyCases = 0;
    let emergencyVisitCount = 0;
    let hospitalReferralCount = 0;

    for (const v of todayVisitsList) {
      visitStatusMap.set(v.status, (visitStatusMap.get(v.status) || 0) + 1);
      if (typeof v.waitTimeMinutes === 'number' && Number.isFinite(v.waitTimeMinutes)) {
        waitTimes.push(v.waitTimeMinutes);
      }
      const isActiveEmerg = Boolean(v.emergency) && !Boolean(v.emergencyResolved);
      const isRef = Boolean(v.referred);
      if (isActiveEmerg || isRef) activeEmergencyCases += 1;
      if (isActiveEmerg) emergencyVisitCount += 1;
      if (isRef) hospitalReferralCount += 1;
    }

    const averageWaitMinutes =
      waitTimes.length > 0
        ? Math.round(waitTimes.reduce((sum, n) => sum + n, 0) / waitTimes.length)
        : null;

    const deptCountMap = new Map();
    const visitsThisWeek = [];
    const visitsThisMonth = [];

    for (const v of monthAndWeekVisits) {
      const vDate = new Date(v.visitDate);
      if (vDate >= weekStart && vDate < tomorrowStart) {
        visitsThisWeek.push({ ...v, visitDate: vDate });
      }
      if (vDate >= currentMonthStart && vDate < tomorrowStart) {
        visitsThisMonth.push({ ...v, visitDate: vDate });
        const deptName = v.department && String(v.department).trim() ? v.department : 'Unassigned';
        deptCountMap.set(deptName, (deptCountMap.get(deptName) || 0) + 1);
      }
    }

    const visitsByDepartment = [...deptCountMap.entries()]
      .map(([_id, count]) => ({ _id, count }))
      .sort((a, b) => b.count - a.count || String(a._id).localeCompare(String(b._id)));

    const visitsThisSixMonths = sixMonthVisits.map((v) => ({
      ...v,
      visitDate: new Date(v.visitDate),
    }));
    const visitsPreviousMonth = previousMonthVisits.map((v) => ({
      ...v,
      visitDate: new Date(v.visitDate),
    }));
    const previousMonthVisitCount = visitsPreviousMonth.length;
    const visitsForOutbreakAnalysis = outbreakVisits.map((v) => ({
      ...v,
      visitDate: new Date(v.visitDate),
    }));

    const attendanceStatusMap = new Map();
    let staffAttendanceOnDutyCount = 0;
    const lateRecordsRaw = [];

    for (const rec of todayAttendances) {
      attendanceStatusMap.set(rec.status, (attendanceStatusMap.get(rec.status) || 0) + 1);
      if (rec.status === 'present' || rec.status === 'late') {
        staffAttendanceOnDutyCount += 1;
      }
      if (rec.status === 'late') {
        lateRecordsRaw.push(rec);
      }
    }

    const lateStaffIds = [
      ...new Set(lateRecordsRaw.slice(0, 3).map((r) => r.staffId).filter(Boolean)),
    ];
    const lateStaffDocs = lateStaffIds.length
      ? await prisma.staff.findMany({
          where: { id: { in: lateStaffIds } },
          select: { id: true, name: true, role: true },
        })
      : [];
    const lateStaffMap = new Map(lateStaffDocs.map((s) => [String(s.id), s]));

    const todayAttendanceRecordCount = todayAttendances.length;
    const dashboardTotalStaff = staffDirectoryCount || totalStaffCount;
    const dashboardStaffOnDuty =
      todayAttendanceRecordCount > 0
        ? staffAttendanceOnDutyCount
        : todayRosterCount > 0
          ? todayRosterCount
          : staffOnDutyCount;

    const staffBreakdown =
      todayAttendanceRecordCount > 0 || todayRosterCount > 0
        ? []
        : staffRoles.map((role) => ({
            role,
            onDuty: staffOnDutyCounts.get(role) || 0,
            total: staffCounts.get(role) || 0,
          }));

    const approvals = [
      ...pendingCertificates.map((certificate) => ({
        _id: certificate._id,
        id: certificate._id,
        type: 'Medical Certificate',
        applicant: certificate.studentName,
        details: `${certificate.studentId} · ${certificate.reason}`,
        requestDate: certificate.requestDate,
        recordType: 'certificate',
      })),
      ...pendingOtherApprovals.map((approval) => ({
        _id: String(approval.id),
        id: String(approval.id),
        type:
          approval.requestType === 'purchase_request'
            ? 'Purchase Request'
            : approval.requestType === 'referral'
              ? 'Referral'
              : ['staff_leave', 'leave_request'].includes(approval.requestType)
                ? 'Staff Leave'
                : 'Medical Certificate',
        applicant: approval.applicantName,
        details:
          approval.requestType === 'purchase_request'
            ? `${approval.purchase?.itemName || 'Item'} · ${approval.purchase?.quantity || 0} ${approval.purchase?.unit || 'units'}`
            : `${approval.applicantId} · ${approval.reason}`,
        itemName: approval.purchase?.itemName || '',
        amount: approval.purchase?.estimatedCost || 0,
        requestNumber: approval.requestNumber || '',
        requestDate: approval.createdAt,
        recordType: 'approval',
      })),
    ].sort((left, right) => new Date(right.requestDate) - new Date(left.requestDate));

    const patientFlow = Array.from({ length: 7 }, (_, index) => {
      const dayStart = new Date(weekStart);
      dayStart.setUTCDate(dayStart.getUTCDate() + index);
      const dayEnd = new Date(dayStart);
      dayEnd.setUTCDate(dayEnd.getUTCDate() + 1);
      const count = visitsThisWeek.filter(
        (visit) => visit.visitDate >= dayStart && visit.visitDate < dayEnd
      ).length;
      return {
        day: dayStart.toLocaleDateString('en', { weekday: 'short', timeZone: clinicTimeZone }),
        date: formatDateKey(dayStart),
        count,
      };
    });

    const monthVisits = new Map();
    for (const visit of visitsThisSixMonths) {
      const { year, month } = getClinicDateParts(visit.visitDate);
      const key = `${year}-${month}`;
      monthVisits.set(key, (monthVisits.get(key) || 0) + 1);
    }

    const monthlyPatientFlow = Array.from({ length: 6 }, (_, index) => {
      const monthStart = startOfClinicMonth(now, index - 5);
      const { year, month } = getClinicDateParts(monthStart);
      const key = `${year}-${month}`;
      return {
        month: new Intl.DateTimeFormat('en', {
          month: 'short',
          timeZone: clinicTimeZone,
        }).format(monthStart),
        count: monthVisits.get(key) || 0,
      };
    });

    const currentMonthVisits = visitsThisMonth.length;
    const monthlyVisitChange = previousMonthVisitCount
      ? Math.round(((currentMonthVisits - previousMonthVisitCount) / previousMonthVisitCount) * 100)
      : null;

    const monthWeekFlow = Array.from({ length: 4 }, (_, index) => ({
      week: `Week ${index + 1}`,
      count: visitsThisMonth.filter(
        ({ visitDate }) =>
          Math.min(3, Math.floor((Number(getClinicDateParts(visitDate).day) - 1) / 7)) === index
      ).length,
    }));

    const previousMonthWeekFlow = Array.from({ length: 4 }, (_, index) => ({
      week: `Week ${index + 1}`,
      count: visitsPreviousMonth.filter(
        ({ visitDate }) =>
          Math.min(3, Math.floor((Number(getClinicDateParts(visitDate).day) - 1) / 7)) === index
      ).length,
    }));

    const inventoryItemCount = inventoryItems.length;
    const lowStockItems = inventoryItems
      .filter((item) => Number(item.quantity) <= Number(item.reorderLevel))
      .sort((a, b) => Number(a.quantity) - Number(b.quantity))
      .map((item) => ({
        id: String(item.id),
        _id: String(item.id),
        itemName: item.itemName,
        quantity: item.quantity,
        reorderLevel: item.reorderLevel,
        unit: item.unit,
      }));

    const expiryCandidates = inventoryItems
      .filter((item) => item.expiryDate && new Date(item.expiryDate) <= expiryLimit)
      .sort((a, b) => new Date(a.expiryDate) - new Date(b.expiryDate));

    const inventoryExpiryAlertCount = expiryCandidates.length;
    const nearExpiryItems = expiryCandidates.slice(0, 5).map((item) => {
      const expDate = new Date(item.expiryDate);
      return {
        id: String(item.id),
        _id: String(item.id),
        itemName: item.itemName,
        quantity: item.quantity,
        expiryDate: expDate,
        expired: expDate < now,
      };
    });

    const outbreak = getOutbreakNotice(visitsForOutbreakAnalysis, now);

    const recentActivity = [
      ...recentVisitsList.map((visit) => ({
        id: `visit-${visit.id}`,
        type: visit.emergency
          ? 'Emergency case'
          : visit.referred
            ? 'Hospital referral'
            : 'Patient visit',
        description: `Clinic visit recorded for ${visit.patientName}.`,
        createdAt: visit.visitDate,
      })),
      ...recentApprovals.map((approval) => ({
        id: `approval-${approval.id}`,
        type: approval.status === 'approved' ? 'Approval completed' : 'Approval request',
        description: `${approval.applicantName}'s ${String(approval.requestType || '').replace('_', ' ')} request is ${approval.status}.`,
        createdAt: approval.updatedAt,
      })),
      ...recentCertificatesRows.map((certificate) => ({
        id: `certificate-${certificate._id}`,
        type: 'Medical certificate',
        description: `${certificate.studentName}'s certificate request is ${certificate.status}.`,
        createdAt: certificate.requestDate,
      })),
    ]
      .sort((left, right) => new Date(right.createdAt) - new Date(left.createdAt))
      .slice(0, 6);

    return res.status(200).json({
      success: true,
      metrics: {
        todayTotalPatients,
        currentMonthVisits,
        monthlyVisitChange,
        patientsInTreatment,
        averageWaitMinutes,
        attendanceSummary: Object.fromEntries(attendanceStatusMap.entries()),
        staffOnDuty: `${dashboardStaffOnDuty}/${dashboardTotalStaff}`,
        staffBreakdown,
        pendingApprovalsCount: pendingCertificateCount + pendingOtherApprovalCount,
        pendingPurchaseApprovalCount,
        pendingApprovalsBreakdown: {
          medicalCertificates: pendingCertificateCount + pendingMedicalApprovalCount,
          referrals: pendingReferralCount,
          staffLeave: pendingLeaveCount,
        },
        emergencyCases: activeEmergencyCases,
        emergencyVisitCount,
        hospitalReferralCount,
        criticalStockItems: lowStockItems.length,
      },
      pendingApprovalsList: approvals.slice(0, 8),
      visitStatusCounts: Object.fromEntries(visitStatusMap.entries()),
      patientFlow,
      monthWeekFlow,
      previousMonthWeekFlow,
      monthlyPatientFlow,
      departmentPatientFlow: visitsByDepartment.map(({ _id, count }) => ({
        department: _id,
        count,
      })),
      recentActivity,
      alerts: {
        lowStock: lowStockItems,
        nearExpiry: nearExpiryItems,
        inventoryItemCount,
        nearExpiryCount: inventoryExpiryAlertCount,
        lateStaff: lateRecordsRaw.slice(0, 3).map((record) => {
          const staffDoc = record.staffId ? lateStaffMap.get(String(record.staffId)) : null;
          return {
            name: staffDoc?.name || 'Staff member',
            role: staffDoc?.role || '',
            timeIn: record.timeIn,
          };
        }),
        outbreakNotice: outbreak.notice,
        diagnosisRecords: outbreak.diagnosisRecords,
      },
      dataSources: {
        patientVisits: 'clinicVisits',
        dutyRoster: 'roster.shift',
        staffAttendance: 'staffattendances',
        medicalCertificates: 'clinicheads',
        otherApprovals: 'clinicapprovals',
        inventory: 'clinicinventories',
        diagnosisTrend: 'clinicVisits.diagnosis',
      },
    });
  } catch (error) {
    console.error('Failed to load clinic-head dashboard data:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Unable to load clinic-head dashboard data.' });
  }
};

export const updateApprovalStatus = async (req, res) => {
  const id = typeof req.params?.id === 'string' ? req.params.id.trim() : '';
  const { status } = req.body || {};

  if (!['approved', 'rejected'].includes(status)) {
    return res.status(400).json({
      success: false,
      message: "Status must be either 'approved' or 'rejected'.",
    });
  }

  try {
    if (!isValidRecordId(id)) {
      return res.status(400).json({ success: false, message: 'Invalid approval ID.' });
    }

    const approvalType = req.body?.recordType;
    if (approvalType && !['certificate', 'approval'].includes(approvalType)) {
      return res.status(400).json({ success: false, message: 'Invalid approval type.' });
    }

    const commentText = typeof req.body?.comment === 'string' ? req.body.comment.trim() : '';
    const actorId = String(req.user?.id ?? req.user?._id ?? '');
    const actorName = req.user?.name || 'Clinic Head';

    let updatedCert = null;
    if (approvalType === 'approval') {
      const existing = await prisma.clinicApproval.findUnique({ where: { id } });
      if (!existing || existing.status !== 'pending') {
        return res.status(404).json({
          success: false,
          message: 'Pending approval not found. It may already have been reviewed.',
        });
      }

      const historyList = Array.isArray(existing.decisionHistory) ? existing.decisionHistory : [];
      const saved = await prisma.clinicApproval.update({
        where: { id },
        data: {
          status,
          decisionHistory: [
            ...historyList,
            {
              action: status,
              previousStatus: 'pending',
              status,
              comment: commentText,
              actorId,
              actorName,
              actedAt: new Date().toISOString(),
            },
          ],
        },
      });
      updatedCert = attachIdAliases(saved);
    } else {
      updatedCert = await decidePendingMedicalCertificate({
        id,
        status,
        comment: commentText,
        actor: req.user,
      });
    }

    if (!updatedCert) {
      return res.status(404).json({
        success: false,
        message: 'Pending approval not found. It may already have been reviewed.',
      });
    }

    let warning = '';
    try {
      const applicantId =
        approvalType === 'approval' ? updatedCert.applicantId : updatedCert.studentId;
      let applicant = null;
      if (applicantId) {
        const needle = String(applicantId).trim().toLowerCase();
        const users = await prisma.user.findMany({
          select: { id: true, employeeId: true, username: true, email: true },
        });
        applicant =
          users.find((u) =>
            [u.employeeId, u.username, u.email].some(
              (val) => val && String(val).trim().toLowerCase() === needle
            )
          ) || null;
      }

      if (applicant) {
        await prisma.clinicNotification.create({
          data: {
            recipientId: String(applicant.id),
            requestId: String(updatedCert.id ?? updatedCert._id ?? ''),
            title: `Request ${status}`,
            message: `Your ${
              approvalType === 'approval'
                ? String(updatedCert.requestType || '').replaceAll('_', ' ')
                : 'medical certificate'
            } request was ${status}.`,
          },
        });
      }
    } catch (notificationError) {
      console.error('Approval saved, but notification creation failed:', notificationError);
      warning = 'Decision saved, but the notification could not be created.';
    }

    return res.status(200).json({ success: true, warning, data: updatedCert });
  } catch (error) {
    console.error('Failed to update medical certificate approval:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Unable to update medical certificate approval.' });
  }
};

export const createClinicVisit = async (req, res) => {
  const {
    patientId,
    patientName,
    diagnosis = '',
    department = '',
    waitTimeMinutes = null,
    attendedByStaffId = null,
    emergency = false,
    referred = false,
  } = req.body || {};

  if (
    typeof patientId !== 'string' ||
    !patientId.trim() ||
    typeof patientName !== 'string' ||
    !patientName.trim() ||
    typeof diagnosis !== 'string' ||
    typeof department !== 'string' ||
    (waitTimeMinutes !== null && (!Number.isFinite(waitTimeMinutes) || waitTimeMinutes < 0)) ||
    (attendedByStaffId !== null && !isValidRecordId(attendedByStaffId)) ||
    typeof emergency !== 'boolean' ||
    typeof referred !== 'boolean'
  ) {
    return res.status(400).json({
      success: false,
      message:
        'Provide patientId and patientName, valid diagnosis, department and wait time, and boolean emergency/referred values.',
    });
  }

  const visitDate = req.body?.visitDate ? new Date(req.body.visitDate) : new Date();
  if (Number.isNaN(visitDate.getTime())) {
    return res.status(400).json({ success: false, message: 'visitDate must be a valid date.' });
  }

  try {
    const visit = await prisma.clinicVisit.create({
      data: {
        patientId: patientId.trim(),
        patientName: patientName.trim(),
        visitDate,
        department: department.trim(),
        diagnosis: diagnosis.trim(),
        waitTimeMinutes,
        attendedByStaffId: attendedByStaffId ? String(attendedByStaffId).trim() : null,
        emergency,
        referred,
      },
    });
    return res.status(201).json({ success: true, data: attachIdAliases(visit) });
  } catch (error) {
    console.error('Failed to record clinic visit:', error);
    return res.status(500).json({ success: false, message: 'Unable to record clinic visit.' });
  }
};

export const createClinicApproval = async (req, res) => {
  const body = req.body || {};
  const {
    requestType,
    applicantName,
    applicantId,
    applicantRole,
    requestedByDoctor,
    reason,
  } = body;

  if (
    !['medical_certificate', 'referral', 'staff_leave'].includes(requestType) ||
    typeof applicantName !== 'string' ||
    !applicantName.trim() ||
    typeof applicantId !== 'string' ||
    !applicantId.trim() ||
    !['student', 'staff'].includes(applicantRole) ||
    typeof requestedByDoctor !== 'string' ||
    !requestedByDoctor.trim() ||
    typeof reason !== 'string' ||
    !reason.trim()
  ) {
    return res.status(400).json({
      success: false,
      message:
        'Provide a valid request type, applicant name and ID, applicant role, requesting clinician, and reason.',
    });
  }

  try {
    const requesterUserId =
      body.requesterUserId ||
      body.requesterUser ||
      (req.user?.id ?? req.user?._id ? String(req.user.id ?? req.user._id) : null);

    const approval = await prisma.clinicApproval.create({
      data: {
        requestType,
        applicantName: applicantName.trim(),
        applicantId: applicantId.trim(),
        applicantRole,
        requestedByDoctor: requestedByDoctor.trim(),
        reason: reason.trim(),
        department: typeof body.department === 'string' ? body.department.trim() : '',
        priority: typeof body.priority === 'string' ? body.priority.trim() : 'normal',
        status: 'pending',
        ...(requesterUserId ? { requesterUserId: String(requesterUserId) } : {}),
        ...(body.leave !== undefined ? { leave: body.leave } : {}),
        ...(body.purchase !== undefined ? { purchase: body.purchase } : {}),
        ...(body.certificate !== undefined ? { certificate: body.certificate } : {}),
        ...(body.requestNumber !== undefined ? { requestNumber: body.requestNumber } : {}),
      },
    });
    return res.status(201).json({ success: true, data: attachIdAliases(approval) });
  } catch (error) {
    console.error('Failed to create clinic approval request:', error);
    return res.status(500).json({ success: false, message: 'Unable to create approval request.' });
  }
};

export const createClinicInventoryItem = async (req, res) => {
  const {
    itemName,
    quantity,
    reorderLevel,
    unit = 'units',
    masterDataId,
    storageLocation = '',
  } = req.body || {};

  if (
    (typeof itemName !== 'string' && !masterDataId) ||
    (typeof itemName === 'string' && !itemName.trim() && !masterDataId) ||
    !Number.isFinite(quantity) ||
    quantity < 0 ||
    !Number.isFinite(reorderLevel) ||
    reorderLevel < 0 ||
    typeof unit !== 'string' ||
    !unit.trim() ||
    typeof storageLocation !== 'string' ||
    storageLocation.length > 120 ||
    (masterDataId !== undefined && masterDataId !== null && !isValidRecordId(String(masterDataId)))
  ) {
    return res.status(400).json({
      success: false,
      message:
        'Provide a medicine catalog reference or item name, non-negative quantity and reorderLevel numbers, and a valid unit.',
    });
  }

  try {
    let catalogMedicine = null;
    if (masterDataId) {
      catalogMedicine = await prisma.masterDataRecord.findFirst({
        where: {
          id: String(masterDataId).trim(),
          category: 'medicine',
          status: 'Active',
        },
        select: { id: true, code: true, name: true, unit: true },
      });
      if (!catalogMedicine) {
        return res.status(400).json({
          success: false,
          message: 'Select an active medicine from the master catalog.',
        });
      }
    }

    const item = await prisma.clinicInventory.create({
      data: {
        itemName: catalogMedicine?.name || itemName.trim(),
        itemCode: catalogMedicine?.code || '',
        masterDataId: catalogMedicine?.id || null,
        category: catalogMedicine ? 'Medicine' : 'Other',
        storageLocation: storageLocation.trim(),
        quantity,
        reorderLevel,
        unit: catalogMedicine?.unit || unit.trim(),
      },
    });
    return res.status(201).json({ success: true, data: attachIdAliases(item) });
  } catch (error) {
    console.error('Failed to create inventory item:', error);
    return res.status(500).json({ success: false, message: 'Unable to create inventory item.' });
  }
};

export const updateClinicInventoryItem = async (req, res) => {
  const id = typeof req.params?.id === 'string' ? req.params.id.trim() : '';
  const { quantity, reorderLevel, storageLocation } = req.body || {};

  if (!isValidRecordId(id)) {
    return res.status(400).json({ success: false, message: 'Invalid inventory item ID.' });
  }
  if (
    (quantity !== undefined && (!Number.isFinite(quantity) || quantity < 0)) ||
    (reorderLevel !== undefined && (!Number.isFinite(reorderLevel) || reorderLevel < 0)) ||
    (storageLocation !== undefined &&
      (typeof storageLocation !== 'string' || storageLocation.length > 120)) ||
    (quantity === undefined && reorderLevel === undefined && storageLocation === undefined)
  ) {
    return res.status(400).json({
      success: false,
      message: 'Provide a non-negative quantity and/or reorderLevel.',
    });
  }

  try {
    const existing = await prisma.clinicInventory.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Inventory item not found.' });
    }

    const item = await prisma.clinicInventory.update({
      where: { id },
      data: {
        ...(quantity !== undefined ? { quantity } : {}),
        ...(reorderLevel !== undefined ? { reorderLevel } : {}),
        ...(storageLocation !== undefined ? { storageLocation: storageLocation.trim() } : {}),
      },
    });
    return res.status(200).json({ success: true, data: attachIdAliases(item) });
  } catch (error) {
    console.error('Failed to update inventory item:', error);
    return res.status(500).json({ success: false, message: 'Unable to update inventory item.' });
  }
};
import { randomUUID } from 'node:crypto';
import { prisma } from '../db/db.js';
import { findStaffMembers } from './Staff and rosterController.js';
import { notifyClinicHeads } from '../utils/clinicHeadAlert.js';

const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const isValidRecordId = (value) =>
  typeof value === 'string' && value.trim().length > 0 && value.trim().length <= 128;
const reportUserSelect = { id: true, name: true, username: true };

const attachIdAliases = (record) => {
  if (!record || typeof record !== 'object') return record;
  const rawId = record.id ?? record._id;
  return rawId !== undefined ? { ...record, id: String(rawId), _id: String(rawId) } : record;
};

const hydrateClinicHeadReports = async (reports) => {
  const isArray = Array.isArray(reports);
  const reportList = isArray ? reports : [reports];
  const actorIds = [
    ...new Set(
      reportList.flatMap((report) =>
        Array.isArray(report?.reviewHistory)
          ? report.reviewHistory
              .map((entry) => {
                const actorId = entry?.actorId;
                if (typeof actorId === 'string') return actorId;
                return actorId?._id || actorId?.id || null;
              })
              .filter(Boolean)
              .map(String)
          : []
      )
    ),
  ];

  const actors = actorIds.length
    ? await prisma.user.findMany({ where: { id: { in: actorIds } }, select: reportUserSelect })
    : [];
  const actorsById = new Map(actors.map((actor) => [String(actor.id), actor]));

  const formatReport = (report) => {
    if (!report) return null;
    const rawId = String(report.id ?? report._id ?? '');
    const { id: _ignoredId, generatedByUser, ...fields } = report;
    return {
      ...fields,
      id: rawId,
      _id: rawId,
      generatedBy: generatedByUser
        ? {
            id: String(generatedByUser.id),
            _id: String(generatedByUser.id),
            name: generatedByUser.name,
            username: generatedByUser.username,
          }
        : report.generatedBy,
      reviewHistory: Array.isArray(report.reviewHistory)
        ? report.reviewHistory.map((entry) => {
            const actorId = entry?.actorId;
            const actorKey =
              typeof actorId === 'string' ? actorId : actorId?._id || actorId?.id;
            const actor = actorKey ? actorsById.get(String(actorKey)) : null;
            return {
              ...entry,
              actorId: actor
                ? {
                    id: String(actor.id),
                    _id: String(actor.id),
                    name: actor.name,
                    username: actor.username,
                  }
                : null,
            };
          })
        : [],
      actionPlans: Array.isArray(report.actionPlans)
        ? report.actionPlans.map((plan) => {
            const planId = String(plan?._id || plan?.id || randomUUID());
            return { ...plan, id: planId, _id: planId };
          })
        : [],
    };
  };

  return isArray ? reportList.map(formatReport) : formatReport(reportList[0]);
};

const serializeReportActor = (user) => {
  const actorId = user?.id ?? user?._id;
  return {
    actorId: actorId == null ? null : String(actorId),
    actorName: user?.name || user?.username || 'Clinic staff',
  };
};

const parseDateRange = (startDate, endDate) => {
  if (!startDate && !endDate) return { start: null, end: null };
  if (!datePattern.test(startDate || '') || !datePattern.test(endDate || '') || startDate > endDate) {
    return null;
  }

  const startDateCheck = new Date(`${startDate}T00:00:00.000Z`);
  const endDateCheck = new Date(`${endDate}T00:00:00.000Z`);
  if (
    Number.isNaN(startDateCheck.getTime()) ||
    Number.isNaN(endDateCheck.getTime()) ||
    startDateCheck.toISOString().slice(0, 10) !== startDate ||
    endDateCheck.toISOString().slice(0, 10) !== endDate
  ) {
    return null;
  }

  const start = new Date(`${startDate}T00:00:00+03:00`);
  const end = new Date(`${endDate}T23:59:59.999+03:00`);
  return { start, end };
};

const isWithinRange = (value, range) => {
  if (!range.start && !range.end) return true;
  if (!value) return false;
  const ts = new Date(value).getTime();
  if (Number.isNaN(ts)) return false;
  if (range.start && ts < range.start.getTime()) return false;
  if (range.end && ts > range.end.getTime()) return false;
  return true;
};

const formatClinicDateKey = (dateValue, includeDay = true) => {
  const date = new Date(dateValue);
  if (Number.isNaN(date.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: 'Africa/Addis_Ababa',
    year: 'numeric',
    month: '2-digit',
    ...(includeDay ? { day: '2-digit' } : {}),
  }).formatToParts(date);
  const map = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return includeDay ? `${map.year}-${map.month}-${map.day}` : `${map.year}-${map.month}`;
};

export const getAnalyticsData = async (req, res) => {
  const startDate = typeof req.query?.startDate === 'string' ? req.query.startDate : '';
  const endDate = typeof req.query?.endDate === 'string' ? req.query.endDate : '';
  const department = typeof req.query?.department === 'string' ? req.query.department : 'All';

  const range = parseDateRange(startDate, endDate);
  if (!range) {
    return res.status(400).json({
      success: false,
      message:
        'Provide a valid start and end date, with start date no later than end date.',
    });
  }
  if (typeof department !== 'string' || department.length > 120) {
    return res
      .status(400)
      .json({ success: false, message: 'Choose a valid department filter.' });
  }

  try {
    const trendInterval =
      range.start &&
      range.end &&
      (range.end.getTime() - range.start.getTime()) / 86400000 > 62
        ? 'month'
        : 'day';

    const [
      allVisits,
      allDispensingLogs,
      configuredDepartments,
      staffDirectory,
      allQueues,
      allApprovalRequests,
      inventoryItems,
      inventorySettings,
      allAttendance,
      allDepartmentReports,
      allInventoryTransactions,
      allUsers,
    ] = await Promise.all([
      prisma.clinicVisit.findMany({
        select: {
          id: true,
          visitDate: true,
          department: true,
          diagnosis: true,
          status: true,
          emergency: true,
          referred: true,
          examination: true,
          attendedByStaffId: true,
        },
      }),
      prisma.clinicDispensingLog.findMany({
        select: {
          id: true,
          medicineName: true,
          quantityDispensed: true,
          dispensedAt: true,
          department: true,
        },
      }),
      prisma.department.findMany({
        select: { id: true, name: true, status: true },
        orderBy: { name: 'asc' },
      }),
      findStaffMembers({
        ...(department !== 'All' ? { department } : {}),
        includeStudents: true,
      }).then((members) => members.filter((staff) => staff.status !== 'Inactive')),
      prisma.queue.findMany({
        select: {
          id: true,
          department: true,
          status: true,
          arrivedAt: true,
          inProgressAt: true,
        },
      }),
      prisma.clinicApproval.findMany({
        select: {
          id: true,
          requestType: true,
          status: true,
          department: true,
          createdAt: true,
          approvedAt: true,
          purchase: true,
          leave: true,
        },
      }),
      prisma.clinicInventory.findMany({
        select: {
          id: true,
          itemName: true,
          category: true,
          quantity: true,
          reorderLevel: true,
          batches: true,
          expiryDate: true,
        },
      }),
      prisma.clinicOperationalSettings.findFirst({
        where: { key: 'clinic' },
        select: { inventoryRules: true },
      }),
      prisma.staffAttendance.findMany({
        select: {
          id: true,
          staffId: true,
          date: true,
          status: true,
        },
      }),
      prisma.clinicDepartmentReport.findMany({
        orderBy: [{ reportDate: 'desc' }, { submittedAt: 'desc' }],
        take: 1000,
      }),
      prisma.dispensaryInventoryTransaction.findMany({
        select: {
          id: true,
          modelType: true,
          transactionDate: true,
          items: true,
        },
      }),
      prisma.user.findMany({
        select: reportUserSelect,
      }),
    ]);

    const activeDeptNames = configuredDepartments
      .filter((d) => !d.status || d.status === 'Active')
      .map((d) => d.name)
      .filter(Boolean);

    const filteredVisits = allVisits.filter((visit) => {
      if (!isWithinRange(visit.visitDate, range)) return false;
      if (department !== 'All' && visit.department !== department) return false;
      return true;
    });

    let totalPatients = 0;
    let emergencyPatients = 0;
    let completedServices = 0;
    const trendMap = new Map();
    const diseaseMap = new Map();
    const workloadMap = new Map();
    const patientsByStaff = new Map();
    const visitDepartmentsSet = new Set();

    for (const visit of filteredVisits) {
      totalPatients += 1;
      if (visit.emergency) emergencyPatients += 1;
      if (visit.status === 'Completed') {
        completedServices += 1;
        if (visit.attendedByStaffId) {
          const staffKey = String(visit.attendedByStaffId);
          patientsByStaff.set(staffKey, (patientsByStaff.get(staffKey) || 0) + 1);
        }
      }

      const trendKey = formatClinicDateKey(visit.visitDate, trendInterval === 'day');
      if (trendKey) {
        trendMap.set(trendKey, (trendMap.get(trendKey) || 0) + 1);
      }

      const diag = typeof visit.diagnosis === 'string' ? visit.diagnosis.trim() : '';
      if (diag) {
        diseaseMap.set(diag, (diseaseMap.get(diag) || 0) + 1);
      }

      const deptName = typeof visit.department === 'string' ? visit.department.trim() : '';
      if (deptName) {
        visitDepartmentsSet.add(deptName);
        workloadMap.set(deptName, (workloadMap.get(deptName) || 0) + 1);
      }
    }

    const patientTrends = [...trendMap.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([_id, count]) => ({ _id, count }));

    const topDiseases = [...diseaseMap.entries()]
      .map(([_id, count]) => ({ _id, count }))
      .sort((a, b) => b.count - a.count || a._id.localeCompare(b._id))
      .slice(0, 10);

    const departmentWorkloadBase = [...workloadMap.entries()]
      .map(([_id, patientCount]) => ({ _id, patientCount }))
      .sort((a, b) => b.patientCount - a.patientCount || a._id.localeCompare(b._id));

    const filteredDispensing = allDispensingLogs.filter((log) => {
      if (!isWithinRange(log.dispensedAt, range)) return false;
      if (department !== 'All' && log.department !== department) return false;
      return true;
    });

    const medicineMap = new Map();
    let totalMedicinesQuantity = 0;
    for (const log of filteredDispensing) {
      const qty = Number(log.quantityDispensed ?? 0);
      totalMedicinesQuantity += qty;
      const medName = log.medicineName || 'Unknown Medicine';
      const entry = medicineMap.get(medName) || {
        _id: medName,
        quantityDispensed: 0,
        timesDispensed: 0,
      };
      entry.quantityDispensed += qty;
      entry.timesDispensed += 1;
      medicineMap.set(medName, entry);
    }

    const medicineUsage = [...medicineMap.values()]
      .sort((a, b) => b.quantityDispensed - a.quantityDispensed || a._id.localeCompare(b._id))
      .slice(0, 10);

    const activeQueueStatuses = new Set([
      'waiting',
      'called',
      'routed',
      'sent_to_examination',
      'in_progress',
    ]);
    const waitCalcStatuses = new Set(['in_progress', 'completed']);

    let pendingCases = 0;
    let totalWaitCount = 0;
    let totalWaitSum = 0;
    const deptWaitBuckets = new Map();

    for (const q of allQueues) {
      const inDept = department === 'All' || q.department === department;
      if (inDept && isWithinRange(q.arrivedAt, range) && activeQueueStatuses.has(q.status)) {
        pendingCases += 1;
      }

      if (
        inDept &&
        isWithinRange(q.arrivedAt, range) &&
        waitCalcStatuses.has(q.status) &&
        q.inProgressAt &&
        q.arrivedAt
      ) {
        const arrivedMs = new Date(q.arrivedAt).getTime();
        const progressMs = new Date(q.inProgressAt).getTime();
        if (!Number.isNaN(arrivedMs) && !Number.isNaN(progressMs) && progressMs >= arrivedMs) {
          const waitMins = (progressMs - arrivedMs) / 60000;
          totalWaitCount += 1;
          totalWaitSum += waitMins;

          const qDept = q.department || '';
          if (qDept) {
            const bucket = deptWaitBuckets.get(qDept) || { sum: 0, count: 0 };
            bucket.sum += waitMins;
            bucket.count += 1;
            deptWaitBuckets.set(qDept, bucket);
          }
        }
      }
    }

    const departmentWaitRows = [...deptWaitBuckets.entries()].map(([_id, b]) => ({
      _id,
      count: b.count,
      avgWaitMinutes: b.count ? b.sum / b.count : null,
    }));

    const leaveTypes = new Set(['leave_request', 'staff_leave']);
    let leaveRequestCount = 0;
    let pendingApprovalCount = 0;
    const requisitionByStatus = new Map();
    const referralApprovalByStatus = new Map();

    for (const reqItem of allApprovalRequests) {
      const inDept =
        department === 'All' ||
        reqItem.department === department ||
        reqItem.purchase?.requesterDepartment === department;
      const inCreatedRange = isWithinRange(reqItem.createdAt, range);

      if (
        leaveTypes.has(reqItem.requestType) &&
        reqItem.status === 'approved' &&
        (department === 'All' || reqItem.department === department)
      ) {
        const leaveStart = reqItem.leave?.startDate ? new Date(reqItem.leave.startDate).getTime() : null;
        const leaveEnd = reqItem.leave?.endDate ? new Date(reqItem.leave.endDate).getTime() : null;
        const overlapsRange =
          (!range.start && !range.end) ||
          ((leaveStart == null || !range.end || leaveStart <= range.end.getTime()) &&
            (leaveEnd == null || !range.start || leaveEnd >= range.start.getTime()));
        if (overlapsRange) leaveRequestCount += 1;
      }

      if (reqItem.status === 'pending' && inCreatedRange && inDept) {
        pendingApprovalCount += 1;
      }

      if (reqItem.requestType === 'purchase_request' && inCreatedRange && inDept) {
        const st = reqItem.status || 'unknown';
        const cur = requisitionByStatus.get(st) || {
          count: 0,
          estimatedCost: 0,
          totalApprovalHours: 0,
          approvedCount: 0,
        };
        cur.count += 1;
        cur.estimatedCost += Number(reqItem.purchase?.estimatedCost ?? 0);
        if (st === 'approved' && reqItem.approvedAt && reqItem.createdAt) {
          const hrs =
            (new Date(reqItem.approvedAt).getTime() - new Date(reqItem.createdAt).getTime()) /
            3600000;
          if (Number.isFinite(hrs)) {
            cur.totalApprovalHours += hrs;
            cur.approvedCount += 1;
          }
        }
        requisitionByStatus.set(st, cur);
      }

      if (reqItem.requestType === 'referral' && inCreatedRange && inDept) {
        const st = reqItem.status || 'unknown';
        referralApprovalByStatus.set(st, (referralApprovalByStatus.get(st) || 0) + 1);
      }
    }

    const staffIds = new Set(staffDirectory.map((staff) => String(staff.id ?? staff._id)));
    const attendanceByStaff = new Map();
    const attendanceCounts = {};

    for (const att of allAttendance) {
      const inDateRange =
        (!startDate && !endDate) ||
        ((!startDate || att.date >= startDate) && (!endDate || att.date <= endDate));
      const inDept = department === 'All' || staffIds.has(String(att.staffId));
      if (!inDateRange || !inDept) continue;

      const st = att.status || 'unknown';
      attendanceCounts[st] = (attendanceCounts[st] || 0) + 1;
      if (st === 'present' || st === 'late') {
        const sid = String(att.staffId);
        attendanceByStaff.set(sid, (attendanceByStaff.get(sid) || 0) + 1);
      }
    }

    const staffPerformance = staffDirectory.map((staff) => {
      const sid = String(staff.id ?? staff._id);
      const served = patientsByStaff.get(sid) || 0;
      const attendedDays = attendanceByStaff.get(sid) || 0;
      return {
        staffId: sid,
        name: staff.name,
        role: staff.role,
        department: staff.department,
        patientsServed: served,
        attendedDays,
        averagePatientsPerAttendedDay: attendedDays
          ? Number((served / attendedDays).toFixed(1))
          : null,
      };
    });

    const inventoryRules =
      inventorySettings?.inventoryRules && typeof inventorySettings.inventoryRules === 'object'
        ? inventorySettings.inventoryRules
        : {};
    const expiryWarningDays = Number(inventoryRules.expiryWarningDays || 90);
    const clinicDateParts = Object.fromEntries(
      new Intl.DateTimeFormat('en-US', {
        timeZone: 'Africa/Addis_Ababa',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      })
        .formatToParts(new Date())
        .map(({ type, value }) => [type, value])
    );
    const clinicToday = new Date(
      `${clinicDateParts.year}-${clinicDateParts.month}-${clinicDateParts.day}T00:00:00+03:00`
    );
    const expiryLimit = new Date(clinicToday.getTime() + expiryWarningDays * 86400000);

    const categoryThresholds = new Map(
      (Array.isArray(inventoryRules.categoryThresholds) ? inventoryRules.categoryThresholds : []).map(
        ({ category, threshold }) => [String(category || '').trim().toLocaleLowerCase(), threshold]
      )
    );
    const defaultThreshold = inventoryRules.defaultThreshold ?? 20;

    const currentInventory = {
      itemCount: inventoryItems.length,
      lowStockCount: inventoryItems.filter((item) => {
        const threshold =
          categoryThresholds.get(String(item.category || '').trim().toLocaleLowerCase()) ??
          defaultThreshold ??
          Number(item.reorderLevel);
        return Number(item.quantity) > 0 && Number(item.quantity) <= Number(threshold);
      }).length,
      outOfStockCount: inventoryItems.filter((item) => Number(item.quantity) <= 0).length,
      expiredBatchCount: 0,
      expiringBatchCount: 0,
      expiryByMonth: [],
    };

    const expiryByMonth = new Map();
    for (const item of inventoryItems) {
      const batches =
        Array.isArray(item.batches) && item.batches.length
          ? item.batches.filter((batch) => batch?.expiryDate && Number(batch?.quantity) > 0)
          : Number(item.quantity) > 0 && item.expiryDate
            ? [{ expiryDate: item.expiryDate, quantity: item.quantity }]
            : [];

      for (const batch of batches) {
        const expDate = new Date(batch.expiryDate);
        if (expDate < clinicToday) {
          currentInventory.expiredBatchCount += 1;
        } else if (expDate <= expiryLimit) {
          currentInventory.expiringBatchCount += 1;
        }
        if (expDate >= clinicToday && expDate <= expiryLimit) {
          const monthKey = formatClinicDateKey(expDate, false);
          if (monthKey) {
            expiryByMonth.set(monthKey, (expiryByMonth.get(monthKey) || 0) + 1);
          }
        }
      }
    }

    currentInventory.expiryByMonth = [...expiryByMonth.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([_id, count]) => ({ _id, count }));

    const matchesReportDateRange = (report) => {
      if (!range.start && !range.end) return true;
      const effectiveDate = report.reportDate ?? report.submittedAt ?? null;
      return isWithinRange(effectiveDate, range);
    };

    const pendingReportStatuses = new Set(['submitted', 'under_review', 'new']);
    let pendingDepartmentReportCount = 0;
    const approvedReportRows = [];

    for (const rawReport of allDepartmentReports) {
      const report = attachIdAliases(rawReport);
      const inDept = department === 'All' || report.department === department;
      if (!inDept || !matchesReportDateRange(report)) continue;

      if (pendingReportStatuses.has(report.status)) {
        pendingDepartmentReportCount += 1;
      }
      if (report.status === 'approved') {
        approvedReportRows.push(report);
      }
    }

    const deptAggMap = new Map();
    const incidentSourceReports = [];
    const criticalRegex = /critical|urgent|shortage|out of stock|unavailable/i;
    const incidentSupplyRegex = /shortage|out of stock|unavailable|critical|urgent/i;

    for (const report of approvedReportRows) {
      const dName = report.department || 'Unassigned';
      const cur = deptAggMap.get(dName) || {
        _id: dName,
        reports: 0,
        patientsServed: 0,
        patientsServedReportCount: 0,
        completedServices: 0,
        completedServicesReportCount: 0,
        pendingCases: 0,
        pendingCasesReportCount: 0,
        staffPresent: 0,
        staffPresentReportCount: 0,
        staffAbsent: 0,
        staffAbsentReportCount: 0,
        incidentReports: 0,
        criticalIssues: 0,
      };

      cur.reports += 1;
      if (report.patientsServed != null) {
        cur.patientsServed += Number(report.patientsServed);
        cur.patientsServedReportCount += 1;
      }
      if (report.completedServices != null) {
        cur.completedServices += Number(report.completedServices);
        cur.completedServicesReportCount += 1;
      }
      if (report.pendingCases != null) {
        cur.pendingCases += Number(report.pendingCases);
        cur.pendingCasesReportCount += 1;
      }
      if (report.staffPresent != null) {
        cur.staffPresent += Number(report.staffPresent);
        cur.staffPresentReportCount += 1;
      }
      if (report.staffAbsent != null) {
        cur.staffAbsent += Number(report.staffAbsent);
        cur.staffAbsentReportCount += 1;
      }

      const problems = String(report.problemsIncidents || '');
      const supply = String(report.medicineSupplyStatus || '');
      if (problems.trim().length > 0) {
        cur.incidentReports += 1;
      }
      if (criticalRegex.test(`${problems} ${supply}`)) {
        cur.criticalIssues += 1;
      }
      if (problems.trim().length > 0 || incidentSupplyRegex.test(supply)) {
        incidentSourceReports.push(report);
      }

      deptAggMap.set(dName, cur);
    }

    const departmentReportAggregates = [...deptAggMap.values()].sort(
      (a, b) => b.patientsServed - a.patientsServed || a._id.localeCompare(b._id)
    );

    const usersById = new Map(allUsers.map((u) => [String(u.id), u]));
    const incidentReports = incidentSourceReports.slice(0, 100).map((report) => {
      const submitterKey =
        typeof report.submittedById === 'string'
          ? report.submittedById
          : typeof report.submittedBy === 'string'
            ? report.submittedBy
            : report.submittedBy?._id || report.submittedBy?.id || null;
      const submitter = submitterKey ? usersById.get(String(submitterKey)) : null;

      return {
        department: report.department,
        title: report.title,
        reportDate: report.reportDate || report.submittedAt,
        submittedBy: submitter?.name || submitter?.username || 'Department staff',
        problems: report.problemsIncidents,
        supplies: report.medicineSupplyStatus,
      };
    });

    const byDeptReferralMap = new Map();
    const detailReferralMap = new Map();

    for (const visit of filteredVisits) {
      const exam =
        visit.examination && typeof visit.examination === 'object' ? visit.examination : {};
      const refObj =
        exam.referral && typeof exam.referral === 'object' ? exam.referral : {};
      const refDept = typeof refObj.department === 'string' ? refObj.department.trim() : '';
      const isReferred = Boolean(visit.referred) || refDept.length > 0;
      if (!isReferred) continue;

      const destKey = refDept || 'Not recorded';
      const isUrgent = Boolean(refObj.emergency);

      const dEntry = byDeptReferralMap.get(destKey) || {
        _id: destKey,
        referrals: 0,
        urgent: 0,
      };
      dEntry.referrals += 1;
      if (isUrgent) dEntry.urgent += 1;
      byDeptReferralMap.set(destKey, dEntry);

      const srcKey =
        typeof visit.department === 'string' && visit.department.trim()
          ? visit.department.trim()
          : 'Not recorded';
      const reasonKey =
        typeof refObj.reason === 'string' && refObj.reason.trim()
          ? refObj.reason.trim()
          : 'Not recorded';
      const detailCompositeKey = `${srcKey}|||${destKey}|||${reasonKey}`;

      const detEntry = detailReferralMap.get(detailCompositeKey) || {
        _id: { source: srcKey, destination: destKey, reason: reasonKey },
        count: 0,
        urgent: 0,
      };
      detEntry.count += 1;
      if (isUrgent) detEntry.urgent += 1;
      detailReferralMap.set(detailCompositeKey, detEntry);
    }

    const referralRows = [...byDeptReferralMap.values()].sort(
      (a, b) => b.referrals - a.referrals || a._id.localeCompare(b._id)
    );
    const referralDetails = [...detailReferralMap.values()]
      .sort(
        (a, b) =>
          b.count - a.count ||
          a._id.source.localeCompare(b._id.source) ||
          a._id.destination.localeCompare(b._id.destination)
      )
      .slice(0, 50);

    const movementsByModel = {};
    for (const tx of allInventoryTransactions) {
      if (!isWithinRange(tx.transactionDate, range)) continue;
      const modelKey = tx.modelType || 'Unknown';
      const items = Array.isArray(tx.items) ? tx.items : [];
      const txQty = items.reduce((sum, item) => sum + Number(item?.quantity ?? 0), 0);
      if (!movementsByModel[modelKey]) {
        movementsByModel[modelKey] = { transactions: 0, quantity: 0 };
      }
      movementsByModel[modelKey].transactions += 1;
      movementsByModel[modelKey].quantity += txQty;
    }

    const approvedReportSummary = departmentReportAggregates.reduce(
      (summaryValue, row) => ({
        reports: summaryValue.reports + row.reports,
        patientsServed:
          summaryValue.patientsServed +
          (row.patientsServedReportCount ? row.patientsServed : 0),
        completedServices:
          summaryValue.completedServices +
          (row.completedServicesReportCount ? row.completedServices : 0),
        pendingCases:
          summaryValue.pendingCases +
          (row.pendingCasesReportCount ? row.pendingCases : 0),
        staffPresent:
          summaryValue.staffPresent +
          (row.staffPresentReportCount ? row.staffPresent : 0),
        staffAbsent:
          summaryValue.staffAbsent +
          (row.staffAbsentReportCount ? row.staffAbsent : 0),
        incidentReports: summaryValue.incidentReports + row.incidentReports,
        criticalIssues: summaryValue.criticalIssues + row.criticalIssues,
      }),
      {
        reports: 0,
        patientsServed: 0,
        completedServices: 0,
        pendingCases: 0,
        staffPresent: 0,
        staffAbsent: 0,
        incidentReports: 0,
        criticalIssues: 0,
      }
    );

    const workloadByDepartment = new Map(
      departmentWorkloadBase.map((row) => [row._id, row])
    );
    const approvedReportsByDepartment = new Map(
      departmentReportAggregates.map((row) => [row._id, row])
    );

    const allDepartmentNames = [
      ...new Set(
        [
          ...activeDeptNames,
          ...visitDepartmentsSet,
          ...staffDirectory.map(({ department: staffDepartment }) => staffDepartment),
          ...departmentReportAggregates.map(({ _id }) => _id),
        ].filter(Boolean)
      ),
    ].sort((left, right) => left.localeCompare(right));

    const departmentPerformance = allDepartmentNames.map((name) => {
      const report = approvedReportsByDepartment.get(name);
      const workload = workloadByDepartment.get(name);
      const waitRow = departmentWaitRows.find((row) => row._id === name);
      return {
        department: name,
        patientsRegistered: workload?.patientCount || 0,
        averageWaitMinutes: waitRow?.avgWaitMinutes ?? null,
        approvedReports: report?.reports || 0,
        patientsServed: report?.patientsServedReportCount ? report.patientsServed : null,
        completedServices: report?.completedServicesReportCount
          ? report.completedServices
          : null,
        pendingCases: report?.pendingCasesReportCount ? report.pendingCases : null,
        staffPresent: report?.staffPresentReportCount ? report.staffPresent : null,
        staffAbsent: report?.staffAbsentReportCount ? report.staffAbsent : null,
        incidentReports: report?.incidentReports || 0,
        criticalIssues: report?.criticalIssues || 0,
        departmentStatus: report?.reports
          ? 'Approved report received'
          : 'No approved report',
      };
    });

    const referrals = {
      total: referralRows.reduce((total, row) => total + row.referrals, 0),
      urgent: referralRows.reduce((total, row) => total + row.urgent, 0),
      byDepartment: referralRows,
      details: referralDetails,
      approvalRequests: {
        pending: referralApprovalByStatus.get('pending') || 0,
        approved: referralApprovalByStatus.get('approved') || 0,
        rejected: referralApprovalByStatus.get('rejected') || 0,
        returned: referralApprovalByStatus.get('returned') || 0,
      },
      outcomeTracking: 'Referral completion at the receiving facility is not recorded.',
    };

    const pendingReqs = requisitionByStatus.get('pending') || { count: 0, estimatedCost: 0 };
    const approvedReqs = requisitionByStatus.get('approved') || {
      count: 0,
      estimatedCost: 0,
      totalApprovalHours: 0,
      approvedCount: 0,
    };
    const rejectedReqs = requisitionByStatus.get('rejected') || { count: 0 };
    const returnedReqs = requisitionByStatus.get('returned') || { count: 0 };

    const pendingDecisions = pendingApprovalCount + pendingDepartmentReportCount;

    return res.status(200).json({
      success: true,
      trendInterval,
      summary: {
        totalPatients,
        completedServices,
        pendingCases,
        totalStaff: staffDirectory.length,
        departmentsReported: departmentReportAggregates.length,
        approvedDepartmentReports: approvedReportSummary.reports,
        criticalIssues: approvedReportSummary.criticalIssues,
        pendingDecisions,
        avgWaitTime: totalWaitCount ? Math.round(totalWaitSum / totalWaitCount) : null,
        emergencyPatients,
        totalMedicinesDispensed: filteredDispensing.length
          ? totalMedicinesQuantity
          : null,
        attendance: {
          present: attendanceCounts.present || 0,
          late: attendanceCounts.late || 0,
          absent: attendanceCounts.absent || 0,
          approvedLeaveRequests: leaveRequestCount,
          overtime: null,
        },
        requisitions: {
          pending: pendingReqs.count,
          approved: approvedReqs.count,
          rejected: rejectedReqs.count,
          returned: returnedReqs.count,
          pendingEstimatedCost: pendingReqs.estimatedCost || 0,
          approvedEstimatedCost: approvedReqs.estimatedCost || 0,
          averageApprovalHours: approvedReqs.approvedCount
            ? Number((approvedReqs.totalApprovalHours / approvedReqs.approvedCount).toFixed(1))
            : null,
        },
      },
      patientTrends,
      topDiseases,
      departmentWorkload: departmentWorkloadBase.map((row) => ({
        ...row,
        avgWaitMinutes:
          departmentWaitRows.find((waitRow) => waitRow._id === row._id)?.avgWaitMinutes ??
          null,
      })),
      medicineUsage,
      staffPerformance,
      departmentPerformance,
      approvedDepartmentSummary: {
        ...approvedReportSummary,
        staffTotal: approvedReportSummary.staffPresent + approvedReportSummary.staffAbsent,
        note: 'Department metrics come only from approved reports. Missing values were not supplied in legacy reports.',
      },
      incidentReports,
      referrals,
      inventoryMovements: {
        receivedTransactions: movementsByModel['Model 19']?.transactions || 0,
        receivedQuantity: movementsByModel['Model 19']?.quantity || 0,
        issuedTransactions: movementsByModel['Model 22']?.transactions || 0,
        issuedQuantity: movementsByModel['Model 22']?.quantity || 0,
      },
      currentInventory,
      inventoryNote:
        'Model 19 receipts and Model 22 issues are totaled for the selected period. Current stock is a snapshot; expiry losses and unfilled-demand events are not recorded.',
      departments: allDepartmentNames,
    });
  } catch (error) {
    console.error('Failed to load clinic-head analytics:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Unable to load clinic reports and analytics.' });
  }
};

const reportUserInclude = {
  submittedByUser: { select: reportUserSelect },
  reviewedByUser: { select: reportUserSelect },
};

const clinicHeadReportInclude = {
  generatedByUser: { select: reportUserSelect },
};

const getReportActor = (req) => {
  const user = req.user || {};
  const id = user.id ?? user._id;
  return {
    id: id == null ? '' : String(id),
    name: user.name || user.username || 'Clinic staff',
    department: typeof user.department === 'string' ? user.department.trim() : '',
  };
};

const serializeDepartmentReports = async (reports) => {
  const actorIds = new Set();
  for (const report of reports) {
    if (report.submittedBy) actorIds.add(String(report.submittedBy));
    if (report.reviewedBy) actorIds.add(String(report.reviewedBy));
    if (Array.isArray(report.reviewHistory)) {
      for (const entry of report.reviewHistory) {
        const actorId =
          typeof entry?.actorId === 'string'
            ? entry.actorId
            : entry?.actorId?.id ?? entry?.actorId?._id;
        if (actorId) actorIds.add(String(actorId));
      }
    }
  }

  const users = actorIds.size
    ? await prisma.user.findMany({
        where: { id: { in: [...actorIds] } },
        select: reportUserSelect,
      })
    : [];
  const usersById = new Map(users.map((user) => [String(user.id), user]));
  const formatUser = (user) =>
    user
      ? { ...user, id: String(user.id), _id: String(user.id) }
      : null;

  return reports.map((report) => {
    const {
      submittedByUser,
      reviewedByUser,
      ...fields
    } = report;
    return {
      ...fields,
      id: String(report.id),
      _id: String(report.id),
      submittedBy: formatUser(submittedByUser || usersById.get(String(report.submittedBy))),
      reviewedBy: formatUser(reviewedByUser || usersById.get(String(report.reviewedBy))),
      reviewHistory: Array.isArray(report.reviewHistory)
        ? report.reviewHistory.map((entry) => {
            const actorId =
              typeof entry?.actorId === 'string'
                ? entry.actorId
                : entry?.actorId?.id ?? entry?.actorId?._id;
            const actor = actorId ? usersById.get(String(actorId)) : null;
            return {
              ...entry,
              actorId: formatUser(actor),
            };
          })
        : [],
    };
  });
};

const hasReportDateFilter = (range) => Boolean(range.start || range.end);

const reportDateWhere = (range) => {
  if (!hasReportDateFilter(range)) return {};
  const dateFilter = {
    ...(range.start ? { gte: range.start } : {}),
    ...(range.end ? { lte: range.end } : {}),
  };
  return {
    OR: [
      { reportDate: dateFilter },
      { reportDate: null, submittedAt: dateFilter },
    ],
  };
};

const emitDepartmentReportUpdate = (req, eventName, reportId) => {
  req.app?.get('io')?.emit(eventName, { reportId: String(reportId) });
};

const sendReportError = (res, error, message) => {
  console.error(message, error);
  if (error?.code === 'P2025') {
    return res.status(404).json({ success: false, message: 'Report not found.' });
  }
  return res.status(500).json({ success: false, message });
};

export const getClinicHeadReports = async (req, res) => {
  const startDate = typeof req.query?.startDate === 'string' ? req.query.startDate : '';
  const endDate = typeof req.query?.endDate === 'string' ? req.query.endDate : '';
  const department = typeof req.query?.department === 'string' ? req.query.department.trim() : 'All';
  const range = parseDateRange(startDate, endDate);

  if (!range) {
    return res.status(400).json({
      success: false,
      message: 'Provide a valid start and end date, with start date no later than end date.',
    });
  }
  if (department.length > 120) {
    return res.status(400).json({ success: false, message: 'Choose a valid department filter.' });
  }

  try {
    const reports = await prisma.clinicHeadReport.findMany({
      where: {
        ...(hasReportDateFilter(range)
          ? {
              periodStart: { lte: range.end },
              periodEnd: { gte: range.start },
            }
          : {}),
      },
      include: clinicHeadReportInclude,
      orderBy: [{ periodStart: 'desc' }, { createdAt: 'desc' }],
    });
    const matched = reports.filter((report) => {
      if (department === 'All') return true;
      const performance = report.snapshot?.departmentPerformance;
      return (
        Array.isArray(performance) &&
        performance.some((row) => row?.department === department)
      );
    });
    const data = await hydrateClinicHeadReports(matched);
    return res.status(200).json({ success: true, count: data.length, data });
  } catch (error) {
    return sendReportError(res, error, 'Unable to load clinic head reports.');
  }
};

export const generateClinicHeadReport = async (req, res) => {
  const actor = getReportActor(req);
  if (!isValidRecordId(actor.id)) {
    return res.status(401).json({ success: false, message: 'Sign in to generate a clinic report.' });
  }
  const reportType =
    typeof req.body?.reportType === 'string' ? req.body.reportType.trim().toLowerCase() : '';
  if (!['daily', 'weekly', 'monthly', 'custom'].includes(reportType)) {
    return res.status(400).json({
      success: false,
      message: 'Choose a daily, weekly, monthly, or custom report period.',
    });
  }
  const range = parseDateRange(req.body?.startDate, req.body?.endDate);
  if (!range?.start || !range?.end) {
    return res.status(400).json({
      success: false,
      message: 'Choose a valid start and end date, with start date no later than end date.',
    });
  }
  const snapshot = req.body?.snapshot;
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) {
    return res.status(400).json({ success: false, message: 'A report snapshot is required.' });
  }

  const title =
    typeof req.body?.title === 'string' && req.body.title.trim()
      ? req.body.title.trim()
      : `${reportType[0].toUpperCase()}${reportType.slice(1)} Clinic Head Report`;
  if (title.length > 180) {
    return res.status(400).json({ success: false, message: 'Report title cannot exceed 180 characters.' });
  }

  try {
    const report = await prisma.clinicHeadReport.create({
      data: {
        reportType,
        title,
        periodStart: range.start,
        periodEnd: range.end,
        generatedBy: actor.id,
        createdBy: actor.id,
        snapshot,
        status: 'draft',
        reviewHistory: [],
        actionPlans: [],
      },
      include: clinicHeadReportInclude,
    });
    const [data] = await hydrateClinicHeadReports([report]);
    return res.status(201).json({
      success: true,
      message: 'Clinic head report generated as a draft.',
      data,
    });
  } catch (error) {
    return sendReportError(res, error, 'Unable to generate the clinic report.');
  }
};

const clinicHeadReviewTransitions = {
  submitted: new Set(['draft', 'returned']),
  under_review: new Set(['submitted']),
  approved: new Set(['under_review']),
  returned: new Set(['under_review']),
  closed: new Set(['approved']),
  commented: new Set(['draft', 'submitted', 'under_review', 'approved', 'returned']),
};

export const reviewClinicHeadReport = async (req, res) => {
  const id = typeof req.params?.id === 'string' ? req.params.id.trim() : '';
  if (!isValidRecordId(id)) {
    return res.status(400).json({ success: false, message: 'Report ID is invalid.' });
  }
  const actor = getReportActor(req);
  if (!isValidRecordId(actor.id)) {
    return res.status(401).json({ success: false, message: 'Sign in to review this report.' });
  }
  const action = typeof req.body?.action === 'string' ? req.body.action.trim() : '';
  const comment = typeof req.body?.comment === 'string' ? req.body.comment.trim() : '';
  if (!clinicHeadReviewTransitions[action]) {
    return res.status(400).json({ success: false, message: 'Choose a valid report review action.' });
  }
  if (comment.length > 2000) {
    return res.status(400).json({ success: false, message: 'Review comments cannot exceed 2000 characters.' });
  }
  if (['returned', 'commented'].includes(action) && !comment) {
    return res.status(400).json({
      success: false,
      message: action === 'returned' ? 'Add a comment explaining why the report is being returned.' : 'Enter a comment.',
    });
  }

  try {
    const report = await prisma.clinicHeadReport.findUnique({ where: { id } });
    if (!report) return res.status(404).json({ success: false, message: 'Report not found.' });
    if (!clinicHeadReviewTransitions[action].has(report.status)) {
      return res.status(409).json({
        success: false,
        message: `A report with status "${report.status}" cannot be ${action.replace('_', ' ')}.`,
      });
    }

    const nextStatus = action === 'commented' ? report.status : action;
    const history = Array.isArray(report.reviewHistory) ? report.reviewHistory : [];
    const reviewHistory = [
      ...history,
      {
        action,
        status: nextStatus,
        ...serializeReportActor(req.user),
        comment,
        actedAt: new Date().toISOString(),
      },
    ];
    const updated = await prisma.clinicHeadReport.update({
      where: { id },
      data: {
        status: nextStatus,
        reviewHistory,
        ...(action === 'closed' ? { completedAt: new Date() } : {}),
      },
      include: clinicHeadReportInclude,
    });
    const [data] = await hydrateClinicHeadReports([updated]);
    return res.status(200).json({ success: true, message: 'Clinic report review updated.', data });
  } catch (error) {
    return sendReportError(res, error, 'Unable to update the clinic report.');
  }
};

const actionPlanPriorities = new Set(['low', 'normal', 'high', 'critical']);
const actionPlanStatuses = new Set(['open', 'in_progress', 'completed', 'closed']);

const normalizeActionPlan = (body = {}) => {
  const issue = typeof body.issue === 'string' ? body.issue.trim() : '';
  const responsiblePerson =
    typeof body.responsiblePerson === 'string' ? body.responsiblePerson.trim() : '';
  const solution = typeof body.solution === 'string' ? body.solution.trim() : '';
  const priority =
    typeof body.priority === 'string' && body.priority.trim()
      ? body.priority.trim().toLowerCase()
      : 'normal';
  const dueDate = body.dueDate;

  if (!issue || issue.length > 500) return { error: 'Enter an issue (maximum 500 characters).' };
  if (!responsiblePerson || responsiblePerson.length > 120) {
    return { error: 'Enter a responsible person (maximum 120 characters).' };
  }
  if (solution.length > 2000) return { error: 'Solution cannot exceed 2000 characters.' };
  if (!actionPlanPriorities.has(priority)) {
    return { error: 'Choose a valid action plan priority.' };
  }
  if (!isValidDateOnly(dueDate)) return { error: 'Choose a valid action plan due date.' };
  return {
    data: {
      issue,
      responsiblePerson,
      solution,
      priority,
      dueDate: new Date(`${dueDate}T00:00:00.000Z`).toISOString(),
      status: 'open',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
  };
};

export const addClinicHeadReportActionPlan = async (req, res) => {
  const id = typeof req.params?.id === 'string' ? req.params.id.trim() : '';
  if (!isValidRecordId(id)) {
    return res.status(400).json({ success: false, message: 'Report ID is invalid.' });
  }
  const normalized = normalizeActionPlan(req.body);
  if (normalized.error) return res.status(400).json({ success: false, message: normalized.error });

  try {
    const report = await prisma.clinicHeadReport.findUnique({ where: { id } });
    if (!report) return res.status(404).json({ success: false, message: 'Report not found.' });
    if (report.status === 'closed') {
      return res.status(409).json({ success: false, message: 'Cannot add actions to a closed report.' });
    }
    const actionPlans = Array.isArray(report.actionPlans) ? report.actionPlans : [];
    actionPlans.push({ id: randomUUID(), ...normalized.data });
    const updated = await prisma.clinicHeadReport.update({
      where: { id },
      data: { actionPlans },
      include: clinicHeadReportInclude,
    });
    const [data] = await hydrateClinicHeadReports([updated]);
    return res.status(201).json({ success: true, message: 'Action plan assigned.', data });
  } catch (error) {
    return sendReportError(res, error, 'Unable to assign the action plan.');
  }
};

export const updateClinicHeadReportActionPlan = async (req, res) => {
  const id = typeof req.params?.id === 'string' ? req.params.id.trim() : '';
  const actionId = typeof req.params?.actionId === 'string' ? req.params.actionId.trim() : '';
  if (!isValidRecordId(id) || !isValidRecordId(actionId)) {
    return res.status(400).json({ success: false, message: 'Report or action plan ID is invalid.' });
  }
  const status = typeof req.body?.status === 'string' ? req.body.status.trim() : '';
  if (!actionPlanStatuses.has(status)) {
    return res.status(400).json({ success: false, message: 'Choose a valid action plan status.' });
  }

  try {
    const report = await prisma.clinicHeadReport.findUnique({ where: { id } });
    if (!report) return res.status(404).json({ success: false, message: 'Report not found.' });
    if (report.status === 'closed') {
      return res.status(409).json({ success: false, message: 'Cannot update actions on a closed report.' });
    }
    const actionPlans = Array.isArray(report.actionPlans) ? report.actionPlans : [];
    const actionIndex = actionPlans.findIndex(
      (plan) => String(plan?.id ?? plan?._id ?? '') === actionId
    );
    if (actionIndex < 0) {
      return res.status(404).json({ success: false, message: 'Action plan not found.' });
    }
    actionPlans[actionIndex] = {
      ...actionPlans[actionIndex],
      status,
      updatedAt: new Date().toISOString(),
      ...(status === 'completed' || status === 'closed'
        ? { completedAt: new Date().toISOString() }
        : { completedAt: null }),
    };
    const updated = await prisma.clinicHeadReport.update({
      where: { id },
      data: { actionPlans },
      include: clinicHeadReportInclude,
    });
    const [data] = await hydrateClinicHeadReports([updated]);
    return res.status(200).json({ success: true, message: 'Action plan status updated.', data });
  } catch (error) {
    return sendReportError(res, error, 'Unable to update action plan status.');
  }
};

export const getDepartmentReports = async (req, res) => {
  const query = req.query || {};
  const startDate = typeof query.startDate === 'string' ? query.startDate : '';
  const endDate = typeof query.endDate === 'string' ? query.endDate : '';
  const range = parseDateRange(startDate, endDate);
  if (!range) {
    return res.status(400).json({ success: false, message: 'Choose a valid date range.' });
  }

  const filters = {};
  for (const [field, maxLength] of [
    ['department', 120],
    ['reportType', 120],
    ['status', 40],
    ['submittedBy', 128],
  ]) {
    const value = typeof query[field] === 'string' ? query[field].trim() : '';
    if (!value || ['All', 'All Departments', 'All Report Types', 'All Statuses', 'All Submitters'].includes(value)) {
      continue;
    }
    if (value.length > maxLength) {
      return res.status(400).json({ success: false, message: `Choose a valid ${field} filter.` });
    }
    if (field === 'submittedBy' && !isValidRecordId(value)) {
      return res.status(400).json({ success: false, message: 'Choose a valid submitter filter.' });
    }
    filters[field === 'submittedBy' ? 'submittedBy' : field] = value;
  }

  try {
    const [reports, configuredDepartments] = await Promise.all([
      prisma.clinicDepartmentReport.findMany({
        where: { ...filters, ...reportDateWhere(range) },
        include: reportUserInclude,
        orderBy: [{ reportDate: 'desc' }, { submittedAt: 'desc' }],
      }),
      prisma.department.findMany({
        where: { status: 'Active' },
        select: { name: true },
        orderBy: { name: 'asc' },
      }),
    ]);
    const data = await serializeDepartmentReports(reports);
    const departmentNames = [
      ...new Set([
        ...configuredDepartments.map(({ name }) => name).filter(Boolean),
        ...reports.map(({ department }) => department).filter(Boolean),
      ]),
    ].sort((a, b) => a.localeCompare(b));
    const reportTypes = [...new Set(reports.map(({ reportType }) => reportType).filter(Boolean))].sort();
    const submitterMap = new Map();
    for (const report of data) {
      if (report.submittedBy) submitterMap.set(report.submittedBy.id, report.submittedBy);
    }
    const summary = {
      total: data.length,
      needsReview: data.filter((report) => ['submitted', 'under_review', 'new'].includes(report.status)).length,
      reviewed: data.filter((report) => ['approved', 'rejected', 'reviewed'].includes(report.status)).length,
      approved: data.filter((report) => report.status === 'approved').length,
      returned: data.filter((report) => report.status === 'returned').length,
      departmentsReporting: new Set(data.map((report) => report.department)).size,
      reportTypes: new Set(data.map((report) => report.reportType)).size,
    };
    const comparisonByDepartment = new Map();
    for (const report of data) {
      const row = comparisonByDepartment.get(report.department) || {
        _id: report.department,
        reports: 0,
        patientsServed: 0,
        completedServices: 0,
        pendingCases: 0,
        staffAbsent: 0,
        supplyIssueReports: 0,
        incidentReports: 0,
      };
      row.reports += 1;
      row.patientsServed += Number(report.patientsServed || 0);
      row.completedServices += Number(report.completedServices || 0);
      row.pendingCases += Number(report.pendingCases || 0);
      row.staffAbsent += Number(report.staffAbsent || 0);
      if (/shortage|out of stock|unavailable|critical|urgent/i.test(report.medicineSupplyStatus || '')) {
        row.supplyIssueReports += 1;
      }
      if (String(report.problemsIncidents || '').trim()) row.incidentReports += 1;
      comparisonByDepartment.set(report.department, row);
    }

    return res.status(200).json({
      success: true,
      count: data.length,
      data: data.slice(0, 200),
      departments: departmentNames,
      reportTypes,
      submitters: [...submitterMap.values()].sort((a, b) => a.name.localeCompare(b.name)),
      summary,
      comparison: [...comparisonByDepartment.values()].sort(
        (a, b) => b.patientsServed - a.patientsServed || a._id.localeCompare(b._id)
      ),
    });
  } catch (error) {
    return sendReportError(res, error, 'Unable to load department reports.');
  }
};

export const getMyDepartmentReports = async (req, res) => {
  const actor = getReportActor(req);
  if (!isValidRecordId(actor.id)) {
    return res.status(401).json({ success: false, message: 'Sign in to view your department reports.' });
  }
  try {
    const reports = await prisma.clinicDepartmentReport.findMany({
      where: { submittedBy: actor.id },
      include: reportUserInclude,
      orderBy: [{ submittedAt: 'desc' }, { createdAt: 'desc' }],
    });
    const data = await serializeDepartmentReports(reports);
    return res.status(200).json({ success: true, count: data.length, data });
  } catch (error) {
    return sendReportError(res, error, 'Unable to load your department reports.');
  }
};

const departmentReviewActions = new Set([
  'under_review',
  'approved',
  'returned',
  'rejected',
  'commented',
]);

const departmentReviewTransitions = {
  under_review: new Set(['submitted', 'new']),
  approved: new Set(['under_review']),
  returned: new Set(['under_review']),
  rejected: new Set(['under_review']),
  commented: new Set(['submitted', 'new', 'under_review', 'approved', 'returned', 'rejected']),
};

export const markDepartmentReportReviewed = async (req, res) => {
  const id = typeof req.params?.id === 'string' ? req.params.id.trim() : '';
  if (!isValidRecordId(id)) {
    return res.status(400).json({ success: false, message: 'Report ID is invalid.' });
  }
  const action = typeof req.body?.action === 'string' ? req.body.action.trim() : '';
  const comment = typeof req.body?.comment === 'string' ? req.body.comment.trim() : '';
  if (!departmentReviewActions.has(action)) {
    return res.status(400).json({ success: false, message: 'Choose a valid report review action.' });
  }
  if (comment.length > 2000) {
    return res.status(400).json({ success: false, message: 'Review comments cannot exceed 2000 characters.' });
  }
  if (['returned', 'rejected', 'commented'].includes(action) && !comment) {
    return res.status(400).json({
      success: false,
      message: action === 'commented'
        ? 'Enter a comment.'
        : `Add a comment explaining why the report is being ${action}.`,
    });
  }
  const actor = getReportActor(req);
  if (!isValidRecordId(actor.id)) {
    return res.status(401).json({ success: false, message: 'Sign in to review this report.' });
  }

  try {
    const report = await prisma.clinicDepartmentReport.findUnique({ where: { id } });
    if (!report) return res.status(404).json({ success: false, message: 'Report not found.' });
    if (!departmentReviewTransitions[action].has(report.status)) {
      return res.status(409).json({
        success: false,
        message: `A report with status "${report.status}" cannot be ${action.replace('_', ' ')}.`,
      });
    }
    const status = action === 'commented' ? report.status : action;
    const reviewHistory = [
      ...(Array.isArray(report.reviewHistory) ? report.reviewHistory : []),
      {
        action,
        status,
        ...serializeReportActor(req.user),
        comment,
        actedAt: new Date().toISOString(),
      },
    ];
    const updated = await prisma.clinicDepartmentReport.update({
      where: { id },
      data: {
        status,
        reviewHistory,
        reviewedBy: actor.id,
        reviewedAt: new Date(),
      },
      include: reportUserInclude,
    });
    const [data] = await serializeDepartmentReports([updated]);
    emitDepartmentReportUpdate(req, 'clinic:department-report-updated', updated.id);
    return res.status(200).json({ success: true, message: 'Department report review updated.', data });
  } catch (error) {
    return sendReportError(res, error, 'Unable to update the department report review.');
  }
};

export const submitDepartmentReport = async (req, res) => {
  const actor = getReportActor(req);
  if (!isValidRecordId(actor.id)) {
    return res.status(401).json({ success: false, message: 'Sign in to submit a department report.' });
  }
  if (!actor.department) {
    return res.status(400).json({ success: false, message: 'Your account is not assigned to a department.' });
  }
  const status = typeof req.body?.status === 'string' ? req.body.status.trim() : 'submitted';
  if (!['draft', 'submitted'].includes(status)) {
    return res.status(400).json({ success: false, message: 'Choose draft or submitted as the report status.' });
  }
  const normalized = normalizeDepartmentReport(req.body || {}, { draft: status === 'draft' });
  if (normalized.error) return res.status(400).json({ success: false, message: normalized.error });

  try {
    const now = new Date();
    const created = await prisma.clinicDepartmentReport.create({
      data: {
        ...normalized.data,
        department: actor.department,
        submittedBy: actor.id,
        submittedAt: now,
        status,
        deliveryStatus: '',
        reviewHistory: [
          {
            action: status === 'draft' ? 'draft_saved' : 'submitted',
            status,
            ...serializeReportActor(req.user),
            comment: '',
            actedAt: now.toISOString(),
          },
        ],
      },
      include: reportUserInclude,
    });
    let warning = '';
    if (status === 'submitted') {
      try {
        await notifyClinicHeads({
          batchId: `department-report-submitted:${created.id}`,
          title: 'Department report submitted',
          message: `${actor.department} submitted a ${created.reportType}.`,
          targetPath: '/clinic-head/department-reports',
          priority: 'high',
          notificationType: 'clinic_workflow',
        });
        emitDepartmentReportUpdate(req, 'clinic:department-report-submitted', created.id);
      } catch (notificationError) {
        console.error('Department report was saved, but notification failed:', notificationError);
        warning = 'The report was saved, but the Clinic Head notification could not be sent.';
      }
    }
    const [data] = await serializeDepartmentReports([created]);
    return res.status(201).json({
      success: true,
      message: status === 'draft' ? 'Draft saved.' : 'Report submitted for Clinic Head review.',
      ...(warning ? { warning } : {}),
      data,
    });
  } catch (error) {
    return sendReportError(res, error, 'Unable to save department report.');
  }
};

export const resubmitDepartmentReport = async (req, res) => {
  const id = typeof req.params?.id === 'string' ? req.params.id.trim() : '';
  if (!isValidRecordId(id)) {
    return res.status(400).json({ success: false, message: 'Report ID is invalid.' });
  }
  const actor = getReportActor(req);
  if (!isValidRecordId(actor.id)) {
    return res.status(401).json({ success: false, message: 'Sign in to update this department report.' });
  }
  const status = typeof req.body?.status === 'string' ? req.body.status.trim() : 'submitted';
  if (!['draft', 'submitted'].includes(status)) {
    return res.status(400).json({ success: false, message: 'Choose draft or submitted as the report status.' });
  }
  const normalized = normalizeDepartmentReport(req.body || {}, { draft: status === 'draft' });
  if (normalized.error) return res.status(400).json({ success: false, message: normalized.error });

  try {
    const report = await prisma.clinicDepartmentReport.findUnique({ where: { id } });
    if (!report) return res.status(404).json({ success: false, message: 'Report not found.' });
    if (report.submittedBy !== actor.id) {
      return res.status(403).json({ success: false, message: 'You can only update your own department reports.' });
    }
    if (!['draft', 'returned'].includes(report.status)) {
      return res.status(409).json({
        success: false,
        message: 'Only draft or returned reports can be edited and resubmitted.',
      });
    }
    const now = new Date();
    const reviewHistory = [
      ...(Array.isArray(report.reviewHistory) ? report.reviewHistory : []),
      {
        action: status === 'draft' ? 'draft_saved' : 'resubmitted',
        status,
        ...serializeReportActor(req.user),
        comment: '',
        actedAt: now.toISOString(),
      },
    ];
    const updated = await prisma.clinicDepartmentReport.update({
      where: { id },
      data: {
        ...normalized.data,
        status,
        submittedAt: status === 'submitted' ? now : report.submittedAt,
        reviewedBy: null,
        reviewedAt: null,
        reviewHistory,
      },
      include: reportUserInclude,
    });
    let warning = '';
    if (status === 'submitted') {
      try {
        await notifyClinicHeads({
          batchId: `department-report-resubmitted:${updated.id}:${now.getTime()}`,
          title: 'Department report resubmitted',
          message: `${updated.department} resubmitted a ${updated.reportType}.`,
          targetPath: '/clinic-head/department-reports',
          priority: 'high',
          notificationType: 'clinic_workflow',
        });
        emitDepartmentReportUpdate(req, 'clinic:department-report-submitted', updated.id);
      } catch (notificationError) {
        console.error('Department report was resubmitted, but notification failed:', notificationError);
        warning = 'The report was saved, but the Clinic Head notification could not be sent.';
      }
    }
    const [data] = await serializeDepartmentReports([updated]);
    return res.status(200).json({
      success: true,
      message: status === 'draft' ? 'Draft saved.' : 'Report submitted for Clinic Head review.',
      ...(warning ? { warning } : {}),
      data,
    });
  } catch (error) {
    return sendReportError(res, error, 'Unable to update department report.');
  }
};

const departmentReportStatuses = [
  'draft',
  'submitted',
  'under_review',
  'approved',
  'returned',
  'rejected',
  'new',
  'reviewed',
];
const reportCountFields = [
  'patientsServed',
  'completedServices',
  'staffPresent',
  'staffAbsent',
  'pendingCases',
];
const reportTextFields = [
  'problemsIncidents',
  'medicineSupplyStatus',
  'additionalNotes',
  'content',
];

const isValidDateOnly = (value) => {
  if (typeof value !== 'string' || !datePattern.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};

const normalizeDepartmentReport = (body = {}, { draft = false } = {}) => {
  const reportType = typeof body.reportType === 'string' ? body.reportType.trim() : '';
  const title = typeof body.title === 'string' ? body.title.trim() : '';
  const periodType = body.periodType || 'daily';

  if (!reportType || reportType.length > 120 || !title || title.length > 180) {
    return { error: 'Enter a report type and a title (maximum 180 characters).' };
  }
  if (!['daily', 'weekly', 'monthly'].includes(periodType)) {
    return { error: 'Choose a daily, weekly, or monthly reporting period.' };
  }
  if (!draft && !isValidDateOnly(body.reportDate)) {
    return { error: 'Choose a valid report date.' };
  }
  if (body.reportDate && !isValidDateOnly(body.reportDate)) {
    return { error: 'Choose a valid report date.' };
  }

  const data = {
    reportType,
    title,
    periodType,
    reportDate: body.reportDate ? new Date(`${body.reportDate}T00:00:00.000Z`) : null,
    periodStart: null,
    periodEnd: null,
  };

  for (const [field, input] of [
    ['periodStart', body.periodStart],
    ['periodEnd', body.periodEnd],
  ]) {
    if (input) {
      if (!isValidDateOnly(input)) {
        return { error: `Choose a valid ${field}.` };
      }
      data[field] = new Date(`${input}T00:00:00.000Z`);
    }
  }

  if (data.periodStart && data.periodEnd && data.periodStart > data.periodEnd) {
    return { error: 'Period start date must be on or before period end date.' };
  }

  for (const field of reportCountFields) {
    if (body[field] === undefined || body[field] === null || body[field] === '') {
      data[field] = null;
    } else {
      const parsedCount = Number(body[field]);
      if (!Number.isInteger(parsedCount) || parsedCount < 0) {
        return { error: `${field} must be a non-negative whole number.` };
      }
      data[field] = parsedCount;
    }
  }

  for (const field of reportTextFields) {
    if (body[field] !== undefined && body[field] !== null) {
      if (typeof body[field] !== 'string') {
        return { error: `${field} must be a text value.` };
      }
      data[field] = body[field].trim().slice(0, 4000);
    } else {
      data[field] = '';
    }
  }

  return { data };
};

export {
  isValidRecordId,
  hydrateClinicHeadReports,
  serializeReportActor,
  parseDateRange,
  normalizeDepartmentReport,
  departmentReportStatuses,
  notifyClinicHeads,
};
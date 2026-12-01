import prisma from '../db/db.js';
import {
  decidePendingMedicalCertificate,
  formatMedicalCertificate
} from '../module/clinichead.js';
import { notifyClinicHeads as createClinicHeadAlert } from '../utils/clinicHeadAlert.js';

const requestTypes = ['leave_request', 'staff_leave', 'purchase_request', 'referral', 'medical_certificate'];
const statuses = ['pending', 'approved', 'rejected', 'returned'];
const leaveRequestTypes = ['leave_request', 'staff_leave'];
const staffRoleMap = {
  Doctor: 'Doctor',
  Nurse: 'Nurse',
  Lab: 'Lab',
  'Lab Technician': 'Lab',
  Pharmacy: 'Pharmacy',
  Pharmacist: 'Pharmacy',
  Registration: 'Registration',
  Receptionist: 'Registration',
};

const normalizeIdentity = (value) => String(value || '').trim().toLowerCase();
const isValidRecordId = (value) =>
  typeof value === 'string' && value.trim().length > 0 && value.trim().length <= 128;

const getRecordId = (record) => record?.id ?? record?._id;

const formatApprovalRecord = (record) => {
  if (!record) return null;
  const id = String(getRecordId(record));
  return {
    ...record,
    id,
    _id: id,
    requesterUserId: record.requesterUser ?? record.requesterUserId ?? null,
  };
};

const getCurrentUserId = (user) => String(user?.id ?? user?._id ?? '');

const formatNotification = (notification) => {
  if (!notification) return null;
  const id = String(notification.id);
  return { ...notification, id, _id: id };
};

const getTodayRange = () => {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en', {
      timeZone: 'Africa/Addis_Ababa',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
      .formatToParts(new Date())
      .map(({ type, value }) => [type, value])
  );
  const start = new Date(
    Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day)) - 3 * 60 * 60 * 1000
  );
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 1);
  return { start, end };
};

const parseClinicDate = (value, endOfDay = false) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split('-').map(Number);
  const timestamp = Date.UTC(year, month - 1, day) - 3 * 60 * 60 * 1000;
  return new Date(timestamp + (endOfDay ? 24 * 60 * 60 * 1000 - 1 : 0));
};

const matchesApprovalQuery = (request, queryParams) => {
  const {
    status = 'pending',
    type = 'all',
    search = '',
    department = '',
    startDate = '',
    endDate = '',
  } = queryParams;

  if (status !== 'all' && request.status !== status) {
    return false;
  }

  if (type !== 'all') {
    if (type === 'leave_request') {
      if (!leaveRequestTypes.includes(request.requestType)) return false;
    } else if (request.requestType !== type) {
      return false;
    }
  }

  if (department) {
    const deptNeedle = String(department).trim().toLowerCase();
    const reqDept = String(request.department || '').toLowerCase();
    const reqPurchDept = String(request.purchase?.requesterDepartment || '').toLowerCase();
    if (!reqDept.includes(deptNeedle) && !reqPurchDept.includes(deptNeedle)) {
      return false;
    }
  }

  if (search) {
    const needle = String(search).trim().toLowerCase();
    const fields = [request.applicantName, request.applicantId, request.requestNumber].map((v) =>
      String(v || '').toLowerCase()
    );
    if (!fields.some((v) => v.includes(needle))) {
      return false;
    }
  }

  if (startDate || endDate) {
    const start = startDate ? parseClinicDate(startDate) : null;
    const end = endDate ? parseClinicDate(endDate, true) : null;
    if (type === 'leave_request') {
      const leaveStart = request.leave?.startDate ? new Date(request.leave.startDate) : null;
      const leaveEnd = request.leave?.endDate ? new Date(request.leave.endDate) : null;
      if (start && (!leaveEnd || Number.isNaN(leaveEnd.getTime()) || leaveEnd < start)) return false;
      if (end && (!leaveStart || Number.isNaN(leaveStart.getTime()) || leaveStart > end)) return false;
    } else {
      const createdAt = request.createdAt ? new Date(request.createdAt) : null;
      if (!createdAt || Number.isNaN(createdAt.getTime())) return false;
      if (start && createdAt < start) return false;
      if (end && createdAt > end) return false;
    }
  }

  return true;
};

const getLeaveApplicantProfiles = async (requests) => {
  const identifiers = [
    ...new Set(requests.map((request) => String(request.applicantId || '').trim()).filter(Boolean)),
  ];
  const lowerIdentifiers = new Set(identifiers.map((id) => id.toLowerCase()));

  const [allUsers, allStaff] = await Promise.all([
    identifiers.length
      ? prisma.user.findMany({
          select: {
            id: true,
            name: true,
            employeeId: true,
            username: true,
            email: true,
            position: true,
            role: true,
            activeRole: true,
            department: true,
          },
        })
      : Promise.resolve([]),
    prisma.staff.findMany({
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        department: true,
        status: true,
      },
    }),
  ]);

  const users = allUsers.filter((user) => {
    const candidates = [user.id, user.employeeId, user.username, user.email]
      .filter(Boolean)
      .map((v) => String(v).toLowerCase());
    return candidates.some((c) => lowerIdentifiers.has(c));
  });

  const applicantNamesLower = new Set(
    requests.map((request) => normalizeIdentity(request.applicantName)).filter(Boolean)
  );
  const staffIdentitiesLower = new Set([
    ...users.map((user) => normalizeIdentity(user.email)).filter(Boolean),
    ...requests
      .map((request) => normalizeIdentity(request.applicantId))
      .filter((identity) => identity.includes('@')),
  ]);

  const staffMembers = allStaff.filter((staff) => {
    const emailMatch = staff.email && staffIdentitiesLower.has(normalizeIdentity(staff.email));
    const nameMatch = staff.name && applicantNamesLower.has(normalizeIdentity(staff.name));
    return emailMatch || nameMatch;
  });

  const usersByIdentity = new Map();
  for (const user of users) {
    for (const identity of [user.employeeId, user.username, user.email, user.id]) {
      if (identity) usersByIdentity.set(normalizeIdentity(identity), user);
    }
  }

  const staffByEmail = new Map(
    staffMembers.filter((s) => s.email).map((staff) => [normalizeIdentity(staff.email), staff])
  );

  return new Map(
    requests.map((request) => {
      const reqId = String(getRecordId(request));
      const user = usersByIdentity.get(normalizeIdentity(request.applicantId));
      const staff =
        (user?.email && staffByEmail.get(normalizeIdentity(user.email))) ||
        staffByEmail.get(normalizeIdentity(request.applicantId)) ||
        staffMembers.find(
          (member) =>
            normalizeIdentity(member.name) === normalizeIdentity(request.applicantName) &&
            (!request.department ||
              normalizeIdentity(member.department) === normalizeIdentity(request.department))
        );
      const userRoles = [user?.position, user?.activeRole, user?.role]
        .map((userRole) => staffRoleMap[userRole])
        .filter(Boolean);

      return [
        reqId,
        {
          role: staff?.role || userRoles[0] || 'Staff role not recorded',
          department: staff?.department || user?.department || request.department || '',
          staffId: staff?.id ? String(staff.id) : '',
        },
      ];
    })
  );
};

const getDepartmentLeaveCoverage = async (request, conflicts, applicantProfiles) => {
  const reqId = String(getRecordId(request));
  const applicantProfile = applicantProfiles.get(reqId);
  const department = applicantProfile?.department || request.department;
  if (!department) return null;

  const deptLower = String(department).trim().toLowerCase();
  const [allStaff, allUsers] = await Promise.all([
    prisma.staff.findMany({
      select: { id: true, name: true, email: true, role: true, department: true, status: true },
    }),
    prisma.user.findMany({
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        activeRole: true,
        roles: true,
        position: true,
        department: true,
        status: true,
      },
    }),
  ]);

  let staffMembers = allStaff.filter(
    (s) =>
      String(s.department || '').trim().toLowerCase() === deptLower &&
      !['Inactive', 'On Leave'].includes(s.status)
  );

  if (!staffMembers.length) {
    const allowedRolesSet = new Set(Object.keys(staffRoleMap).map((r) => r.toLowerCase()));
    staffMembers = allUsers
      .filter(
        (u) =>
          String(u.department || '').trim().toLowerCase() === deptLower &&
          !['Inactive', 'On Leave'].includes(u.status)
      )
      .map((user) => {
        const rolesArr = Array.isArray(user.roles) ? user.roles : [];
        const matchedRole = [user.activeRole, user.role, ...rolesArr, user.position]
          .map((userRole) => {
            if (!userRole) return null;
            if (staffRoleMap[userRole]) return staffRoleMap[userRole];
            const foundKey = Object.keys(staffRoleMap).find(
              (k) => k.toLowerCase() === String(userRole).toLowerCase()
            );
            return foundKey ? staffRoleMap[foundKey] : null;
          })
          .find((r) => r && allowedRolesSet.has(r.toLowerCase()));
        return { ...user, role: matchedRole };
      })
      .filter((staff) => staff.role);
  }

  const role = staffRoleMap[applicantProfile?.role] || applicantProfile?.role;
  const roleStaff =
    role && role !== 'Staff role not recorded'
      ? staffMembers.filter((staff) => staff.role === role)
      : staffMembers;

  const relevantConflicts = conflicts.filter((conflict) => {
    if (!role || role === 'Staff role not recorded') return true;
    const conflictRole = applicantProfiles.get(String(getRecordId(conflict)))?.role;
    return !conflictRole || conflictRole === 'Staff role not recorded' || conflictRole === role;
  });

  const currentRequestIsLeave = ['pending', 'approved'].includes(request.status);
  const plannedLeaves = currentRequestIsLeave ? [request, ...relevantConflicts] : relevantConflicts;
  const unavailableStaff = new Set(
    plannedLeaves.map(
      (conflict) =>
        applicantProfiles.get(String(getRecordId(conflict)))?.staffId ||
        normalizeIdentity(conflict.applicantId) ||
        String(getRecordId(conflict))
    )
  );

  return {
    department,
    role: role || 'All roles',
    activeStaff: roleStaff.length,
    overlappingLeaveRequests: relevantConflicts.length,
    plannedLeaveCount: plannedLeaves.length,
    estimatedAvailableStaff: Math.max(0, roleStaff.length - unavailableStaff.size),
    staffDirectoryAvailable: roleStaff.length > 0,
  };
};

const notifyClinicHeads = async (request, title, message) => {
  const reqId = String(getRecordId(request));
  const updatedMs =
    request.updatedAt instanceof Date
      ? request.updatedAt.getTime()
      : request.updatedAt
        ? new Date(request.updatedAt).getTime()
        : Date.now();

  await createClinicHeadAlert({
    batchId: `approval-request:${reqId}:${updatedMs}`,
    request: reqId,
    title,
    message,
    targetPath: `/clinic-head/approvals?requestId=${reqId}&requestType=${encodeURIComponent(request.requestType)}&recordSource=approval`,
    notificationType: 'clinic_workflow',
    priority: request.priority === 'urgent' ? 'urgent' : 'high',
  });
};

export const getApprovalRequests = async (req, res) => {
  const {
    status = 'pending',
    type = 'all',
    search = '',
    department = '',
    startDate = '',
    endDate = '',
  } = req.query || {};

  if (status !== 'all' && !statuses.includes(status)) {
    return res.status(400).json({ success: false, message: 'Invalid status filter.' });
  }
  if (type !== 'all' && !requestTypes.includes(type)) {
    return res.status(400).json({ success: false, message: 'Invalid request type filter.' });
  }
  const start = startDate ? parseClinicDate(startDate) : null;
  const end = endDate ? parseClinicDate(endDate, true) : null;
  if ((startDate && !start) || (endDate && !end)) {
    return res.status(400).json({ success: false, message: 'Invalid date filter.' });
  }

  try {
    const { start: todayStart, end: todayEnd } = getTodayRange();
    const includeLegacyCertificates = type === 'medical_certificate' && !department;

    const legacyWhere = {};
    if (status !== 'all') legacyWhere.status = status;
    if (start || end) {
      legacyWhere.requestDate = {
        ...(start ? { gte: start } : {}),
        ...(end ? { lte: end } : {}),
      };
    }
    if (search) {
      const s = String(search).trim();
      legacyWhere.OR = [
        { studentName: { contains: s, mode: 'insensitive' } },
        { studentId: { contains: s, mode: 'insensitive' } },
      ];
    }

    const [
      rawApprovalRequests,
      legacyCertificates,
      legacyPending,
      legacyApprovedToday,
      legacyRejectedToday,
    ] = await Promise.all([
      prisma.clinicApproval.findMany({
        orderBy: [{ priority: 'desc' }, { createdAt: 'desc' }],
        take: 1000,
      }),
      includeLegacyCertificates
        ? prisma.medicalCertificate.findMany({
            where: legacyWhere,
            orderBy: { requestDate: 'desc' },
            take: 200,
          }).then((rows) => rows.map(formatMedicalCertificate))
        : Promise.resolve([]),
      prisma.medicalCertificate.count({ where: { status: 'pending' } }),
      prisma.medicalCertificate.count({
        where: { status: 'approved', updatedAt: { gte: todayStart, lt: todayEnd } },
      }),
      prisma.medicalCertificate.count({
        where: { status: 'rejected', updatedAt: { gte: todayStart, lt: todayEnd } },
      }),
    ]);

    const normalizedRequests = rawApprovalRequests.map(formatApprovalRecord);
    const filteredRequests = normalizedRequests.filter((r) => matchesApprovalQuery(r, req.query));

    const pending =
      normalizedRequests.filter((r) => r.status === 'pending').length + legacyPending;
    const approvedToday =
      normalizedRequests.filter((r) => {
        if (r.status !== 'approved' || !r.updatedAt) return false;
        const dt = new Date(r.updatedAt);
        return dt >= todayStart && dt < todayEnd;
      }).length + legacyApprovedToday;
    const rejectedToday =
      normalizedRequests.filter((r) => {
        if (r.status !== 'rejected' || !r.updatedAt) return false;
        const dt = new Date(r.updatedAt);
        return dt >= todayStart && dt < todayEnd;
      }).length + legacyRejectedToday;
    const urgentRequests = normalizedRequests.filter(
      (r) => r.status === 'pending' && r.priority === 'urgent'
    ).length;

    const departmentSet = new Set(
      normalizedRequests.map((r) => r.department).filter((d) => typeof d === 'string' && d.trim())
    );

    const leaveRequests = filteredRequests.filter((request) =>
      leaveRequestTypes.includes(request.requestType)
    );
    const leaveApplicantProfiles = await getLeaveApplicantProfiles(leaveRequests);

    const allRequests = [
      ...filteredRequests.map((request) => ({
        ...request,
        ...(leaveApplicantProfiles.has(String(request.id))
          ? { staffRole: leaveApplicantProfiles.get(String(request.id)).role }
          : {}),
        recordSource: 'approval',
      })),
      ...legacyCertificates.map((certificate) => ({
        id: certificate._id,
        _id: certificate._id,
        requestType: 'medical_certificate',
        applicantName: certificate.studentName,
        applicantId: certificate.studentId,
        applicantRole: 'student',
        requestedByDoctor: certificate.doctorName,
        reason: certificate.reason,
        approvedBy: certificate.approvedBy || '',
        approvedAt: certificate.approvedAt || null,
        certificate: { certificateType: 'Medical certificate' },
        status: certificate.status,
        priority: 'normal',
        createdAt: certificate.requestDate,
        decisionHistory: certificate.reviewHistory || [],
        recordSource: 'legacy-certificate',
      })),
    ]
      .sort((left, right) => new Date(right.createdAt) - new Date(left.createdAt))
      .slice(0, 200);

    let responseSummary = { pending, approvedToday, rejectedToday, urgentRequests };
    if (type === 'purchase_request') {
      const deptNeedle = department ? String(department).trim().toLowerCase() : '';
      const purchaseRequests = normalizedRequests.filter((r) => {
        if (r.requestType !== 'purchase_request') return false;
        if (!deptNeedle) return true;
        return String(r.department || '').toLowerCase() === deptNeedle;
      });

      responseSummary = {
        pending: purchaseRequests.filter((r) => r.status === 'pending').length,
        approvedToday: purchaseRequests.filter((r) => {
          if (r.status !== 'approved' || !r.updatedAt) return false;
          const dt = new Date(r.updatedAt);
          return dt >= todayStart && dt < todayEnd;
        }).length,
        rejectedToday: purchaseRequests.filter((r) => {
          if (r.status !== 'rejected' || !r.updatedAt) return false;
          const dt = new Date(r.updatedAt);
          return dt >= todayStart && dt < todayEnd;
        }).length,
        urgentRequests: purchaseRequests.filter(
          (r) => r.status === 'pending' && r.priority === 'urgent'
        ).length,
      };
    }

    return res.status(200).json({
      success: true,
      count: allRequests.length,
      data: allRequests,
      summary: responseSummary,
      departments: [...departmentSet].sort((left, right) => left.localeCompare(right)),
    });
  } catch (error) {
    console.error('Failed to load approval requests:', error);
    return res.status(500).json({ success: false, message: 'Unable to load approval requests.' });
  }
};

export const getMyDepartmentRequests = async (req, res) => {
  const requestedType = typeof req.query?.type === 'string' ? req.query.type : 'purchase';
  const allowedTypesMap = {
    purchase: ['purchase_request'],
    leave: ['leave_request', 'staff_leave'],
    all: ['purchase_request', 'leave_request', 'staff_leave'],
  };
  if (!allowedTypesMap[requestedType]) {
    return res
      .status(400)
      .json({ success: false, message: 'Choose purchase, leave, or all request types.' });
  }

  try {
    const currentUserId = String(req.user?.id ?? req.user?._id ?? '');
    const requests = await prisma.clinicApproval.findMany({
      where: {
        requestType: { in: allowedTypesMap[requestedType] },
        requesterUser: currentUserId,
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });

    const formatted = requests.map(formatApprovalRecord);
    return res.status(200).json({ success: true, count: formatted.length, data: formatted });
  } catch (error) {
    console.error('Failed to load staff requests:', error);
    return res.status(500).json({ success: false, message: 'Unable to load your requests.' });
  }
};

export const createApprovalRequest = async (req, res) => {
  const body = req.body || {};
  const userId = getCurrentUserId(req.user);
  const applicantName =
    typeof body.applicantName === 'string' && body.applicantName.trim()
      ? body.applicantName.trim()
      : String(req.user?.name || '').trim();
  const applicantId =
    typeof body.applicantId === 'string' && body.applicantId.trim()
      ? body.applicantId.trim()
      : String(req.user?.employeeId || req.user?.username || userId).trim();
  const applicantRole =
    typeof body.applicantRole === 'string' && body.applicantRole.trim()
      ? body.applicantRole.trim()
      : String(req.user?.activeRole || req.user?.role || 'staff');
  const reason = typeof body.reason === 'string' ? body.reason.trim() : '';

  if (
    !requestTypes.includes(body.requestType) ||
    !userId ||
    !applicantName ||
    !applicantId ||
    !applicantRole ||
    !reason
  ) {
    return res.status(400).json({
      success: false,
      message: 'Provide a valid request type, applicant identity, and reason.',
    });
  }

  const jsonFields = ['leave', 'purchase', 'referral', 'certificate'];
  if (
    jsonFields.some(
      (field) =>
        body[field] !== undefined &&
        body[field] !== null &&
        (typeof body[field] !== 'object' || Array.isArray(body[field]))
    )
  ) {
    return res.status(400).json({
      success: false,
      message: 'Request details must be valid objects.',
    });
  }

  try {
    const request = await prisma.clinicApproval.create({
      data: {
        requestType: body.requestType,
        requestNumber: typeof body.requestNumber === 'string' ? body.requestNumber.trim() : '',
        requesterUser: userId,
        applicantName,
        applicantId,
        applicantRole,
        department:
          typeof body.department === 'string' ? body.department.trim() : req.user?.department || '',
        requestedByDoctor:
          typeof body.requestedByDoctor === 'string' ? body.requestedByDoctor.trim() : '',
        reason,
        duration: typeof body.duration === 'string' ? body.duration.trim() : '',
        targetHospital:
          typeof body.targetHospital === 'string' ? body.targetHospital.trim() : '',
        attachmentUrl: typeof body.attachmentUrl === 'string' ? body.attachmentUrl.trim() : '',
        priority: typeof body.priority === 'string' ? body.priority.trim() : 'normal',
        ...Object.fromEntries(
          jsonFields
            .filter((field) => body[field] !== undefined)
            .map((field) => [field, body[field]])
        ),
      },
    });

    let warning = '';
    try {
      await notifyClinicHeads(
        request,
        'New approval request',
        `${request.requestType.replaceAll('_', ' ')} from ${request.applicantName} is awaiting review.`
      );
    } catch (notificationError) {
      console.error('Approval request saved, but Clinic Head notification failed:', notificationError);
      warning = 'Request saved, but the Clinic Head notification could not be created.';
    }

    return res.status(201).json({
      success: true,
      ...(warning ? { warning } : {}),
      data: formatApprovalRecord(request),
    });
  } catch (error) {
    console.error('Failed to create approval request:', error);
    return res.status(500).json({ success: false, message: 'Unable to create approval request.' });
  }
};

export const getMyNotifications = async (req, res) => {
  const recipient = getCurrentUserId(req.user);
  if (!recipient) {
    return res.status(401).json({ success: false, message: 'Authentication is required.' });
  }

  try {
    const notifications = await prisma.clinicNotification.findMany({
      where: { recipient, dismissedAt: null },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    const data = notifications.map(formatNotification);
    return res.status(200).json({ success: true, count: data.length, data });
  } catch (error) {
    console.error('Failed to load approval notifications:', error);
    return res.status(500).json({ success: false, message: 'Unable to load notifications.' });
  }
};

export const markNotificationRead = async (req, res) => {
  const id = typeof req.params?.id === 'string' ? req.params.id.trim() : '';
  const recipient = getCurrentUserId(req.user);
  if (!isValidRecordId(id)) {
    return res.status(400).json({ success: false, message: 'Invalid notification ID.' });
  }

  try {
    const updated = await prisma.clinicNotification.updateMany({
      where: { id, recipient },
      data: { readAt: new Date() },
    });
    if (!updated.count) {
      return res.status(404).json({ success: false, message: 'Notification not found.' });
    }
    const notification = await prisma.clinicNotification.findUnique({ where: { id } });
    return res.status(200).json({ success: true, data: formatNotification(notification) });
  } catch (error) {
    console.error('Failed to mark approval notification as read:', error);
    return res.status(500).json({ success: false, message: 'Unable to update notification.' });
  }
};

export const dismissNotification = async (req, res) => {
  const id = typeof req.params?.id === 'string' ? req.params.id.trim() : '';
  const recipient = getCurrentUserId(req.user);
  if (!isValidRecordId(id)) {
    return res.status(400).json({ success: false, message: 'Invalid notification ID.' });
  }

  try {
    const updated = await prisma.clinicNotification.updateMany({
      where: { id, recipient },
      data: { dismissedAt: new Date(), dismissedBy: recipient },
    });
    if (!updated.count) {
      return res.status(404).json({ success: false, message: 'Notification not found.' });
    }
    const notification = await prisma.clinicNotification.findUnique({ where: { id } });
    return res.status(200).json({ success: true, data: formatNotification(notification) });
  } catch (error) {
    console.error('Failed to dismiss approval notification:', error);
    return res.status(500).json({ success: false, message: 'Unable to dismiss notification.' });
  }
};

export const getApprovalRequestDetails = async (req, res) => {
  const rawId = typeof req.params?.id === 'string' ? req.params.id.trim() : '';
  if (!isValidRecordId(rawId)) {
    return res.status(400).json({ success: false, message: 'Invalid approval request ID.' });
  }

  try {
    if (req.query?.source === 'legacy-certificate') {
      const certificateRow = await prisma.medicalCertificate.findUnique({ where: { id: rawId } });
      const certificate = formatMedicalCertificate(certificateRow);
      if (!certificate) {
        return res.status(404).json({ success: false, message: 'Medical certificate not found.' });
      }
      return res.status(200).json({
        success: true,
        data: {
          request: {
            ...certificate,
            id: certificate._id,
            requestType: 'medical_certificate',
            applicantName: certificate.studentName,
            applicantId: certificate.studentId,
            applicantRole: 'student',
            requestedByDoctor: certificate.doctorName,
            approvedBy: certificate.approvedBy || '',
            approvedAt: certificate.approvedAt || null,
            certificate: { certificateType: 'Medical certificate' },
            createdAt: certificate.requestDate,
            decisionHistory: certificate.reviewHistory || [],
            recordSource: 'legacy-certificate',
          },
          departmentConflicts: [],
          currentStock: null,
        },
      });
    }

    const foundRequest = await prisma.clinicApproval.findUnique({ where: { id: rawId } });
    if (!foundRequest) {
      return res.status(404).json({ success: false, message: 'Approval request not found.' });
    }

    const request = formatApprovalRecord(foundRequest);
    const details = { request, departmentConflicts: [], currentStock: null };

    if (
      leaveRequestTypes.includes(request.requestType) &&
      request.leave?.startDate &&
      request.leave?.endDate &&
      request.department
    ) {
      const reqStart = new Date(request.leave.startDate);
      const reqEnd = new Date(request.leave.endDate);
      const deptCandidates = await prisma.clinicApproval.findMany({
        where: {
          NOT: { id: request.id },
          department: request.department,
        },
      });

      details.departmentConflicts = deptCandidates
        .map(formatApprovalRecord)
        .filter((candidate) => {
          if (!leaveRequestTypes.includes(candidate.requestType)) return false;
          if (!['pending', 'approved'].includes(candidate.status)) return false;
          if (!candidate.leave?.startDate || !candidate.leave?.endDate) return false;
          const cStart = new Date(candidate.leave.startDate);
          const cEnd = new Date(candidate.leave.endDate);
          return cStart <= reqEnd && cEnd >= reqStart;
        });

      const profiles = await getLeaveApplicantProfiles([request, ...details.departmentConflicts]);
      details.staffRole = profiles.get(String(request.id))?.role || 'Staff role not recorded';
      details.staffCoverage = await getDepartmentLeaveCoverage(
        request,
        details.departmentConflicts,
        profiles
      );
    }

    if (request.requestType === 'purchase_request' && request.purchase?.itemName) {
      const needle = String(request.purchase.itemName).trim().toLowerCase();
      const inventoryItems = await prisma.clinicInventory.findMany({
        select: { id: true, itemName: true, quantity: true, unit: true, reorderLevel: true },
      });
      const matched = inventoryItems.find(
        (item) => String(item.itemName || '').trim().toLowerCase() === needle
      );
      details.currentStock = matched ? { ...matched, _id: matched.id } : null;
    }

    return res.status(200).json({ success: true, data: details });
  } catch (error) {
    console.error('Failed to load approval request details:', error);
    return res.status(500).json({ success: false, message: 'Unable to load request details.' });
  }
};

const createDecisionNotifications = async (request, status) => {
  const reqId = String(getRecordId(request));
  const reason =
    status === 'rejected' && request.rejectionReason
      ? ` Reason: ${request.rejectionReason}`
      : '';
  const message = `Your ${String(request.requestType || '').replaceAll('_', ' ')} request ${status}.${reason}`;
  const recipients = request.requesterUserId ? [String(request.requesterUserId)] : [];

  if (!request.requesterUserId && request.applicantId) {
    const appIdLower = String(request.applicantId).trim().toLowerCase();
    const users = await prisma.user.findMany({
      select: { id: true, employeeId: true, username: true, email: true },
    });
    const applicant = users.find((u) =>
      [u.employeeId, u.username, u.email].some(
        (val) => val && String(val).trim().toLowerCase() === appIdLower
      )
    );
    if (applicant) recipients.push(String(applicant.id));
  }

  if (request.requestType === 'purchase_request') {
    const activeUsers = await prisma.user.findMany({
      where: { status: 'Active' },
      select: { id: true, role: true },
    });
    const allowedRoles = new Set(['pharmacist', 'lab technician']);
    const pharmacyStaff = activeUsers.filter((u) =>
      allowedRoles.has(String(u.role || '').trim().toLowerCase())
    );
    recipients.push(...pharmacyStaff.map(({ id }) => String(id)));
  }

  const uniqueRecipients = [...new Set(recipients)];
  if (uniqueRecipients.length) {
    await prisma.clinicNotification.createMany({
      data: uniqueRecipients.map((recipientId) => ({
        recipient: recipientId,
        request: reqId,
        title:
          request.requestType === 'purchase_request' && status === 'approved'
            ? 'Purchase request approved'
            : `Request ${status}`,
        message:
          request.requestType === 'purchase_request' && status === 'approved'
            ? `${request.purchase?.itemName || 'A purchase request'} was approved.`
            : message,
      })),
    });
  }
};

const decideRequest = async (requestId, status, comment, actor, approvedQuantity = null) => {
  const existing = await prisma.clinicApproval.findUnique({ where: { id: requestId } });
  if (!existing || existing.status !== 'pending') return null;

  const actorId = String(actor?.id ?? actor?._id ?? '');
  const historyList = Array.isArray(existing.decisionHistory) ? existing.decisionHistory : [];
  const nextHistory = [
    ...historyList,
    {
      action: status,
      previousStatus: 'pending',
      status,
      comment,
      actorId,
      actorName: actor?.name || 'Clinic Head',
      actedAt: new Date().toISOString(),
    },
  ];

  const purchaseData =
    existing.requestType === 'purchase_request' && status === 'approved'
      ? {
          ...(existing.purchase && typeof existing.purchase === 'object' ? existing.purchase : {}),
          approvedQuantity: approvedQuantity ?? existing.purchase?.quantity,
        }
      : existing.purchase;

  const updated = await prisma.clinicApproval.update({
    where: { id: requestId },
    data: {
      status,
      ...(existing.requestType === 'purchase_request'
        ? {
            fulfillmentStatus: status === 'approved' ? 'awaiting_delivery' : 'awaiting_approval',
            purchase: purchaseData,
          }
        : {}),
      rejectionReason: status === 'rejected' ? comment : '',
      approvedBy: status === 'approved' ? actor?.name || '' : '',
      approvedAt: status === 'approved' ? new Date() : null,
      decisionHistory: nextHistory,
    },
  });

  return formatApprovalRecord(updated);
};

const addApprovedLeaveToRoster = async (request, actor) => {
  if (
    !leaveRequestTypes.includes(request.requestType) ||
    !request.leave?.startDate ||
    !request.leave?.endDate
  ) {
    return '';
  }

  const startDate = new Date(request.leave.startDate);
  const endDate = new Date(request.leave.endDate);
  if (
    Number.isNaN(startDate.getTime()) ||
    Number.isNaN(endDate.getTime()) ||
    endDate < startDate
  ) {
    return 'Leave was approved, but its dates could not be added to the duty roster.';
  }

  const dayCount = Math.floor((endDate - startDate) / (24 * 60 * 60 * 1000)) + 1;
  if (dayCount > 366) {
    return 'Leave was approved, but its date range is too long to add to the duty roster automatically.';
  }

  const allUsers = await prisma.user.findMany({
    select: { id: true, email: true, employeeId: true, username: true },
  });

  let applicant = null;
  if (request.applicantId) {
    const appNeedle = String(request.applicantId).trim().toLowerCase();
    applicant =
      allUsers.find((u) =>
        [u.employeeId, u.username, u.email].some(
          (val) => val && String(val).trim().toLowerCase() === appNeedle
        )
      ) || null;
  }

  if (!applicant && request.requesterUserId) {
    const requester = allUsers.find((u) => String(u.id) === String(request.requesterUserId));
    const requesterIds = [requester?.employeeId, requester?.username, String(requester?.id || '')].filter(
      Boolean
    );
    if (requesterIds.includes(request.applicantId)) applicant = requester;
  }

  if (!applicant) {
    return 'Leave was approved, but the staff account could not be matched to a roster record.';
  }

  const allStaff = await prisma.staff.findMany({
    select: { id: true, email: true },
  });
  const staffRecord = applicant.email
    ? allStaff.find(
        (s) => s.email && String(s.email).trim().toLowerCase() === String(applicant.email).trim().toLowerCase()
      )
    : null;

  const staffId = staffRecord?.id || (!allStaff.length ? applicant.id : null);
  if (!staffId) {
    return 'Leave was approved, but the staff member could not be matched to the staff directory.';
  }

  const settings = await prisma.clinicOperationalSettings.findUnique({
    where: { key: 'clinic' },
    select: { rosterRules: true },
  });
  const autoLockApprovedLeave = settings?.rosterRules?.autoLockApprovedLeave !== false;

  for (let index = 0; index < dayCount; index += 1) {
    const dateObj = new Date(startDate);
    dateObj.setUTCDate(dateObj.getUTCDate() + index);
    const dateStr = dateObj.toISOString().slice(0, 10);

    const existingRoster = await prisma.roster.findFirst({
      where: { staffId: String(staffId), date: dateStr },
      select: { id: true },
    });

    if (existingRoster) {
      await prisma.roster.update({
        where: { id: existingRoster.id },
        data: {
          shift: 'leave',
          isLocked: autoLockApprovedLeave,
          assignedBy: actor?.name || 'Clinic Head',
        },
      });
    } else {
      await prisma.roster.create({
        data: {
          staffId: String(staffId),
          date: dateStr,
          shift: 'leave',
          isLocked: autoLockApprovedLeave,
          assignedBy: actor?.name || 'Clinic Head',
        },
      });
    }
  }

  return '';
};

const decideLegacyCertificate = async (requestId, status, comment, actor) => {
  const certificate = await decidePendingMedicalCertificate({
    id: requestId,
    status,
    comment,
    actor,
  });
  if (!certificate) return null;

  let warning = '';
  try {
    const needle = String(certificate.studentId || '').trim().toLowerCase();
    const users = await prisma.user.findMany({
      select: { id: true, employeeId: true, username: true },
    });
    const applicant = users.find((u) =>
      [u.employeeId, u.username].some((val) => val && String(val).trim().toLowerCase() === needle)
    );
    if (applicant) {
      await prisma.clinicNotification.create({
        data: {
          recipient: applicant.id,
          title: `Medical certificate ${status}`,
          message: `Your medical certificate request was ${status}.`,
        },
      });
    }
  } catch (notificationError) {
    console.error('Certificate decision saved, but notification creation failed:', notificationError);
    warning = 'Decision saved, but the notification could not be created.';
  }

  return { certificate, warning };
};

export const updatePurchasePriority = async (req, res) => {
  const id = typeof req.params?.id === 'string' ? req.params.id.trim() : '';
  const { priority } = req.body || {};

  if (!isValidRecordId(id)) {
    return res.status(400).json({ success: false, message: 'Invalid purchase request ID.' });
  }
  if (!['normal', 'urgent'].includes(priority)) {
    return res.status(400).json({ success: false, message: 'Priority must be normal or urgent.' });
  }

  try {
    const existing = await prisma.clinicApproval.findUnique({ where: { id } });
    if (
      !existing ||
      existing.requestType !== 'purchase_request' ||
      existing.status !== 'pending'
    ) {
      return res.status(404).json({ success: false, message: 'Pending purchase request not found.' });
    }

    const actorId = String(req.user?.id ?? req.user?._id ?? '');
    const historyList = Array.isArray(existing.decisionHistory) ? existing.decisionHistory : [];

    const updated = await prisma.clinicApproval.update({
      where: { id },
      data: {
        priority,
        decisionHistory: [
          ...historyList,
          {
            action: 'priority_updated',
            previousStatus: 'pending',
            status: 'pending',
            comment: `Priority marked ${priority}.`,
            actorId,
            actorName: req.user?.name || 'Clinic Head',
            actedAt: new Date().toISOString(),
          },
        ],
      },
    });

    return res.status(200).json({ success: true, data: formatApprovalRecord(updated) });
  } catch (error) {
    console.error('Failed to update purchase request priority:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Unable to update purchase request priority.' });
  }
};

export const receivePurchaseRequest = async (req, res) => {
  const id = typeof req.params?.id === 'string' ? req.params.id.trim() : '';
  const roles = [
    req.user?.activeRole,
    req.user?.role,
    ...(Array.isArray(req.user?.roles) ? req.user.roles : []),
  ].filter(Boolean);
  const isClinicHead = roles.some((role) => String(role).toLowerCase() === 'clinic head');

  if (!isValidRecordId(id)) {
    return res.status(400).json({ success: false, message: 'Invalid purchase request ID.' });
  }

  try {
    const existing = await prisma.clinicApproval.findUnique({ where: { id } });
    if (
      !existing ||
      existing.requestType !== 'purchase_request' ||
      existing.status !== 'approved' ||
      existing.fulfillmentStatus !== 'awaiting_delivery'
    ) {
      return res.status(404).json({
        success: false,
        message:
          'Approved purchase request was not found, is already received, or does not belong to your account.',
      });
    }

    const currentUserId = String(req.user?.id ?? req.user?._id ?? '');
    if (!isClinicHead) {
      const matchesRequester =
        existing.requesterUser && String(existing.requesterUser) === currentUserId;
      const matchesDept =
        req.user?.department &&
        String(existing.department || '').toLowerCase() ===
          String(req.user.department).toLowerCase();
      if (!matchesRequester && !matchesDept) {
        return res.status(404).json({
          success: false,
          message:
            'Approved purchase request was not found, is already received, or does not belong to your account.',
        });
      }
    }

    const historyList = Array.isArray(existing.decisionHistory) ? existing.decisionHistory : [];
    const actorName = req.user?.name || 'Clinic staff';

    const updated = await prisma.clinicApproval.update({
      where: { id },
      data: {
        fulfillmentStatus: 'received',
        receivedBy: actorName,
        receivedAt: new Date(),
        decisionHistory: [
          ...historyList,
          {
            action: 'received',
            previousStatus: 'approved',
            status: 'approved',
            comment: `${actorName} confirmed receipt of the approved quantity.`,
            actorId: currentUserId,
            actorName,
            actedAt: new Date().toISOString(),
          },
        ],
      },
    });

    return res.status(200).json({ success: true, data: formatApprovalRecord(updated) });
  } catch (error) {
    console.error('Failed to record purchase delivery:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Unable to record purchase delivery.' });
  }
};

export const resubmitApprovalRequest = async (req, res) => {
  const id = typeof req.params?.id === 'string' ? req.params.id.trim() : '';
  const userId = getCurrentUserId(req.user);
  if (!isValidRecordId(id)) {
    return res.status(400).json({ success: false, message: 'Invalid approval request ID.' });
  }

  const body = req.body || {};
  const jsonFields = ['leave', 'purchase', 'referral', 'certificate'];
  if (
    jsonFields.some(
      (field) =>
        body[field] !== undefined &&
        body[field] !== null &&
        (typeof body[field] !== 'object' || Array.isArray(body[field]))
    )
  ) {
    return res.status(400).json({
      success: false,
      message: 'Request details must be valid objects.',
    });
  }
  if (body.reason !== undefined && (typeof body.reason !== 'string' || !body.reason.trim())) {
    return res.status(400).json({ success: false, message: 'A request reason is required.' });
  }

  try {
    const existing = await prisma.clinicApproval.findUnique({ where: { id } });
    if (
      !existing ||
      existing.requesterUser !== userId ||
      existing.status !== 'returned'
    ) {
      return res.status(404).json({
        success: false,
        message: 'Returned approval request not found.',
      });
    }

    const historyList = Array.isArray(existing.decisionHistory) ? existing.decisionHistory : [];
    const updated = await prisma.clinicApproval.update({
      where: { id },
      data: {
        ...(body.reason !== undefined ? { reason: body.reason.trim() } : {}),
        ...(typeof body.department === 'string' ? { department: body.department.trim() } : {}),
        ...Object.fromEntries(
          jsonFields
            .filter((field) => body[field] !== undefined)
            .map((field) => [field, body[field]])
        ),
        status: 'pending',
        fulfillmentStatus: 'awaiting_approval',
        rejectionReason: '',
        approvedBy: '',
        approvedAt: null,
        decisionHistory: [
          ...historyList,
          {
            action: 'resubmitted',
            previousStatus: 'returned',
            status: 'pending',
            comment: 'Request resubmitted after requested corrections.',
            actorId: userId,
            actorName: req.user?.name || 'Staff member',
            actedAt: new Date().toISOString(),
          },
        ],
      },
    });

    let warning = '';
    try {
      await notifyClinicHeads(
        updated,
        'Approval request resubmitted',
        `${updated.requestType.replaceAll('_', ' ')} for ${updated.applicantName} was resubmitted for review.`
      );
    } catch (notificationError) {
      console.error('Approval request resubmitted, but Clinic Head notification failed:', notificationError);
      warning = 'Request resubmitted, but the Clinic Head notification could not be created.';
    }

    return res.status(200).json({
      success: true,
      ...(warning ? { warning } : {}),
      data: formatApprovalRecord(updated),
    });
  } catch (error) {
    console.error('Failed to resubmit approval request:', error);
    return res.status(500).json({ success: false, message: 'Unable to resubmit approval request.' });
  }
};

export const updateApprovalStatus = async (req, res) => {
  const id = typeof req.params?.id === 'string' ? req.params.id.trim() : '';
  const { status, comment = '', rejectionReason = '', approvedQuantity } = req.body || {};
  const decisionComment = typeof comment === 'string' ? comment.trim() : '';
  const rejectionNote = typeof rejectionReason === 'string' ? rejectionReason.trim() : '';
  const finalComment = status === 'rejected' ? rejectionNote || decisionComment : decisionComment;

  if (!isValidRecordId(id)) {
    return res.status(400).json({ success: false, message: 'Invalid approval request ID.' });
  }
  if (!['approved', 'rejected', 'returned'].includes(status)) {
    return res.status(400).json({
      success: false,
      message: 'Choose approve, reject, or return for correction.',
    });
  }
  if (status !== 'approved' && !finalComment) {
    return res.status(400).json({
      success: false,
      message: 'A comment is required for rejection or return.',
    });
  }
  if (
    approvedQuantity !== undefined &&
    (!Number.isInteger(approvedQuantity) || approvedQuantity < 1)
  ) {
    return res.status(400).json({
      success: false,
      message: 'Approved quantity must be a positive whole number.',
    });
  }

  try {
    if (req.body?.recordSource === 'legacy-certificate') {
      const result = await decideLegacyCertificate(id, status, finalComment, req.user);
      if (!result) {
        return res.status(404).json({
          success: false,
          message: 'Pending certificate not found; it may already be reviewed.',
        });
      }
      return res.status(200).json({ success: true, warning: result.warning, data: result.certificate });
    }

    let requestComment = finalComment;
    if (approvedQuantity !== undefined) {
      const currentRequest = await prisma.clinicApproval.findUnique({ where: { id } });
      if (
        !currentRequest ||
        currentRequest.status !== 'pending' ||
        currentRequest.requestType !== 'purchase_request'
      ) {
        return res.status(400).json({
          success: false,
          message: 'Quantity adjustments are only available for pending purchase requests.',
        });
      }
      if (approvedQuantity > Number(currentRequest.purchase?.quantity || 0)) {
        return res.status(400).json({
          success: false,
          message: 'Approved quantity cannot exceed the requested quantity.',
        });
      }
      if (status !== 'approved') {
        return res.status(400).json({
          success: false,
          message: 'An adjusted quantity can only be saved when approving the request.',
        });
      }
      if (approvedQuantity !== currentRequest.purchase?.quantity) {
        requestComment = [
          `Approved quantity adjusted from ${currentRequest.purchase?.quantity} to ${approvedQuantity}.`,
          finalComment,
        ]
          .filter(Boolean)
          .join(' ');
      }
    }

    const request = await decideRequest(id, status, requestComment, req.user, approvedQuantity);
    if (!request) {
      return res.status(404).json({
        success: false,
        message: 'Pending request not found; it may already be reviewed.',
      });
    }

    let notificationWarning = '';
    if (status === 'approved') {
      try {
        notificationWarning = await addApprovedLeaveToRoster(request, req.user);
      } catch (rosterError) {
        console.error('Approval saved, but roster update failed:', rosterError);
        notificationWarning =
          'Request was approved, but updating the duty roster encountered an error.';
      }
    }

    try {
      await createDecisionNotifications(request, status);
    } catch (notifError) {
      console.error('Approval decision saved, but recipient notification failed:', notifError);
    }

    try {
      await notifyClinicHeads(
        request,
        `Approval request ${status}`,
        `${request.requestType.replaceAll('_', ' ')} for ${request.applicantName || 'applicant'} was marked ${status}.`
      );
    } catch (headAlertError) {
      console.error('Approval decision saved, but Clinic Head alert failed:', headAlertError);
    }

    return res.status(200).json({
      success: true,
      ...(notificationWarning ? { warning: notificationWarning } : {}),
      data: request,
    });
  } catch (error) {
    console.error('Failed to update approval status:', error);
    return res.status(500).json({ success: false, message: 'Unable to update approval status.' });
  }
};

export const bulkApproveRequests = async (req, res) => {
  const selections = req.body?.ids;
  if (
    !Array.isArray(selections) ||
    !selections.length ||
    selections.some((selection) => {
      const item = typeof selection === 'string' ? { id: selection } : selection;
      return (
        !item ||
        typeof item !== 'object' ||
        !isValidRecordId(item.id) ||
        !['approval', 'legacy-certificate'].includes(item.recordSource || 'approval')
      );
    })
  ) {
    return res.status(400).json({
      success: false,
      message: 'Provide one or more valid approval request IDs.',
    });
  }

  const approvedRequests = [];
  let notificationWarningCount = 0;

  for (const selection of selections) {
    const item = typeof selection === 'string' ? { id: selection } : selection;
    const recordSource = item.recordSource || 'approval';
    try {
      if (recordSource === 'legacy-certificate') {
        const result = await decideLegacyCertificate(item.id.trim(), 'approved', '', req.user);
        if (!result) continue;
        approvedRequests.push(result.certificate);
        if (result.warning) notificationWarningCount += 1;
        continue;
      }

      const request = await decideRequest(item.id.trim(), 'approved', '', req.user);
      if (!request) continue;

      approvedRequests.push(request);
      let notificationFailed = false;
      try {
        await addApprovedLeaveToRoster(request, req.user);
      } catch (rosterError) {
        console.error('Bulk approval saved, but roster update failed:', rosterError);
      }
      try {
        await createDecisionNotifications(request, 'approved');
      } catch (notificationError) {
        console.error('Bulk approval saved, but recipient notification failed:', notificationError);
        notificationFailed = true;
      }
      try {
        await notifyClinicHeads(
          request,
          'Approval request approved',
          `${request.requestType.replaceAll('_', ' ')} for ${request.applicantName || 'applicant'} was approved.`
        );
      } catch (notificationError) {
        console.error('Bulk approval saved, but Clinic Head alert failed:', notificationError);
        notificationFailed = true;
      }
      if (notificationFailed) notificationWarningCount += 1;
    } catch (error) {
      console.error(`Failed to bulk approve request ${item.id}:`, error);
    }
  }

  return res.status(200).json({
    success: true,
    approvedCount: approvedRequests.length,
    notificationWarningCount,
    data: approvedRequests,
  });
};
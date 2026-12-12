import crypto from 'node:crypto';
import prisma from '../db/db.js';
import { writeAuditEvent } from '../utils/auditLogger.js';
import { notifyEmergencyQueueArrival } from '../services/inventoryAlertService.js';
import { notifyClinicHeads } from '../utils/clinicHeadAlert.js';

const clinicTimeZone = 'Africa/Addis_Ababa';
const validCategories = new Set(['Student', 'Staff', 'Other Authorized Patient']);
const validSex = new Set(['', 'Female', 'Male', 'Other']);
const validPriorities = new Set(['Normal', 'Urgent', 'Emergency']);
const validVisitTypes = new Set(['New Visit', 'Follow-up Visit', 'Emergency Visit']);
const prismaVisitTypes = {
  'New Visit': 'NewVisit',
  'Follow-up Visit': 'FollowUpVisit',
  'Emergency Visit': 'EmergencyVisit',
};
const cardRoomRoleNames = new Set(['card chief']);
const activePatientQueueStatuses = ['waiting', 'called', 'routed', 'sent_to_examination', 'in_progress'];

const editablePatientFields = [
  'fullName',
  'firstName',
  'fatherName',
  'grandfatherName',
  'sex',
  'dateOfBirth',
  'age',
  'phoneNumber',
  'patientCategory',
  'campus',
  'academicDepartment',
  'region',
  'town',
  'woreda',
  'kebele',
  'dormBlock',
  'houseNumber',
  'address',
  'emergencyContactName',
  'emergencyContactPhone',
  'governmentIdNumber',
  'universityIdNumber',
  'allergies',
  'chronicConditions',
];

const getClinicDateParts = (date) =>
  Object.fromEntries(
    new Intl.DateTimeFormat('en', {
      timeZone: clinicTimeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
      .formatToParts(date)
      .map(({ type, value }) => [type, value])
  );

const getClinicDateKey = (date) => {
  const { year, month, day } = getClinicDateParts(date);
  return `${year}-${month}-${day}`;
};

const getEthiopianDateParts = (date) =>
  Object.fromEntries(
    new Intl.DateTimeFormat('en-u-ca-ethiopic', {
      timeZone: clinicTimeZone,
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
    })
      .formatToParts(date)
      .map(({ type, value }) => [type, value])
  );

const calculateEthiopianAge = (year, month, day, today = new Date()) => {
  const currentDate = getEthiopianDateParts(today);
  let age = Number(currentDate.year) - year;
  if (Number(currentDate.month) < month || (Number(currentDate.month) === month && Number(currentDate.day) < day)) {
    age -= 1;
  }
  return age;
};

const getClinicDayBounds = (date = new Date()) => {
  const { year, month, day } = getClinicDateParts(date);
  const start = new Date(
    Date.UTC(Number(year), Number(month) - 1, Number(day)) - 3 * 60 * 60 * 1000
  );
  return { start, end: new Date(start.getTime() + 24 * 60 * 60 * 1000) };
};

const isNonEmptyId = (value) => typeof value === 'string' && value.trim().length > 0;
const trimString = (value, limit = 500) =>
  typeof value === 'string' ? value.trim().slice(0, limit) : '';
const firstText = (...values) =>
  values.find((value) => typeof value === 'string' && value.trim())?.trim() || '';
const isValidPatientCardDate = (value) => {
  const match = /^(\d{2})\/(\d{2})\/(\d{2})$/.exec(value);
  if (!match) return false;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = 2000 + Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year
    && date.getUTCMonth() === month - 1
    && date.getUTCDate() === day;
};

const toPrismaVisitType = (visitType) => {
  const prismaValue = prismaVisitTypes[visitType];
  if (!prismaValue) throw new Error(`Unsupported clinic visit type: ${visitType}`);
  return prismaValue;
};

const getRoomQueuePrefix = (department) => {
  const name = typeof department === 'string' ? department : department?.name;
  if (/emergency/i.test(String(name || ''))) return 'EMER';
  if (/examination/i.test(String(name || ''))) return 'EXAM';
  const code = typeof department === 'string' ? '' : department?.code;
  return String(code || 'CARD').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10) || 'CARD';
};

const displayQueueNumber = (queue) => {
  const queueNumber = String(queue?.queueNumber || '');
  const department = String(queue?.department || '');
  const expectedPrefix = /emergency/i.test(department)
    ? 'EMER'
    : /examination/i.test(department)
      ? 'EXAM'
      : '';
  const knownRoomNumber = /^(?:EXAM|ER|EMER)-(\d+)$/i.exec(queueNumber);
  return expectedPrefix && knownRoomNumber ? `${expectedPrefix}-${knownRoomNumber[1]}` : queueNumber;
};

const queueSummary = (queue) => queue
  ? {
      id: queue.id,
      _id: queue.id,
      queueNumber: displayQueueNumber(queue),
      clinicDate: queue.clinicDate,
      visitId: queue.visitId,
      department: queue.department,
      status:
        queue.status === 'returned' ||
        (queue.status === 'completed' && isReturnedFolderStatus(queue.folderHandoverStatus))
          ? 'returned'
          : queue.status,
      folderHandoverStatus: normalizeFolderHandoverStatus(queue.folderHandoverStatus),
      handoverStatus: queue.handoverStatus || '',
      receivedByCardRoomAt: queue.receivedByCardRoomAt || null,
      receivedByStaffName: queue.receivedByStaffName || '',
      arrivedAt: queue.arrivedAt,
      visitType: queue.visitType,
      priority: queue.priority,
      isEmergency: queue.isEmergency,
    }
  : null;

const normalizeStringArray = (input) => {
  if (Array.isArray(input)) {
    return input.map((entry) => trimString(entry, 120)).filter(Boolean).slice(0, 30);
  }
  return trimString(input, 3000)
    .split(',')
    .map((entry) => entry.trim().slice(0, 120))
    .filter(Boolean)
    .slice(0, 30);
};

const getCardRoomUserIds = async () => {
  const users = await prisma.user.findMany({
    select: { id: true, role: true, activeRole: true },
  });
  return users
    .filter((u) => {
      const effectiveRole = u.activeRole || u.role || '';
      return cardRoomRoleNames.has(String(effectiveRole).trim().toLowerCase());
    })
    .map((u) => u.id);
};

export const getActiveRolePermissions = async (roleName) => {
  const activeRole = String(roleName || '').trim();
  if (!activeRole) return [];
  const normalizedRoleName = activeRole.toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
  const normalizedRoleCode = activeRole.toUpperCase().replace(/[\s-]+/g, '_');
  const candidates = await prisma.rolePermission.findMany({
    where: {
      OR: [
        { roleCode: normalizedRoleCode },
        { roleCode: activeRole },
        { roleName: { equals: activeRole, mode: 'insensitive' } },
        { roleName: { equals: normalizedRoleName, mode: 'insensitive' } },
        { displayName: { equals: activeRole, mode: 'insensitive' } },
        { displayName: { equals: normalizedRoleName, mode: 'insensitive' } },
      ],
    },
    select: { status: true, permissions: true },
  });
  const role = candidates.find((candidate) => !candidate.status || candidate.status === 'Active');
  return Array.isArray(role?.permissions) ? role.permissions : [];
};

const patientSummary = (patient) => ({
  id: String(patient.id),
  _id: String(patient.id),
  patientId: patient.patientId,
  medicalRecordNumber: patient.patientId,
  cardNumber: patient.cardNumber,
  fullName: patient.fullName,
  firstName: patient.firstName || '',
  fatherName: patient.fatherName || '',
  grandfatherName: patient.grandfatherName || '',
  sex: patient.sex || '',
  dateOfBirth: patient.dateOfBirth || null,
  dobDay: patient.dobDay ?? null,
  dobMonth: patient.dobMonth ?? null,
  dobYear: patient.dobYear ?? null,
  age: patient.age ?? null,
  facilityName: patient.facilityName || 'MAU  Campus Student Clinic',
  dateOfRegistration: patient.dateOfRegistration || patient.createdAt || null,
  formVersion: patient.formVersion || 'FMOH ver 02/02',
  folderStatus: patient.folderStatus || 'In Card Room',
  patientType: patient.patientType === 'NewPatient'
    ? 'New Patient'
    : patient.patientType === 'ExistingPatient'
      ? 'Existing Patient'
      : patient.patientType || 'Existing Patient',
  governmentIdNumber: patient.governmentIdNumber || '',
  universityIdNumber: patient.universityIdNumber || '',
  allergies: Array.isArray(patient.allergies) ? patient.allergies : [],
  chronicConditions: Array.isArray(patient.chronicConditions) ? patient.chronicConditions : [],
  phoneNumber: patient.phoneNumber || '',
  patientCategory: patient.patientCategory,
  campus: patient.campus || '',
  academicDepartment: patient.academicDepartment || '',
  departmentFaculty: patient.academicDepartment || '',
  region: patient.region || '',
  town: patient.town || '',
  woreda: patient.woreda || '',
  woredaSubcity: patient.woreda || '',
  kebele: patient.kebele || '',
  dormBlock: patient.dormBlock || '',
  houseNumber: patient.houseNumber || '',
  address: patient.address || '',
  emergencyContactName: patient.emergencyContactName || '',
  emergencyContactPhone: patient.emergencyContactPhone || '',
  createdAt: patient.createdAt,
  updatedAt: patient.updatedAt,
});

const writeCardRoomAudit = async (req, action, entityType, entityId, details, changes = []) => {
  try {
    await writeAuditEvent({ req, action, entityType, entityId, details, changes });
    return true;
  } catch (error) {
    console.error(`Card Room action ${action} completed, but audit logging failed:`, error);
    return false;
  }
};

const emitQueueChanged = (req, queue = null, events = []) => {
  const io = req.app?.get?.('io');
  if (!io) {
    console.error('Queue change was saved, but Socket.IO is not configured on the application.');
    return;
  }
  const payload = queue
    ? {
        queueId: String(queue.id || queue._id || ''),
        visitId: queue.visitId || null,
        patientRecordId: queue.patientRecordId ? String(queue.patientRecordId) : null,
        queueNumber: queue.queueNumber || '',
        visitType: queue.visitType || '',
        department: queue.department || '',
        status: queue.status || '',
        priority: queue.priority || 'Normal',
        folderHandoverStatus: queue.folderHandoverStatus || 'In Card Room',
      }
    : undefined;
  io.emit('clinic:queue-updated', payload);
  io.emit('queue:updated', payload);
  if (
    queue
    && events.includes('patient:routed')
    && /examination/i.test(String(queue.department || ''))
  ) {
    io.emit('patient:routed-to-exam', payload);
  }
  for (const eventName of events) io.emit(eventName, payload);
};

const returnedFolderStatus = 'Returned to Card Room';
const isReturnedFolderStatus = (status) =>
  status === returnedFolderStatus || status === 'Returned';
const normalizeFolderHandoverStatus = (status) =>
  isReturnedFolderStatus(status) ? returnedFolderStatus : status || 'In Card Room';
const primaryQueueRooms = ['Examination Room', 'Emergency Room'];
const derivedQueueStatuses = new Set([
  'in_consultation',
  'with_lab',
  'with_dispensary',
  'with_injection_dressing',
]);
const activeServiceQueueStatuses = ['waiting', 'called', 'routed', 'sent_to_examination', 'in_progress'];

const getQueueServiceStatuses = (visit, serviceQueues = []) => {
  const examination =
    visit?.examination && typeof visit.examination === 'object' ? visit.examination : {};
  const statuses = new Set();
  const labRequests = Array.isArray(examination.labRequests) ? examination.labRequests : [];
  if (labRequests.some((request) =>
    !['approved', 'completed', 'results ready', 'reviewed'].includes(
      String(request?.status || '').trim().toLocaleLowerCase()
    )
  )) statuses.add('with_lab');

  const prescriptions = Array.isArray(examination.prescriptions) ? examination.prescriptions : [];
  const prescriptionStatus = String(examination.prescriptionStatus || 'Pending').trim().toLocaleLowerCase();
  if (prescriptions.length && ['pending', 'partially dispensed'].includes(prescriptionStatus)) {
    statuses.add('with_dispensary');
  }

  for (const serviceQueue of serviceQueues) {
    if (!activeServiceQueueStatuses.includes(serviceQueue.status)) continue;
    const departmentName = String(serviceQueue.department || '').toLocaleLowerCase();
    if (/lab(oratory)?/.test(departmentName)) statuses.add('with_lab');
    if (/dispensary|pharmacy/.test(departmentName)) statuses.add('with_dispensary');
    if (/injection|dressing/.test(departmentName)) statuses.add('with_injection_dressing');
  }
  return [...statuses];
};

const getQueueDisplayStatus = (queue, serviceStatuses = []) => {
  if (queue.status === 'returned' || isReturnedFolderStatus(queue.folderHandoverStatus)) return 'returned';
  if (['cancelled', 'no_show'].includes(queue.status)) return queue.status;
  if (serviceStatuses.length) return serviceStatuses[0];
  if (['waiting', 'called', 'routed', 'sent_to_examination'].includes(queue.status)) return 'waiting';
  if (queue.status === 'in_progress') return 'in_consultation';
  return queue.status;
};

const nextSequence = async (key) => {
  const counter = await prisma.queueCounter.upsert({
    where: { id: key },
    create: { id: key, sequence: 1 },
    update: { sequence: { increment: 1 } },
  });
  return counter.sequence;
};

const nextSequenceAbove = async (key, minimum) => prisma.$transaction(async (tx) => {
  const counter = await tx.queueCounter.upsert({
    where: { id: key },
    create: { id: key, sequence: minimum + 1 },
    update: { sequence: { increment: 1 } },
  });
  if (counter.sequence > minimum) return counter.sequence;
  const adjusted = await tx.queueCounter.update({
    where: { id: key },
    data: { sequence: minimum + 1 },
    select: { sequence: true },
  });
  return adjusted.sequence;
});

const getCardRoomNumberingSettings = async () => {
  const rows = await prisma.$queryRaw`
    SELECT "mrn_prefix", "exam_queue_prefix", "emergency_queue_prefix", "reset_queue_daily"
    FROM "card_room_settings"
    WHERE "id" = 1
  `;
  return rows[0] || {
    mrn_prefix: 'MAU-2026-',
    exam_queue_prefix: 'EXAM-',
    emergency_queue_prefix: 'EMER-',
    reset_queue_daily: true,
  };
};

const generatePatientIdentifiers = async () => {
  const { year } = getClinicDateParts(new Date());
  const settings = await getCardRoomNumberingSettings();
  const cardSequence = await nextSequence(`patient-${year}`);
  const prefix = settings.mrn_prefix || `MAU-${year}-`;
  const rows = await prisma.$queryRaw`
    SELECT COALESCE(MAX(
      CASE
        WHEN substring("patientId" FROM char_length(${prefix}) + 1) ~ '^[0-9]+$'
        THEN substring("patientId" FROM char_length(${prefix}) + 1)::BIGINT
      END
    ), 0) AS max_sequence
    FROM "patients"
    WHERE left("patientId", char_length(${prefix})) = ${prefix}
  `;
  const mrnSequence = await nextSequenceAbove(
    `patient-mrn-${prefix}`,
    Math.max(Number(rows[0]?.max_sequence || 0), cardSequence - 1)
  );
  const mrnSuffix = String(mrnSequence).padStart(6, '0');
  const cardSuffix = String(cardSequence).padStart(6, '0');
  return {
    patientId: `${prefix}${mrnSuffix}`,
    cardNumber: `CARD-${year}-${cardSuffix}`,
  };
};

const createVisitId = async (date) => {
  const dateKey = getClinicDateKey(date).replaceAll('-', '');
  const sequence = await nextSequence(`visit-${dateKey}`);
  return `VIS-${dateKey}-${String(sequence).padStart(5, '0')}`;
};

const createQueueNumber = async (department, date) => {
  const clinicDate = getClinicDateKey(date);
  const settings = await getCardRoomNumberingSettings();
  const departmentName = typeof department === 'string' ? department : department?.name;
  const prefix = /emergency/i.test(String(departmentName || ''))
    ? settings.emergency_queue_prefix
    : /examination/i.test(String(departmentName || ''))
      ? settings.exam_queue_prefix
      : `${getRoomQueuePrefix(department)}-`;
  const sequencePrefix = prefix.replace(/-+$/, '');
  const sequencePeriod = settings.reset_queue_daily ? clinicDate : 'all-time';
  const sequenceKey = `department-queue-${sequencePrefix}-${sequencePeriod}`;
  let sequence;
  if (settings.reset_queue_daily) {
    sequence = await nextSequence(sequenceKey);
  } else {
    const rows = await prisma.$queryRaw`
      SELECT COALESCE(MAX(
        CASE
          WHEN substring("queueNumber" FROM char_length(${prefix}) + 1) ~ '^[0-9]+$'
          THEN substring("queueNumber" FROM char_length(${prefix}) + 1)::BIGINT
        END
      ), 0) AS max_sequence
      FROM "queues"
      WHERE "department" = ${String(departmentName || '')}
        AND left("queueNumber", char_length(${prefix})) = ${prefix}
    `;
    sequence = await nextSequenceAbove(sequenceKey, Number(rows[0]?.max_sequence || 0));
  }
  return { clinicDate, queueNumber: `${prefix}${String(sequence).padStart(3, '0')}` };
};

const pageParams = (query) => ({
  page: Math.max(1, Number.parseInt(query.page, 10) || 1),
  limit: Math.min(100, Math.max(1, Number.parseInt(query.limit, 10) || 20)),
});

const attachIdAliases = (record) =>
  record && typeof record === 'object'
    ? { ...record, id: String(record.id), _id: String(record.id) }
    : record;

const parseClinicDate = (value) => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const check = new Date(`${value}T12:00:00+03:00`);
  if (Number.isNaN(check.getTime()) || getClinicDateKey(check) !== value) return null;
  return value;
};

const getClinicDateRange = (startDate, endDate) => {
  const startKey = parseClinicDate(startDate);
  const endKey = parseClinicDate(endDate);
  if (!startKey || !endKey || startKey > endKey) return null;
  return {
    start: new Date(`${startKey}T00:00:00+03:00`),
    end: new Date(new Date(`${endKey}T00:00:00+03:00`).getTime() + 24 * 60 * 60 * 1000),
  };
};

const queueVisitStatus = {
  waiting: 'Waiting',
  called: 'Called',
  routed: 'Routed',
  sent_to_examination: 'SentToExamination',
  in_progress: 'InService',
  completed: 'Completed',
  no_show: 'NoShow',
  cancelled: 'Cancelled',
};

const cardRoomVisitStatusValue = {
  Registered: 'Registered',
  Waiting: 'Waiting',
  Called: 'Called',
  'In Service': 'InService',
  Routed: 'Routed',
  'Sent to Examination': 'SentToExamination',
  Completed: 'Completed',
  Cancelled: 'Cancelled',
  'No-show': 'NoShow',
};

const cardRoomVisitStatusLabel = Object.fromEntries(
  Object.entries(cardRoomVisitStatusValue).map(([label, value]) => [value, label])
);

const queueStatusForRoom = (room) => {
  if (/^examination/i.test(String(room || '').trim())) return 'sent_to_examination';
  if (/^emergency/i.test(String(room || '').trim())) return 'routed';
  return 'waiting';
};

export const getCardRoomDashboard = async (req, res) => {
  try {
    const now = new Date();
    const { start, end } = getClinicDayBounds(now);
    const clinicDate = getClinicDateKey(now);
    const trendStart = new Date(start.getTime() - 6 * 24 * 60 * 60 * 1000);
    const cardRoomUserIds = await getCardRoomUserIds();

    const [
      todayCreatedPatients,
      todayVisitsList,
      waitingInQueue,
      allTodayQueues,
      registrationVisits,
    ] = await Promise.all([
      prisma.patient.findMany({
        where: {
          createdAt: { gte: start, lt: end },
          ...(cardRoomUserIds.length ? { createdBy: { in: cardRoomUserIds } } : { id: '__none__' }),
        },
        select: {
          id: true,
          patientId: true,
          cardNumber: true,
          fullName: true,
          patientCategory: true,
          universityIdNumber: true,
          createdAt: true,
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.clinicVisit.findMany({
        where: {
          visitDate: { gte: start, lt: end },
          ...(cardRoomUserIds.length
            ? { registeredBy: { in: cardRoomUserIds } }
            : { id: '__none__' }),
        },
        select: {
          id: true,
          visitId: true,
          patientRecordId: true,
          patientId: true,
          patientName: true,
          visitType: true,
          priority: true,
          status: true,
          department: true,
          visitDate: true,
          emergency: true,
        },
        orderBy: { visitDate: 'desc' },
      }),
      prisma.queue.count({
        where: {
          clinicDate,
          ...(cardRoomUserIds.length ? { createdBy: { in: cardRoomUserIds } } : { id: '__none__' }),
          status: 'waiting',
        },
      }),
      prisma.queue.findMany({
        where: {
          clinicDate,
          ...(cardRoomUserIds.length ? { createdBy: { in: cardRoomUserIds } } : { id: '__none__' }),
        },
        select: {
          id: true,
          patientId: true,
          patientName: true,
          visitId: true,
          queueNumber: true,
          status: true,
          department: true,
          folderHandoverStatus: true,
          handoverStatus: true,
          returnedFromRoom: true,
          receivedByCardRoomAt: true,
          priority: true,
          visitType: true,
          arrivedAt: true,
          updatedAt: true,
          isEmergency: true,
          visit: {
            select: {
              patientRecordId: true,
              patient: { select: { universityIdNumber: true } },
            },
          },
        },
        orderBy: { arrivedAt: 'desc' },
      }),
      prisma.clinicVisit.findMany({
        where: {
          visitDate: { gte: trendStart, lt: end },
          ...(cardRoomUserIds.length
            ? { registeredBy: { in: cardRoomUserIds } }
            : { id: '__none__' }),
        },
        select: { visitDate: true },
      }),
    ]);

    const visitPatientRecordIds = [...new Set(todayVisitsList.map((visit) => visit.patientRecordId).filter(Boolean))];
    const visitPatientIds = [...new Set(todayVisitsList.map((visit) => visit.patientId).filter(Boolean))];
    const visitPatients = visitPatientRecordIds.length || visitPatientIds.length
      ? await prisma.patient.findMany({
          where: {
            OR: [
              ...(visitPatientRecordIds.length ? [{ id: { in: visitPatientRecordIds } }] : []),
              ...(visitPatientIds.length ? [{ patientId: { in: visitPatientIds } }] : []),
            ],
          },
          select: { id: true, patientId: true, createdAt: true, universityIdNumber: true },
        })
      : [];
    const patientCreatedMap = new Map(visitPatients.map((p) => [p.id, p.createdAt]));
    const patientCreatedAtByMrn = new Map(visitPatients.map((patient) => [patient.patientId, patient.createdAt]));

    const newRegistrations = todayVisitsList.filter((visit) => {
      const visitType = String(visit.visitType || '').toLowerCase();
      if (/follow|return/.test(visitType)) return false;
      const createdAt = patientCreatedMap.get(visit.patientRecordId)
        || patientCreatedAtByMrn.get(visit.patientId);
      if (createdAt) {
        const createdDate = new Date(createdAt);
        return createdDate >= start && createdDate < end;
      }
      return /new/.test(visitType);
    }).length;
    const returningVisits = todayVisitsList.length - newRegistrations;
    const totalAttendance = newRegistrations + returningVisits;

    const statusCountMap = new Map();
    const deptQueueMap = new Map();
    const queueByVisit = new Map();

    for (const q of allTodayQueues) {
      statusCountMap.set(q.status, (statusCountMap.get(q.status) || 0) + 1);

      const deptName = q.department || 'Unassigned';
      const deptEntry = deptQueueMap.get(deptName) || {
        department: deptName,
        waiting: 0,
        active: 0,
      };
      if (q.status === 'waiting' || q.status === 'called') deptEntry.waiting += 1;
      if (q.status === 'in_progress') deptEntry.active += 1;
      deptQueueMap.set(deptName, deptEntry);

      if (q.visitId) {
        queueByVisit.set(String(q.visitId), {
          ...q,
          _id: q.id,
        });
      }
    }

    const queueStatus = [...statusCountMap.entries()]
      .sort((a, b) => String(a[0]).localeCompare(String(b[0])))
      .map(([status, count]) => ({ status, count }));

    const departmentQueues = [...deptQueueMap.values()].sort(
      (a, b) => b.waiting - a.waiting || String(a.department).localeCompare(String(b.department))
    );

    const activeQueues = allTodayQueues.filter(
      (queue) => !['cancelled', 'no_show'].includes(queue.status)
    );
    const isEmergencyQueue = (queue) =>
      queue.isEmergency || /emergency/i.test(String(queue.department || ''));
    const routingSummary = {
      toExamination: activeQueues.filter(
        (queue) => /examination/i.test(String(queue.department || '')) && !isEmergencyQueue(queue)
      ).length,
      toEmergency: activeQueues.filter(isEmergencyQueue).length,
      waiting: activeQueues.filter(
        (queue) =>
          queue.status === 'waiting' &&
          !isEmergencyQueue(queue) &&
          !/examination/i.test(String(queue.department || ''))
      ).length,
    };
    routingSummary.total = routingSummary.toExamination + routingSummary.toEmergency;
    const emergencyQueue = allTodayQueues.find(
      (queue) => isEmergencyQueue(queue) && ['waiting', 'called'].includes(queue.status)
    );

    const trendCounts = new Map();
    for (const visit of registrationVisits) {
      const day = getClinicDateKey(visit.visitDate);
      trendCounts.set(day, (trendCounts.get(day) || 0) + 1);
    }
    const registrationTrend = Array.from({ length: 7 }, (_, index) => {
      const day = new Date(trendStart.getTime() + index * 24 * 60 * 60 * 1000);
      const date = getClinicDateKey(day);
      return { date, registrations: trendCounts.get(date) || 0 };
    });

    const queueActivities = [...allTodayQueues]
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
      .map((queue) => {
        const isEmergencyDestination =
          queue.isEmergency || /emergency/i.test(String(queue.department || ''));
        const activity = isEmergencyDestination
          ? 'Patient transferred directly to Emergency Room'
          : queue.status === 'sent_to_examination'
            ? 'Patient sent to Examination Room'
            : queue.status === 'waiting'
              ? `Patient registered · waiting for ${queue.department || 'routing'}`
              : `Queue status updated · ${String(queue.status).replaceAll('_', ' ')}`;
        return {
          id: queue.id,
          patientName: queue.patientName,
          patientId: queue.patientId,
          activity,
          queueNumber: queue.queueNumber,
          createdAt: queue.updatedAt || queue.arrivedAt,
        };
      });
    const patientRegistrationActivities = todayCreatedPatients.map((patient) => ({
      id: `patient-${patient.id}`,
      patientName: patient.fullName,
      patientId: patient.patientId,
      activity: 'New patient registered',
      queueNumber: '',
      createdAt: patient.createdAt,
    }));
    const recentActivities = [...queueActivities, ...patientRegistrationActivities]
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 8);
    const emergencyAlert = emergencyQueue
      ? {
          id: emergencyQueue.id,
          patientName: emergencyQueue.patientName,
          patientId: emergencyQueue.patientId,
          queueNumber: emergencyQueue.queueNumber,
          priority: emergencyQueue.priority,
          status: emergencyQueue.status,
          department: emergencyQueue.department,
        }
      : null;

    return res.status(200).json({
      success: true,
      data: {
        connection: { database: 'connected' },
        clinicDate,
        summary: {
          registrationsToday: todayCreatedPatients.length,
          visitsToday: totalAttendance,
          totalAttendance,
          newRegistrations,
          returningVisits,
          newPatients: newRegistrations,
          returningPatients: returningVisits,
          waitingInQueue,
          sentToExamination: routingSummary.toExamination,
          emergencyVisits: routingSummary.toEmergency,
          routedToClinicalRooms: routingSummary.total,
        },
        recentPatients: todayCreatedPatients.slice(0, 6).map((p) => ({ ...p, _id: p.id })),
        todayQueue: allTodayQueues.slice(0, 12).map((queue) => ({
          ...queue,
          _id: queue.id,
          patientRecordId: queue.visit?.patientRecordId || null,
          studentId: queue.visit?.patient?.universityIdNumber || '',
        })),
        recentActivities,
        registrationTrend,
        routingSummary,
        emergencyAlert,
        todayVisits: todayVisitsList.slice(0, 8).map((visit) => ({
          ...visit,
          _id: visit.id,
          queue: queueByVisit.get(String(visit.id)) || null,
        })),
        queueStatus,
        departmentQueues,
      },
    });
  } catch (error) {
    console.error('Failed to load Card Room dashboard:', error);
    return res.status(500).json({
      success: false,
      message: 'Unable to load Card Room dashboard.',
      connection: { database: 'unavailable' },
    });
  }
};

export const listCardRoomPatients = async (req, res) => {
  const { page, limit } = pageParams(req.query);
  const search = trimString(req.query.search, 100);

  const where = search
    ? {
        OR: [
          { patientId: { contains: search, mode: 'insensitive' } },
          { fullName: { contains: search, mode: 'insensitive' } },
          { firstName: { contains: search, mode: 'insensitive' } },
          { fatherName: { contains: search, mode: 'insensitive' } },
          { grandfatherName: { contains: search, mode: 'insensitive' } },
          { cardNumber: { contains: search, mode: 'insensitive' } },
          { governmentIdNumber: { contains: search, mode: 'insensitive' } },
          { universityIdNumber: { contains: search, mode: 'insensitive' } },
          { phoneNumber: { contains: search, mode: 'insensitive' } },
        ],
      }
    : {};

  try {
    const [patients, total] = await Promise.all([
      prisma.patient.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.patient.count({ where }),
    ]);

    return res.status(200).json({
      success: true,
      data: patients.map(patientSummary),
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    });
  } catch (error) {
    console.error('Failed to search Card Room patients:', error);
    return res.status(500).json({ success: false, message: 'Unable to search patient records.' });
  }
};

export const searchReturningCardRoomPatients = async (req, res) => {
  const search = trimString(req.query.q, 100);
  if (search.length < 2) {
    return res.status(400).json({
      success: false,
      message: 'Enter at least two characters of a student ID, MRN, name, or phone number.',
    });
  }

  try {
    const patients = await prisma.patient.findMany({
      where: {
        patientCategory: 'Student',
        OR: [
          { universityIdNumber: { contains: search, mode: 'insensitive' } },
          { patientId: { contains: search, mode: 'insensitive' } },
          { phoneNumber: { contains: search, mode: 'insensitive' } },
          { firstName: { contains: search, mode: 'insensitive' } },
          { fatherName: { contains: search, mode: 'insensitive' } },
          { grandfatherName: { contains: search, mode: 'insensitive' } },
          { fullName: { contains: search, mode: 'insensitive' } },
        ],
      },
      orderBy: [{ fullName: 'asc' }, { createdAt: 'desc' }],
      take: 30,
    });

    const [activeQueues, latestVisitsByRecord, latestVisitsByCode] = patients.length
      ? await Promise.all([
        prisma.queue.findMany({
          where: {
            patientId: { in: patients.map((patient) => patient.patientId) },
            clinicDate: getClinicDateKey(new Date()),
            status: { in: activePatientQueueStatuses },
          },
          orderBy: { arrivedAt: 'desc' },
        }),
        prisma.clinicVisit.groupBy({
          by: ['patientRecordId'],
          where: { patientRecordId: { in: patients.map((patient) => patient.id) } },
          _max: { visitDate: true },
        }),
        prisma.clinicVisit.groupBy({
          by: ['patientId'],
          where: { patientId: { in: patients.map((patient) => patient.patientId) } },
          _max: { visitDate: true },
        }),
      ])
      : [[], [], []];
    const activeQueueByPatient = new Map();
    for (const queue of activeQueues) {
      if (!activeQueueByPatient.has(queue.patientId)) activeQueueByPatient.set(queue.patientId, queue);
    }
    const latestVisitByPatient = new Map();
    const keepLatestVisit = (patientKey, visitDate) => {
      if (!patientKey || !visitDate) return;
      const current = latestVisitByPatient.get(patientKey);
      if (!current || new Date(visitDate) > new Date(current)) {
        latestVisitByPatient.set(patientKey, visitDate);
      }
    };
    for (const visit of latestVisitsByRecord) keepLatestVisit(visit.patientRecordId, visit._max.visitDate);
    for (const visit of latestVisitsByCode) keepLatestVisit(visit.patientId, visit._max.visitDate);

    return res.status(200).json({
      success: true,
      data: patients.map((patient) => {
        const activeQueue = activeQueueByPatient.get(patient.patientId) || null;
        const activeVisit = queueSummary(activeQueue);
        const recordVisitDate = latestVisitByPatient.get(patient.id);
        const codeVisitDate = latestVisitByPatient.get(patient.patientId);
        return {
          ...patientSummary(patient),
          lastVisitDate: recordVisitDate && codeVisitDate
            ? (new Date(recordVisitDate) > new Date(codeVisitDate) ? recordVisitDate : codeVisitDate)
            : recordVisitDate || codeVisitDate || null,
          hasActiveVisit: Boolean(activeVisit),
          activeVisit,
          activeQueue: activeVisit,
          folderStatus: activeQueue ? `With ${activeQueue.department}` : patient.folderStatus || 'In Card Room',
        };
      }),
    });
  } catch (error) {
    console.error('Failed to search returning Card Room students:', error);
    return res.status(500).json({ success: false, message: 'Unable to search student folders.' });
  }
};

export const getCardRoomPatientHistory = async (req, res) => {
  const id = isNonEmptyId(req.params.id) ? req.params.id.trim() : '';
  if (!id) return res.status(400).json({ success: false, message: 'Student reference is invalid.' });

  try {
    const patient = await prisma.patient.findUnique({ where: { id } });
    if (!patient) return res.status(404).json({ success: false, message: 'Student folder not found.' });
    if (patient.patientCategory !== 'Student') {
      return res.status(404).json({ success: false, message: 'Student folder not found.' });
    }

    const permissions = await getActiveRolePermissions(req.user?.activeRole || req.user?.role);
    const canViewClinicalRecords = permissions.includes('clinical_records:view');
    const canAddClinicalNotes = permissions.includes('clinical_records:create');
    const [visits, totalVisits, totalLegacyRecords, legacyRecords, transfers] = await Promise.all([
      prisma.clinicVisit.findMany({
        where: { OR: [{ patientRecordId: patient.id }, { patientId: patient.patientId }] },
        include: { attendedBy: { select: { name: true } } },
        orderBy: { visitDate: 'desc' },
        take: 100,
      }),
      prisma.clinicVisit.count({
        where: { OR: [{ patientRecordId: patient.id }, { patientId: patient.patientId }] },
      }),
      prisma.patientRecord.count({ where: { patientId: patient.patientId } }),
      prisma.patientRecord.findMany({
        where: { patientId: patient.patientId },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
      prisma.examinationCardRoomTransfer.findMany({
        where: { patientRecordId: patient.id, visitId: { not: null } },
        select: {
          id: true,
          visitId: true,
          sourceRoom: true,
          status: true,
          handoverStatus: true,
          receivedByCardRoomAt: true,
          receivedByStaffName: true,
        },
        orderBy: { sentAt: 'desc' },
      }),
    ]);

    const visitIds = visits.map((visit) => visit.id);
    const queues = await prisma.queue.findMany({
      where: {
        OR: [
          ...(visitIds.length ? [{ visitId: { in: visitIds } }] : []),
          { patientId: patient.patientId },
        ],
      },
      orderBy: { arrivedAt: 'desc' },
    });
    const queueByVisitId = new Map();
    for (const queue of queues) {
      if (queue.visitId && !queueByVisitId.has(queue.visitId)) {
        queueByVisitId.set(queue.visitId, queueSummary(queue));
      }
    }
    const transferByVisitId = new Map();
    for (const transfer of transfers) {
      if (transfer.visitId && !transferByVisitId.has(transfer.visitId)) {
        const received =
          transfer.handoverStatus === 'Received & Archived' ||
          transfer.status === 'RECEIVED_BY_CARD_ROOM';
        transferByVisitId.set(transfer.visitId, queueSummary({
          id: transfer.id,
          visitId: transfer.visitId,
          department: transfer.sourceRoom || 'Examination Room',
          status: received ? 'returned' : 'completed',
          folderHandoverStatus: received ? 'In Card Room' : 'Sent to Room',
          handoverStatus: received ? 'Received & Archived' : transfer.handoverStatus,
          receivedByCardRoomAt: transfer.receivedByCardRoomAt,
          receivedByStaffName: transfer.receivedByStaffName,
        }));
      }
    }
    const today = getClinicDateKey(new Date());
    const activeQueue = queues.find(
      (queue) => queue.clinicDate === today && activePatientQueueStatuses.includes(queue.status)
    ) || null;
    const history = [
      ...visits.map((visit) => {
        const examination =
          visit.examination && typeof visit.examination === 'object' ? visit.examination : {};
        const emergencyCare =
          visit.emergencyCare && typeof visit.emergencyCare === 'object' ? visit.emergencyCare : {};
        const clinicalText = (...values) => {
          if (!canViewClinicalRecords) return '';
          for (const value of values) {
            if (typeof value === 'string' && value.trim()) return value.trim();
            if (Array.isArray(value)) {
              const text = value
                .map((item) => typeof item === 'string' ? item.trim() : '')
                .filter(Boolean)
                .join(', ');
              if (text) return text;
            }
          }
          return '';
        };
        const chiefComplaint = clinicalText(
          examination.chiefComplaint,
          examination.chief_complaint,
          emergencyCare.chiefComplaint,
          emergencyCare.chief_complaint,
          visit.chiefComplaint,
          visit.chief_complaint
        );
        const encounterNotes = clinicalText(
          examination.encounterNotes,
          examination.encounter_notes,
          examination.doctorNotes,
          examination.doctor_notes,
          examination.chiefComplaint,
          examination.chief_complaint,
          examination.historyOfPresentIllness,
          examination.plan,
          emergencyCare.encounterNotes,
          emergencyCare.encounter_notes,
          emergencyCare.triageNotes,
          emergencyCare.triage_notes,
          emergencyCare.doctorNotes,
          emergencyCare.plan,
          visit.encounterNotes,
          visit.encounter_notes
        );
        const mainDx = clinicalText(
          examination.mainDx,
          examination.main_dx,
          examination.mainDiagnosis,
          examination.diagnosis,
          visit.mainDx,
          visit.main_dx,
          visit.diagnosis
        );
        const otherDiagnosis = clinicalText(
          examination.otherDiagnosis,
          examination.other_diagnosis,
          visit.otherDiagnosis,
          visit.other_diagnosis
        );
        const hmisDx = clinicalText(
          examination.hmisDx,
          examination.hmis_dx,
          examination.hmisDiagnosis,
          visit.hmisDx,
          visit.hmis_dx
        );
        const treatment = clinicalText(
          examination.treatmentPlan,
          examination.treatmentNotes,
          examination.treatment,
          examination.clinicalManagement,
          examination.managementNotes,
          emergencyCare.treatmentPlan,
          emergencyCare.treatmentNotes,
          emergencyCare.treatment,
          emergencyCare.plan,
          visit.treatmentPlan,
          visit.treatmentNotes
        );
        const providerName = clinicalText(
          visit.providerName,
          visit.provider_name,
          visit.attendedBy?.name,
          examination.providerName,
          examination.provider_name,
          examination.doctorName,
          emergencyCare.providerName,
          emergencyCare.provider_name,
          emergencyCare.triagedByName
        );
        const roomName = firstText(visit.roomName, visit.room_name, visit.department);
        return {
          id: String(visit.id),
          visitId: visit.visitId || '',
          encounterDate: visit.encounterDate || visit.encounter_date || visit.visitDate,
          visitDate: visit.encounterDate || visit.encounter_date || visit.visitDate,
          roomName,
          department: roomName,
          visitType: visit.visitType,
          priority: visit.priority,
          status: visit.status,
          chiefComplaint,
          encounterNotes,
          encounterNoteDate: typeof examination.encounterNoteDate === 'string'
            ? examination.encounterNoteDate
            : '',
          diagnosis: mainDx,
          mainDx,
          otherDiagnosis,
          treatment,
          hmisDiagnosis: hmisDx,
          hmisDx,
          folderNotes: canViewClinicalRecords && Array.isArray(examination.folderNotes)
            ? examination.folderNotes.filter((note) => note && typeof note.note === 'string')
            : [],
          provider: providerName,
          providerName,
          queue: queueByVisitId.get(visit.id) || transferByVisitId.get(visit.id) || null,
          examination: canViewClinicalRecords ? examination : {},
          emergencyCare: canViewClinicalRecords ? emergencyCare : {},
        };
      }),
      ...legacyRecords.map((record) => ({
        id: `legacy-${record.id}`,
        visitId: '',
        encounterDate: record.createdAt,
        visitDate: record.createdAt,
        roomName: record.department || '',
        department: record.department || '',
        visitType: 'Previous patient card',
        priority: '',
        status: 'Recorded',
        chiefComplaint: '',
        encounterNotes: '',
        diagnosis: canViewClinicalRecords ? record.diagnosis || '' : '',
        mainDx: canViewClinicalRecords ? record.diagnosis || '' : '',
        otherDiagnosis: '',
        treatment: '',
        hmisDiagnosis: '',
        hmisDx: '',
        provider: canViewClinicalRecords ? record.doctorName || '' : '',
        providerName: canViewClinicalRecords ? record.doctorName || '' : '',
        queue: null,
        examination: {},
        emergencyCare: {},
      })),
    ].sort((a, b) => new Date(a.visitDate || 0).getTime() - new Date(b.visitDate || 0).getTime());
    const latestHistoryEntry = history[history.length - 1] || null;

    return res.status(200).json({
      success: true,
      data: {
        ...patientSummary(patient),
        hasActiveVisit: Boolean(activeQueue),
        activeVisit: queueSummary(activeQueue),
        patientStatus: activeQueue ? `With ${activeQueue.department}` : 'Available in Card Room',
        folderStatus: activeQueue ? `With ${activeQueue.department}` : patient.folderStatus || 'In Card Room',
        activeQueue: queueSummary(activeQueue),
        totalVisits: totalVisits + totalLegacyRecords,
        lastVisitDate: latestHistoryEntry?.visitDate || null,
        clinicalRecordsRestricted: !canViewClinicalRecords,
        canAddClinicalNotes,
        history,
      },
    });
  } catch (error) {
    console.error('Failed to load returning Card Room student history:', error);
    return res.status(500).json({ success: false, message: 'Unable to load the student folder history.' });
  }
};

export const addCardRoomClinicalNote = async (req, res) => {
  const patientId = isNonEmptyId(req.params.id) ? req.params.id.trim() : '';
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body)
    ? req.body
    : {};
  const note = typeof body.note === 'string' ? body.note.trim() : '';
  const noteDate = typeof body.noteDate === 'string' ? body.noteDate.trim() : '';
  const visitId = isNonEmptyId(body.visitId) ? body.visitId.trim() : '';

  if (!patientId) {
    return res.status(400).json({ success: false, message: 'Student reference is invalid.' });
  }
  if (!visitId) {
    return res.status(400).json({ success: false, message: 'Select a saved encounter before adding a Patient Card note.' });
  }
  if (!note || note.length > 5000 || !isValidPatientCardDate(noteDate)) {
    return res.status(400).json({
      success: false,
      message: !note
        ? 'Enter a clinical note before saving.'
        : note.length > 5000
          ? 'Clinical notes cannot exceed 5000 characters.'
          : 'Enter the date in DD/MM/YY format.',
    });
  }

  try {
    const patient = await prisma.patient.findUnique({ where: { id: patientId } });
    if (!patient || patient.patientCategory !== 'Student') {
      return res.status(404).json({ success: false, message: 'Student folder not found.' });
    }

    const visit = await prisma.clinicVisit.findFirst({
      where: {
        id: visitId,
        OR: [
          { patientRecordId: patient.id },
          ...(patient.patientId ? [{ patientId: patient.patientId }] : []),
        ],
      },
    });
    if (!visit) {
      return res.status(409).json({
        success: false,
        message: 'A saved encounter is required before a Patient Card note can be added.',
      });
    }

    const examination = visit.examination && typeof visit.examination === 'object'
      && !Array.isArray(visit.examination)
      ? visit.examination
      : {};
    const previousEncounterNotes = firstText(examination.encounterNotes, examination.encounter_notes);
    const savedNote = {
      id: crypto.randomUUID(),
      note,
      date: noteDate,
      author: trimString(req.user?.name || req.user?.username, 120),
      createdAt: new Date().toISOString(),
    };
    const updatedVisit = await prisma.clinicVisit.update({
      where: { id: visit.id },
      data: {
        examination: {
          ...examination,
          encounterNotes: [previousEncounterNotes, note].filter(Boolean).join('\n'),
          encounterNoteDate: noteDate,
          folderNotes: [
            ...(Array.isArray(examination.folderNotes) ? examination.folderNotes : []),
            savedNote,
          ],
        },
      },
    });

    await writeCardRoomAudit(
      req,
      'PATIENT_CARD_CLINICAL_NOTE_ADDED',
      'clinic_visit',
      String(updatedVisit.id),
      `Added a Patient Card note for visit ${updatedVisit.visitId || updatedVisit.patientId}.`
    );
    req.app?.get?.('io')?.emit('clinic:queue-updated');

    return res.status(200).json({
      success: true,
      message: 'Clinical note saved to the Patient Card.',
      data: {
        visitId: String(updatedVisit.id),
        note: savedNote,
      },
    });
  } catch (error) {
    console.error('Failed to add a Patient Card clinical note:', error);
    return res.status(500).json({
      success: false,
      message: 'Unable to save the clinical note.',
    });
  }
};

export const routeReturningCardRoomPatient = async (req, res) => {
  const id = isNonEmptyId(req.params.id) ? req.params.id.trim() : '';
  const body = req.body || {};
  const destinationRoom = trimString(body.destinationRoom, 40);
  const priority = trimString(body.priority, 20) || 'Normal';
  const routingNote = trimString(body.routingNote, 500);
  const hasPatientCardNote = Object.prototype.hasOwnProperty.call(body, 'patientCardNote');
  const patientCardNote = typeof body.patientCardNote === 'string' ? body.patientCardNote.trim() : '';
  const patientCardNoteDate = typeof body.patientCardNoteDate === 'string'
    ? body.patientCardNoteDate.trim()
    : '';
  const patientCardNoteHasInvalidType =
    hasPatientCardNote && typeof body.patientCardNote !== 'string';

  if (
    patientCardNoteHasInvalidType ||
    patientCardNote.length > 5000 ||
    (patientCardNote && !isValidPatientCardDate(patientCardNoteDate))
  ) {
    return res.status(400).json({
      success: false,
      message: patientCardNoteHasInvalidType
        ? 'Clinical notes must be text.'
        : patientCardNote.length > 5000
          ? 'Clinical notes cannot exceed 5000 characters.'
          : 'Enter a valid encounter date in DD/MM/YY format.',
    });
  }

  if (
    !id ||
    !['Examination Room', 'Emergency Room'].includes(destinationRoom) ||
    !validPriorities.has(priority) ||
    (destinationRoom === 'Examination Room' && priority === 'Emergency')
  ) {
    return res.status(400).json({
      success: false,
      message: 'Choose a valid destination room and priority.',
    });
  }

  try {
    const patient = await prisma.patient.findUnique({ where: { id } });
    if (!patient) return res.status(404).json({ success: false, message: 'Student folder not found.' });
    if (patient.patientCategory !== 'Student') {
      return res.status(409).json({ success: false, message: 'Only student folders can be routed from this page.' });
    }
    if (
      patientCardNote &&
      !(await getActiveRolePermissions(req.user?.activeRole || req.user?.role))
        .includes('clinical_records:create')
    ) {
      return res.status(403).json({
        success: false,
        message: 'Your active role cannot add Patient Card clinical notes.',
      });
    }

    const emergency = destinationRoom === 'Emergency Room';
    const destination = await prisma.department.findFirst({
      where: {
        status: 'Active',
        usesQueue: true,
        ...(emergency
          ? {
              OR: [
                { name: { contains: 'Emergency', mode: 'insensitive' } },
                { code: { equals: 'ER', mode: 'insensitive' } },
              ],
            }
          : { name: { contains: 'Examination', mode: 'insensitive' } }),
      },
      orderBy: [{ code: 'asc' }, { name: 'asc' }],
    });
    if (!destination) {
      return res.status(409).json({
        success: false,
        message: `No active ${destinationRoom} queue is configured.`,
      });
    }

    const now = new Date();
    const visitId = await createVisitId(now);
    const { clinicDate, queueNumber } = await createQueueNumber(destination, now);
    const userId = String(req.user?.id ?? req.user?._id ?? '');
    const visitType = emergency ? 'Emergency Visit' : 'Follow-up Visit';
    const routedStatus = queueStatusForRoom(destination.name);
    const { visit, queue, folderStatus } = await prisma.$transaction(async (transaction) => {
      await transaction.$queryRaw`SELECT "id" FROM "patients" WHERE "id" = ${patient.id} FOR UPDATE`;
      const lockedPatient = await transaction.patient.findUnique({ where: { id: patient.id } });
      if (!lockedPatient || lockedPatient.patientCategory !== 'Student') {
        const error = new Error('Student folder was not found or is no longer available.');
        error.statusCode = 404;
        throw error;
      }

      const activeQueue = await transaction.queue.findFirst({
        where: {
          patientId: lockedPatient.patientId,
          clinicDate,
          status: { in: activePatientQueueStatuses },
        },
        orderBy: { arrivedAt: 'desc' },
      });
      if (activeQueue) {
        const error = new Error(
          activeQueue.status === 'in_progress'
            ? `This student is already receiving care in ${activeQueue.department}. Manage the active visit before routing again.`
            : `This student already has an active visit in ${activeQueue.department}. Manage the existing visit before routing again.`
        );
        error.statusCode = 409;
        error.activeQueue = activeQueue;
        throw error;
      }

      if (![
        'In Card Room',
        'Available',
        'Available in Card Room',
        'With Room',
        'With Examination Room',
        'With Emergency Room',
      ].includes(lockedPatient.folderStatus)) {
        const error = new Error(
          `This student's folder is currently ${lockedPatient.folderStatus || 'not available'}. It cannot be routed from this status.`
        );
        error.statusCode = 409;
        error.folderStatus = lockedPatient.folderStatus || 'Unknown';
        throw error;
      }

      const createdVisit = await transaction.clinicVisit.create({
        data: {
          visitId,
          patientRecordId: lockedPatient.id,
          patientId: lockedPatient.patientId,
          patientName: lockedPatient.fullName,
          visitDate: now,
          department: destination.name,
          visitType: toPrismaVisitType(visitType),
          priority,
          status: queueVisitStatus[routedStatus],
          registeredBy: userId || null,
          emergency,
          examination: routingNote || patientCardNote
            ? {
                ...(routingNote ? { chiefComplaint: routingNote } : {}),
                ...(patientCardNote
                  ? {
                      encounterNotes: patientCardNote,
                      encounterNoteDate: patientCardNoteDate,
                      folderNotes: [{
                        id: crypto.randomUUID(),
                        note: patientCardNote,
                        date: patientCardNoteDate,
                        author: trimString(req.user?.name || req.user?.username, 120),
                        createdAt: now.toISOString(),
                      }],
                    }
                  : {}),
              }
            : undefined,
        },
      });
      const createdQueue = await transaction.queue.create({
        data: {
          patientId: lockedPatient.patientId,
          patientName: lockedPatient.fullName,
          visitId: createdVisit.id,
          queueNumber,
          clinicDate,
          visitType,
          priority,
          department: destination.name,
          status: routedStatus,
          arrivedAt: now,
          isEmergency: emergency,
          routingNote,
          folderHandoverStatus: 'Sent to Room',
          handoverStatus: 'With Room',
          createdBy: userId || null,
        },
      });
      const folderStatus = `With ${destinationRoom}`;
      await transaction.patient.update({
        where: { id: lockedPatient.id },
        data: { folderStatus },
      });
      return { visit: createdVisit, queue: createdQueue, folderStatus };
    });

    if (emergency) {
      try {
        await notifyEmergencyQueueArrival({ ...queue, _id: queue.id });
      } catch (notificationError) {
        console.error('Emergency returning-patient route saved, but notification failed:', notificationError);
      }
    }
    emitQueueChanged(req, { ...queue, patientRecordId: patient.id }, ['patient:routed']);
    const io = req.app?.get?.('io');
    if (io) {
      io.emit('folder:updated', {
        patientRecordId: patient.id,
        patientId: patient.patientId,
        folderStatus,
        visitId: visit.id,
      });
    }
    const auditRecorded = await writeCardRoomAudit(
      req,
      'CARD_ROOM_RETURNING_PATIENT_ROUTED',
      'clinic_visit',
      visit.id,
      `Routed returning student ${patient.patientId} to ${destination.name} (${queue.queueNumber}).`
    );

    return res.status(201).json({
      success: true,
      message: `Returning student and their folder and Patient Card routed to ${destination.name}; handover marked Sent to Room.`,
      data: {
        patient: { ...patientSummary(patient), folderStatus },
        visit: { ...visit, _id: visit.id },
        queue: { ...queue, _id: queue.id },
        folderStatus,
      },
      auditRecorded,
    });
  } catch (error) {
    if (error?.statusCode === 404) {
      return res.status(404).json({ success: false, message: error.message });
    }
    if (error?.statusCode === 409) {
      return res.status(409).json({
        success: false,
        message: error.message,
        requiresConfirmation: false,
        activeQueue: queueSummary(error.activeQueue),
        hasActiveVisit: Boolean(error.activeQueue),
        activeVisit: queueSummary(error.activeQueue),
        ...(error.folderStatus ? { folderStatus: error.folderStatus } : {}),
      });
    }
    if (error?.code === 'P2002') {
      return res.status(409).json({
        success: false,
        message: 'A visit or queue number conflict occurred. Refresh the folder and try again.',
      });
    }
    console.error('Failed to route returning Card Room student:', error);
    return res.status(500).json({ success: false, message: 'Unable to route the returning student.' });
  }
};

export const getNextCardRoomMedicalRecordNumber = async (req, res) => {
  try {
    const identifiers = await generatePatientIdentifiers();
    return res.status(200).json({
      success: true,
      data: { medicalRecordNumber: identifiers.patientId },
    });
  } catch (error) {
    console.error('Failed to generate the next Card Room medical record number:', error);
    return res.status(500).json({
      success: false,
      message: 'Unable to generate a medical record number.',
    });
  }
};

export const createCardRoomPatient = async (req, res) => {
  const input = req.body || {};
  const medicalRecordNumber = trimString(input.medicalRecordNumber || input.patientId, 80).toUpperCase();
  const firstName = trimString(input.firstName, 60);
  const fatherName = trimString(input.fatherName, 60);
  const grandfatherName = trimString(input.grandfatherName, 60);
  const fullName =
    [firstName, fatherName, grandfatherName].filter(Boolean).join(' ').slice(0, 200) ||
    trimString(input.fullName, 200);
  const patientCategory = trimString(input.patientCategory, 50);
  const sex = trimString(input.sex, 20);
  const phoneNumber = trimString(input.phoneNumber, 30);
  const dobDay = input.dobDay === '' || input.dobDay == null ? null : Number(input.dobDay);
  const dobMonth = input.dobMonth === '' || input.dobMonth == null ? null : Number(input.dobMonth);
  const dobYear = input.dobYear === '' || input.dobYear == null ? null : Number(input.dobYear);
  const hasDobPart = [dobDay, dobMonth, dobYear].some((part) => part !== null);
  const hasCompleteDob = [dobDay, dobMonth, dobYear].every((part) => Number.isInteger(part));
  const ageInput = input.age === '' || input.age == null ? null : Number(input.age);
  const ageManualOverride = input.ageManualOverride === true;
  const calculatedAge = hasCompleteDob ? calculateEthiopianAge(dobYear, dobMonth, dobDay) : null;
  const age = hasCompleteDob && !ageManualOverride ? calculatedAge : ageInput;
  const registrationDateValue = trimString(input.dateOfRegistration, 10) || getClinicDateKey(new Date());
  const dateOfRegistration = new Date(`${registrationDateValue}T00:00:00.000Z`);
  const validRegistrationDate =
    /^\d{4}-\d{2}-\d{2}$/.test(registrationDateValue) &&
    !Number.isNaN(dateOfRegistration.getTime()) &&
    dateOfRegistration.toISOString().slice(0, 10) === registrationDateValue;
  const governmentIdNumber = trimString(input.governmentIdNumber, 80).toUpperCase();
  const universityIdNumber = trimString(input.universityIdNumber, 80).toUpperCase();
  const facilityName = trimString(input.facilityName, 200) || 'MAU  Campus Student Clinic';
  const destinationRoom = trimString(input.destinationRoom, 40) || 'Examination Room';
  const priority = trimString(input.priority, 20) || 'Normal';
  const routingNote = trimString(input.routingNote, 500);

  const nameIsValid = [firstName, fatherName, grandfatherName].every(
    (part) => part.length >= 2 && /^\p{L}[\p{L}\p{M} .'-]*$/u.test(part)
  );

  if (
    !medicalRecordNumber ||
    !/^[\p{L}\p{N}./-]{3,80}$/u.test(medicalRecordNumber) ||
    !nameIsValid ||
    fullName.length < 2 ||
    (input.patientCategory && patientCategory !== 'Student') ||
    (input.patientType && input.patientType !== 'New Patient') ||
    !['Female', 'Male'].includes(sex) ||
    (phoneNumber && !/^[+()\d\s-]{6,30}$/.test(phoneNumber)) ||
    !Number.isInteger(age) ||
    age < 0 ||
    age > 125 ||
    !validRegistrationDate ||
    (hasDobPart &&
      (!hasCompleteDob ||
        dobDay < 1 ||
        dobMonth < 1 ||
        dobMonth > 13 ||
        dobYear < 1 ||
        dobYear > 9999 ||
        dobDay > (dobMonth === 13 ? ((dobYear + 1) % 4 === 0 ? 6 : 5) : 30) ||
        calculatedAge < 0 ||
        calculatedAge > 125)) ||
    !validPriorities.has(priority) ||
    !['Examination Room', 'Emergency Room'].includes(destinationRoom) ||
    (destinationRoom !== 'Emergency Room' && priority === 'Emergency') ||
    !universityIdNumber ||
    !/^[\p{L}\p{N}./-]{3,80}$/u.test(universityIdNumber) ||
    !trimString(input.academicDepartment || input.departmentFaculty, 120) ||
    (governmentIdNumber && !/^[\p{L}\p{N}./-]{3,80}$/u.test(governmentIdNumber)) ||
    (universityIdNumber && !/^[\p{L}\p{N}./-]{3,80}$/u.test(universityIdNumber))
  ) {
    return res.status(400).json({
      success: false,
      message: 'Provide a unique MRN, valid student details, age, destination room, and registration date.',
    });
  }

  try {
    const duplicateOr = [];
    duplicateOr.push({ patientId: { equals: medicalRecordNumber, mode: 'insensitive' } });
    if (governmentIdNumber) {
      duplicateOr.push({ governmentIdNumber: { equals: governmentIdNumber, mode: 'insensitive' } });
    }
    if (universityIdNumber) {
      duplicateOr.push({ universityIdNumber: { equals: universityIdNumber, mode: 'insensitive' } });
    }

    const duplicatePatient = await prisma.patient.findFirst({
      where: { OR: duplicateOr },
    });

    if (duplicatePatient) {
      return res.status(409).json({
        success: false,
        message: 'This student or medical record number already exists. Use Returning Student Patient instead.',
        existingPatient: patientSummary(duplicatePatient),
      });
    }

    const identifiers = await generatePatientIdentifiers();
    const region = trimString(input.region, 100);
    const woreda = trimString(input.woredaSubcity || input.woreda, 100);
    const kebele = trimString(input.kebele, 100);
    const campus = trimString(input.campus, 120);
    const academicDepartment = trimString(input.academicDepartment || input.departmentFaculty, 120);
    const address = [region, woreda, kebele].filter(Boolean).join(', ');
    const currentUserId = String(req.user?.id ?? req.user?._id ?? '');
    const emergency = destinationRoom === 'Emergency Room';
    const destination = await prisma.department.findFirst({
      where: {
        status: 'Active',
        usesQueue: true,
        ...(emergency
          ? { OR: [{ name: { contains: 'Emergency', mode: 'insensitive' } }, { code: { equals: 'ER', mode: 'insensitive' } }] }
          : { name: { contains: 'Examination', mode: 'insensitive' } }),
      },
      orderBy: [{ code: 'asc' }, { name: 'asc' }],
    });
    if (!destination) {
      return res.status(409).json({
        success: false,
        message: `No active ${destinationRoom} queue is configured. Configure it before registering this student.`,
      });
    }

    const now = new Date();
    const visitId = await createVisitId(now);
    const { clinicDate, queueNumber } = await createQueueNumber(destination, now);
    const visitPriority = emergency ? 'Emergency' : priority;
    const visitType = emergency ? 'Emergency Visit' : 'New Visit';
    const routedStatus = queueStatusForRoom(destination.name);
    const registrationPayload = {
      ...identifiers,
      patientId: medicalRecordNumber,
      fullName,
      firstName,
      fatherName,
      grandfatherName,
      sex,
      dateOfBirth: null,
      dobDay,
      dobMonth,
      dobYear,
      age,
      facilityName,
      dateOfRegistration,
      formVersion: 'FMOH ver 02/02',
      patientType: 'NewPatient',
      governmentIdNumber: governmentIdNumber || null,
      universityIdNumber,
      allergies: [],
      chronicConditions: [],
      phoneNumber,
      patientCategory: 'Student',
      campus,
      academicDepartment,
      region,
      town: '',
      woreda,
      kebele,
      dormBlock: '',
      houseNumber: '',
      address,
      folderStatus: 'With Room',
      createdBy: currentUserId || null,
      updatedBy: currentUserId || null,
    };

    const { patient, visit, queue } = await prisma.$transaction(async (transaction) => {
      const createdPatient = await transaction.patient.create({ data: registrationPayload });
      const createdVisit = await transaction.clinicVisit.create({
        data: {
          visitId,
          patientRecordId: createdPatient.id,
          patientId: createdPatient.patientId,
          patientName: createdPatient.fullName,
          visitDate: now,
          department: destination.name,
          visitType: toPrismaVisitType(visitType),
          priority: visitPriority,
          status: queueVisitStatus[routedStatus],
          registeredBy: currentUserId || null,
          emergency,
        },
      });
      const createdQueue = await transaction.queue.create({
        data: {
          patientId: createdPatient.patientId,
          patientName: createdPatient.fullName,
          visitId: createdVisit.id,
          queueNumber,
          clinicDate,
          visitType,
          priority: visitPriority,
          department: destination.name,
          status: routedStatus,
          arrivedAt: now,
          isEmergency: emergency,
          routingNote,
          folderHandoverStatus: 'Sent to Room',
          handoverStatus: 'With Room',
          createdBy: currentUserId || null,
        },
      });
      return { patient: createdPatient, visit: createdVisit, queue: createdQueue };
    });

    if (emergency) {
      try {
        await notifyEmergencyQueueArrival({ ...queue, _id: queue.id });
      } catch (notificationError) {
        console.error('Emergency queue registration succeeded, but notification failed:', notificationError);
      }
    }
    emitQueueChanged(req, { ...queue, patientRecordId: patient.id }, ['patient:routed']);

    const auditRecorded = await writeCardRoomAudit(
      req,
      'CARD_ROOM_PATIENT_CREATED',
      'patients',
      patient.id,
      `Registered student ${patient.patientId} and routed to ${destination.name} (${queue.queueNumber}).`
    );

    return res.status(201).json({
      success: true,
      message: auditRecorded
        ? `Student folder and Patient Card registered and routed to ${destination.name}; handover marked Sent to Room.`
        : 'Student folder and queue saved, but the audit event could not be recorded.',
      data: {
        ...patientSummary(patient),
        patientStatus: 'Waiting',
        visits: [{
          ...visit,
          _id: visit.id,
          queue: { ...queue, _id: queue.id },
        }],
        visit: { ...visit, _id: visit.id },
        queue: { ...queue, _id: queue.id },
      },
      auditRecorded,
    });
  } catch (error) {
    if (error?.code === 'P2002') {
      return res.status(409).json({
        success: false,
        message: 'This student ID or medical record number already exists. Use Returning Student Patient instead.',
      });
    }
    console.error('Failed to register Card Room patient:', error);
    return res.status(500).json({ success: false, message: 'Unable to register patient.' });
  }
};

export const getCardRoomPatient = async (req, res) => {
  const id = isNonEmptyId(req.params.id) ? req.params.id.trim() : '';
  if (!id) return res.status(400).json({ success: false, message: 'Patient reference is invalid.' });

  try {
    const patient = await prisma.patient.findUnique({ where: { id } });
    if (!patient) return res.status(404).json({ success: false, message: 'Patient record not found.' });

    const visits = await prisma.clinicVisit.findMany({
      where: {
        OR: [{ patientRecordId: patient.id }, { patientId: patient.patientId }],
      },
      select: {
        id: true,
        visitId: true,
        patientRecordId: true,
        patientId: true,
        visitDate: true,
        department: true,
        visitType: true,
        priority: true,
        status: true,
        emergency: true,
      },
      orderBy: { visitDate: 'desc' },
      take: 100,
    });

    const visitIds = visits.map((v) => v.id).filter(Boolean);
    const queues = await prisma.queue.findMany({
      where: {
        OR: [
          { patientId: patient.patientId },
          ...(visitIds.length ? [{ visitId: { in: visitIds } }] : []),
        ],
      },
      select: {
        id: true,
        visitId: true,
        queueNumber: true,
        clinicDate: true,
        department: true,
        status: true,
        arrivedAt: true,
        folderHandoverStatus: true,
        handoverStatus: true,
        receivedByCardRoomAt: true,
        receivedByStaffName: true,
      },
      orderBy: { arrivedAt: 'desc' },
    });

    const transfers = await prisma.examinationCardRoomTransfer.findMany({
      where: { patientRecordId: patient.id, visitId: { in: visits.map((visit) => visit.id) } },
      select: {
        id: true,
        visitId: true,
        sourceRoom: true,
        status: true,
        handoverStatus: true,
        receivedByCardRoomAt: true,
        receivedByStaffName: true,
      },
    });
    const queueByVisitId = new Map(
      queues.filter((q) => q.visitId).map((q) => [String(q.visitId), { ...q, _id: q.id }])
    );
    const transferByVisitId = new Map(
      transfers.filter((transfer) => transfer.visitId).map((transfer) => [
        String(transfer.visitId),
        {
          id: transfer.id,
          _id: transfer.id,
          visitId: transfer.visitId,
          department: transfer.sourceRoom || 'Examination Room',
          status: transfer.handoverStatus === 'Received & Archived' ? 'returned' : 'completed',
          folderHandoverStatus: transfer.handoverStatus === 'Received & Archived' ? 'In Card Room' : 'Sent to Room',
          handoverStatus: transfer.handoverStatus,
          receivedByCardRoomAt: transfer.receivedByCardRoomAt,
          receivedByStaffName: transfer.receivedByStaffName,
        },
      ])
    );
    const latestQueue = queues[0] || null;
    const activeQueue = queues.find(
      (queue) => queue.clinicDate === getClinicDateKey(new Date()) &&
        activePatientQueueStatuses.includes(queue.status)
    ) || null;

    return res.status(200).json({
      success: true,
      data: {
        ...patientSummary(patient),
        patientStatus: activeQueue?.status || latestQueue?.status || visits[0]?.status || 'Registered',
        folderStatus: activeQueue ? `With ${activeQueue.department}` : patient.folderStatus || 'In Card Room',
        visits: visits.map((visit) => ({
          ...visit,
          _id: visit.id,
          queue:
            queueByVisitId.get(String(visit.id)) ||
            transferByVisitId.get(String(visit.id)) ||
            null,
        })),
      },
    });
  } catch (error) {
    console.error('Failed to load Card Room patient details:', error);
    return res.status(500).json({ success: false, message: 'Unable to load patient record.' });
  }
};

export const getCardRoomPatientClinicalRecords = async (req, res) => {
  const id = isNonEmptyId(req.params.id) ? req.params.id.trim() : '';
  if (!id) return res.status(400).json({ success: false, message: 'Patient reference is invalid.' });

  try {
    const patient = await prisma.patient.findUnique({
      where: { id },
      select: { id: true, patientId: true },
    });
    if (!patient) return res.status(404).json({ success: false, message: 'Patient record not found.' });

    const [legacyRecords, visitDiagnoses] = await Promise.all([
      prisma.patientRecord.findMany({
        where: { patientId: patient.patientId },
        select: {
          id: true,
          patientId: true,
          patientName: true,
          department: true,
          doctorName: true,
          diagnosis: true,
          isEmergency: true,
          createdAt: true,
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
      prisma.clinicVisit.findMany({
        where: {
          OR: [{ patientRecordId: patient.id }, { patientId: patient.patientId }],
          NOT: { diagnosis: null },
        },
        select: {
          id: true,
          visitId: true,
          visitDate: true,
          department: true,
          diagnosis: true,
          attendedByStaffId: true,
        },
        orderBy: { visitDate: 'desc' },
        take: 100,
      }),
    ]);

    const staffIds = [
      ...new Set(visitDiagnoses.map((v) => v.attendedByStaffId).filter(Boolean)),
    ];
    const staffList = staffIds.length
      ? await prisma.staff.findMany({
          where: { id: { in: staffIds } },
          select: { id: true, name: true },
        })
      : [];
    const staffNameById = new Map(staffList.map((s) => [s.id, s.name]));

    const filteredVisitDiagnoses = visitDiagnoses.filter(
      (v) => typeof v.diagnosis === 'string' && v.diagnosis.trim().length > 0
    );

    return res.status(200).json({
      success: true,
      data: {
        records: [
          ...legacyRecords.map((record) => ({
            id: String(record.id),
            source: 'Patient record',
            date: record.createdAt || null,
            department: record.department || '',
            professional: record.doctorName || '',
            diagnosis: record.diagnosis || '',
          })),
          ...filteredVisitDiagnoses.map((visit) => ({
            id: String(visit.id),
            visitId: visit.visitId || '',
            source: 'Clinic visit',
            date: visit.visitDate || null,
            department: visit.department || '',
            professional: visit.attendedByStaffId
              ? staffNameById.get(visit.attendedByStaffId) || ''
              : '',
            diagnosis: visit.diagnosis,
          })),
        ].sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0)),
      },
    });
  } catch (error) {
    console.error('Failed to load authorized patient clinical records:', error);
    return res.status(500).json({ success: false, message: 'Unable to load clinical records.' });
  }
};

export const updateCardRoomPatient = async (req, res) => {
  const id = isNonEmptyId(req.params.id) ? req.params.id.trim() : '';
  if (!id) return res.status(400).json({ success: false, message: 'Patient reference is invalid.' });

  const input = req.body || {};
  const updates = {};

  for (const field of editablePatientFields) {
    if (input[field] === undefined) continue;
    if (field === 'age') {
      const age = input.age === '' || input.age === null ? null : Number(input.age);
      if (age !== null && (!Number.isInteger(age) || age < 0 || age > 125)) {
        return res
          .status(400)
          .json({ success: false, message: 'Age must be a whole number between 0 and 125.' });
      }
      updates.age = age;
    } else if (field === 'dateOfBirth') {
      const dateValue = typeof input.dateOfBirth === 'string' ? input.dateOfBirth.trim() : '';
      const date = dateValue ? new Date(`${dateValue}T00:00:00.000Z`) : null;
      if (
        date &&
        (!/^\d{4}-\d{2}-\d{2}$/.test(dateValue) ||
          Number.isNaN(date.getTime()) ||
          date.toISOString().slice(0, 10) !== dateValue ||
          date > new Date())
      ) {
        return res.status(400).json({ success: false, message: 'Date of birth is invalid.' });
      }
      updates.dateOfBirth = date;
      if (date) {
        const { year, month, day } = getClinicDateParts(new Date());
        const today = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
        const birthDate = new Date(
          Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())
        );
        const age =
          today.getUTCFullYear() -
          birthDate.getUTCFullYear() -
          (today < new Date(Date.UTC(today.getUTCFullYear(), birthDate.getUTCMonth(), birthDate.getUTCDate()))
            ? 1
            : 0);
        if (age < 0 || age > 125) {
          return res.status(400).json({
            success: false,
            message: 'Date of birth must produce an age between 0 and 125.',
          });
        }
        updates.age = age;
      }
    } else if (['allergies', 'chronicConditions'].includes(field)) {
      updates[field] = normalizeStringArray(input[field]);
    } else {
      const max =
        field === 'address'
          ? 500
          : ['governmentIdNumber', 'universityIdNumber'].includes(field)
            ? 80
            : field === 'houseNumber'
              ? 40
              : ['phoneNumber', 'emergencyContactPhone'].includes(field)
                ? 30
                : 120;
      const value = trimString(input[field], max);
      if (field === 'fullName' && value.length < 2) {
        return res.status(400).json({ success: false, message: 'Full name is required.' });
      }
      if (field === 'patientCategory' && !validCategories.has(value)) {
        return res.status(400).json({ success: false, message: 'Select a valid patient category.' });
      }
      if (field === 'sex' && !validSex.has(value)) {
        return res.status(400).json({ success: false, message: 'Select a valid sex value.' });
      }
      if (
        ['phoneNumber', 'emergencyContactPhone'].includes(field) &&
        value &&
        !/^[+()\d\s-]{6,30}$/.test(value)
      ) {
        return res.status(400).json({ success: false, message: 'Phone number format is invalid.' });
      }
      if (
        ['governmentIdNumber', 'universityIdNumber'].includes(field) &&
        value &&
        !/^[\p{L}\p{N}./-]{3,80}$/u.test(value)
      ) {
        return res
          .status(400)
          .json({ success: false, message: 'Identification number format is invalid.' });
      }
      updates[field] = ['governmentIdNumber', 'universityIdNumber'].includes(field)
        ? value
          ? value.toUpperCase()
          : null
        : value;
    }
  }

  if (!Object.keys(updates).length) {
    return res
      .status(400)
      .json({ success: false, message: 'Provide at least one demographic field to update.' });
  }
  if (input.dateOfBirth && input.age !== undefined && input.age !== null && input.age !== '') {
    return res
      .status(400)
      .json({ success: false, message: 'Provide date of birth or age, not both.' });
  }

  try {
    const patient = await prisma.patient.findUnique({ where: { id } });
    if (!patient) return res.status(404).json({ success: false, message: 'Patient record not found.' });

    if (
      ['firstName', 'fatherName', 'grandfatherName'].some((field) => input[field] !== undefined) &&
      input.fullName === undefined
    ) {
      const fullName = [
        updates.firstName ?? patient.firstName,
        updates.fatherName ?? patient.fatherName,
        updates.grandfatherName ?? patient.grandfatherName,
      ].filter(Boolean).join(' ').trim();
      if (fullName.length < 2) {
        return res.status(400).json({
          success: false,
          message: "Enter enough name details to keep the student's full name identifiable.",
        });
      }
      updates.fullName = fullName;
    }

    if (updates.governmentIdNumber || updates.universityIdNumber) {
      const dupOr = [
        ...(updates.governmentIdNumber ? [{ governmentIdNumber: updates.governmentIdNumber }] : []),
        ...(updates.universityIdNumber ? [{ universityIdNumber: updates.universityIdNumber }] : []),
      ];
      const duplicate = await prisma.patient.findFirst({
        where: {
          NOT: { id: patient.id },
          OR: dupOr,
        },
        select: { id: true },
      });
      if (duplicate) {
        return res.status(409).json({
          success: false,
          message: 'That identification number is already assigned to another patient.',
        });
      }
    }

    if (
      updates.age !== undefined &&
      updates.age !== null &&
      updates.dateOfBirth === undefined &&
      patient.dateOfBirth
    ) {
      updates.dateOfBirth = null;
    }

    const changes = Object.entries(updates)
      .filter(([field, value]) => String(patient[field] ?? '') !== String(value ?? ''))
      .map(([field, value]) => ({ field, from: patient[field] ?? '', to: value ?? '' }));

    const currentUserId = String(req.user?.id ?? req.user?._id ?? '');
    const updatedPatient = await prisma.patient.update({
      where: { id: patient.id },
      data: {
        ...updates,
        ...(currentUserId ? { updatedBy: currentUserId } : {}),
      },
    });

    const auditRecorded = changes.length
      ? await writeCardRoomAudit(
          req,
          'CARD_ROOM_PATIENT_UPDATED',
          'patients',
          updatedPatient.id,
          `Updated demographic details for ${updatedPatient.patientId}.`,
          changes
        )
      : true;

    return res.status(200).json({
      success: true,
      message: auditRecorded
        ? 'Patient demographics updated.'
        : 'Patient demographics updated, but the audit event could not be recorded.',
      data: patientSummary(updatedPatient),
      auditRecorded,
    });
  } catch (error) {
    console.error('Failed to update Card Room patient demographics:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Unable to update patient demographics.' });
  }
};

export const createCardRoomVisit = async (req, res) => {
  const { patientId, visitType, priority = 'Normal', departmentId, idempotencyKey } = req.body || {};

  if (
    typeof patientId !== 'string' ||
    !patientId.trim() ||
    !validVisitTypes.has(visitType) ||
    !validPriorities.has(priority) ||
    (departmentId !== undefined && !isNonEmptyId(departmentId)) ||
    typeof idempotencyKey !== 'string' ||
    !/^[\w-]{16,100}$/.test(idempotencyKey)
  ) {
    return res.status(400).json({
      success: false,
      message:
        'Select an existing patient, visit type, priority, and unique submission key.',
    });
  }

  try {
    const existing = await prisma.clinicVisit.findFirst({
      where: { idempotencyKey },
    });

    if (existing) {
      const queue = await prisma.queue.findFirst({
        where: { visitId: existing.id },
        select: { id: true, queueNumber: true, status: true, department: true },
      });
      return res.status(200).json({
        success: true,
        duplicate: true,
        message: 'This visit request was already registered.',
        data: {
          visit: { ...existing, _id: existing.id },
          queue: queue ? { ...queue, _id: queue.id } : null,
        },
      });
    }

    const cleanPatientRef = patientId.trim();
    const patient = await prisma.patient.findFirst({
      where: {
        OR: [{ patientId: cleanPatientRef }, { cardNumber: cleanPatientRef }],
      },
    });
    if (!patient) {
      return res.status(404).json({
        success: false,
        message: 'Patient not found. Search and select a registered patient.',
      });
    }

    const emergency = visitType === 'Emergency Visit' || priority === 'Emergency';
    const activeDepartments = await prisma.department.findMany({
      where: { status: 'Active', usesQueue: true },
      orderBy: [{ code: 'asc' }, { name: 'asc' }],
    });

    let destination = null;
    if (emergency) {
      destination =
        activeDepartments.find(
          (d) =>
            String(d.code || '').trim().toLowerCase() === 'er' ||
            /emergency/i.test(String(d.name || ''))
        ) || null;
    } else if (departmentId) {
      destination =
        activeDepartments.find(
          (d) =>
            d.id === departmentId.trim() &&
            String(d.code || '').trim().toUpperCase() !== 'CARD'
        ) || null;
    } else {
      destination =
        activeDepartments.find((d) => /examination/i.test(String(d.name || ''))) || null;
    }

    if (!destination) {
      return res.status(409).json({
        success: false,
        message: emergency
          ? 'No active Emergency Room queue is configured. Configure it before registering emergency visits.'
          : 'Select an active department that supports patient queues.',
      });
    }

    const now = new Date();
    const visitId = await createVisitId(now);
    const { clinicDate, queueNumber } = await createQueueNumber(destination, now);
    const currentUserId = String(req.user?.id ?? req.user?._id ?? '');
    const effectivePriority = emergency ? 'Emergency' : priority;
    const routedStatus = queueStatusForRoom(destination.name);

    const { visit, queue } = await prisma.$transaction(async (transaction) => {
      const createdVisit = await transaction.clinicVisit.create({
        data: {
          visitId,
          patientRecordId: patient.id,
          patientId: patient.patientId,
          patientName: patient.fullName,
          visitDate: now,
          department: destination.name,
          visitType: toPrismaVisitType(visitType),
          priority: effectivePriority,
          status: queueVisitStatus[routedStatus],
          idempotencyKey,
          registeredBy: currentUserId || null,
          emergency,
        },
      });

      const createdQueue = await transaction.queue.create({
        data: {
          patientId: patient.patientId,
          patientName: patient.fullName,
          visitId: createdVisit.id,
          queueNumber,
          clinicDate,
          visitType,
          priority: effectivePriority,
          department: destination.name,
          status: routedStatus,
          arrivedAt: now,
          isEmergency: emergency,
          folderHandoverStatus: 'Sent to Room',
          handoverStatus: 'With Room',
          createdBy: currentUserId || null,
        },
      });
      await transaction.patient.update({
        where: { id: patient.id },
        data: { folderStatus: 'With Room' },
      });
      return { visit: createdVisit, queue: createdQueue };
    });

    let emergencyNotificationWarning = '';
    if (emergency) {
      try {
        await notifyEmergencyQueueArrival({ ...queue, _id: queue.id });
      } catch (notificationError) {
        console.error(
          'Emergency queue registration succeeded, but Clinic Head notification failed:',
          notificationError
        );
        emergencyNotificationWarning =
          'Emergency visit was registered, but the Clinic Head notification could not be created.';
      }
    }

    const auditRecorded = await writeCardRoomAudit(
      req,
      'CARD_ROOM_VISIT_REGISTERED',
      'clinic_visit',
      visit.id,
      `Registered ${visit.visitType} ${visit.visitId}; queue ${queue.queueNumber}.`
    );

    emitQueueChanged(req, queue, ['patient:routed']);

    return res.status(201).json({
      success: true,
      message: emergency
        ? `Emergency visit and the Individual Folder and Patient Card routed to ${destination.name} (${queue.queueNumber}); handover marked Sent to Room.${emergencyNotificationWarning ? ` ${emergencyNotificationWarning}` : ''}`
        : `Visit and the Individual Folder and Patient Card routed to ${destination.name} (${queue.queueNumber}); handover marked Sent to Room.`,
      data: {
        visit: { ...visit, _id: visit.id },
        queue: { ...queue, _id: queue.id },
      },
      auditRecorded,
    });
  } catch (error) {
    if (error?.code === 'P2002') {
      const existing = await prisma.clinicVisit.findFirst({ where: { idempotencyKey } });
      if (existing) {
        const queue = await prisma.queue.findFirst({ where: { visitId: existing.id } });
        return res.status(200).json({
          success: true,
          duplicate: true,
          message: 'This visit request was already registered.',
          data: {
            visit: { ...existing, _id: existing.id },
            queue: queue ? { ...queue, _id: queue.id } : null,
          },
        });
      }
    }
    console.error('Failed to register Card Room visit:', error);
    return res.status(500).json({ success: false, message: 'Unable to register patient visit.' });
  }
};

export const listCardRoomVisits = async (req, res) => {
  const { page, limit } = pageParams(req.query);
  const search = trimString(req.query.search, 100);
  const status = trimString(req.query.status, 40);
  if (status && !Object.prototype.hasOwnProperty.call(cardRoomVisitStatusValue, status)) {
    return res.status(400).json({ success: false, message: 'Select a valid visit status.' });
  }

  const now = new Date();
  const { start, end } = getClinicDayBounds(now);
  const where = {
    visitDate: { gte: start, lt: end },
    ...(status ? { status: cardRoomVisitStatusValue[status] } : {}),
    ...(search
      ? {
          OR: [
            { patientName: { contains: search, mode: 'insensitive' } },
            { patientId: { contains: search, mode: 'insensitive' } },
            { visitId: { contains: search, mode: 'insensitive' } },
          ],
        }
      : {}),
  };

  try {
    const [visits, total] = await Promise.all([
      prisma.clinicVisit.findMany({
        where,
        orderBy: [{ visitDate: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.clinicVisit.count({ where }),
    ]);
    const visitIds = visits.map((visit) => visit.id);
    const queues = visitIds.length
      ? await prisma.queue.findMany({
          where: { visitId: { in: visitIds } },
          select: {
            id: true,
            visitId: true,
            queueNumber: true,
            status: true,
            department: true,
          },
        })
      : [];
    const queueByVisitId = new Map(queues.map((queue) => [
      queue.visitId,
      { ...attachIdAliases(queue), queueNumber: displayQueueNumber(queue) },
    ]));

    return res.status(200).json({
      success: true,
      data: visits.map((visit) => ({
        ...attachIdAliases(visit),
        status: cardRoomVisitStatusLabel[visit.status] || visit.status,
        queue: queueByVisitId.get(visit.id) || null,
      })),
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    });
  } catch (error) {
    console.error('Failed to load Card Room visits:', error);
    return res.status(500).json({ success: false, message: 'Unable to load today’s visits.' });
  }
};

export const listCardRoomQueue = async (req, res) => {
  const { page, limit } = pageParams(req.query);
  const now = new Date();
  const clinicDate = parseClinicDate(req.query.date) || getClinicDateKey(now);
  if (req.query.date && !parseClinicDate(req.query.date)) {
    return res.status(400).json({ success: false, message: 'Choose a valid queue date.' });
  }

  const search = trimString(req.query.search, 100);
  const status = trimString(req.query.status, 40);
  const priority = trimString(req.query.priority, 20);
  const visitType = trimString(req.query.visitType, 40);
  const department = trimString(req.query.room || req.query.department, 120);
  const validQueueStatuses = new Set([
    'waiting',
    'called',
    'routed',
    'sent_to_examination',
    'in_progress',
    'in_consultation',
    'with_lab',
    'with_dispensary',
    'with_injection_dressing',
    'completed',
    'no_show',
    'cancelled',
    'returned',
  ]);

  if (
    (status && !validQueueStatuses.has(status)) ||
    (priority && !validPriorities.has(priority)) ||
    (visitType && !validVisitTypes.has(visitType)) ||
    (department && !['Examination Room', 'Emergency Room'].includes(department))
  ) {
    return res.status(400).json({ success: false, message: 'One or more queue filters are invalid.' });
  }

  try {
    const dateWhere = { clinicDate, department: { in: primaryQueueRooms } };
    const queuePatientRows = await prisma.queue.findMany({
      where: dateWhere,
      select: { patientId: true },
    });
    const linkedPatientIds = [...new Set(queuePatientRows.map(({ patientId }) => patientId).filter(Boolean))];
    const studentPatients = linkedPatientIds.length
      ? await prisma.patient.findMany({
          where: { patientId: { in: linkedPatientIds }, patientCategory: 'Student' },
          select: {
            id: true,
            patientId: true,
            fullName: true,
            firstName: true,
            fatherName: true,
            grandfatherName: true,
            universityIdNumber: true,
            sex: true,
            age: true,
            phoneNumber: true,
            patientCategory: true,
            dateOfRegistration: true,
            academicDepartment: true,
            region: true,
            woreda: true,
            kebele: true,
            address: true,
          },
        })
      : [];
    const patientByMedicalRecordNumber = new Map(
      studentPatients.map((patient) => [patient.patientId, patient])
    );
    const studentPatientIds = studentPatients.map((patient) => patient.patientId);
    const baseWhere = { ...dateWhere, patientId: { in: studentPatientIds } };
    const matchingPatientIds = search
      ? studentPatients
          .filter((patient) =>
            [patient.universityIdNumber, patient.patientId, patient.fullName]
              .some((value) => String(value || '').toLowerCase().includes(search.toLowerCase()))
          )
          .map((patient) => patient.patientId)
      : [];
    const where = {
      ...baseWhere,
      ...(status === 'returned'
        ? {
            AND: [{
              OR: [
                { status: 'returned' },
                {
                  AND: [
                    { status: 'completed' },
                    { folderHandoverStatus: { in: [returnedFolderStatus, 'Returned'] } },
                  ],
                },
              ],
            }],
          }
        : status === 'waiting'
          ? { status: { in: ['waiting', 'called', 'routed', 'sent_to_examination'] } }
        : status === 'in_consultation'
          ? { status: 'in_progress' }
        : status && !derivedQueueStatuses.has(status)
          ? { status }
          : {}),
      ...(priority ? { priority } : {}),
      ...(visitType ? { visitType } : {}),
      ...(department ? { department: { equals: department, mode: 'insensitive' } } : {}),
      ...(search
        ? {
            OR: [
              { patientName: { contains: search, mode: 'insensitive' } },
              { patientId: { contains: search, mode: 'insensitive' } },
              { queueNumber: { contains: search, mode: 'insensitive' } },
              { visitId: { contains: search, mode: 'insensitive' } },
              ...(matchingPatientIds.length ? [{ patientId: { in: matchingPatientIds } }] : []),
            ],
          }
        : {}),
    };
    const activeStatuses = activeServiceQueueStatuses;
    const isDerivedStatusFilter = derivedQueueStatuses.has(status);
    const [
      queueRows,
      total,
      totalCheckedInToday,
      newPatients,
      waitingInQueue,
      inExaminationRoom,
      inEmergencyRoom,
      completedReturned,
    ] = await Promise.all([
      prisma.queue.findMany({
        where,
        include: {
          visit: {
            select: {
              id: true,
              visitId: true,
              visitType: true,
              visitDate: true,
              examination: true,
            },
          },
        },
        orderBy: [{ priority: 'desc' }, { arrivedAt: 'asc' }, { id: 'asc' }],
        ...(isDerivedStatusFilter ? {} : { skip: (page - 1) * limit, take: limit }),
      }),
      prisma.queue.count({ where }),
      prisma.queue.count({ where: baseWhere }),
      prisma.queue.count({ where: { ...baseWhere, visitType: 'New Visit' } }),
      prisma.queue.count({ where: { ...baseWhere, status: { in: ['waiting', 'called', 'routed', 'sent_to_examination'] } } }),
      prisma.queue.count({
        where: { ...baseWhere, department: { equals: 'Examination Room', mode: 'insensitive' }, status: { in: activeStatuses } },
      }),
      prisma.queue.count({
        where: { ...baseWhere, department: { equals: 'Emergency Room', mode: 'insensitive' }, status: { in: activeStatuses } },
      }),
      prisma.queue.count({
        where: {
          ...baseWhere,
          OR: [
            { status: 'completed' },
            { status: 'returned' },
            { folderHandoverStatus: { in: [returnedFolderStatus, 'Returned'] } },
          ],
        },
      }),
    ]);

    const visitIds = [...new Set(queueRows.map((queue) => queue.visitId).filter(Boolean))];
    const serviceQueues = visitIds.length
      ? await prisma.queue.findMany({
          where: {
            clinicDate,
            visitId: { in: visitIds },
            department: { notIn: primaryQueueRooms },
            status: { in: activeStatuses },
          },
          select: { visitId: true, department: true, status: true },
        })
      : [];
    const serviceQueuesByVisitId = new Map();
    for (const serviceQueue of serviceQueues) {
      const entries = serviceQueuesByVisitId.get(serviceQueue.visitId) || [];
      entries.push(serviceQueue);
      serviceQueuesByVisitId.set(serviceQueue.visitId, entries);
    }

    const routedQueueRecords = queueRows.map((queue) => {
      const isReturned =
        queue.status === 'returned' || isReturnedFolderStatus(queue.folderHandoverStatus);
      const serviceStatuses = isReturned || ['cancelled', 'no_show'].includes(queue.status)
        ? []
        : getQueueServiceStatuses(
            queue.visit,
            serviceQueuesByVisitId.get(queue.visitId) || []
          );
      const { visit, ...queueRecord } = queue;
      return {
        ...attachIdAliases(queueRecord),
        queueNumber: displayQueueNumber(queue),
        folderHandoverStatus: normalizeFolderHandoverStatus(queue.folderHandoverStatus),
        patient: patientByMedicalRecordNumber.get(queue.patientId) || null,
        displayStatus: getQueueDisplayStatus(queue, serviceStatuses),
        patientFlow: queue.visitType === 'New Visit' ? 'New' : 'Returning',
      };
    });
    const filteredQueueRecords = isDerivedStatusFilter
      ? routedQueueRecords.filter((queue) => queue.displayStatus === status)
      : routedQueueRecords;
    const resultTotal = isDerivedStatusFilter ? filteredQueueRecords.length : total;
    const pagedQueueRecords = isDerivedStatusFilter
      ? filteredQueueRecords.slice((page - 1) * limit, page * limit)
      : filteredQueueRecords;

    return res.status(200).json({
      success: true,
      data: pagedQueueRecords,
      summary: {
        totalCheckedInToday,
        newPatients,
        returningPatients: Math.max(0, totalCheckedInToday - newPatients),
        waitingInQueue,
        inExaminationRoom,
        inEmergencyRoom,
        completedReturned,
      },
      pagination: { page, limit, total: resultTotal, pages: Math.ceil(resultTotal / limit) },
    });
  } catch (error) {
    console.error('Failed to load Card Room queue:', error);
    return res.status(500).json({ success: false, message: 'Unable to load the Card Room queue.' });
  }
};

export const updateCardRoomQueue = async (req, res) => {
  const id = isNonEmptyId(req.params?.id) ? req.params.id.trim() : '';
  if (!id) return res.status(400).json({ success: false, message: 'Queue entry ID is invalid.' });

  const body = req.body || {};
  const hasStatus = Object.prototype.hasOwnProperty.call(body, 'status');
  const hasPriority = Object.prototype.hasOwnProperty.call(body, 'priority');
  const hasDepartment = ['department', 'room', 'destinationRoom'].some((key) =>
    Object.prototype.hasOwnProperty.call(body, key)
  );
  const hasRoutingNote = Object.prototype.hasOwnProperty.call(body, 'routingNote');
  const hasFolderHandoverStatus = Object.prototype.hasOwnProperty.call(body, 'folderHandoverStatus');
  const requestedStatus = body.status;
  const queueStatus = requestedStatus;
  const cancellationReason = trimString(body.cancellationReason, 500);
  const routingNote = trimString(body.routingNote, 500);
  const folderHandoverStatus = requestedStatus === 'returned'
    ? returnedFolderStatus
    : normalizeFolderHandoverStatus(body.folderHandoverStatus);
  if (
    (!hasStatus && !hasPriority && !hasDepartment && !hasRoutingNote && !hasFolderHandoverStatus) ||
    (hasStatus && requestedStatus !== 'returned' && !Object.prototype.hasOwnProperty.call(queueVisitStatus, requestedStatus)) ||
    (hasPriority && !validPriorities.has(body.priority)) ||
    (hasDepartment && !trimString(body.department || body.room || body.destinationRoom, 120)) ||
    (hasRoutingNote && typeof body.routingNote !== 'string') ||
    (hasFolderHandoverStatus && !['In Card Room', 'Sent to Room', 'Returned', returnedFolderStatus].includes(body.folderHandoverStatus)) ||
    (requestedStatus === 'cancelled' && !cancellationReason) ||
    (requestedStatus === 'returned' && hasFolderHandoverStatus && !isReturnedFolderStatus(body.folderHandoverStatus))
  ) {
    return res.status(400).json({ success: false, message: 'Provide valid queue updates.' });
  }

  try {
    const existing = await prisma.queue.findUnique({ where: { id } });
    if (!existing) return res.status(404).json({ success: false, message: 'Queue entry not found.' });
    if (existing.clinicDate && existing.clinicDate !== getClinicDateKey(new Date())) {
      return res.status(409).json({ success: false, message: 'Only today’s queue can be updated.' });
    }

    let targetDepartment;
    if (hasDepartment) {
      targetDepartment = trimString(body.department || body.room || body.destinationRoom, 120);
      const department = await prisma.department.findFirst({
        where: {
          name: { equals: targetDepartment, mode: 'insensitive' },
          status: 'Active',
          usesQueue: true,
        },
        select: { name: true },
      });
      if (!department) {
        return res.status(400).json({ success: false, message: 'Select an active department queue.' });
      }
      targetDepartment = department.name;
    }

    const emergencyRequested = hasPriority && body.priority === 'Emergency';
    if (emergencyRequested && hasDepartment && !/^emergency/i.test(targetDepartment)) {
      return res.status(400).json({
        success: false,
        message: 'Emergency priority must be routed directly to the Emergency Room.',
      });
    }
    if (emergencyRequested && !hasDepartment) {
      const emergencyDepartment = await prisma.department.findFirst({
        where: { code: 'ER', status: 'Active', usesQueue: true },
        select: { name: true },
      });
      if (!emergencyDepartment) {
        return res.status(409).json({
          success: false,
          message: 'No active Emergency Room queue is configured.',
        });
      }
      targetDepartment = emergencyDepartment.name;
    }

    const emergencyDestination = /^emergency/i.test(
      String(targetDepartment || existing.department || '').trim()
    );
    const isSendToRoom = hasFolderHandoverStatus && body.folderHandoverStatus === 'Sent to Room';
    const routedDepartment = targetDepartment || (isSendToRoom ? existing.department : '');
    const routedToRoom = Boolean(routedDepartment && (hasDepartment || emergencyRequested || isSendToRoom));
    const routedQueueStatus = routedToRoom
      ? existing.status === 'in_progress'
        ? existing.status
        : queueStatusForRoom(routedDepartment)
      : null;
    const nextQueueStatus = routedToRoom ? routedQueueStatus : queueStatus;
    const shouldUpdateQueueStatus = hasStatus || routedToRoom;
    if (shouldUpdateQueueStatus && nextQueueStatus !== existing.status) {
      const allowedTransitions = {
        waiting: ['called', 'routed', 'sent_to_examination', 'cancelled'],
        called: ['routed', 'sent_to_examination', 'no_show', 'cancelled'],
        routed: ['sent_to_examination', 'in_progress'],
        sent_to_examination: ['routed', 'in_progress'],
        in_progress: ['completed'],
        completed: ['returned'],
        cancelled: ['returned'],
      };
      if (!(allowedTransitions[existing.status] || []).includes(nextQueueStatus)) {
        return res.status(409).json({ success: false, message: 'This queue status transition is not allowed.' });
      }
    }
    const emergencyEscalated = emergencyDestination &&
      emergencyRequested &&
      !(/^emergency/i.test(String(existing.department || '').trim()) && existing.priority === 'Emergency');
    if (hasDepartment && !['waiting', 'called', 'routed', 'sent_to_examination'].includes(existing.status)) {
      return res.status(409).json({
        success: false,
        message: 'Only a queue entry that has not started care can be routed to another room.',
      });
    }
    const emergencyTransfer = emergencyDestination &&
      !/^emergency/i.test(String(existing.department || '').trim());
    if (emergencyTransfer && !['waiting', 'called', 'routed', 'sent_to_examination'].includes(existing.status)) {
      return res.status(409).json({
        success: false,
        message: 'Only a queue entry that has not started care can be transferred to the Emergency Room.',
      });
    }
    if (emergencyTransfer && !existing.visitId) {
      return res.status(409).json({
        success: false,
        message: 'This queue entry has no linked visit and cannot be safely transferred.',
      });
    }
    if (
      isReturnedFolderStatus(folderHandoverStatus) &&
      !['completed', 'cancelled'].includes(existing.status)
    ) {
      return res.status(409).json({
        success: false,
        message: 'Return the folder only after the room has completed the visit or the visit was cancelled.',
      });
    }
    if (
      isSendToRoom &&
      !['waiting', 'called', 'routed', 'sent_to_examination', 'in_progress'].includes(existing.status)
    ) {
      return res.status(409).json({
        success: false,
        message: 'A completed or cancelled visit cannot be handed over to a room.',
      });
    }

    const now = new Date();
    const handoverMutation = routedToRoom || hasFolderHandoverStatus || requestedStatus === 'returned';
    const data = {
      ...(shouldUpdateQueueStatus ? { status: nextQueueStatus } : {}),
      ...(hasPriority
        ? { priority: body.priority, isEmergency: body.priority === 'Emergency' }
        : {}),
      ...(emergencyDestination
        ? { priority: hasPriority ? body.priority : 'Emergency', isEmergency: true }
        : {}),
      ...(targetDepartment ? { department: targetDepartment } : {}),
      ...(hasRoutingNote ? { routingNote } : {}),
      ...(routedToRoom
        ? { folderHandoverStatus: 'Sent to Room', handoverStatus: 'With Room' }
        : hasFolderHandoverStatus || requestedStatus === 'returned'
          ? { folderHandoverStatus }
          : {}),
      ...(nextQueueStatus === 'called' ? { calledAt: now } : {}),
      ...(nextQueueStatus === 'in_progress' ? { inProgressAt: now } : {}),
      ...(nextQueueStatus === 'completed' ? { completedAt: now } : {}),
      ...(nextQueueStatus === 'cancelled'
        ? {
            cancellationReason,
            cancelledBy: String(req.user?.id ?? req.user?._id ?? '') || null,
            cancelledAt: now,
          }
        : {}),
    };
    const updatedQueue = await prisma.$transaction(async (transaction) => {
      let linkedPatient = null;
      let linkedVisit = null;
      if (handoverMutation) {
        if (!existing.visitId) {
          throw Object.assign(
            new Error('This queue entry has no linked visit and cannot safely hand over its folder.'),
            { statusCode: 409 }
          );
        }
        [linkedPatient, linkedVisit] = await Promise.all([
          transaction.patient.findUnique({
            where: { patientId: existing.patientId },
            select: { id: true, patientCategory: true },
          }),
          transaction.clinicVisit.findUnique({ where: { id: existing.visitId } }),
        ]);
        if (
          !linkedPatient ||
          linkedPatient.patientCategory !== 'Student' ||
          !linkedVisit ||
          linkedVisit.patientId !== existing.patientId ||
          (linkedVisit.patientRecordId && linkedVisit.patientRecordId !== linkedPatient.id)
        ) {
          throw Object.assign(
            new Error('The student folder and active visit are not linked to this queue entry.'),
            { statusCode: 409 }
          );
        }
      }

      const queue = await transaction.queue.update({ where: { id }, data });
      if (linkedPatient && routedToRoom) {
        await transaction.patient.update({
          where: { id: linkedPatient.id },
          data: { folderStatus: 'With Room' },
        });
      } else if (linkedPatient && isReturnedFolderStatus(folderHandoverStatus)) {
        await transaction.patient.update({
          where: { id: linkedPatient.id },
          data: { folderStatus: 'In Card Room' },
        });
      }
      if (linkedVisit) {
        await transaction.clinicVisit.update({
          where: { id: linkedVisit.id },
          data: {
            patientRecordId: linkedPatient.id,
            ...(shouldUpdateQueueStatus && nextQueueStatus !== 'returned'
              ? { status: queueVisitStatus[nextQueueStatus] }
              : {}),
            ...(hasPriority
              ? { priority: body.priority, emergency: body.priority === 'Emergency' }
              : {}),
            ...(emergencyDestination
              ? { priority: hasPriority ? body.priority : 'Emergency', emergency: true }
              : {}),
            ...(targetDepartment ? { department: targetDepartment } : {}),
          },
        });
      } else if (existing.visitId) {
        await transaction.clinicVisit.updateMany({
          where: { id: existing.visitId },
          data: {
            ...(shouldUpdateQueueStatus && nextQueueStatus !== 'returned'
              ? { status: queueVisitStatus[nextQueueStatus] }
              : {}),
            ...(hasPriority
              ? { priority: body.priority, emergency: body.priority === 'Emergency' }
              : {}),
            ...(emergencyDestination
              ? { priority: hasPriority ? body.priority : 'Emergency', emergency: true }
              : {}),
            ...(targetDepartment ? { department: targetDepartment } : {}),
          },
        });
      }
      return queue;
    });

    let emergencyNotificationWarning = '';
    if (emergencyTransfer) {
      try {
        await notifyEmergencyQueueArrival(updatedQueue);
      } catch (notificationError) {
        console.error(
          'Emergency transfer succeeded, but Clinic Head notification failed:',
          notificationError
        );
        emergencyNotificationWarning =
          ' The transfer succeeded, but the Clinic Head notification could not be created.';
      }
    }

    const auditRecorded = await writeCardRoomAudit(
      req,
      'CARD_ROOM_QUEUE_UPDATED',
      'queues',
      updatedQueue.id,
      `Updated queue ${updatedQueue.queueNumber || updatedQueue.id}.`
    );
    const updateMessage = emergencyTransfer
      ? 'Patient, Individual Folder, and Patient Card transferred to the Emergency Room; handover marked Sent to Room.'
      : routedToRoom
        ? `Patient, Individual Folder, and Patient Card routed to ${updatedQueue.department}; handover marked Sent to Room.`
        : isReturnedFolderStatus(updatedQueue.folderHandoverStatus)
          ? 'Individual Folder and Patient Card marked Returned to Card Room.'
          : updatedQueue.folderHandoverStatus === 'Sent to Room' && hasFolderHandoverStatus
            ? 'Individual Folder and Patient Card marked Sent to Room.'
            : 'Queue entry updated.';
    const events = [];
    if (routedToRoom) events.push('patient:routed');
    if (emergencyEscalated) events.push('queue:emergency_escalated');
    emitQueueChanged(req, updatedQueue, events);
    return res.status(200).json({
      success: true,
      message: auditRecorded
        ? `${updateMessage}${emergencyNotificationWarning}`
        : `${updateMessage} The audit event could not be recorded.${emergencyNotificationWarning}`,
      data: attachIdAliases(updatedQueue),
      auditRecorded,
    });
  } catch (error) {
    console.error('Failed to update Card Room queue entry:', error);
    const statusCode = Number.isInteger(error?.statusCode) ? error.statusCode : 500;
    return res.status(statusCode).json({
      success: false,
      message: statusCode === 409
        ? error.message
        : 'Unable to update this queue entry.',
    });
  }
};

export const routeCardRoomQueue = async (req, res) => {
  const body = req.body || {};
  const room = trimString(body.room || body.destinationRoom || body.department, 120);
  const hasFolderHandoverStatus = Object.prototype.hasOwnProperty.call(body, 'folderHandoverStatus');
  if (
    (room && !['Examination Room', 'Emergency Room'].includes(room)) ||
    (!room && !hasFolderHandoverStatus && !Object.prototype.hasOwnProperty.call(body, 'priority'))
  ) {
    return res.status(400).json({
      success: false,
      message: 'Choose Examination Room or Emergency Room for routing.',
    });
  }
  req.body = { ...body, ...(room ? { department: room } : {}) };
  return updateCardRoomQueue(req, res);
};

const aggregateCardRoomReport = async ({ startDate, endDate, patientCategory = '', visitType = '' }) => {
  const range = getClinicDateRange(startDate, endDate);
  if (!range) return { error: 'Choose a valid start and end date for the report.' };
  if (patientCategory && !validCategories.has(patientCategory)) {
    return { error: 'Select a valid patient category.' };
  }
  if (visitType && !validVisitTypes.has(visitType)) {
    return { error: 'Select a valid visit type.' };
  }

  const [visits, registrations] = await Promise.all([
    prisma.clinicVisit.findMany({
      where: {
        visitDate: { gte: range.start, lt: range.end },
        ...(visitType ? { visitType } : {}),
      },
      select: {
        id: true,
        patientRecordId: true,
        patientId: true,
        visitDate: true,
        visitType: true,
        priority: true,
        emergency: true,
        department: true,
      },
    }),
    prisma.patient.findMany({
      where: {
        createdAt: { gte: range.start, lt: range.end },
        ...(patientCategory ? { patientCategory } : {}),
      },
      select: { id: true },
    }),
  ]);

  const patientRecordIds = [...new Set(visits.map((visit) => visit.patientRecordId).filter(Boolean))];
  const patientCodes = [...new Set(visits.map((visit) => visit.patientId).filter(Boolean))];
  const patients =
    patientRecordIds.length || patientCodes.length
      ? await prisma.patient.findMany({
          where: {
            OR: [
              ...(patientRecordIds.length ? [{ id: { in: patientRecordIds } }] : []),
              ...(patientCodes.length ? [{ patientId: { in: patientCodes } }] : []),
            ],
          },
          select: { id: true, patientId: true, patientCategory: true },
        })
      : [];
  const patientsById = new Map(patients.map((patient) => [patient.id, patient]));
  const patientsByCode = new Map(patients.map((patient) => [patient.patientId, patient]));
  const filteredVisits = visits.filter((visit) => {
    const patient =
      (visit.patientRecordId ? patientsById.get(visit.patientRecordId) : null) ||
      patientsByCode.get(visit.patientId);
    return !patientCategory || patient?.patientCategory === patientCategory;
  });
  const visitIds = filteredVisits.map((visit) => visit.id);
  const queues = visitIds.length
    ? await prisma.queue.findMany({
        where: { visitId: { in: visitIds } },
        select: { visitId: true, arrivedAt: true, inProgressAt: true },
      })
    : [];
  const queueByVisitId = new Map(queues.map((queue) => [queue.visitId, queue]));

  const departmentCounts = new Map();
  const categoryCounts = new Map();
  const typeCounts = new Map();
  const hourCounts = new Map();
  const waitingMinutes = [];
  let emergencyVisits = 0;
  let newVisits = 0;
  let repeatVisits = 0;

  for (const visit of filteredVisits) {
    const patient =
      (visit.patientRecordId ? patientsById.get(visit.patientRecordId) : null) ||
      patientsByCode.get(visit.patientId);
    const category = patient?.patientCategory || 'Unspecified';
    const department = visit.department || 'Unspecified';
    const type = visit.visitType || 'Unspecified';
    departmentCounts.set(department, (departmentCounts.get(department) || 0) + 1);
    categoryCounts.set(category, (categoryCounts.get(category) || 0) + 1);
    typeCounts.set(type, (typeCounts.get(type) || 0) + 1);
    if (type === 'New Visit') newVisits += 1;
    if (type === 'Follow-up Visit') repeatVisits += 1;
    if (visit.emergency || visit.priority === 'Emergency' || type === 'Emergency Visit') {
      emergencyVisits += 1;
    }
    const hour = new Intl.DateTimeFormat('en-GB', {
      timeZone: clinicTimeZone,
      hour: '2-digit',
      hourCycle: 'h23',
    }).format(new Date(visit.visitDate));
    const hourLabel = `${hour}:00`;
    hourCounts.set(hourLabel, (hourCounts.get(hourLabel) || 0) + 1);

    const queue = queueByVisitId.get(visit.id);
    if (queue?.arrivedAt && queue?.inProgressAt) {
      const elapsedMinutes = (new Date(queue.inProgressAt) - new Date(queue.arrivedAt)) / 60000;
      if (Number.isFinite(elapsedMinutes) && elapsedMinutes >= 0) waitingMinutes.push(elapsedMinutes);
    }
  }

  const toBreakdown = (counts, field) =>
    [...counts.entries()]
      .map(([key, count]) => ({ [field]: key, count }))
      .sort((a, b) => b.count - a.count || String(a[field]).localeCompare(String(b[field])));
  const hourlyBreakdown = toBreakdown(hourCounts, 'hour').sort((a, b) => a.hour.localeCompare(b.hour));
  const peakHour = [...hourCounts.entries()].sort(
    (a, b) => b[1] - a[1] || a[0].localeCompare(b[0])
  )[0];

  return {
    data: {
      startDate,
      endDate,
      summary: {
        registrations: registrations.length,
        newVisits,
        repeatVisits,
        emergencyVisits,
        visits: filteredVisits.length,
        averageWaitingMinutes: waitingMinutes.length
          ? Math.round((waitingMinutes.reduce((sum, value) => sum + value, 0) / waitingMinutes.length) * 10) / 10
          : null,
        measuredWaitingVisits: waitingMinutes.length,
        peakHour: peakHour?.[0] || '',
        peakHourVisits: peakHour?.[1] || 0,
      },
      departmentBreakdown: toBreakdown(departmentCounts, 'department'),
      patientCategories: toBreakdown(categoryCounts, 'category'),
      visitTypes: toBreakdown(typeCounts, 'visitType'),
      hourlyBreakdown,
      privacy:
        'Aggregated statistics only; patient identifiers and clinical details are excluded.',
    },
  };
};

export const getCardRoomReports = async (req, res) => {
  const startDate = trimString(req.query.startDate, 10);
  const endDate = trimString(req.query.endDate, 10);
  if (!startDate || !endDate) {
    return res.status(400).json({ success: false, message: 'Choose a start and end date for the report.' });
  }

  try {
    const result = await aggregateCardRoomReport({
      startDate,
      endDate,
      patientCategory: trimString(req.query.patientCategory, 50),
      visitType: trimString(req.query.visitType, 40),
    });
    if (result.error) return res.status(400).json({ success: false, message: result.error });
    return res.status(200).json({ success: true, data: result.data });
  } catch (error) {
    console.error('Failed to load Card Room report:', error);
    return res.status(500).json({ success: false, message: 'Unable to load Card Room reports.' });
  }
};

export const submitCardRoomReport = async (req, res) => {
  const startDate = trimString(req.body?.startDate, 10);
  const endDate = trimString(req.body?.endDate, 10);
  const summary = req.body?.summary;
  if (!getClinicDateRange(startDate, endDate) || !summary || typeof summary !== 'object' || Array.isArray(summary)) {
    return res.status(400).json({ success: false, message: 'Provide a valid report period and aggregate report data.' });
  }

  const countFields = [
    'registrations',
    'newVisits',
    'repeatVisits',
    'emergencyVisits',
    'visits',
    'measuredWaitingVisits',
    'peakHourVisits',
  ];
  const cleanSummary = {};
  for (const field of countFields) {
    const value = Number(summary[field]);
    if (!Number.isFinite(value) || value < 0 || !Number.isInteger(value)) {
      return res.status(400).json({ success: false, message: 'Report totals must be non-negative whole numbers.' });
    }
    cleanSummary[field] = value;
  }
  cleanSummary.averageWaitingMinutes =
    summary.averageWaitingMinutes === null
      ? null
      : Number.isFinite(Number(summary.averageWaitingMinutes)) && Number(summary.averageWaitingMinutes) >= 0
        ? Math.round(Number(summary.averageWaitingMinutes) * 10) / 10
        : null;
  cleanSummary.peakHour = trimString(summary.peakHour, 20);

  const cleanBreakdown = (input, field) =>
    Array.isArray(input)
      ? input.slice(0, 100).flatMap((item) => {
          const label = trimString(item?.[field], 100);
          const count = Number(item?.count);
          return label && Number.isInteger(count) && count >= 0 ? [{ [field]: label, count }] : [];
        })
      : [];
  const aggregate = {
    ...cleanSummary,
    departmentBreakdown: cleanBreakdown(summary.departmentBreakdown, 'department'),
    patientCategories: cleanBreakdown(summary.patientCategories, 'category'),
    visitTypes: cleanBreakdown(summary.visitTypes, 'visitType'),
    hourlyBreakdown: cleanBreakdown(summary.hourlyBreakdown, 'hour'),
    privacy: 'Aggregated statistics only; patient identifiers and clinical details are excluded.',
  };
  const currentUserId = String(req.user?.id ?? req.user?._id ?? '');
  const reportDate = new Date(`${endDate}T12:00:00+03:00`);
  const periodStart = new Date(`${startDate}T00:00:00+03:00`);
  const periodEnd = new Date(getClinicDateRange(startDate, endDate).end.getTime() - 1);
  const actorName = trimString(req.user?.name || req.user?.username, 120) || 'Card Room';
  const reportType = `Card Room Report`;

  try {
    const report = await prisma.clinicDepartmentReport.create({
      data: {
        reportType,
        periodType: startDate === endDate ? 'daily' : 'custom',
        reportDate,
        periodStart,
        periodEnd,
        department: trimString(req.user?.department, 120) || 'Card Room',
        title: `Card Room Report · ${startDate} to ${endDate}`,
        content: `Aggregated report submitted by ${actorName}. Visits: ${cleanSummary.visits}; emergency visits: ${cleanSummary.emergencyVisits}.`,
        patientsServed: cleanSummary.visits,
        completedServices: cleanSummary.visits,
        submittedBy: currentUserId || null,
        submittedAt: new Date(),
        status: 'submitted',
        deliveryStatus: 'SENT',
        reportFilters: { startDate, endDate },
        reportSummary: aggregate,
        reportRecords: {
          departmentBreakdown: aggregate.departmentBreakdown,
          patientCategories: aggregate.patientCategories,
          visitTypes: aggregate.visitTypes,
          hourlyBreakdown: aggregate.hourlyBreakdown,
        },
        reviewHistory: [
          {
            action: 'submitted',
            status: 'submitted',
            actorId: currentUserId,
            actorName,
            actedAt: new Date().toISOString(),
          },
        ],
      },
    });

    let warning = '';
    try {
      await notifyClinicHeads({
        batchId: `card-room-report-submitted:${report.id}`,
        title: 'Card Room report submitted',
        message: `${report.department} submitted a Card Room report for ${startDate} to ${endDate}.`,
        targetPath: '/clinic-head/department-reports',
        priority: 'normal',
        notificationType: 'clinic_workflow',
      });
      req.app?.get?.('io')?.emit('clinic:department-report-submitted', { reportId: report.id });
    } catch (notificationError) {
      console.error('Card Room report was saved, but Clinic Head notification failed:', notificationError);
      warning = 'The report was saved, but the Clinic Head notification could not be sent.';
    }

    const auditRecorded = await writeCardRoomAudit(
      req,
      'CARD_ROOM_REPORT_SUBMITTED',
      'clinic_department_reports',
      report.id,
      `Submitted Card Room report for ${startDate} to ${endDate}.`
    );
    return res.status(201).json({
      success: true,
      message: 'Report sent to the Clinic Head.',
      ...(warning ? { warning } : {}),
      data: attachIdAliases(report),
      auditRecorded,
    });
  } catch (error) {
    console.error('Failed to submit Card Room report:', error);
    return res.status(500).json({ success: false, message: 'Unable to submit the Card Room report.' });
  }
};

export const getCardRoomNotifications = async (req, res) => {
  const recipient = String(req.user?.id ?? req.user?._id ?? '');
  if (!recipient) return res.status(401).json({ success: false, message: 'Authentication is required.' });

  try {
    const notifications = await prisma.clinicNotification.findMany({
      where: { recipient, dismissedAt: null },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 100,
    });
    const data = notifications.map(attachIdAliases);
    return res.status(200).json({
      success: true,
      count: data.length,
      unreadCount: data.filter((notification) => !notification.readAt).length,
      data,
    });
  } catch (error) {
    console.error('Failed to load Card Room notifications:', error);
    return res.status(500).json({ success: false, message: 'Unable to load notifications.' });
  }
};

export const getCardRoomProfile = async (req, res) => {
  const userId = String(req.user?.id ?? req.user?._id ?? '');
  if (!userId) return res.status(401).json({ success: false, message: 'Authentication is required.' });

  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        username: true,
        email: true,
        phoneNumber: true,
        role: true,
        activeRole: true,
        department: true,
        profileImage: true,
      },
    });
    if (!user) return res.status(404).json({ success: false, message: 'User profile not found.' });

    const roleName = trimString(user.activeRole || user.role, 120);
    const role = roleName
      ? await prisma.rolePermission.findFirst({
          where: { roleName: { equals: roleName, mode: 'insensitive' } },
          select: { permissions: true },
        })
      : null;

    return res.status(200).json({
      success: true,
      data: { ...attachIdAliases(user), permissions: role?.permissions || [] },
    });
  } catch (error) {
    console.error('Failed to load Card Room profile:', error);
    return res.status(500).json({ success: false, message: 'Unable to load profile.' });
  }
};
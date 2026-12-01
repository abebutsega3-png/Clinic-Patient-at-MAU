import prisma from '../db/db.js';
import { writeAuditEvent } from '../utils/auditLogger.js';
import { notifyEmergencyQueueArrival } from '../services/inventoryAlertService.js';
import { notifyClinicHeads } from '../utils/clinicHeadAlert.js';

const clinicTimeZone = 'Africa/Addis_Ababa';
const validCategories = new Set(['Student', 'Staff', 'Other Authorized Patient']);
const validSex = new Set(['', 'Female', 'Male', 'Other']);
const validPriorities = new Set(['Normal', 'Urgent', 'Emergency']);
const validVisitTypes = new Set(['New Visit', 'Follow-up Visit', 'Emergency Visit']);
const cardRoomRoleNames = new Set(['card chief']);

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

const patientSummary = (patient) => ({
  id: String(patient.id),
  _id: String(patient.id),
  patientId: patient.patientId,
  cardNumber: patient.cardNumber,
  fullName: patient.fullName,
  firstName: patient.firstName || '',
  fatherName: patient.fatherName || '',
  grandfatherName: patient.grandfatherName || '',
  sex: patient.sex || '',
  dateOfBirth: patient.dateOfBirth || null,
  age: patient.age ?? null,
  patientType: patient.patientType || 'Existing Patient',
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

const emitQueueChanged = (req) => {
  const io = req.app?.get?.('io');
  if (!io) {
    console.error('Queue change was saved, but Socket.IO is not configured on the application.');
    return;
  }
  io.emit('clinic:queue-updated');
};

const nextSequence = async (key) => {
  const counter = await prisma.queueCounter.upsert({
    where: { key },
    create: { key, seq: 1 },
    update: { seq: { increment: 1 } },
  });
  return counter.seq;
};

const generatePatientIdentifiers = async () => {
  const { year } = getClinicDateParts(new Date());
  const sequence = await nextSequence(`patient-${year}`);
  const suffix = String(sequence).padStart(6, '0');
  return { patientId: `MAU-${year}-${suffix}`, cardNumber: `CARD-${year}-${suffix}` };
};

const createVisitId = async (date) => {
  const dateKey = getClinicDateKey(date).replaceAll('-', '');
  const sequence = await nextSequence(`visit-${dateKey}`);
  return `VIS-${dateKey}-${String(sequence).padStart(5, '0')}`;
};

const createQueueNumber = async (department, date) => {
  const clinicDate = getClinicDateKey(date);
  const prefix =
    String(department.code || 'CARD')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 10) || 'CARD';
  const sequence = await nextSequence(`department-queue-${prefix}-${clinicDate}`);
  return { clinicDate, queueNumber: `${prefix}-${String(sequence).padStart(3, '0')}` };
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
  sent_to_examination: 'Sent to Examination',
  in_progress: 'In Service',
  completed: 'Completed',
  no_show: 'No-show',
  cancelled: 'Cancelled',
};

export const getCardRoomDashboard = async (req, res) => {
  try {
    const now = new Date();
    const { start, end } = getClinicDayBounds(now);
    const clinicDate = getClinicDateKey(now);
    const cardRoomUserIds = await getCardRoomUserIds();

    const [
      todayCreatedPatients,
      todayVisitsList,
      waitingInQueue,
      sentToExamination,
      emergencyVisits,
      allTodayQueues,
    ] = await Promise.all([
      prisma.patient.findMany({
        where: {
          createdAt: { gte: start, lt: end },
          ...(cardRoomUserIds.length ? { createdById: { in: cardRoomUserIds } } : { id: '__none__' }),
        },
        select: {
          id: true,
          patientId: true,
          cardNumber: true,
          fullName: true,
          patientCategory: true,
          createdAt: true,
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.clinicVisit.findMany({
        where: {
          visitDate: { gte: start, lt: end },
          ...(cardRoomUserIds.length
            ? { registeredById: { in: cardRoomUserIds } }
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
          ...(cardRoomUserIds.length ? { createdById: { in: cardRoomUserIds } } : { id: '__none__' }),
          department: { in: ['Card room', 'Emergency'] },
          status: 'waiting',
        },
      }),
      prisma.queue.count({
        where: {
          clinicDate,
          ...(cardRoomUserIds.length ? { createdById: { in: cardRoomUserIds } } : { id: '__none__' }),
          status: 'sent_to_examination',
        },
      }),
      prisma.clinicVisit.count({
        where: {
          visitDate: { gte: start, lt: end },
          ...(cardRoomUserIds.length
            ? { registeredById: { in: cardRoomUserIds } }
            : { id: '__none__' }),
          emergency: true,
        },
      }),
      prisma.queue.findMany({
        where: {
          clinicDate,
          ...(cardRoomUserIds.length ? { createdById: { in: cardRoomUserIds } } : { id: '__none__' }),
        },
        select: {
          id: true,
          visitId: true,
          queueNumber: true,
          status: true,
          department: true,
          priority: true,
        },
      }),
    ]);

    const visitPatientRecordIds = [
      ...new Set(todayVisitsList.map((v) => v.patientRecordId).filter(Boolean)),
    ];
    const visitPatients = visitPatientRecordIds.length
      ? await prisma.patient.findMany({
          where: { id: { in: visitPatientRecordIds } },
          select: { id: true, createdAt: true },
        })
      : [];
    const patientCreatedMap = new Map(visitPatients.map((p) => [p.id, p.createdAt]));

    const returningPatients = todayVisitsList.filter((v) => {
      const pCreated = patientCreatedMap.get(v.patientRecordId);
      return pCreated && new Date(pCreated) < start;
    }).length;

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

    return res.status(200).json({
      success: true,
      data: {
        clinicDate,
        summary: {
          registrationsToday: todayCreatedPatients.length,
          visitsToday: todayVisitsList.length,
          returningPatients,
          waitingInQueue,
          sentToExamination,
          emergencyVisits,
        },
        recentPatients: todayCreatedPatients.slice(0, 6).map((p) => ({ ...p, _id: p.id })),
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
    return res.status(500).json({ success: false, message: 'Unable to load Card Room dashboard.' });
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

export const createCardRoomPatient = async (req, res) => {
  const input = req.body || {};
  const firstName = trimString(input.firstName, 60);
  const fatherName = trimString(input.fatherName, 60);
  const grandfatherName = trimString(input.grandfatherName, 60);
  const fullName =
    [firstName, fatherName, grandfatherName].filter(Boolean).join(' ').slice(0, 200) ||
    trimString(input.fullName, 200);
  const patientCategory = trimString(input.patientCategory, 50);
  const sex = trimString(input.sex, 20);
  const phoneNumber = trimString(input.phoneNumber, 30);
  const dateOfBirthValue = typeof input.dateOfBirth === 'string' ? input.dateOfBirth.trim() : '';
  const dateOfBirth = dateOfBirthValue ? new Date(`${dateOfBirthValue}T00:00:00.000Z`) : null;
  const validDateOfBirth =
    !dateOfBirthValue ||
    (/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirthValue) &&
      !Number.isNaN(dateOfBirth.getTime()) &&
      dateOfBirth.toISOString().slice(0, 10) === dateOfBirthValue);
  const governmentIdNumber = trimString(input.governmentIdNumber, 80).toUpperCase();
  const universityIdNumber = trimString(input.universityIdNumber, 80).toUpperCase();

  const nameIsValid = [firstName, fatherName, grandfatherName].every(
    (part) => part.length >= 2 && /^\p{L}[\p{L}\p{M} .'-]*$/u.test(part)
  );

  if (
    !nameIsValid ||
    fullName.length < 2 ||
    patientCategory !== 'Student' ||
    (input.patientType && input.patientType !== 'New Patient') ||
    !['Female', 'Male'].includes(sex) ||
    !/^[+()\d\s-]{6,30}$/.test(phoneNumber) ||
    !universityIdNumber ||
    !/^[\p{L}\p{N}./-]{3,80}$/u.test(universityIdNumber) ||
    !trimString(input.academicDepartment || input.departmentFaculty, 120) ||
    !dateOfBirth ||
    !validDateOfBirth ||
    Number.isNaN(dateOfBirth.getTime()) ||
    dateOfBirth > new Date() ||
    (governmentIdNumber && !/^[\p{L}\p{N}./-]{3,80}$/u.test(governmentIdNumber)) ||
    (universityIdNumber && !/^[\p{L}\p{N}./-]{3,80}$/u.test(universityIdNumber))
  ) {
    return res.status(400).json({
      success: false,
      message:
        'Provide valid patient names, sex, date of birth, category, phone number, and ID values.',
    });
  }

  try {
    const duplicateOr = [];
    if (governmentIdNumber) {
      duplicateOr.push({ governmentIdNumber: { equals: governmentIdNumber, mode: 'insensitive' } });
    }
    if (universityIdNumber) {
      duplicateOr.push({ universityIdNumber: { equals: universityIdNumber, mode: 'insensitive' } });
    }
    duplicateOr.push({
      AND: [
        { fullName: { equals: fullName, mode: 'insensitive' } },
        {
          OR: [
            { dateOfBirth },
            ...(phoneNumber ? [{ phoneNumber }] : []),
          ],
        },
      ],
    });

    const possibleDuplicate = await prisma.patient.findFirst({
      where: { OR: duplicateOr },
    });

    if (possibleDuplicate) {
      return res.status(409).json({
        success: false,
        message:
          'A possible matching patient record already exists. Review it before registering again.',
        existingPatient: patientSummary(possibleDuplicate),
      });
    }

    const identifiers = await generatePatientIdentifiers();
    const clinicDate = getClinicDateParts(new Date());
    const today = new Date(
      Date.UTC(Number(clinicDate.year), Number(clinicDate.month) - 1, Number(clinicDate.day))
    );
    const birthDate = new Date(
      Date.UTC(dateOfBirth.getUTCFullYear(), dateOfBirth.getUTCMonth(), dateOfBirth.getUTCDate())
    );
    const age =
      today.getUTCFullYear() -
      birthDate.getUTCFullYear() -
      (today < new Date(Date.UTC(today.getUTCFullYear(), birthDate.getUTCMonth(), birthDate.getUTCDate()))
        ? 1
        : 0);

    if (age < 0 || age > 125) {
      return res
        .status(400)
        .json({ success: false, message: 'Date of birth must produce an age between 0 and 125.' });
    }

    const region = trimString(input.region, 100);
    const town = trimString(input.town, 100);
    const woreda = trimString(input.woreda, 100);
    const kebele = trimString(input.kebele, 100);
    const dormBlock = trimString(input.dormBlock, 80);
    const houseNumber = trimString(input.houseNumber, 40);
    const campus = trimString(input.campus, 120);
    const academicDepartment = trimString(input.academicDepartment || input.departmentFaculty, 120);
    const address = [region, town, woreda, kebele, houseNumber].filter(Boolean).join(', ');
    const currentUserId = String(req.user?.id ?? req.user?._id ?? '');

    const patient = await prisma.patient.create({
      data: {
        ...identifiers,
        fullName,
        firstName,
        fatherName,
        grandfatherName,
        sex,
        dateOfBirth,
        age,
        patientType: 'New Patient',
        governmentIdNumber: governmentIdNumber || null,
        universityIdNumber: universityIdNumber || null,
        allergies: normalizeStringArray(input.allergies),
        chronicConditions: normalizeStringArray(input.chronicConditions),
        phoneNumber,
        patientCategory,
        campus,
        academicDepartment,
        region,
        town,
        woreda,
        kebele,
        dormBlock,
        houseNumber,
        address,
        emergencyContactName: trimString(input.emergencyContactName, 120),
        emergencyContactPhone: trimString(input.emergencyContactPhone, 30),
        createdById: currentUserId || null,
        updatedById: currentUserId || null,
      },
    });

    const auditRecorded = await writeCardRoomAudit(
      req,
      'CARD_ROOM_PATIENT_CREATED',
      'patients',
      patient.id,
      `Registered patient ${patient.patientId} in Card Room.`
    );

    return res.status(201).json({
      success: true,
      message: auditRecorded
        ? 'Patient registered.'
        : 'Patient registered, but the audit event could not be recorded.',
      data: patientSummary(patient),
      auditRecorded,
    });
  } catch (error) {
    if (error?.code === 'P2002') {
      return res.status(409).json({
        success: false,
        message: 'A patient or card identifier already exists. Retry registration.',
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
      },
      orderBy: { arrivedAt: 'desc' },
    });

    const queueByVisitId = new Map(
      queues.filter((q) => q.visitId).map((q) => [String(q.visitId), { ...q, _id: q.id }])
    );
    const latestQueue = queues[0] || null;

    return res.status(200).json({
      success: true,
      data: {
        ...patientSummary(patient),
        patientStatus: latestQueue?.status || visits[0]?.status || 'Registered',
        visits: visits.map((visit) => ({
          ...visit,
          _id: visit.id,
          queue: queueByVisitId.get(String(visit.id)) || null,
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
        ...(currentUserId ? { updatedById: currentUserId } : {}),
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

    const visit = await prisma.clinicVisit.create({
      data: {
        visitId,
        patientRecordId: patient.id,
        patientId: patient.patientId,
        patientName: patient.fullName,
        visitDate: now,
        department: destination.name,
        visitType,
        priority: effectivePriority,
        status: 'Waiting',
        idempotencyKey,
        registeredById: currentUserId || null,
        emergency,
      },
    });

    const queue = await prisma.queue.create({
      data: {
        patientId: patient.patientId,
        patientName: patient.fullName,
        visitId: visit.id,
        queueNumber,
        clinicDate,
        visitType,
        priority: effectivePriority,
        department: destination.name,
        status: 'waiting',
        arrivedAt: now,
        isEmergency: emergency,
        createdById: currentUserId || null,
      },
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

    emitQueueChanged(req);

    return res.status(201).json({
      success: true,
      message: emergency
        ? `Emergency visit registered and routed to ${destination.name} (${queue.queueNumber}).${emergencyNotificationWarning ? ` ${emergencyNotificationWarning}` : ''}`
        : `Visit registered and queued in ${destination.name} (${queue.queueNumber}).`,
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
  const validStatuses = new Set([
    'Registered',
    'Waiting',
    'Called',
    'In Service',
    'Routed',
    'Sent to Examination',
    'Completed',
    'Cancelled',
    'No-show',
  ]);
  if (status && !validStatuses.has(status)) {
    return res.status(400).json({ success: false, message: 'Select a valid visit status.' });
  }

  const now = new Date();
  const { start, end } = getClinicDayBounds(now);
  const where = {
    visitDate: { gte: start, lt: end },
    ...(status ? { status } : {}),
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
    const queueByVisitId = new Map(queues.map((queue) => [queue.visitId, attachIdAliases(queue)]));

    return res.status(200).json({
      success: true,
      data: visits.map((visit) => ({
        ...attachIdAliases(visit),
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
  const department = trimString(req.query.department, 120);
  const validQueueStatuses = new Set([
    'waiting',
    'called',
    'routed',
    'sent_to_examination',
    'in_progress',
    'completed',
    'no_show',
    'cancelled',
  ]);

  if (
    (status && !validQueueStatuses.has(status)) ||
    (priority && !validPriorities.has(priority)) ||
    (visitType && !validVisitTypes.has(visitType))
  ) {
    return res.status(400).json({ success: false, message: 'One or more queue filters are invalid.' });
  }

  const dateWhere = { clinicDate };
  const where = {
    ...dateWhere,
    ...(status ? { status } : {}),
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
          ],
        }
      : {}),
  };

  try {
    const [queues, total, visitsToday, waitingPatients, calledPatients, sentToExamination, urgentEmergencyPatients] =
      await Promise.all([
        prisma.queue.findMany({
          where,
          orderBy: [{ priority: 'desc' }, { arrivedAt: 'asc' }, { id: 'asc' }],
          skip: (page - 1) * limit,
          take: limit,
        }),
        prisma.queue.count({ where }),
        prisma.queue.count({ where: dateWhere }),
        prisma.queue.count({ where: { ...dateWhere, status: 'waiting' } }),
        prisma.queue.count({ where: { ...dateWhere, status: 'called' } }),
        prisma.queue.count({ where: { ...dateWhere, status: 'sent_to_examination' } }),
        prisma.queue.count({
          where: { ...dateWhere, priority: { in: ['Urgent', 'Emergency'] } },
        }),
      ]);

    return res.status(200).json({
      success: true,
      data: queues.map(attachIdAliases),
      summary: {
        visitsToday,
        waitingPatients,
        calledPatients,
        sentToExamination,
        urgentEmergencyPatients,
      },
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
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
  const hasDepartment = Object.prototype.hasOwnProperty.call(body, 'department');
  const cancellationReason = trimString(body.cancellationReason, 500);
  if (
    (!hasStatus && !hasPriority && !hasDepartment) ||
    (hasStatus && !Object.prototype.hasOwnProperty.call(queueVisitStatus, body.status)) ||
    (hasPriority && !validPriorities.has(body.priority)) ||
    (hasDepartment && !trimString(body.department, 120)) ||
    (body.status === 'cancelled' && !cancellationReason)
  ) {
    return res.status(400).json({ success: false, message: 'Provide valid queue updates.' });
  }

  try {
    const existing = await prisma.queue.findUnique({ where: { id } });
    if (!existing) return res.status(404).json({ success: false, message: 'Queue entry not found.' });
    if (existing.clinicDate && existing.clinicDate !== getClinicDateKey(new Date())) {
      return res.status(409).json({ success: false, message: 'Only today’s queue can be updated.' });
    }

    if (hasStatus && body.status !== existing.status) {
      const allowedTransitions = {
        waiting: ['called', 'cancelled'],
        called: ['routed', 'sent_to_examination', 'no_show', 'cancelled'],
        routed: ['in_progress'],
        sent_to_examination: ['in_progress'],
        in_progress: ['completed'],
      };
      if (!(allowedTransitions[existing.status] || []).includes(body.status)) {
        return res.status(409).json({ success: false, message: 'This queue status transition is not allowed.' });
      }
    }

    let targetDepartment;
    if (hasDepartment) {
      targetDepartment = trimString(body.department, 120);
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

    const now = new Date();
    const data = {
      ...(hasStatus ? { status: body.status } : {}),
      ...(hasPriority
        ? { priority: body.priority, isEmergency: body.priority === 'Emergency' }
        : {}),
      ...(hasDepartment ? { department: targetDepartment } : {}),
      ...(body.status === 'called' ? { calledAt: now } : {}),
      ...(body.status === 'in_progress' ? { inProgressAt: now } : {}),
      ...(body.status === 'completed' ? { completedAt: now } : {}),
      ...(body.status === 'cancelled'
        ? {
            cancellationReason,
            cancelledBy: String(req.user?.id ?? req.user?._id ?? '') || null,
            cancelledAt: now,
          }
        : {}),
    };
    const updatedQueue = await prisma.$transaction(async (transaction) => {
      const queue = await transaction.queue.update({ where: { id }, data });
      if (existing.visitId) {
        await transaction.clinicVisit.updateMany({
          where: { id: existing.visitId },
          data: {
            ...(hasStatus ? { status: queueVisitStatus[body.status] } : {}),
            ...(hasPriority
              ? { priority: body.priority, emergency: body.priority === 'Emergency' }
              : {}),
            ...(hasDepartment ? { department: targetDepartment } : {}),
          },
        });
      }
      return queue;
    });

    const auditRecorded = await writeCardRoomAudit(
      req,
      'CARD_ROOM_QUEUE_UPDATED',
      'queues',
      updatedQueue.id,
      `Updated queue ${updatedQueue.queueNumber || updatedQueue.id}.`
    );
    emitQueueChanged(req);
    return res.status(200).json({
      success: true,
      message: auditRecorded
        ? 'Queue entry updated.'
        : 'Queue entry updated, but the audit event could not be recorded.',
      data: attachIdAliases(updatedQueue),
      auditRecorded,
    });
  } catch (error) {
    console.error('Failed to update Card Room queue entry:', error);
    return res.status(500).json({ success: false, message: 'Unable to update this queue entry.' });
  }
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
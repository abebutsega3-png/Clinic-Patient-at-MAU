import prisma from '../db/db.js';
import { getActiveRolePermissions } from './cardRoomController.js';

const pendingHandoverStatus = 'Pending Card Room Receipt';
const returnedRooms = ['Examination Room', 'Emergency Room'];
const folderStatuses = [
  'all',
  'In Card Room',
  'With Examination Room',
  'With Emergency Room',
  'Pending Return',
];
const validSex = new Set(['', 'Female', 'Male', 'Other']);
const availableFolderStatuses = ['In Card Room', 'Available', 'Available in Card Room'];

const trim = (value, limit = 120) =>
  typeof value === 'string' ? value.trim().slice(0, limit) : '';

const firstText = (...values) => {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
};

const objectValue = (value) =>
  value && typeof value === 'object' && !Array.isArray(value) ? value : {};

const folderRecord = (patient) => ({
  id: String(patient.id),
  mrn: patient.patientId,
  student_id_no: patient.universityIdNumber || '',
  full_name: patient.fullName || '',
  first_name: patient.firstName || '',
  father_name: patient.fatherName || '',
  grandfather_name: patient.grandfatherName || '',
  date_of_birth: patient.dateOfBirth || null,
  address: patient.address || '',
  sex: patient.sex || '',
  age: patient.age ?? null,
  department: patient.academicDepartment || '',
  phone_number: patient.phoneNumber || '',
  region: patient.region || '',
  woreda_subcity: patient.woreda || '',
  kebele: patient.kebele || '',
  folder_status: patient.folderStatus || 'In Card Room',
  created_at: patient.createdAt || null,
  updated_at: patient.updatedAt || patient.createdAt || null,
});

const getClinicalFields = (visit, canViewClinicalRecords) => {
  if (!canViewClinicalRecords) {
    return {
      encounter_notes: '',
      main_dx: '',
      other_diagnosis: '',
      hmis_dx: '',
      provider_name: '',
    };
  }

  const examination = objectValue(visit?.examination);
  const emergency = objectValue(visit?.emergencyCare);
  return {
    encounter_notes: firstText(
      examination.doctorNotes,
      emergency.doctorNotes,
      examination.doctor_notes,
      examination.encounterNotes,
      examination.encounter_notes,
      emergency.doctor_notes,
      emergency.encounterNotes,
      emergency.encounter_notes,
      emergency.triageNotes,
      emergency.triage_notes
    ),
    main_dx: firstText(
      examination.mainDx,
      examination.main_dx,
      examination.mainDiagnosis,
      examination.diagnosis,
      emergency.mainDx,
      emergency.diagnosis,
      visit?.mainDx,
      visit?.main_dx,
      visit?.diagnosis
    ),
    other_diagnosis: firstText(
      examination.otherDiagnosis,
      examination.other_diagnosis,
      examination.otherDiagnoses,
      visit?.otherDiagnosis,
      visit?.other_diagnosis
    ),
    hmis_dx: firstText(
      examination.hmisDx,
      examination.hmis_dx,
      examination.hmisDiagnosis,
      emergency.hmisDx,
      emergency.hmis_dx,
      visit?.hmisDx,
      visit?.hmis_dx
    ).toLocaleUpperCase(),
    provider_name: firstText(
      examination.providerName,
      examination.provider_name,
      examination.doctorName,
      emergency.providerName,
      emergency.provider_name,
      emergency.triagedByName,
      visit?.attendedBy?.name
    ),
  };
};

const encounterRecord = (visit, queue, canViewClinicalRecords) => {
  const clinical = getClinicalFields(visit, canViewClinicalRecords);
  return {
    id: String(visit.id),
    visit_id: visit.visitId || '',
    visit_date: visit.visitDate || null,
    visitDate: visit.visitDate || null,
    encounterDate: visit.encounterDate || visit.visitDate || null,
    room_name: visit.department || '',
    queue_number: queue?.queueNumber || '',
    ...clinical,
    examination: canViewClinicalRecords ? objectValue(visit.examination) : {},
    emergencyCare: canViewClinicalRecords ? objectValue(visit.emergencyCare) : {},
    handover_status: queue?.handoverStatus || '',
    status: queue?.status || visit.status || '',
  };
};

const getPendingPatientIds = async () => {
  const queues = await prisma.queue.findMany({
    where: {
      status: { in: ['completed', 'returned'] },
      department: { in: returnedRooms },
      handoverStatus: pendingHandoverStatus,
    },
    select: { patientId: true },
    distinct: ['patientId'],
  });
  return queues.map(({ patientId }) => patientId).filter(Boolean);
};

const getPendingFolderReturnAlert = async () => {
  const rows = await prisma.$queryRaw`
    SELECT "enable_pending_folder_return_alerts", "delayed_folder_alert_hours"
    FROM "card_room_settings"
    WHERE "id" = 1
  `;
  const settings = rows[0] || {};
  const enabled = settings.enable_pending_folder_return_alerts !== false;
  const thresholdHours = Number(settings.delayed_folder_alert_hours) || 4;
  if (!enabled) return { enabled, thresholdHours, overdueCount: 0 };

  const cutoff = new Date(Date.now() - thresholdHours * 60 * 60 * 1000);
  const queues = await prisma.queue.findMany({
    where: {
      status: { in: ['completed', 'returned'] },
      department: { in: returnedRooms },
      handoverStatus: pendingHandoverStatus,
      OR: [
        { clinicalCompletedAt: { lte: cutoff } },
        { clinicalCompletedAt: null, completedAt: { lte: cutoff } },
        { clinicalCompletedAt: null, completedAt: null, updatedAt: { lte: cutoff } },
      ],
    },
    select: { patientId: true },
    distinct: ['patientId'],
  });
  return {
    enabled,
    thresholdHours,
    overdueCount: queues.length,
  };
};

const parsePositiveInteger = (value, defaultValue, maximum = Number.MAX_SAFE_INTEGER) => {
  if (value === undefined) return defaultValue;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 && parsed <= maximum ? parsed : null;
};

export const getIndividualFolderAndCardList = async (req, res) => {
  const search = trim(req.query.search, 120);
  const department = trim(req.query.department, 120);
  const folderStatus = trim(req.query.folder_status, 60) || 'all';
  const page = parsePositiveInteger(req.query.page, 1);
  const limit = parsePositiveInteger(req.query.limit, 25, 100);

  if (!folderStatuses.includes(folderStatus)) {
    return res.status(400).json({
      success: false,
      message: 'Select a valid Individual Folder status.',
    });
  }
  if (page === null || limit === null) {
    return res.status(400).json({
      success: false,
      message: 'Page and limit must be positive whole numbers; limit cannot exceed 100.',
    });
  }

  try {
    const [pendingPatientIds, pendingFolderReturnAlert] = await Promise.all([
      getPendingPatientIds(),
      getPendingFolderReturnAlert(),
    ]);
    const where = {
      patientCategory: 'Student',
      ...(search
        ? {
            OR: [
              { fullName: { contains: search, mode: 'insensitive' } },
              { firstName: { contains: search, mode: 'insensitive' } },
              { fatherName: { contains: search, mode: 'insensitive' } },
              { grandfatherName: { contains: search, mode: 'insensitive' } },
              { universityIdNumber: { contains: search, mode: 'insensitive' } },
              { patientId: { contains: search, mode: 'insensitive' } },
              { academicDepartment: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
      ...(department
        ? { academicDepartment: { equals: department, mode: 'insensitive' } }
        : {}),
      ...(folderStatus === 'Pending Return'
        ? { patientId: { in: pendingPatientIds } }
        : folderStatus !== 'all'
          ? {
              folderStatus: folderStatus === 'In Card Room'
                ? { in: availableFolderStatuses }
                : folderStatus,
            }
          : {}),
    };

    const studentWhere = { patientCategory: 'Student' };
    const [patients, total, totalFolders, inCardRoom, withRooms, pendingReturn, permissions] =
      await Promise.all([
        prisma.patient.findMany({
          where,
          orderBy: [{ fullName: 'asc' }, { createdAt: 'desc' }],
          skip: (page - 1) * limit,
          take: limit,
        }),
        prisma.patient.count({ where }),
        prisma.patient.count({ where: studentWhere }),
        prisma.patient.count({
          where: { ...studentWhere, folderStatus: { in: availableFolderStatuses } },
        }),
        prisma.patient.count({
          where: {
            ...studentWhere,
            folderStatus: { in: [...returnedRooms.map((room) => `With ${room}`), 'With Room'] },
          },
        }),
        prisma.patient.count({
          where: { ...studentWhere, patientId: { in: pendingPatientIds } },
        }),
        getActiveRolePermissions(req.user?.activeRole || req.user?.role),
      ]);

    const patientIds = patients.map((patient) => patient.patientId);
    const canViewClinicalRecords = permissions.includes('clinical_records:view');
    const [latestVisits, visitCounts, latestLegacyRecords, legacyCounts] = patientIds.length
      ? await Promise.all([
          prisma.clinicVisit.findMany({
            where: { patientId: { in: patientIds } },
            orderBy: [{ patientId: 'asc' }, { visitDate: 'desc' }, { id: 'desc' }],
            distinct: ['patientId'],
            include: {
              attendedBy: { select: { name: true } },
              queueVisitId: { orderBy: { arrivedAt: 'desc' }, take: 1 },
            },
          }),
          prisma.clinicVisit.groupBy({
            by: ['patientId'],
            where: { patientId: { in: patientIds } },
            _count: { _all: true },
          }),
          prisma.patientRecord.findMany({
            where: { patientId: { in: patientIds } },
            orderBy: [{ patientId: 'asc' }, { createdAt: 'desc' }, { id: 'desc' }],
            distinct: ['patientId'],
          }),
          prisma.patientRecord.groupBy({
            by: ['patientId'],
            where: { patientId: { in: patientIds } },
            _count: { _all: true },
          }),
        ])
      : [[], [], [], []];

    const latestVisitByPatient = new Map(latestVisits.map((visit) => [visit.patientId, visit]));
    const latestLegacyByPatient = new Map(
      latestLegacyRecords.map((record) => [record.patientId, record])
    );
    const visitCountByPatient = new Map(
      visitCounts.map(({ patientId, _count }) => [patientId, _count._all])
    );
    const legacyCountByPatient = new Map(
      legacyCounts.map(({ patientId, _count }) => [patientId, _count._all])
    );
    const pendingPatientIdSet = new Set(pendingPatientIds);
    const records = patients.map((patient) => {
      const latestVisit = latestVisitByPatient.get(patient.patientId);
      const latestLegacy = latestLegacyByPatient.get(patient.patientId);
      const latestQueue = latestVisit?.queueVisitId?.[0] || null;
      const visitDate = latestVisit?.visitDate ? new Date(latestVisit.visitDate).getTime() : 0;
      const legacyDate = latestLegacy?.createdAt ? new Date(latestLegacy.createdAt).getTime() : 0;
      const latestEncounter = legacyDate > visitDate
        ? {
            id: `legacy-${latestLegacy.id}`,
            visit_id: '',
            visit_date: latestLegacy.createdAt,
            room_name: latestLegacy.department || '',
            queue_number: '',
            encounter_notes: '',
            main_dx: canViewClinicalRecords ? latestLegacy.diagnosis || '' : '',
            other_diagnosis: '',
            hmis_dx: '',
            provider_name: canViewClinicalRecords ? latestLegacy.doctorName || '' : '',
            handover_status: 'Recorded',
            status: 'Recorded',
          }
        : latestVisit
          ? encounterRecord(latestVisit, latestQueue, canViewClinicalRecords)
          : null;
      return {
        ...folderRecord(patient),
        pending_return: pendingPatientIdSet.has(patient.patientId),
        total_card_entries:
          (visitCountByPatient.get(patient.patientId) || 0) +
          (legacyCountByPatient.get(patient.patientId) || 0),
        latest_encounter: latestEncounter,
      };
    });

    return res.status(200).json({
      success: true,
      data: {
        summary: { totalFolders, inCardRoom, withRooms, pendingReturn },
        pendingFolderReturnAlert,
        records,
        pagination: {
          page,
          limit,
          total,
          pages: Math.ceil(total / limit),
        },
      },
    });
  } catch (error) {
    console.error('Failed to load Individual Folders & Cards archive:', error);
    return res.status(500).json({
      success: false,
      message: 'Unable to load the Individual Folders & Cards archive.',
    });
  }
};

export const getIndividualFolderAndCardById = async (req, res) => {
  const id = trim(req.params.id, 100);
  if (!id) {
    return res.status(400).json({ success: false, message: 'Folder reference is invalid.' });
  }

  try {
    const patient = await prisma.patient.findUnique({ where: { id } });
    if (!patient || patient.patientCategory !== 'Student') {
      return res.status(404).json({ success: false, message: 'Student folder not found.' });
    }

    const permissions = await getActiveRolePermissions(req.user?.activeRole || req.user?.role);
    const canViewClinicalRecords = permissions.includes('clinical_records:view');
    const [visits, legacyRecords, transfers] = await Promise.all([
      prisma.clinicVisit.findMany({
        where: { OR: [{ patientRecordId: patient.id }, { patientId: patient.patientId }] },
        include: { attendedBy: { select: { name: true } } },
        orderBy: [{ visitDate: 'asc' }, { id: 'asc' }],
      }),
      prisma.patientRecord.findMany({
        where: { patientId: patient.patientId },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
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
        queueByVisitId.set(queue.visitId, queue);
      }
    }

    const transferByVisitId = new Map();
    for (const transfer of transfers) {
      if (!transfer.visitId || transferByVisitId.has(transfer.visitId)) continue;
      const received =
        transfer.handoverStatus === 'Received & Archived' ||
        transfer.status === 'RECEIVED_BY_CARD_ROOM';
      transferByVisitId.set(transfer.visitId, {
        id: transfer.id,
        visitId: transfer.visitId,
        department: transfer.sourceRoom || 'Examination Room',
        status: received ? 'returned' : 'completed',
        handoverStatus: received ? 'Received & Archived' : transfer.handoverStatus,
      });
    }

    const encounters = [
      ...visits.map((visit) =>
        encounterRecord(
          visit,
          queueByVisitId.get(visit.id) || transferByVisitId.get(visit.id) || null,
          canViewClinicalRecords
        )
      ),
      ...legacyRecords.map((record) => ({
        id: `legacy-${record.id}`,
        visit_id: '',
        visit_date: record.createdAt || null,
        visitDate: record.createdAt || null,
        encounterDate: record.createdAt || null,
        room_name: record.department || '',
        queue_number: '',
        encounter_notes: '',
        examination: {},
        emergencyCare: {},
        main_dx: canViewClinicalRecords ? record.diagnosis || '' : '',
        other_diagnosis: '',
        hmis_dx: '',
        provider_name: canViewClinicalRecords ? record.doctorName || '' : '',
        handover_status: 'Recorded',
        status: 'Recorded',
      })),
    ].sort(
      (left, right) =>
        new Date(left.visit_date || 0).getTime() - new Date(right.visit_date || 0).getTime()
    );

    return res.status(200).json({
      success: true,
      data: {
        folder: folderRecord(patient),
        encounters,
        clinical_records_restricted: !canViewClinicalRecords,
      },
    });
  } catch (error) {
    console.error('Failed to load Individual Folder & Patient Card history:', error);
    return res.status(500).json({
      success: false,
      message: 'Unable to load the student folder and Patient Card history.',
    });
  }
};

export const updateIndividualFolderAndCardDetails = async (req, res) => {
  const id = trim(req.params.id, 100);
  if (!id) {
    return res.status(400).json({ success: false, message: 'Folder reference is invalid.' });
  }

  const input = req.body && typeof req.body === 'object' && !Array.isArray(req.body)
    ? req.body
    : {};
  const updates = {};
  const textFields = {
    department: { field: 'academicDepartment', max: 120 },
    phone_number: { field: 'phoneNumber', max: 30 },
    region: { field: 'region', max: 100 },
    woreda_subcity: { field: 'woreda', max: 100 },
    kebele: { field: 'kebele', max: 100 },
  };

  for (const [inputField, { field, max }] of Object.entries(textFields)) {
    if (input[inputField] === undefined) continue;
    if (typeof input[inputField] !== 'string') {
      return res.status(400).json({
        success: false,
        message: `${inputField.replaceAll('_', ' ')} must be text.`,
      });
    }
    const value = trim(input[inputField], max);
    if (inputField === 'phone_number' && value && !/^[+()\d\s-]{6,30}$/.test(value)) {
      return res.status(400).json({ success: false, message: 'Phone number format is invalid.' });
    }
    updates[field] = value;
  }

  if (input.age !== undefined) {
    if (input.age !== null && typeof input.age !== 'number' && typeof input.age !== 'string') {
      return res.status(400).json({ success: false, message: 'Age must be a whole number.' });
    }
    const ageText = typeof input.age === 'string' ? input.age.trim() : input.age;
    if (typeof ageText === 'string' && ageText && !/^\d+$/.test(ageText)) {
      return res.status(400).json({
        success: false,
        message: 'Age must be a whole number between 0 and 125.',
      });
    }
    const age = ageText === '' || ageText === null ? null : Number(ageText);
    if (age !== null && (!Number.isInteger(age) || age < 0 || age > 125)) {
      return res.status(400).json({
        success: false,
        message: 'Age must be a whole number between 0 and 125.',
      });
    }
    updates.age = age;
  }
  if (input.sex !== undefined) {
    if (typeof input.sex !== 'string') {
      return res.status(400).json({ success: false, message: 'Select a valid sex value.' });
    }
    const sex = trim(input.sex, 20);
    if (!validSex.has(sex)) {
      return res.status(400).json({ success: false, message: 'Select a valid sex value.' });
    }
    updates.sex = sex;
  }
  if (!Object.keys(updates).length) {
    return res.status(400).json({
      success: false,
      message: 'Provide at least one editable folder field.',
    });
  }

  try {
    const patient = await prisma.patient.findUnique({ where: { id } });
    if (!patient || patient.patientCategory !== 'Student') {
      return res.status(404).json({ success: false, message: 'Student folder not found.' });
    }

    const userId = String(req.user?.id ?? req.user?._id ?? '');
    const updatedPatient = await prisma.patient.update({
      where: { id: patient.id },
      data: {
        ...updates,
        ...(userId ? { updatedBy: userId } : {}),
      },
    });
    const folder = folderRecord(updatedPatient);
    const io = req.app?.get?.('io');
    if (io) {
      io.emit('folder:updated', {
        patientRecordId: updatedPatient.id,
        patientId: updatedPatient.patientId,
        folderStatus: updatedPatient.folderStatus,
      });
    }

    return res.status(200).json({
      success: true,
      message: 'Individual Folder details updated.',
      data: { folder },
    });
  } catch (error) {
    console.error('Failed to update Individual Folder details:', error);
    return res.status(500).json({
      success: false,
      message: 'Unable to update Individual Folder details.',
    });
  }
};

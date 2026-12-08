import prisma from '../db/db.js';

const handoverStatuses = new Set([
  'Pending Card Room Receipt',
  'Received & Archived',
  'Discrepancy Reported',
]);
const incomingRooms = ['Examination Room', 'Emergency Room'];

const trim = (value, limit = 120) =>
  typeof value === 'string' ? value.trim().slice(0, limit) : '';

const getClinicDayBounds = () => {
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
  const start = new Date(`${parts.year}-${parts.month}-${parts.day}T00:00:00+03:00`);
  return { start, end: new Date(start.getTime() + 24 * 60 * 60 * 1000) };
};

const emit = (req, event, payload) => {
  req.app?.get?.('io')?.emit(event, payload);
};

const getIncomingBaseWhere = () => ({
  status: { in: ['completed', 'returned'] },
  department: { in: incomingRooms },
});

const getSearchWhere = (search) => ({
  OR: [
    { patientName: { contains: search, mode: 'insensitive' } },
    { patientId: { contains: search, mode: 'insensitive' } },
    { queueNumber: { contains: search, mode: 'insensitive' } },
    { visitId: { contains: search, mode: 'insensitive' } },
    {
      visit: {
        is: {
          OR: [
            { visitId: { contains: search, mode: 'insensitive' } },
            {
              patient: {
                is: {
                  OR: [
                    { universityIdNumber: { contains: search, mode: 'insensitive' } },
                    { cardNumber: { contains: search, mode: 'insensitive' } },
                    { fullName: { contains: search, mode: 'insensitive' } },
                  ],
                },
              },
            },
          ],
        },
      },
    },
  ],
});

const getStaffName = (user) =>
  trim(user?.name || user?.username, 120) || 'Card Room Staff';

const getActiveRolePermissions = async (roleName) => {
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

const getClinicDateKey = (value) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en', {
      timeZone: 'Africa/Addis_Ababa',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
      .formatToParts(date)
      .map(({ type, value: partValue }) => [type, partValue])
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
};

const getTransferHandoverStatus = (transfer) => {
  if (transfer.handoverStatus === 'Discrepancy Reported') return 'Discrepancy Reported';
  if (transfer.status === 'RECEIVED_BY_CARD_ROOM') return 'Received & Archived';
  if (transfer.handoverStatus === 'Returned to Card Room') return 'Pending Card Room Receipt';
  return transfer.handoverStatus || 'Pending Card Room Receipt';
};

const getClinicalData = (visit, canViewClinicalRecords) => {
  if (!canViewClinicalRecords) {
    return {
      mainDx: '',
      otherDx: '',
      hmisDx: '',
      encounterNotes: '',
      writtenEncounterNotes: '',
      providerName: '',
      diagnosisReady: false,
      clinicalReady: false,
    };
  }
  const examination =
    visit?.examination && typeof visit.examination === 'object' ? visit.examination : {};
  const emergency =
    visit?.emergencyCare && typeof visit.emergencyCare === 'object' ? visit.emergencyCare : {};
  const mainDx = String(
    examination.mainDiagnosis || examination.diagnosis || visit?.diagnosis || ''
  ).trim();
  const otherDx = String(
    examination.otherDiagnosis || examination.otherDiagnoses || ''
  ).trim();
  const hmisDx = String(
    examination.hmisDx ||
      examination.hmis_dx ||
      examination.hmisDiagnosis ||
      emergency.hmisDx ||
      ''
  ).trim();
  const encounterNotes = String(
      examination.encounterNotes ||
      examination.encounter_notes ||
      examination.doctorNotes ||
      examination.doctor_notes ||
      examination.chiefComplaint ||
      examination.historyOfPresentIllness ||
      emergency.treatmentNotes ||
      ''
  ).trim();
  const writtenEncounterNotes = String(
    examination.doctorNotes ||
      examination.doctor_notes ||
      examination.encounterNotes ||
      examination.encounter_notes ||
      emergency.doctorNotes ||
      emergency.doctor_notes ||
      emergency.encounterNotes ||
      emergency.encounter_notes ||
      emergency.triageNotes ||
      emergency.triage_notes ||
      ''
  ).trim();
  const providerName = String(
    examination.providerName ||
      examination.doctorName ||
      emergency.providerName ||
      emergency.triagedByName ||
      visit?.attendedBy?.name ||
      ''
  ).trim();

  return {
    mainDx,
    otherDx,
    hmisDx,
    encounterNotes,
    writtenEncounterNotes,
    providerName,
    diagnosisReady: Boolean(mainDx && hmisDx),
    clinicalReady: Boolean(encounterNotes && mainDx && hmisDx),
  };
};

const ensureDiagnosesReadyForArchive = async (tx, visitId) => {
  const settings = await tx.$queryRaw`
    SELECT "require_dx_before_archive"
    FROM "card_room_settings"
    WHERE "id" = 1
  `;
  if (settings[0]?.require_dx_before_archive === false) return;

  const visit = visitId
    ? await tx.clinicVisit.findUnique({
      where: { id: visitId },
      select: { diagnosis: true, examination: true, emergencyCare: true },
    })
    : null;
  if (!visit || !getClinicalData(visit, true).diagnosisReady) {
    const error = new Error('Main Dx and HMIS Dx must be recorded before this folder can be received.');
    error.statusCode = 409;
    throw error;
  }
};

const mapIndividualFolder = (patient, fallback = {}) => {
  if (!patient?.id && !Object.keys(fallback).length) return null;
  return {
    id: patient?.id || null,
    formVersion: patient?.formVersion || 'FMOH ver 02/02',
    mrn: patient?.patientId || patient?.cardNumber || fallback.mrn || '',
    studentIdNo: patient?.universityIdNumber || patient?.patientId || fallback.studentIdNo || '',
    firstName: patient?.firstName || fallback.firstName || '',
    fatherName: patient?.fatherName || fallback.fatherName || '',
    grandfatherName: patient?.grandfatherName || fallback.grandfatherName || '',
    fullName: patient?.fullName || fallback.fullName || '',
    sex: patient?.sex || fallback.sex || '',
    age: patient?.age ?? fallback.age ?? null,
    academicDepartment: patient?.academicDepartment || fallback.academicDepartment || '',
    phoneNumber: patient?.phoneNumber || fallback.phoneNumber || '',
    region: patient?.region || fallback.region || '',
    woreda: patient?.woreda || fallback.woreda || '',
    kebele: patient?.kebele || fallback.kebele || '',
    folderStatus: fallback.folderStatus || patient?.folderStatus || 'In Card Room',
  };
};

export const getIncomingExamEmergencyList = async (req, res) => {
  const room = trim(req.query?.room, 60) || 'all';
  const status = trim(req.query?.status, 60) || 'Pending Card Room Receipt';
  const date = trim(req.query?.date, 10);
  const search = trim(req.query?.search, 100);
  const parsedDate = date ? new Date(`${date}T00:00:00Z`) : null;

  if (
    !['all', ...incomingRooms].includes(room) ||
    (status !== 'all' && !handoverStatuses.has(status)) ||
    (date &&
      (!/^\d{4}-\d{2}-\d{2}$/.test(date) ||
        Number.isNaN(parsedDate?.getTime()) ||
        parsedDate.toISOString().slice(0, 10) !== date))
  ) {
    return res.status(400).json({
      success: false,
      message: 'One or more incoming-document filters are invalid.',
    });
  }

  const baseWhere = getIncomingBaseWhere();
  const extraFilters = [];
  if (room !== 'all') extraFilters.push({ department: { equals: room, mode: 'insensitive' } });
  if (status === 'Pending Card Room Receipt') {
    extraFilters.push({ handoverStatus: { in: ['Pending Card Room Receipt', 'Returned to Card Room'] } });
  } else if (status !== 'all') {
    extraFilters.push({ handoverStatus: status });
  }
  if (date) {
    const start = new Date(`${date}T00:00:00+03:00`);
    const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
    extraFilters.push({
      OR: [
        { clinicalCompletedAt: { gte: start, lt: end } },
        { clinicalCompletedAt: null, completedAt: { gte: start, lt: end } },
      ],
    });
  }
  if (search) extraFilters.push(getSearchWhere(search));

  try {
    const { start: clinicDayStart, end: clinicDayEnd } = getClinicDayBounds();
    const permissions = await getActiveRolePermissions(req.user?.activeRole || req.user?.role);
    const canViewClinicalRecords = permissions.includes('clinical_records:view');
    const [queues, transfers, summaryRows] = await Promise.all([
        prisma.queue.findMany({
          where: {
            ...baseWhere,
            AND: extraFilters,
          },
          include: {
            visit: {
              select: {
                id: true,
                visitId: true,
                visitDate: true,
                diagnosis: true,
                examination: true,
                emergencyCare: true,
                attendedBy: { select: { name: true } },
                patient: {
                  select: {
                    id: true,
                    fullName: true,
                    patientId: true,
                    universityIdNumber: true,
                    cardNumber: true,
                    age: true,
                    sex: true,
                    dateOfBirth: true,
                    firstName: true,
                    fatherName: true,
                    grandfatherName: true,
                    academicDepartment: true,
                    phoneNumber: true,
                    region: true,
                    woreda: true,
                    kebele: true,
                    formVersion: true,
                    folderStatus: true,
                  },
                },
              },
            },
          },
          orderBy: [{ clinicalCompletedAt: 'desc' }, { completedAt: 'desc' }, { id: 'desc' }],
          take: 500,
        }),
        prisma.examinationCardRoomTransfer.findMany({
          where: { status: { in: ['SENT_TO_CARD_ROOM', 'RECEIVED_BY_CARD_ROOM'] } },
          include: {
            patientRecord: {
              select: {
                id: true,
                fullName: true,
                patientId: true,
                universityIdNumber: true,
                cardNumber: true,
                age: true,
                sex: true,
                dateOfBirth: true,
                firstName: true,
                fatherName: true,
                grandfatherName: true,
                academicDepartment: true,
                phoneNumber: true,
                region: true,
                woreda: true,
                kebele: true,
                formVersion: true,
                folderStatus: true,
              },
            },
            visit: {
              select: {
                id: true,
                visitId: true,
                visitDate: true,
                diagnosis: true,
                examination: true,
                emergencyCare: true,
                attendedBy: { select: { name: true } },
              },
            },
          },
          orderBy: { sentAt: 'desc' },
          take: 500,
        }),
        prisma.$queryRaw`
          WITH incoming AS (
            SELECT
              q."visitId" AS visit_id,
              q.department AS room,
              q.handover_status AS handover_status,
              q.received_by_card_room_at AS received_at
            FROM "queues" q
            WHERE q.status IN ('completed', 'returned')
              AND q.department IN ('Examination Room', 'Emergency Room')
            UNION ALL
            SELECT
              t."visitId" AS visit_id,
              'Examination Room' AS room,
              CASE
                WHEN t.handover_status = 'Discrepancy Reported' THEN t.handover_status
                WHEN t.status = 'RECEIVED_BY_CARD_ROOM' THEN 'Received & Archived'
                WHEN t.handover_status = 'Returned to Card Room' THEN 'Pending Card Room Receipt'
                ELSE t.handover_status
              END AS handover_status,
              COALESCE(t.received_by_card_room_at, t."receivedAt") AS received_at
            FROM "examination_card_room_transfers" t
            WHERE t.status IN ('SENT_TO_CARD_ROOM', 'RECEIVED_BY_CARD_ROOM')
              AND (
                t."visitId" IS NULL
                OR NOT EXISTS (
                  SELECT 1
                  FROM "queues" q
                  WHERE q."visitId" = t."visitId"
                    AND q.status IN ('completed', 'returned')
                    AND q.department IN ('Examination Room', 'Emergency Room')
                )
              )
          )
          SELECT
            (COUNT(*) FILTER (WHERE handover_status IN ('Pending Card Room Receipt', 'Returned to Card Room')))::int AS "pendingTotal",
            (COUNT(*) FILTER (WHERE room = 'Examination Room' AND handover_status IN ('Pending Card Room Receipt', 'Returned to Card Room')))::int AS "fromExamination",
            (COUNT(*) FILTER (WHERE room = 'Emergency Room' AND handover_status IN ('Pending Card Room Receipt', 'Returned to Card Room')))::int AS "fromEmergency",
            (COUNT(*) FILTER (
              WHERE handover_status = 'Received & Archived'
                AND received_at >= ${clinicDayStart}
                AND received_at < ${clinicDayEnd}
            ))::int AS "receivedToday",
            (COUNT(*) FILTER (WHERE handover_status = 'Discrepancy Reported'))::int AS "discrepancyCount"
          FROM incoming
        `,
      ]);

    const queueRecords = queues.map((queue) => {
      const patient = queue.visit?.patient || {};
      const clinical = getClinicalData(queue.visit, canViewClinicalRecords);
      return {
        id: queue.id,
        visitId: queue.visitId || queue.visit?.id || queue.id,
        patientRecordId: patient.id || null,
        visitReference: queue.visit?.visitId || queue.visitId || queue.id,
        queueNumber: queue.queueNumber || '',
        studentName: patient.fullName || queue.patientName || '',
        studentIdNo: patient.universityIdNumber || patient.patientId || queue.patientId || '',
        mrn: patient.patientId || patient.cardNumber || queue.patientId || '',
        age: patient.age ?? null,
        sex: patient.sex || '',
        dateOfBirth: patient.dateOfBirth,
        folder: mapIndividualFolder(patient, {
          folderStatus: queue.handoverStatus === 'Received & Archived' ? 'In Card Room' : 'With Room',
        }),
        originatingRoom: queue.returnedFromRoom || queue.department,
        clinicalCompletedAt: queue.clinicalCompletedAt || queue.completedAt,
        returnedAt: queue.clinicalCompletedAt || queue.completedAt,
        encounterDate: queue.visit?.visitDate || queue.clinicalCompletedAt || queue.completedAt,
        handoverStatus: queue.handoverStatus === 'Returned to Card Room'
          ? 'Pending Card Room Receipt'
          : queue.handoverStatus || 'Pending Card Room Receipt',
        receivedByCardRoomAt: queue.receivedByCardRoomAt,
        receivedByStaffName: queue.receivedByStaffName || '',
        handoverIssueNote: queue.handoverIssueNote || '',
        ...clinical,
      };
    });
    const queueVisitIds = new Set(queues.map((queue) => queue.visitId).filter(Boolean));
    const normalizedTransfers = transfers
      .filter((transfer) => !transfer.visitId || !queueVisitIds.has(transfer.visitId))
      .map((transfer) => {
        const snapshot = transfer.snapshot && typeof transfer.snapshot === 'object'
          ? transfer.snapshot
          : {};
        const folder = snapshot.individualFolder || {};
        const card = snapshot.patientCard || {};
        const visit = transfer.visit || {};
        const clinical = getClinicalData({
          ...visit,
          diagnosis: card.diagnosis || visit.diagnosis,
          examination: {
            ...(visit.examination && typeof visit.examination === 'object' ? visit.examination : {}),
            mainDiagnosis: card.mainDx || card.mainDiagnosis || card.diagnosis,
            otherDiagnosis: card.otherDiagnosis || '',
            hmisDiagnosis: card.hmisDx || card.hmisDiagnosis || '',
            doctorNotes: card.encounterNotes || '',
          },
        }, canViewClinicalRecords);
        const handoverStatus = getTransferHandoverStatus(transfer);
        const record = {
          id: `transfer-${transfer.id}`,
          visitId: `transfer:${transfer.id}`,
          visitReference: visit.visitId || transfer.visitId || transfer.id,
          queueNumber: '',
          studentName: transfer.patientRecord?.fullName || transfer.patientName || folder.name || '',
          studentIdNo:
            transfer.patientRecord?.universityIdNumber ||
            transfer.patientRecord?.patientId ||
            folder.idNumber ||
            transfer.patientId,
          mrn: transfer.mrn || transfer.patientRecord?.patientId || transfer.patientRecord?.cardNumber || '',
          age: transfer.patientRecord?.age ?? folder.age ?? null,
          sex: transfer.patientRecord?.sex || folder.sex || '',
          dateOfBirth: transfer.patientRecord?.dateOfBirth || folder.dateOfBirth,
          patientRecordId: transfer.patientRecord?.id || transfer.patientRecordId,
          folder: mapIndividualFolder(transfer.patientRecord, {
            fullName: transfer.patientName || folder.name || '',
            mrn: transfer.mrn || transfer.patientId,
            studentIdNo: transfer.patientRecord?.universityIdNumber || folder.idNumber || transfer.patientId,
            firstName: folder.firstName,
            fatherName: folder.fatherName,
            grandfatherName: folder.grandfatherName,
            age: folder.age,
            sex: folder.sex,
            academicDepartment: folder.department,
            phoneNumber: folder.phoneNumber,
            region: folder.region,
            woreda: folder.woreda || folder.woredaSubcity,
            kebele: folder.kebele,
            folderStatus: handoverStatus === 'Received & Archived' ? 'In Card Room' : 'With Room',
          }),
          originatingRoom: 'Examination Room',
          clinicalCompletedAt: transfer.clinicalCompletedAt || visit.visitDate || transfer.sentAt,
          returnedAt: transfer.sentAt || transfer.clinicalCompletedAt || visit.visitDate,
          encounterDate: card.date || visit.visitDate || transfer.sentAt,
          handoverStatus,
          receivedByCardRoomAt: transfer.receivedByCardRoomAt || transfer.receivedAt,
          receivedByStaffName: transfer.receivedByStaffName || transfer.receivedByName || '',
          handoverIssueNote: transfer.handoverIssueNote || '',
          ...clinical,
        };
        return record;
      })
      .filter((record) => {
        if (room === 'Emergency Room') return false;
        if (status !== 'all' && record.handoverStatus !== status) return false;
        if (date && getClinicDateKey(record.returnedAt || record.clinicalCompletedAt) !== date) return false;
        if (search) {
          const query = search.toLowerCase();
          if (
            ![
              record.studentName,
              record.studentIdNo,
              record.mrn,
              record.visitReference,
              record.visitId,
            ].some((value) => String(value || '').toLowerCase().includes(query))
          ) {
            return false;
          }
        }
        return true;
      });
    const records = [...queueRecords, ...normalizedTransfers].sort(
      (a, b) => new Date(b.returnedAt || b.clinicalCompletedAt || 0) - new Date(a.returnedAt || a.clinicalCompletedAt || 0)
    );

    return res.status(200).json({
      success: true,
      data: {
        summary: {
          pendingTotal: summaryRows[0]?.pendingTotal || 0,
          fromExamination: summaryRows[0]?.fromExamination || 0,
          fromEmergency: summaryRows[0]?.fromEmergency || 0,
          receivedToday: summaryRows[0]?.receivedToday || 0,
          discrepancyCount: summaryRows[0]?.discrepancyCount || 0,
        },
        records,
      },
    });
  } catch (error) {
    console.error('Failed to load incoming Examination and Emergency Room handovers:', error);
    return res.status(500).json({
      success: false,
      message: 'Unable to load incoming documents.',
    });
  }
};

const findQueueInTransaction = async (tx, reference) => {
  const queue = await tx.queue.findFirst({
    where: {
      OR: [{ id: reference }, { visitId: reference }],
      ...getIncomingBaseWhere(),
    },
    select: {
      id: true,
      handoverStatus: true,
      patientName: true,
      patientId: true,
      visitId: true,
      returnedFromRoom: true,
      department: true,
    },
  });
  return queue;
};

const countPending = async (tx) => {
  const rows = await tx.$queryRaw`
    SELECT (
      SELECT COUNT(*)
      FROM "queues" q
      WHERE q.status IN ('completed', 'returned')
        AND q.department IN ('Examination Room', 'Emergency Room')
        AND q.handover_status IN ('Pending Card Room Receipt', 'Returned to Card Room')
    ) + (
      SELECT COUNT(*)
      FROM "examination_card_room_transfers" t
      WHERE t.status = 'SENT_TO_CARD_ROOM'
        AND t.handover_status IN ('Pending Card Room Receipt', 'Returned to Card Room')
        AND (
          t."visitId" IS NULL
          OR NOT EXISTS (
            SELECT 1
            FROM "queues" q
            WHERE q."visitId" = t."visitId"
              AND q.status IN ('completed', 'returned')
              AND q.department IN ('Examination Room', 'Emergency Room')
          )
        )
    ) AS pending_total
  `;
  return Number(rows[0]?.pending_total || 0);
};

export const confirmIncomingExamEmergencyHandover = async (req, res) => {
  const reference = trim(req.params?.visitId, 128);
  if (!reference) {
    return res.status(400).json({ success: false, message: 'Visit reference is invalid.' });
  }

  try {
    const result = await prisma.$transaction(async (tx) => {
      if (reference.startsWith('transfer:')) {
        const transferId = reference.slice('transfer:'.length);
        await tx.$queryRaw`SELECT "id" FROM "examination_card_room_transfers" WHERE "id" = ${transferId} FOR UPDATE`;
        const transfer = await tx.examinationCardRoomTransfer.findUnique({
          where: { id: transferId },
          select: {
            id: true,
            patientRecordId: true,
            status: true,
            handoverStatus: true,
            patientName: true,
            visitId: true,
          },
        });
        if (!transfer || !['SENT_TO_CARD_ROOM', 'RECEIVED_BY_CARD_ROOM'].includes(transfer.status)) {
          const error = new Error('Incoming handover was not found.');
          error.statusCode = 404;
          throw error;
        }
        if (getTransferHandoverStatus(transfer) === 'Received & Archived') {
          const error = new Error('This folder has already been received.');
          error.statusCode = 409;
          throw error;
        }
        await ensureDiagnosesReadyForArchive(tx, transfer.visitId);

        const receivedByStaffName = getStaffName(req.user);
        const receivedAt = new Date();
        const actorId = String(req.user?.id ?? req.user?._id ?? '');
        const updated = await tx.examinationCardRoomTransfer.update({
          where: { id: transfer.id },
          data: {
            status: 'RECEIVED_BY_CARD_ROOM',
            handoverStatus: 'Received & Archived',
            receivedAt,
            receivedByCardRoomAt: receivedAt,
            receivedByStaffName,
            receivedByName: receivedByStaffName,
            ...(actorId ? { receivedBy: actorId } : {}),
          },
          select: { id: true, patientRecordId: true, visitId: true, patientName: true },
        });
        await tx.patient.update({
          where: { id: updated.patientRecordId },
          data: { folderStatus: 'In Card Room' },
        });
        if (updated.visitId) {
          await tx.queue.updateMany({
            where: {
              visitId: updated.visitId,
              department: { in: incomingRooms },
              status: { in: ['completed', 'returned'] },
            },
            data: {
              status: 'returned',
              folderHandoverStatus: 'In Card Room',
              handoverStatus: 'Received & Archived',
              receivedByCardRoomAt: receivedAt,
              receivedByStaffName,
            },
          });
        }
        return {
          updated: { ...updated, visitId: `transfer:${updated.id}`, folderStatus: 'In Card Room' },
          pendingTotal: await countPending(tx),
        };
      }

      const queue = await findQueueInTransaction(tx, reference);
      if (!queue) {
        const error = new Error('Incoming handover was not found.');
        error.statusCode = 404;
        throw error;
      }
      if (queue.visitId) {
        await tx.$queryRaw`SELECT "id" FROM "examination_card_room_transfers" WHERE "visitId" = ${queue.visitId} FOR UPDATE`;
      }
      await tx.$queryRaw`SELECT "id" FROM "queues" WHERE "id" = ${queue.id} FOR UPDATE`;
      const lockedQueue = await tx.queue.findUnique({
        where: { id: queue.id },
        select: { id: true, handoverStatus: true, patientName: true, patientId: true, visitId: true },
      });
      if (!lockedQueue) {
        const error = new Error('Incoming handover was not found.');
        error.statusCode = 404;
        throw error;
      }
      if (lockedQueue.handoverStatus === 'Received & Archived') {
        const error = new Error('This folder has already been received.');
        error.statusCode = 409;
        throw error;
      }
      await ensureDiagnosesReadyForArchive(tx, lockedQueue.visitId);

      const patient = await tx.patient.findUnique({
        where: { patientId: lockedQueue.patientId },
        select: { id: true, patientCategory: true },
      });
      if (!patient || patient.patientCategory !== 'Student') {
        const error = new Error('The student folder linked to this incoming visit was not found.');
        error.statusCode = 409;
        throw error;
      }

      const receivedByStaffName = getStaffName(req.user);
      const receivedAt = new Date();
      const actorId = String(req.user?.id ?? req.user?._id ?? '');
      const updated = await tx.queue.update({
        where: { id: lockedQueue.id },
        data: {
          status: 'returned',
          handoverStatus: 'Received & Archived',
          receivedByCardRoomAt: receivedAt,
          receivedByStaffName,
          folderHandoverStatus: 'In Card Room',
        },
        select: { id: true, visitId: true, patientName: true, patientId: true },
      });
      await tx.patient.update({
        where: { id: patient.id },
        data: { folderStatus: 'In Card Room' },
      });
      if (lockedQueue.visitId) {
        await tx.examinationCardRoomTransfer.updateMany({
          where: {
            visitId: lockedQueue.visitId,
            status: 'SENT_TO_CARD_ROOM',
          },
          data: {
            status: 'RECEIVED_BY_CARD_ROOM',
            handoverStatus: 'Received & Archived',
            receivedAt: receivedAt,
            receivedByCardRoomAt: receivedAt,
            receivedByStaffName,
            receivedByName: receivedByStaffName,
            ...(actorId ? { receivedBy: actorId } : {}),
          },
        });
      }
      return {
        updated: { ...updated, patientRecordId: patient.id, folderStatus: 'In Card Room' },
        pendingTotal: await countPending(tx),
      };
    });

    const payload = {
      visitId: result.updated.visitId || result.updated.id,
      pendingTotal: result.pendingTotal,
    };
    emit(req, 'incoming:updated', payload);
    emit(req, 'queue:updated', payload);
    emit(req, 'clinic:queue-updated', payload);
    emit(req, 'folder:updated', {
      patientRecordId: result.updated.patientRecordId || null,
      patientId: result.updated.patientId || null,
      folderStatus: 'In Card Room',
      visitId: result.updated.visitId || null,
    });
    return res.status(200).json({
      success: true,
      message: `Folder received for ${result.updated.patientName || 'the student'}.`,
      data: result.updated,
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({ success: false, message: error.message });
    }
    console.error('Failed to confirm incoming Card Room handover:', error);
    return res.status(500).json({ success: false, message: 'Unable to confirm folder receipt.' });
  }
};

export const flagIncomingExamEmergencyIssue = async (req, res) => {
  const reference = trim(req.params?.visitId, 128);
  const handoverIssueNote = trim(req.body?.handoverIssueNote, 1000);
  if (!reference) {
    return res.status(400).json({ success: false, message: 'Visit reference is invalid.' });
  }
  if (!handoverIssueNote) {
    return res.status(400).json({ success: false, message: 'Describe the handover issue.' });
  }

  try {
    const result = await prisma.$transaction(async (tx) => {
      if (reference.startsWith('transfer:')) {
        const transferId = reference.slice('transfer:'.length);
        await tx.$queryRaw`SELECT "id" FROM "examination_card_room_transfers" WHERE "id" = ${transferId} FOR UPDATE`;
        const transfer = await tx.examinationCardRoomTransfer.findUnique({
          where: { id: transferId },
          select: {
            id: true,
            status: true,
            visitId: true,
            returnedFromRoom: true,
            sourceRoom: true,
          },
        });
        if (!transfer || !['SENT_TO_CARD_ROOM', 'RECEIVED_BY_CARD_ROOM'].includes(transfer.status)) {
          const error = new Error('Incoming handover was not found.');
          error.statusCode = 404;
          throw error;
        }
        const updated = await tx.examinationCardRoomTransfer.update({
          where: { id: transferId },
          data: {
            handoverStatus: 'Discrepancy Reported',
            handoverIssueNote,
          },
          select: { id: true, patientRecordId: true, visitId: true, patientName: true },
        });
        if (transfer.visitId) {
          await tx.queue.updateMany({
            where: {
              visitId: transfer.visitId,
              department: { in: incomingRooms },
            },
            data: {
              handoverStatus: 'Discrepancy Reported',
              handoverIssueNote,
            },
          });
        }
        return {
          updated: { ...updated, visitId: `transfer:${updated.id}` },
          originatingRoom: transfer.returnedFromRoom || transfer.sourceRoom || 'Examination Room',
          pendingTotal: await countPending(tx),
        };
      }

      const queue = await findQueueInTransaction(tx, reference);
      if (!queue) {
        const error = new Error('Incoming handover was not found.');
        error.statusCode = 404;
        throw error;
      }
      if (queue.visitId) {
        await tx.$queryRaw`SELECT "id" FROM "examination_card_room_transfers" WHERE "visitId" = ${queue.visitId} FOR UPDATE`;
      }
      await tx.$queryRaw`SELECT "id" FROM "queues" WHERE "id" = ${queue.id} FOR UPDATE`;
      const updated = await tx.queue.update({
        where: { id: queue.id },
        data: {
          handoverStatus: 'Discrepancy Reported',
          handoverIssueNote,
        },
        select: {
          id: true,
          visitId: true,
          patientName: true,
          returnedFromRoom: true,
          department: true,
          patientId: true,
        },
      });
      if (updated.visitId) {
        await tx.examinationCardRoomTransfer.updateMany({
          where: {
            visitId: updated.visitId,
            status: { in: ['SENT_TO_CARD_ROOM', 'RECEIVED_BY_CARD_ROOM'] },
          },
          data: {
            handoverStatus: 'Discrepancy Reported',
            handoverIssueNote,
          },
        });
      }
      return {
        updated,
        originatingRoom: updated.returnedFromRoom || updated.department,
        pendingTotal: await countPending(tx),
      };
    });

    const payload = {
      visitId: result.updated.visitId || result.updated.id,
      pendingTotal: result.pendingTotal,
      patientName: result.updated.patientName,
      patientId: result.updated.patientId || '',
      originatingRoom: result.originatingRoom,
      handoverIssueNote,
    };
    emit(req, 'incoming:issue_flagged', payload);
    emit(req, 'incoming:updated', payload);
    emit(req, 'queue:updated', payload);
    emit(req, 'clinic:queue-updated', payload);
    return res.status(200).json({
      success: true,
      message: 'Handover issue reported.',
      data: result.updated,
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({ success: false, message: error.message });
    }
    console.error('Failed to flag incoming Card Room handover issue:', error);
    return res.status(500).json({ success: false, message: 'Unable to report the handover issue.' });
  }
};

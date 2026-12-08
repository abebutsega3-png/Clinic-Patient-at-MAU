import prisma from '../db/db.js';

const isValidRecordId = (value) =>
  typeof value === 'string' && value.trim().length > 0 && value.trim().length <= 128;

const attachIdAliases = (record) => {
  if (!record || typeof record !== 'object') return record;
  const rawId = record.id ?? record._id;
  return rawId !== undefined ? { ...record, id: String(rawId), _id: String(rawId) } : record;
};

const attachReturnTimestamp = (record) => {
  const transfer = attachIdAliases(record);
  return transfer
    ? { ...transfer, returnedAt: record.returnedAt || record.sentAt || null }
    : transfer;
};

const getLatestVisit = async (patient) => {
  const patientIdStr = String(patient.id ?? patient._id ?? '');
  const visits = await prisma.clinicVisit.findMany({
    where: {
      OR: [
        ...(patientIdStr ? [{ patientRecordId: patientIdStr }] : []),
        ...(patient.patientId ? [{ patientId: patient.patientId }] : []),
      ],
    },
    orderBy: { visitDate: 'desc' },
    take: 1,
  });
  return visits[0] ? attachIdAliases(visits[0]) : null;
};

const createTransferSnapshot = (patient, visit, visits, legacyHistory) => {
  const examination =
    visit?.examination && typeof visit.examination === 'object' ? visit.examination : {};
  const labRequests = Array.isArray(examination.labRequests) ? examination.labRequests : [];

  const laboratoryRequests = labRequests.map((request) => ({
    testName: request?.testName || '',
    category: request?.category || '',
    status: request?.status || examination.labStatus || 'Not requested',
    result: request?.result || '',
    unit: request?.unit || '',
    referenceRange: request?.referenceRange || '',
    flag: request?.flag || '',
    clinicalNote: request?.clinicalNote || '',
  }));

  const prescriptions = Array.isArray(examination.prescriptions) ? examination.prescriptions : [];

  return {
    individualFolder: {
      ...patient,
      mrn: patient.cardNumber || patient.patientId,
      name: patient.fullName,
      department: patient.academicDepartment || patient.campus || '',
      idNumber: patient.governmentIdNumber || patient.universityIdNumber || '',
    },
    patientCard: visit
      ? {
          ...visit,
          visitId: visit.visitId || String(visit.id ?? visit._id),
          date: visit.visitDate,
          diagnosis: examination.diagnosis || visit.diagnosis || examination.otherDiagnosis || '',
          hmisDiagnosis: examination.hmisDiagnosis || '',
          hmisCategory: examination.hmisCategory || '',
          chiefComplaint: examination.chiefComplaint || '',
          encounterNotes:
            examination.encounterNotes || examination.doctorNotes || examination.doctor_notes || '',
          history: examination.historyOfPresentIllness || '',
          physicalExamination: examination.physicalExamination || '',
          clinicalImpression: examination.clinicalImpression || examination.workingDiagnosis || '',
          treatmentPlan: examination.treatmentPlan || '',
          disposition: examination.disposition || '',
          followUpDate: examination.followUpDate || '',
          followUpInstructions: examination.followUpInstructions || '',
          sickLeaveDays: examination.sickLeaveDays || 0,
          sickLeaveStartDate: examination.sickLeaveStartDate || '',
          sickLeaveEndDate: examination.sickLeaveEndDate || '',
          sickLeaveReason: examination.sickLeaveReason || '',
          examination,
          treatment: prescriptions.map((prescription) => ({
            medicine: prescription?.medicine || '',
            strength: prescription?.strength || '',
            dose: prescription?.dose || prescription?.dosage || '',
            frequency: prescription?.frequency || '',
            duration: prescription?.duration || '',
            instructions: prescription?.instructions || '',
          })),
          examinationStatus: visit.status || '',
          encounters: visits,
          legacyHistory,
        }
      : null,
    labRequestResult: visit
      ? {
          date: examination.labRequestedAt || visit.visitDate,
          requestNumber: examination.labRequestNumber || '',
          status:
            examination.labStatus ||
            (laboratoryRequests.length ? 'Requested' : 'Not requested'),
          testedBy: examination.labTestedBy || '',
          dateOfReport: examination.labDateOfReport || null,
          approvedBy: examination.labApprovedBy || '',
          tests: laboratoryRequests,
        }
      : null,
  };
};

const sendToCardRoom = async (req, res) => {
  const { patientRecordId, visitId, documents = {}, remarks = '' } = req.body || {};
  const cleanPatientRecordId =
    typeof patientRecordId === 'string' ? patientRecordId.trim() : '';

  if (!isValidRecordId(cleanPatientRecordId)) {
    return res
      .status(400)
      .json({ success: false, message: 'Select a valid patient record.' });
  }

  const docsObj = documents && typeof documents === 'object' ? documents : {};
  const selectedDocuments = {
    individualFolder: Boolean(docsObj.individualFolder),
    patientCard: Boolean(docsObj.patientCard),
    labRequestResult: Boolean(docsObj.labRequestResult),
  };

  if (!Object.values(selectedDocuments).some(Boolean)) {
    return res
      .status(400)
      .json({ success: false, message: 'Select at least one document to send.' });
  }

  if (typeof remarks !== 'string' || remarks.length > 1000) {
    return res
      .status(400)
      .json({ success: false, message: 'Remarks must be 1000 characters or fewer.' });
  }

  try {
    const rawPatient = await prisma.patient.findUnique({
      where: { id: cleanPatientRecordId },
    });

    if (!rawPatient) {
      return res
        .status(404)
        .json({ success: false, message: 'Patient record not found.' });
    }

    const patient = attachIdAliases(rawPatient);
    let visit = null;

    if (visitId) {
      const cleanVisitId = typeof visitId === 'string' ? visitId.trim() : '';
      if (!isValidRecordId(cleanVisitId)) {
        return res
          .status(400)
          .json({ success: false, message: 'Selected examination visit is invalid.' });
      }
      const rawVisit = await prisma.clinicVisit.findUnique({
        where: { id: cleanVisitId },
      });
      visit = rawVisit ? attachIdAliases(rawVisit) : null;
      if (
        !visit ||
        (String(visit.patientRecordId || '') !== String(patient.id) &&
          visit.patientId !== patient.patientId)
      ) {
        return res.status(400).json({
          success: false,
          message: 'Selected visit does not belong to this patient.',
        });
      }
    } else {
      visit = await getLatestVisit(patient);
    }

    const [visits, legacyHistory] = await Promise.all([
      prisma.clinicVisit.findMany({
        where: {
          OR: [
            { patientRecordId: String(patient.id) },
            ...(patient.patientId ? [{ patientId: patient.patientId }] : []),
          ],
        },
        orderBy: { visitDate: 'asc' },
      }),
      prisma.patientRecord.findMany({
        where: { patientId: patient.patientId },
        orderBy: { createdAt: 'asc' },
      }),
    ]);
    const snapshot = createTransferSnapshot(patient, visit, visits, legacyHistory);
    const actorId = String(req.user?.id ?? req.user?._id ?? '');
    const { transfer: transferResponse, created } = await prisma.$transaction(async (transaction) => {
      if (selectedDocuments.individualFolder && selectedDocuments.patientCard) {
        await transaction.patient.update({
          where: { id: String(patient.id) },
          data: { folderStatus: 'In Card Room' },
        });
      }
      const transferWhere = {
        patientRecordId: String(patient.id),
        visitId: visit ? String(visit.id ?? visit._id) : null,
      };
      const existingTransfer = await transaction.examinationCardRoomTransfer.findFirst({
        where: transferWhere,
        orderBy: { sentAt: 'desc' },
      });
      const existingDocuments =
        existingTransfer?.documents && typeof existingTransfer.documents === 'object'
          ? existingTransfer.documents
          : {};
      const mergedDocuments = {
        ...existingDocuments,
        individualFolder: Boolean(existingDocuments.individualFolder || selectedDocuments.individualFolder),
        patientCard: Boolean(existingDocuments.patientCard || selectedDocuments.patientCard),
        labRequestResult: Boolean(existingDocuments.labRequestResult || selectedDocuments.labRequestResult),
      };
      const transferData = {
        patientRecordId: String(patient.id),
        patientId: patient.patientId,
        mrn: patient.cardNumber || patient.patientId,
        patientName: patient.fullName,
        visitId: visit ? String(visit.id ?? visit._id) : null,
        documents: mergedDocuments,
        snapshot,
        remarks: remarks.trim(),
        returnedFromRoom: 'Examination Room',
        clinicalCompletedAt: visit?.completedAt || visit?.visitDate || new Date(),
        ...(selectedDocuments.individualFolder && selectedDocuments.patientCard
          ? { handoverStatus: 'Returned to Card Room' }
          : {}),
        ...(actorId ? { sentBy: actorId } : {}),
        sentByName: req.user?.name || req.user?.username || '',
      };
      const transfer = existingTransfer
        ? await transaction.examinationCardRoomTransfer.update({
            where: { id: existingTransfer.id },
            data: transferData,
          })
        : await transaction.examinationCardRoomTransfer.create({
            data: transferData,
          });

      if (selectedDocuments.individualFolder && selectedDocuments.patientCard) {
        if (visit) {
          await transaction.queue.updateMany({
            where: { visitId: String(visit.id ?? visit._id) },
            data: { folderHandoverStatus: 'Returned to Card Room' },
          });
        }
      }

      return {
        transfer: attachReturnTimestamp(transfer),
        created: !existingTransfer,
      };
    });

    const io = req.app?.get?.('io');
    io?.emit('incoming:updated', {
      visitId: transferResponse.visitId || transferResponse.id,
    });
    if (selectedDocuments.individualFolder && selectedDocuments.patientCard) {
      io?.emit('folder:updated', {
        patientRecordId: String(patient.id),
        patientId: patient.patientId,
        folderStatus: 'In Card Room',
        visitId: transferResponse.visitId,
        folderHandoverStatus: 'Returned to Card Room',
      });
      io?.emit('queue:updated', { visitId: transferResponse.visitId });
      io?.emit('folder:returned-to-card-room', transferResponse);
    }
    return res.status(created ? 201 : 200).json({
      success: true,
      message: 'Documents sent to Card Room.',
      data: transferResponse,
    });
  } catch (error) {
    console.error('Failed to send examination records to Card Room:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Unable to send records to Card Room.' });
  }
};

const listCardRoomTransfers = async (req, res) => {
  const statusParam = typeof req.query?.status === 'string' ? req.query.status.trim() : '';
  const search = String(req.query?.search || '').trim().slice(0, 100);

  const where = {
    ...(
      ['SENT_TO_CARD_ROOM', 'RECEIVED_BY_CARD_ROOM'].includes(statusParam)
        ? { status: statusParam }
        : {}
    ),
    ...(search
      ? {
          OR: [
            { mrn: { contains: search, mode: 'insensitive' } },
            { patientName: { contains: search, mode: 'insensitive' } },
            { patientId: { contains: search, mode: 'insensitive' } },
          ],
        }
      : {}),
  };

  try {
    const transfers = await prisma.examinationCardRoomTransfer.findMany({
      where,
      orderBy: { sentAt: 'desc' },
      take: 200,
    });

    const formatted = transfers.map(attachReturnTimestamp);
    return res.status(200).json({
      success: true,
      count: formatted.length,
      data: formatted,
    });
  } catch (error) {
    console.error('Failed to load examination-to-Card Room transfers:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Unable to load Card Room transfers.' });
  }
};

const markCardRoomTransferReceived = async (req, res) => {
  const id = typeof req.params?.id === 'string' ? req.params.id.trim() : '';
  if (!isValidRecordId(id)) {
    return res
      .status(400)
      .json({ success: false, message: 'Transfer reference is invalid.' });
  }

  try {
    const existing = await prisma.examinationCardRoomTransfer.findUnique({
      where: { id },
      select: { id: true, status: true },
    });

    if (!existing) {
      return res
        .status(404)
        .json({ success: false, message: 'Card Room transfer not found.' });
    }

    if (existing.status !== 'SENT_TO_CARD_ROOM') {
      return res.status(409).json({
        success: false,
        message: 'This transfer has already been received.',
      });
    }

    const actorId = String(req.user?.id ?? req.user?._id ?? '');
    const updatedTransfer = await prisma.examinationCardRoomTransfer.update({
      where: { id },
      data: {
        status: 'RECEIVED_BY_CARD_ROOM',
        receivedAt: new Date(),
        ...(actorId ? { receivedBy: actorId } : {}),
        receivedByName: req.user?.name || req.user?.username || '',
      },
    });

    return res.status(200).json({
      success: true,
      message: 'Transfer received.',
      data: attachIdAliases(updatedTransfer),
    });
  } catch (error) {
    console.error('Failed to mark Card Room transfer as received:', error);
    return res.status(500).json({
      success: false,
      message: 'Unable to update Card Room transfer status.',
    });
  }
};

export {
  listCardRoomTransfers,
  markCardRoomTransferReceived,
  sendToCardRoom,
};
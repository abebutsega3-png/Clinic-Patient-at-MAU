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
  const {
    patientRecordId,
    visitId,
    documents = {},
    remarks = '',
    folderCardReturnRouteId,
  } = req.body || {};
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

  if (
    folderCardReturnRouteId
    && (!isValidRecordId(folderCardReturnRouteId)
      || !selectedDocuments.individualFolder
      || !selectedDocuments.patientCard)
  ) {
    return res.status(400).json({
      success: false,
      message: 'A valid Folder & Card Return item and both folder documents are required.',
    });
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

    let folderCardReturnRoute = null;
    if (folderCardReturnRouteId) {
      folderCardReturnRoute = await prisma.folderCardReturnRoute.findUnique({
        where: { id: folderCardReturnRouteId.trim() },
      });
      if (!folderCardReturnRoute) {
        return res.status(404).json({
          success: false,
          message: 'Folder & Card Return item not found.',
        });
      }
      if (
        folderCardReturnRoute.status !== 'READY'
        || folderCardReturnRoute.patientRecordId !== String(patient.id)
        || folderCardReturnRoute.visitId !== String(visit?.id || '')
      ) {
        return res.status(409).json({
          success: false,
          message: 'This Folder & Card Return item is no longer ready to return.',
        });
      }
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
    const snapshot = JSON.parse(JSON.stringify(
      createTransferSnapshot(patient, visit, visits, legacyHistory),
    ));
    const actorId = String(req.user?.id ?? req.user?._id ?? '');
    const transferResponse = await prisma.$transaction(async (transaction) => {
      if (selectedDocuments.individualFolder && selectedDocuments.patientCard) {
        await transaction.patient.update({
          where: { id: String(patient.id) },
          data: { folderStatus: 'In Card Room' },
        });
      }
      const transferData = {
        patientRecordId: String(patient.id),
        patientId: patient.patientId,
        mrn: patient.cardNumber || patient.patientId,
        patientName: patient.fullName,
        visitId: visit ? String(visit.id ?? visit._id) : null,
        documents: selectedDocuments,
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
      const transfer = await transaction.examinationCardRoomTransfer.create({
        data: transferData,
      });

      if (folderCardReturnRoute) {
        const updatedRoute = await transaction.folderCardReturnRoute.updateMany({
          where: {
            id: folderCardReturnRoute.id,
            status: 'READY',
          },
          data: {
            status: 'RETURNED',
            returnedAt: new Date(),
            transferId: transfer.id,
          },
        });
        if (updatedRoute.count !== 1) {
          const routeError = new Error('This Folder & Card Return item was already returned.');
          routeError.code = 'FOLDER_RETURN_ALREADY_RETURNED';
          throw routeError;
        }
      }

      if (selectedDocuments.individualFolder && selectedDocuments.patientCard) {
        if (visit) {
          await transaction.queue.updateMany({
            where: { visitId: String(visit.id ?? visit._id) },
            data: { folderHandoverStatus: 'Returned to Card Room' },
          });
        }
      }

      return attachReturnTimestamp(transfer);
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
      if (folderCardReturnRoute) {
        io?.emit('folder:ready-for-return', {
          id: folderCardReturnRoute.id,
          visitId: transferResponse.visitId,
          status: 'RETURNED',
        });
      }
    }
    return res.status(201).json({
      success: true,
      message: 'Documents sent to Card Room.',
      data: transferResponse,
    });
  } catch (error) {
    if (error?.code === 'FOLDER_RETURN_ALREADY_RETURNED') {
      return res.status(409).json({ success: false, message: error.message });
    }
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

const listFolderCardReturnItems = async (req, res) => {
  try {
    const routes = await prisma.folderCardReturnRoute.findMany({
      where: { status: { in: ['READY', 'RETURNED'] } },
      select: {
        id: true,
        patientRecordId: true,
        patientId: true,
        mrn: true,
        patientName: true,
        visitId: true,
        source: true,
        status: true,
        transferId: true,
        sentAt: true,
        returnedAt: true,
        patientRecord: {
          select: {
            id: true,
            cardNumber: true,
            fullName: true,
            age: true,
            sex: true,
            universityIdNumber: true,
            academicDepartment: true,
          },
        },
        visit: {
          select: {
            id: true,
            visitDate: true,
            diagnosis: true,
            examination: true,
            department: true,
          },
        },
      },
      orderBy: { sentAt: 'desc' },
    });
    const transferIds = routes
      .map((route) => route.transferId)
      .filter(Boolean);
    const transfers = transferIds.length
      ? await prisma.examinationCardRoomTransfer.findMany({
          where: { id: { in: transferIds } },
        select: { id: true, sentAt: true, status: true },
        })
      : [];
    const transferById = new Map(
      transfers.map((transfer) => [transfer.id, attachReturnTimestamp(transfer)]),
    );
    const data = routes.map((route) => ({
      ...route,
      transfer: route.transferId ? transferById.get(route.transferId) || null : null,
    }));

    return res.status(200).json({ success: true, data });
  } catch (error) {
    console.error('Failed to load explicitly routed Folder & Card Return items:', error);
    return res.status(500).json({
      success: false,
      message: 'Unable to load Folder & Card Return items.',
    });
  }
};

const routeVisitToFolderCardReturn = async (req, res) => {
  const visitId = typeof req.params?.visitId === 'string' ? req.params.visitId.trim() : '';
  const source = typeof req.body?.source === 'string' ? req.body.source.trim() : '';
  const documents = req.body?.documents && typeof req.body.documents === 'object'
    ? req.body.documents
    : {};
  if (!isValidRecordId(visitId)) {
    return res.status(400).json({ success: false, message: 'Examination visit reference is invalid.' });
  }
  if (!['Consultation', 'Lab Result'].includes(source)) {
    return res.status(400).json({ success: false, message: 'Select a valid Folder & Card Return source.' });
  }

  try {
    const visit = await prisma.clinicVisit.findUnique({ where: { id: visitId } });
    if (!visit) {
      return res.status(404).json({ success: false, message: 'Examination visit not found.' });
    }

    const patient = visit.patientRecordId
      ? await prisma.patient.findUnique({ where: { id: visit.patientRecordId } })
      : await prisma.patient.findUnique({ where: { patientId: visit.patientId } });
    if (!patient) {
      return res.status(404).json({ success: false, message: 'Patient record not found for this visit.' });
    }

    const [visits, legacyHistory] = await Promise.all([
      prisma.clinicVisit.findMany({
        where: {
          OR: [
            { patientRecordId: String(patient.id) },
            { patientId: patient.patientId },
          ],
        },
        orderBy: { visitDate: 'asc' },
      }),
      prisma.patientRecord.findMany({
        where: { patientId: patient.patientId },
        orderBy: { createdAt: 'asc' },
      }),
    ]);
    const snapshot = JSON.parse(JSON.stringify(createTransferSnapshot(
      attachIdAliases(patient),
      attachIdAliases(visit),
      visits,
      legacyHistory,
    )));
    const actorId = String(req.user?.id ?? req.user?._id ?? '');
    const route = await prisma.folderCardReturnRoute.create({
      data: {
        patientRecordId: patient.id,
        patientId: patient.patientId,
        mrn: patient.cardNumber || patient.patientId,
        patientName: patient.fullName,
        visitId: visit.id,
        source,
        documents: {
          individualFolder: Boolean(documents.individualFolder),
          patientCard: Boolean(documents.patientCard),
          labRequestResult: Boolean(documents.labRequestResult),
        },
        snapshot,
        ...(actorId ? { sentBy: actorId } : {}),
        sentByName: req.user?.name || req.user?.username || '',
      },
    });
    const payload = {
      id: route.id,
      visitId: route.visitId,
      patientRecordId: route.patientRecordId,
      patientId: route.patientId,
      patientName: route.patientName,
      source: route.source,
      status: route.status,
    };
    req.app?.get?.('io')?.emit('folder:ready-for-return', payload);

    return res.status(201).json({
      success: true,
      message: 'Item routed to Folder & Card Return.',
      data: {
        id: route.id,
        visitId: route.visitId,
        patientRecordId: route.patientRecordId,
        source: route.source,
        status: route.status,
        sentAt: route.sentAt,
      },
    });
  } catch (error) {
    console.error('Failed to route an item to Folder & Card Return:', error);
    return res.status(500).json({
      success: false,
      message: 'Unable to route this item to Folder & Card Return.',
    });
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
  listFolderCardReturnItems,
  listCardRoomTransfers,
  routeVisitToFolderCardReturn,
  markCardRoomTransferReceived,
  sendToCardRoom,
};
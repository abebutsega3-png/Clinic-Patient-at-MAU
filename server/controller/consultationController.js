import prisma from '../db/db.js';

const attachIdAliases = (record) => {
  if (!record || typeof record !== 'object') return record;
  const rawId = record.id ?? record._id;
  return rawId !== undefined ? { ...record, id: String(rawId), _id: String(rawId) } : record;
};

// @desc    Start or Get Active Consultation
export const getConsultation = async (req, res) => {
  try {
    const id = typeof req.params?.id === 'string' ? req.params.id.trim() : '';
    if (!id) {
      return res.status(400).json({ success: false, message: 'Consultation ID is required.' });
    }

    const consultation = await prisma.consultation.findUnique({
      where: { id },
      include: {
        labRequests: true,
        prescriptionDispensingConsultationId: true,
      },
    });

    if (!consultation) {
      return res.status(404).json({ success: false, message: 'Consultation not found.' });
    }

    const {
      prescriptionDispensingConsultationId,
      ...consultationData
    } = consultation;

    return res.status(200).json({
      success: true,
      data: {
        ...attachIdAliases(consultationData),
        labRequests: Array.isArray(consultation.labRequests)
          ? consultation.labRequests.map(attachIdAliases)
          : [],
        prescriptions: Array.isArray(prescriptionDispensingConsultationId)
          ? prescriptionDispensingConsultationId.map(attachIdAliases)
          : [],
        procedureOrders: Array.isArray(consultation.procedureOrders)
          ? consultation.procedureOrders.map(attachIdAliases)
          : [],
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
};

// @desc    Complete Consultation and update records
export const completeConsultation = async (req, res) => {
  try {
    const id = typeof req.params?.id === 'string' ? req.params.id.trim() : '';
    if (!id) {
      return res.status(400).json({ success: false, message: 'Consultation ID is required.' });
    }

    const existing = await prisma.consultation.findUnique({
      where: { id },
      select: { id: true, queueEntry: true },
    });

    if (!existing) {
      return res.status(404).json({ success: false, message: 'Consultation not found.' });
    }

    const {
      id: _ignoredId,
      _id: _ignoredMongoId,
      createdAt: _ignoredCreatedAt,
      updatedAt: _ignoredUpdatedAt,
      queueEntryId: _ignoredQueueEntryId,
      labRequests: _ignoredLabRequests,
      prescriptions: _ignoredPrescriptions,
      procedureOrders: _ignoredProcedureOrders,
      ...safeBody
    } = req.body || {};
    const hasQueueEntry =
      req.body?.queueEntryId !== undefined || req.body?.queueEntry !== undefined;
    const queueEntry = req.body?.queueEntryId ?? req.body?.queueEntry;

    const consultation = await prisma.consultation.update({
      where: { id },
      data: {
        ...safeBody,
        ...(hasQueueEntry ? { queueEntry: queueEntry ? String(queueEntry) : null } : {}),
        status: 'completed',
        completedAt: new Date(),
      },
    });

    const queueRef = existing.queueEntry || consultation.queueEntry;
    if (queueRef) {
      await prisma.examinationPatientQueue.updateMany({
        where: { id: String(queueRef) },
        data: { status: 'Completed' },
      });
    }

    return res.status(200).json({
      success: true,
      message: 'Consultation completed successfully. Patient records and Patient Card updated.',
      data: attachIdAliases(consultation),
    });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
};
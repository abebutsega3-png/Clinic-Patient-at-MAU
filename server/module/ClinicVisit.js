import prisma from '../db/db.js';

const VISIT_TYPE_TO_PRISMA = {
  'New Visit': 'NewVisit',
  NewVisit: 'NewVisit',
  'Follow-up Visit': 'FollowUpVisit',
  FollowUpVisit: 'FollowUpVisit',
  'Emergency Visit': 'EmergencyVisit',
  EmergencyVisit: 'EmergencyVisit',
};

const PRISMA_TO_VISIT_TYPE = {
  NewVisit: 'New Visit',
  FollowUpVisit: 'Follow-up Visit',
  EmergencyVisit: 'Emergency Visit',
};

const VALID_PRIORITIES = new Set(['Normal', 'Urgent', 'Emergency']);

const STATUS_TO_PRISMA = {
  Registered: 'Registered',
  Waiting: 'Waiting',
  Called: 'Called',
  'In Service': 'InService',
  InService: 'InService',
  Routed: 'Routed',
  'Sent to Examination': 'SentToExamination',
  SentToExamination: 'SentToExamination',
  Completed: 'Completed',
  Cancelled: 'Cancelled',
  'No-show': 'NoShow',
  NoShow: 'NoShow',
};

const PRISMA_TO_STATUS = {
  Registered: 'Registered',
  Waiting: 'Waiting',
  Called: 'Called',
  InService: 'In Service',
  Routed: 'Routed',
  SentToExamination: 'Sent to Examination',
  Completed: 'Completed',
  Cancelled: 'Cancelled',
  NoShow: 'No-show',
};

function normalizeVisitType(val) {
  if (!val) return 'NewVisit';
  return VISIT_TYPE_TO_PRISMA[val] || 'NewVisit';
}

function normalizePriority(val) {
  if (val && VALID_PRIORITIES.has(val)) return val;
  return 'Normal';
}

function normalizeStatus(val) {
  if (!val) return 'Registered';
  return STATUS_TO_PRISMA[val] || 'Registered';
}

function normalizeExamination(exam) {
  if (!exam || typeof exam !== 'object') return null;
  const vitals = exam.vitals && typeof exam.vitals === 'object' ? exam.vitals : {};
  const prescriber = exam.prescriber && typeof exam.prescriber === 'object' ? exam.prescriber : {};
  const examiner = exam.examiner && typeof exam.examiner === 'object' ? exam.examiner : {};
  const opd = exam.opd && typeof exam.opd === 'object' ? exam.opd : {};
  const referral = exam.referral && typeof exam.referral === 'object' ? exam.referral : {};

  const sickLeaveNum = Number(exam.sickLeaveDays ?? 0);
  const sickLeaveDays =
    Number.isFinite(sickLeaveNum) && sickLeaveNum >= 0
      ? Math.min(365, sickLeaveNum)
      : 0;

  return {
    chiefComplaint: typeof exam.chiefComplaint === 'string' ? exam.chiefComplaint.trim() : '',
    historyOfPresentIllness:
      typeof exam.historyOfPresentIllness === 'string' ? exam.historyOfPresentIllness.trim() : '',
    vitals: {
      bloodPressure: typeof vitals.bloodPressure === 'string' ? vitals.bloodPressure.trim() : '',
      temperature: typeof vitals.temperature === 'string' ? vitals.temperature.trim() : '',
      pulse: typeof vitals.pulse === 'string' ? vitals.pulse.trim() : '',
      respiratoryRate:
        typeof vitals.respiratoryRate === 'string' ? vitals.respiratoryRate.trim() : '',
      weight: typeof vitals.weight === 'string' ? vitals.weight.trim() : '',
    },
    physicalExamination:
      typeof exam.physicalExamination === 'string' ? exam.physicalExamination.trim() : '',
    reviewOfSystem: typeof exam.reviewOfSystem === 'string' ? exam.reviewOfSystem.trim() : '',
    otherDiagnosis: typeof exam.otherDiagnosis === 'string' ? exam.otherDiagnosis.trim() : '',
    hmisDiagnosis: typeof exam.hmisDiagnosis === 'string' ? exam.hmisDiagnosis.trim() : '',
    doctorNotes: typeof exam.doctorNotes === 'string' ? exam.doctorNotes.trim() : '',
    patientCondition: exam.patientCondition ?? '',
    disposition: exam.disposition ?? '',
    followUpDate: typeof exam.followUpDate === 'string' ? exam.followUpDate.trim() : '',
    sickLeaveStartDate:
      typeof exam.sickLeaveStartDate === 'string' ? exam.sickLeaveStartDate.trim() : '',
    sickLeaveEndDate:
      typeof exam.sickLeaveEndDate === 'string' ? exam.sickLeaveEndDate.trim() : '',
    sickLeaveReason:
      typeof exam.sickLeaveReason === 'string' ? exam.sickLeaveReason.trim() : '',
    prescriptionPatientType: exam.prescriptionPatientType || 'outpatient',
    prescriptionStatus: exam.prescriptionStatus ?? '',
    prescriber: {
      name: typeof prescriber.name === 'string' ? prescriber.name.trim() : '',
      qualification:
        typeof prescriber.qualification === 'string' ? prescriber.qualification.trim() : '',
      registration:
        typeof prescriber.registration === 'string' ? prescriber.registration.trim() : '',
      signedAt: prescriber.signedAt ? new Date(prescriber.signedAt).toISOString() : null,
    },
    examiner: {
      name: typeof examiner.name === 'string' ? examiner.name.trim() : '',
      qualification:
        typeof examiner.qualification === 'string' ? examiner.qualification.trim() : '',
      registration:
        typeof examiner.registration === 'string' ? examiner.registration.trim() : '',
      signedAt: examiner.signedAt ? new Date(examiner.signedAt).toISOString() : null,
    },
    prescriptionEvaluatedBy:
      typeof exam.prescriptionEvaluatedBy === 'string' ? exam.prescriptionEvaluatedBy.trim() : '',
    prescriptionEvaluatedAt: exam.prescriptionEvaluatedAt
      ? new Date(exam.prescriptionEvaluatedAt).toISOString()
      : null,
    prescriptionAllergyReviewedBy:
      typeof exam.prescriptionAllergyReviewedBy === 'string'
        ? exam.prescriptionAllergyReviewedBy.trim()
        : '',
    prescriptionAllergyReviewedAt: exam.prescriptionAllergyReviewedAt
      ? new Date(exam.prescriptionAllergyReviewedAt).toISOString()
      : null,
    prescriptionAllergyVerification: exam.prescriptionAllergyVerification ?? '',
    prescriptionDispensedBy:
      typeof exam.prescriptionDispensedBy === 'string' ? exam.prescriptionDispensedBy.trim() : '',
    prescriptionDispensedAt: exam.prescriptionDispensedAt
      ? new Date(exam.prescriptionDispensedAt).toISOString()
      : null,
    opd: {
      roadTrafficAccident: Boolean(opd.roadTrafficAccident),
      accidentType: typeof opd.accidentType === 'string' ? opd.accidentType.trim() : '',
      rtaType: opd.rtaType ?? '',
      hivTestOffered: Boolean(opd.hivTestOffered),
      hivTestPerformed: Boolean(opd.hivTestPerformed),
      hivResult: typeof opd.hivResult === 'string' ? opd.hivResult.trim() : '',
      targetPopulation:
        typeof opd.targetPopulation === 'string' ? opd.targetPopulation.trim() : '',
      hivTargetCode: opd.hivTargetCode ?? '',
      hivTestResult: opd.hivTestResult ?? '',
      tbScreened: Boolean(opd.tbScreened),
      screenedForTb: Boolean(opd.screenedForTb),
      tbResult: typeof opd.tbResult === 'string' ? opd.tbResult.trim() : '',
      tbScreeningResult: opd.tbScreeningResult ?? '',
      tbDiagnosticCode: opd.tbDiagnosticCode ?? '',
      tbResultCode: opd.tbResultCode ?? '',
      diagnosticEvaluation:
        typeof opd.diagnosticEvaluation === 'string' ? opd.diagnosticEvaluation.trim() : '',
      referredTo: typeof opd.referredTo === 'string' ? opd.referredTo.trim() : '',
      referredCode: opd.referredCode ?? '',
      died: Boolean(opd.died),
    },
    labRequests: Array.isArray(exam.labRequests)
      ? exam.labRequests.map((item) => ({
          testName: typeof item.testName === 'string' ? item.testName.trim() : '',
          testCode: typeof item.testCode === 'string' ? item.testCode.trim() : '',
          category: typeof item.category === 'string' ? item.category.trim() : '',
          isRequested: item.isRequested !== undefined ? Boolean(item.isRequested) : true,
          priority: item.priority === 'urgent' ? 'urgent' : 'normal',
          clinicalNote: typeof item.clinicalNote === 'string' ? item.clinicalNote.trim() : '',
          status: item.status || 'Pending',
          result: typeof item.result === 'string' ? item.result.trim() : '',
          unit: typeof item.unit === 'string' ? item.unit.trim() : '',
          referenceRange:
            typeof item.referenceRange === 'string' ? item.referenceRange.trim() : '',
          flag: typeof item.flag === 'string' ? item.flag.trim() : '',
        }))
      : [],
    labRequestNumber:
      typeof exam.labRequestNumber === 'string' ? exam.labRequestNumber.trim() : '',
    labStatus: exam.labStatus ?? '',
    labRequestedBy: typeof exam.labRequestedBy === 'string' ? exam.labRequestedBy.trim() : '',
    labRequestedAt: exam.labRequestedAt ? new Date(exam.labRequestedAt).toISOString() : null,
    labSampleCollectedAt: exam.labSampleCollectedAt
      ? new Date(exam.labSampleCollectedAt).toISOString()
      : null,
    labInProgressAt: exam.labInProgressAt ? new Date(exam.labInProgressAt).toISOString() : null,
    labResultReadyAt: exam.labResultReadyAt ? new Date(exam.labResultReadyAt).toISOString() : null,
    labReviewedAt: exam.labReviewedAt ? new Date(exam.labReviewedAt).toISOString() : null,
    labTestedBy: typeof exam.labTestedBy === 'string' ? exam.labTestedBy.trim() : '',
    labTechnicianSignature:
      typeof exam.labTechnicianSignature === 'string' ? exam.labTechnicianSignature.trim() : '',
    labEnteredAt: exam.labEnteredAt ? new Date(exam.labEnteredAt).toISOString() : null,
    labTechnicianNotes:
      typeof exam.labTechnicianNotes === 'string' ? exam.labTechnicianNotes.trim() : '',
    labDateOfReport: exam.labDateOfReport ? new Date(exam.labDateOfReport).toISOString() : null,
    labApprovedBy: typeof exam.labApprovedBy === 'string' ? exam.labApprovedBy.trim() : '',
    labApprovedAt: exam.labApprovedAt ? new Date(exam.labApprovedAt).toISOString() : null,
    prescriptions: Array.isArray(exam.prescriptions)
      ? exam.prescriptions.map((rx) => ({
          medicine: typeof rx.medicine === 'string' ? rx.medicine.trim() : '',
          strength: typeof rx.strength === 'string' ? rx.strength.trim() : '',
          form: typeof rx.form === 'string' ? rx.form.trim() : '',
          dose: typeof rx.dose === 'string' ? rx.dose.trim() : '',
          dosage: typeof rx.dosage === 'string' ? rx.dosage.trim() : '',
          frequency: typeof rx.frequency === 'string' ? rx.frequency.trim() : '',
          duration: typeof rx.duration === 'string' ? rx.duration.trim() : '',
          quantity: typeof rx.quantity === 'string' ? rx.quantity.trim() : '',
          quantityUnit: typeof rx.quantityUnit === 'string' ? rx.quantityUnit.trim() : '',
          instructions: typeof rx.instructions === 'string' ? rx.instructions.trim() : '',
          priceCents:
            Number.isFinite(Number(rx.priceCents)) && Number(rx.priceCents) >= 0
              ? Number(rx.priceCents)
              : 0,
        }))
      : [],
    referral: {
      department: typeof referral.department === 'string' ? referral.department.trim() : '',
      reason: typeof referral.reason === 'string' ? referral.reason.trim() : '',
      referredBy: typeof referral.referredBy === 'string' ? referral.referredBy.trim() : '',
      qualification:
        typeof referral.qualification === 'string' ? referral.qualification.trim() : '',
      signature: typeof referral.signature === 'string' ? referral.signature.trim() : '',
      emergency: Boolean(referral.emergency),
      ambulanceDriver:
        typeof referral.ambulanceDriver === 'string' ? referral.ambulanceDriver.trim() : '',
      takeOffTime: typeof referral.takeOffTime === 'string' ? referral.takeOffTime.trim() : '',
      remark: typeof referral.remark === 'string' ? referral.remark.trim() : '',
      referredAt: referral.referredAt ? new Date(referral.referredAt).toISOString() : null,
    },
    sickLeaveDays,
  };
}

function normalizeEmergencyCare(em) {
  if (!em || typeof em !== 'object') return null;
  return {
    arrivalAt: em.arrivalAt ? new Date(em.arrivalAt).toISOString() : null,
    triagePriority: em.triagePriority || 'Pending',
    triageNotes: typeof em.triageNotes === 'string' ? em.triageNotes.trim() : '',
    oxygenSaturation:
      typeof em.oxygenSaturation === 'string' ? em.oxygenSaturation.trim() : '',
    consciousness: typeof em.consciousness === 'string' ? em.consciousness.trim() : '',
    triagedAt: em.triagedAt ? new Date(em.triagedAt).toISOString() : null,
    triagedBy: em.triagedBy || null,
    treatmentNotes: typeof em.treatmentNotes === 'string' ? em.treatmentNotes.trim() : '',
    procedures: Array.isArray(em.procedures)
      ? em.procedures.map((proc) => ({
          type: proc.type,
          name: typeof proc.name === 'string' ? proc.name.trim() : '',
          notes: typeof proc.notes === 'string' ? proc.notes.trim() : '',
          orderedAt: proc.orderedAt ? new Date(proc.orderedAt).toISOString() : new Date().toISOString(),
          orderedBy: proc.orderedBy || null,
        }))
      : [],
  };
}

function formatRecord(record) {
  if (!record) return null;
  return {
    ...record,
    _id: record.id,
    visitType: PRISMA_TO_VISIT_TYPE[record.visitType] || record.visitType,
    status: PRISMA_TO_STATUS[record.status] || record.status,
  };
}

const ClinicVisit = {
  async create(data) {
    const waitNum =
      data.waitTimeMinutes !== undefined && data.waitTimeMinutes !== null
        ? Number(data.waitTimeMinutes)
        : null;

    const created = await prisma.clinicVisit.create({
      data: {
        visitId: data.visitId ? String(data.visitId).trim() : null,
        patientRecordId: data.patientRecordId || null,
        patientId: String(data.patientId).trim(),
        patientName: String(data.patientName).trim(),
        visitDate: data.visitDate ? new Date(data.visitDate) : new Date(),
        department: typeof data.department === 'string' ? data.department.trim() : '',
        visitType: normalizeVisitType(data.visitType),
        priority: normalizePriority(data.priority),
        status: normalizeStatus(data.status),
        idempotencyKey: data.idempotencyKey ? String(data.idempotencyKey).trim() : null,
        registeredBy: data.registeredBy || null,
        diagnosis: typeof data.diagnosis === 'string' ? data.diagnosis.trim() : '',
        examination: normalizeExamination(data.examination),
        emergencyCare: normalizeEmergencyCare(data.emergencyCare),
        waitTimeMinutes: waitNum !== null && Number.isFinite(waitNum) && waitNum >= 0 ? waitNum : null,
        attendedByStaffId: data.attendedByStaffId || null,
        emergency: Boolean(data.emergency),
        emergencyResolved: Boolean(data.emergencyResolved),
        referred: Boolean(data.referred),
      },
    });

    return formatRecord(created);
  },

  async find(filter = {}, options = {}) {
    const { orderBy = { visitDate: 'desc' }, limit, skip } = options;
    const where = { ...filter };
    if (where.visitType) where.visitType = normalizeVisitType(where.visitType);
    if (where.status) where.status = normalizeStatus(where.status);
    if (where.priority) where.priority = normalizePriority(where.priority);

    const rows = await prisma.clinicVisit.findMany({
      where,
      orderBy,
      ...(limit ? { take: limit } : {}),
      ...(skip ? { skip } : {}),
      include: {
        patient: true,
        registrar: { select: { id: true, name: true, role: true, department: true } },
        attendedBy: true,
      },
    });

    return rows.map(formatRecord);
  },

  async findOne(filter = {}) {
    const where = { ...filter };
    if (where.visitType) where.visitType = normalizeVisitType(where.visitType);
    if (where.status) where.status = normalizeStatus(where.status);
    if (where.priority) where.priority = normalizePriority(where.priority);

    const row = await prisma.clinicVisit.findFirst({
      where,
      include: {
        patient: true,
        registrar: { select: { id: true, name: true, role: true, department: true } },
        attendedBy: true,
      },
    });

    return formatRecord(row);
  },

  async findById(id) {
    const row = await prisma.clinicVisit.findUnique({
      where: { id },
      include: {
        patient: true,
        registrar: { select: { id: true, name: true, role: true, department: true } },
        attendedBy: true,
      },
    });

    return formatRecord(row);
  },

  async findByIdAndUpdate(id, updateData = {}) {
    const payload = updateData.$set ? updateData.$set : updateData;
    const data = { ...payload };

    if (data.visitId !== undefined) {
      data.visitId = data.visitId ? String(data.visitId).trim() : null;
    }
    if (typeof data.patientId === 'string') data.patientId = data.patientId.trim();
    if (typeof data.patientName === 'string') data.patientName = data.patientName.trim();
    if (typeof data.department === 'string') data.department = data.department.trim();
    if (typeof data.diagnosis === 'string') data.diagnosis = data.diagnosis.trim();
    if (data.visitType) data.visitType = normalizeVisitType(data.visitType);
    if (data.priority) data.priority = normalizePriority(data.priority);
    if (data.status) data.status = normalizeStatus(data.status);
    if (data.visitDate) data.visitDate = new Date(data.visitDate);
    if (data.examination !== undefined) data.examination = normalizeExamination(data.examination);
    if (data.emergencyCare !== undefined) {
      data.emergencyCare = normalizeEmergencyCare(data.emergencyCare);
    }
    if (data.waitTimeMinutes !== undefined && data.waitTimeMinutes !== null) {
      const n = Number(data.waitTimeMinutes);
      data.waitTimeMinutes = Number.isFinite(n) && n >= 0 ? n : null;
    }

    const updated = await prisma.clinicVisit.update({
      where: { id },
      data,
    });

    return formatRecord(updated);
  },

  async findByIdAndDelete(id) {
    const deleted = await prisma.clinicVisit.delete({
      where: { id },
    });
    return formatRecord(deleted);
  },

  async countDocuments(filter = {}) {
    const where = { ...filter };
    if (where.visitType) where.visitType = normalizeVisitType(where.visitType);
    if (where.status) where.status = normalizeStatus(where.status);
    if (where.priority) where.priority = normalizePriority(where.priority);

    return await prisma.clinicVisit.count({ where });
  },
};

export default ClinicVisit;
import crypto from 'node:crypto';
import prisma from '../db/db.js';
import { writeAuditEvent } from '../utils/auditLogger.js';
import { getActiveRolePermissions } from './cardRoomController.js';

const clinicTimeZone = 'Africa/Addis_Ababa';
const activeQueueStatuses = ['sent_to_examination', 'called', 'in_progress'];
const activeQueueStatusSet = new Set(activeQueueStatuses);
const priorityOrder = { Emergency: 0, Urgent: 1, Normal: 2 };
const injectionDressingOrderTypes = ['Injection', 'Dressing', 'Other'];
const visitStatusByQueueAction = {
  call: 'Called',
  start: 'InService',
  skip: 'NoShow',
  recall: 'SentToExamination',
  escalate: 'Routed',
};

const isValidRecordId = (value) =>
  typeof value === 'string' && value.trim().length > 0 && value.trim().length <= 128;
const hivTargetPopulationCodes = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

const attachIdAliases = (record) => {
  if (!record || typeof record !== 'object') return record;
  const rawId = record.id ?? record._id;
  return rawId !== undefined ? { ...record, id: String(rawId), _id: String(rawId) } : record;
};

const trimString = (value, limit = 500) =>
  typeof value === 'string' ? value.trim().slice(0, limit) : '';

const choice = (value, values) => (values.includes(value) ? value : '');

const incrementQueueCounter = async (key, client = prisma) => {
  const counter = await client.queueCounter.upsert({
    where: { id: key },
    create: { id: key, sequence: 1 },
    update: { sequence: { increment: 1 } },
  });
  return counter.sequence;
};

const validateOpdFields = (opd = {}, { requireHivTargetCode = false } = {}) => {
  if (opd === null || opd === undefined) opd = {};
  if (typeof opd !== 'object' || Array.isArray(opd)) {
    return 'OPD register fields must be provided as an object.';
  }
  const choices = [
    [
      'rtaType',
      ['None', '1. Pedestrian', '2. Motorcyclist', '3. Vehicle occupant'],
      'Select a valid road traffic accident type.',
    ],
    [
      'hivTargetCode',
      ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'],
      'Select a valid HIV target population category.',
    ],
    ['hivTestResult', ['N/A', 'P', 'N'], 'Select a valid HIV test result.'],
    ['tbScreeningResult', ['N/A', 'P', 'N'], 'Select a valid TB screening result.'],
    ['tbDiagnosticCode', ['1', '2', '3', '4', '5', '6'], 'Select a valid TB diagnostic code.'],
    ['tbResultCode', ['TB', 'No TB', 'ND'], 'Select a valid TB result code.'],
    [
      'referredCode',
      ['1', '2', '3', '4', '5', '6', '7', '8', '9'],
      'Select a valid referral code.',
    ],
  ];
  for (const [field, values, message] of choices) {
    if (field === 'hivTargetCode' && !requireHivTargetCode) continue;
    if (
      field === 'hivTargetCode' &&
      requireHivTargetCode &&
      !hivTargetPopulationCodes.includes(opd[field])
    ) {
      return message;
    }
    if (
      opd[field] !== undefined &&
      opd[field] !== null &&
      opd[field] !== '' &&
      !values.includes(opd[field])
    ) {
      return message;
    }
  }
  for (const field of [
    'roadTrafficAccident',
    'hivTestOffered',
    'hivTestPerformed',
    'screenedForTb',
    'tbScreened',
    'died',
  ]) {
    if (opd[field] !== undefined && typeof opd[field] !== 'boolean') {
      return `The ${field} value must be true or false.`;
    }
  }
  return '';
};

const cleanList = (value, fields, limit, maxEntries = 30) =>
  Array.isArray(value)
    ? value
        .slice(0, maxEntries)
        .map((entry) => {
          if (typeof entry === 'string') return { [fields[0]]: trimString(entry, limit) };
          if (!entry || typeof entry !== 'object') return null;
          return Object.fromEntries(
            fields.map((field) => [field, trimString(entry[field], limit)])
          );
        })
        .filter((entry) => entry && Object.values(entry).some(Boolean))
    : [];

const getExaminationData = (body = {}, user = {}, enforceUppercaseHmisDx = true) => {
  const referral = body.referral && typeof body.referral === 'object' ? body.referral : {};
  const opd = body.opd && typeof body.opd === 'object' ? body.opd : {};
  const hpiDetails =
    body.historyOfPresentIllnessDetails && typeof body.historyOfPresentIllnessDetails === 'object'
      ? body.historyOfPresentIllnessDetails
      : {};
  const physicalExamDetails =
    body.physicalExaminationDetails && typeof body.physicalExaminationDetails === 'object'
      ? body.physicalExaminationDetails
      : {};

  return {
    chiefComplaint: trimString(body.chiefComplaint, 1000),
    duration: trimString(body.duration, 200),
    durationValue: trimString(body.durationValue, 30),
    durationUnit: trimString(body.durationUnit, 20),
    historyOfPresentIllness: trimString(body.historyOfPresentIllness, 3000),
    historyOfPresentIllnessDetails: {
      onset: trimString(hpiDetails.onset, 100),
      progression: trimString(hpiDetails.progression, 100),
      location: trimString(hpiDetails.location, 500),
      severity: trimString(hpiDetails.severity, 50),
      associatedSymptoms: trimString(hpiDetails.associatedSymptoms, 1500),
      priorActions: trimString(hpiDetails.priorActions, 1500),
    },
    pastMedicalHistory: trimString(body.pastMedicalHistory, 3000),
    medicationHistory: trimString(body.medicationHistory, 3000),
    allergyHistory: trimString(body.allergyHistory, 3000),
    familyHistory: trimString(body.familyHistory, 3000),
    physicalExamination: trimString(body.physicalExamination, 3000),
    generalAppearance: trimString(body.generalAppearance, 500),
    systemExamination: trimString(body.systemExamination, 3000),
    physicalExaminationDetails: {
      generalAppearance: trimString(physicalExamDetails.generalAppearance, 500),
      heent: trimString(physicalExamDetails.heent, 1000),
      chestLungs: trimString(physicalExamDetails.chestLungs, 1000),
      cvs: trimString(physicalExamDetails.cvs, 1000),
      abdomen: trimString(physicalExamDetails.abdomen, 1000),
      skinExtremitiesCns: trimString(physicalExamDetails.skinExtremitiesCns, 1500),
      additionalFindings: trimString(physicalExamDetails.additionalFindings, 2000),
    },
    reviewOfSystem: trimString(body.reviewOfSystem, 3000),
    workingDiagnosis: trimString(body.workingDiagnosis, 2000),
    clinicalImpression: trimString(body.clinicalImpression, 3000),
    treatmentPlan: trimString(body.treatmentPlan, 3000),
    injectionDressingOrders: Array.isArray(body.injectionDressingOrders)
      ? body.injectionDressingOrders.map((value) => trimString(value, 120)).filter(Boolean).slice(0, 20)
      : [],
    injectionDressingOrderEntries: Array.isArray(body.injectionDressingOrderEntries)
      ? body.injectionDressingOrderEntries
        .slice(0, 20)
        .map((order) => ({
          type: choice(trimString(order?.type, 30), injectionDressingOrderTypes),
          description: trimString(order?.description, 300),
          dose: trimString(order?.dose, 120),
          site: trimString(order?.site, 120),
          instructions: trimString(order?.instructions, 500),
        }))
        .filter((order) => order.type && order.description)
      : [],
    diagnosis: trimString(body.diagnosis, 2000),
    otherDiagnosis: trimString(body.otherDiagnosis, 500),
    hmisDiagnosis: enforceUppercaseHmisDx
      ? trimString(body.hmisDiagnosis, 100).toUpperCase()
      : trimString(body.hmisDiagnosis, 100),
    hmisCategory: trimString(body.hmisCategory, 120),
    doctorNotes: trimString(body.doctorNotes, 3000),
    patientCondition: trimString(body.patientCondition, 40),
    disposition: trimString(body.disposition, 40),
    followUpDate: trimString(body.followUpDate, 20),
    prescriptionPatientType:
      body.prescriptionPatientType === 'inpatient' ? 'inpatient' : 'outpatient',
    prescriber: {},
    vitals: {
      bloodPressure: trimString(body.vitals?.bloodPressure, 30),
      systolic: trimString(body.vitals?.systolic, 30),
      diastolic: trimString(body.vitals?.diastolic, 30),
      temperature: trimString(body.vitals?.temperature, 30),
      pulse: trimString(body.vitals?.pulse, 30),
      respiratoryRate: trimString(body.vitals?.respiratoryRate, 30),
      weight: trimString(body.vitals?.weight, 30),
      height: trimString(body.vitals?.height, 30),
      spo2: trimString(body.vitals?.spo2, 30),
    },
    labRequests: cleanList(
      body.labRequests,
      ['testName', 'testCode', 'category', 'specimenType', 'priority', 'clinicalNote'],
      1000,
      60
    ).map((item) => {
      const reqId = crypto.randomUUID();
      return {
        id: reqId,
        _id: reqId,
        ...item,
        isRequested: true,
        priority: item.priority === 'urgent' ? 'urgent' : 'normal',
        status: 'Pending',
      };
    }),
    prescriptions: cleanList(
      body.prescriptions,
      [
        'medicine',
        'strength',
        'form',
        'route',
        'dose',
        'dosage',
        'frequency',
        'duration',
        'quantity',
        'quantityUnit',
        'instructions',
      ],
      300
    ).map((item) => {
      const rxId = crypto.randomUUID();
      return { id: rxId, _id: rxId, ...item };
    }),
    opd: {
      roadTrafficAccident:
        Boolean(opd.roadTrafficAccident) || Boolean(opd.rtaType && opd.rtaType !== 'None'),
      accidentType: trimString(opd.rtaType || opd.accidentType, 100),
      rtaType: choice(opd.rtaType, [
        'None',
        '1. Pedestrian',
        '2. Motorcyclist',
        '3. Vehicle occupant',
      ]),
      hivTestOffered: Boolean(opd.hivTestOffered),
      hivTestPerformed: Boolean(opd.hivTestPerformed),
      hivResult: trimString(opd.hivTestResult || opd.hivResult, 100),
      targetPopulation: trimString(opd.hivTargetCode || opd.targetPopulation, 200),
      hivTargetCode: choice(opd.hivTargetCode, ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']),
      hivTestResult: choice(opd.hivTestResult || opd.hivResult, ['N/A', 'P', 'N']),
      tbScreened: Boolean(opd.screenedForTb || opd.tbScreened),
      screenedForTb: Boolean(opd.screenedForTb || opd.tbScreened),
      tbResult: trimString(opd.tbResultCode || opd.tbScreeningResult || opd.tbResult, 200),
      tbScreeningResult: choice(opd.tbScreeningResult, ['N/A', 'P', 'N']),
      tbDiagnosticCode: choice(opd.tbDiagnosticCode, ['1', '2', '3', '4', '5', '6']),
      tbResultCode: choice(opd.tbResultCode, ['TB', 'No TB', 'ND']),
      diagnosticEvaluation: trimString(opd.tbDiagnosticCode || opd.diagnosticEvaluation, 200),
      referredTo: trimString(opd.referredCode || opd.referredTo, 200),
      referredCode: choice(opd.referredCode, ['1', '2', '3', '4', '5', '6', '7', '8', '9']),
      died: Boolean(opd.died),
    },
    referral: {
      type: choice(referral.type, ['internal', 'external']),
      department: trimString(referral.department, 120),
      reason: trimString(referral.reason, 1000),
      referredBy: trimString(referral.referredBy || user?.name, 120),
      qualification: trimString(referral.qualification || user?.qualification, 120),
      signature: trimString(referral.signature, 200),
      emergency: Boolean(referral.emergency),
      ambulanceDriver: trimString(referral.ambulanceDriver, 120),
      takeOffTime: trimString(referral.takeOffTime, 20),
      remark: trimString(referral.remark, 1000),
      referredAt: referral.department ? new Date().toISOString() : null,
    },
    sickLeaveDays: Number(body.sickLeaveDays || 0),
    sickLeaveStartDate: trimString(body.sickLeaveStartDate, 20),
    sickLeaveEndDate: trimString(body.sickLeaveEndDate, 20),
    sickLeaveReason: trimString(body.sickLeaveReason, 300),
    followUpInstructions: trimString(body.followUpInstructions, 3000),
  };
};

const preserveLabResults = (existingRequests = [], requestedRequests = []) => {
  const identity = (request) => request?.testCode || request?.testName;
  const requestedIds = new Set(requestedRequests.map(identity));
  const preserved = existingRequests.filter(
    (request) => request?.status && request.status !== 'Pending' && !requestedIds.has(identity(request))
  );
  const mergedRequests = requestedRequests.map((request) => {
    const previous = existingRequests.find((item) => identity(item) === identity(request));
    return previous && previous.status !== 'Pending'
      ? {
          ...previous,
          ...request,
          id: previous.id || previous._id || request.id,
          _id: previous._id || previous.id || request._id,
          status: previous.status,
          result: previous.result || '',
          unit: previous.unit || '',
          referenceRange: previous.referenceRange || '',
          flag: previous.flag || '',
        }
      : request;
  });
  return [...preserved, ...mergedRequests];
};

const getClinicDateKey = (date = new Date()) => {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: clinicTimeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
};

const preserveLabWorkflow = (visit, examinationData, user) => {
  const visitIdStr = String(visit.id ?? visit._id ?? '');
  const previous =
    visit.examination && typeof visit.examination === 'object' ? visit.examination : {};
  const previousRequests = Array.isArray(previous.labRequests) ? previous.labRequests : [];
  const labRequests = preserveLabResults(previousRequests, examinationData.labRequests);
  const hasRequests = labRequests.length > 0;
  const previousCodes = new Set(previousRequests.map((item) => item?.testCode || item?.testName));
  const addedTests = examinationData.labRequests.some(
    (item) => !previousCodes.has(item?.testCode || item?.testName)
  );
  const startNewBatch =
    previousRequests.length > 0 &&
    addedTests &&
    previous.labStatus &&
    previous.labStatus !== 'Pending';

  const requestNumber = startNewBatch
    ? `LR-${getClinicDateKey(visit.visitDate).replace(/-/g, '')}-${visitIdStr
        .slice(-6)
        .toUpperCase()}-${Date.now().toString(36).slice(-4).toUpperCase()}`
    : previous.labRequestNumber ||
      `LR-${getClinicDateKey(visit.visitDate).replace(/-/g, '')}-${visitIdStr
        .slice(-6)
        .toUpperCase()}`;

  const workflow = startNewBatch ? {} : previous;
  return {
    ...examinationData,
    labRequests,
    labRequestNumber: hasRequests ? requestNumber : '',
    labStatus: hasRequests ? workflow.labStatus || 'Pending' : '',
    labRequestedBy: hasRequests
      ? startNewBatch
        ? trimString(user?.name, 120)
        : workflow.labRequestedBy || trimString(user?.name, 120)
      : '',
    labRequestedAt: hasRequests
      ? workflow.labRequestedAt || new Date().toISOString()
      : null,
    labSampleCollectedAt: workflow.labSampleCollectedAt || null,
    labInProgressAt: workflow.labInProgressAt || null,
    labResultReadyAt: workflow.labResultReadyAt || null,
    labReviewedAt: workflow.labReviewedAt || null,
    labTestedBy: workflow.labTestedBy || '',
    labTechnicianSignature: workflow.labTechnicianSignature || '',
    labEnteredAt: workflow.labEnteredAt || null,
    labTechnicianNotes: workflow.labTechnicianNotes || '',
    labDateOfReport: workflow.labDateOfReport || null,
    labApprovedBy: workflow.labApprovedBy || '',
    labApprovedByDraft: workflow.labApprovedByDraft || '',
    labApprovedAt: workflow.labApprovedAt || null,
    labAcknowledgedAt: workflow.labAcknowledgedAt || null,
    labAcknowledgedBy: workflow.labAcknowledgedBy || '',
  };
};

const preservePrescriptionWorkflow = (visit, examinationData, user) => {
  const previous =
    visit.examination && typeof visit.examination === 'object' ? visit.examination : {};
  const existingPrescriptions = Array.isArray(previous.prescriptions)
    ? previous.prescriptions
    : [];
  const previousPrescriber =
    previous.prescriber && typeof previous.prescriber === 'object' ? previous.prescriber : {};
  const submittedPrescriptions =
    previous.prescriptionStatus && previous.prescriptionStatus !== 'Pending'
      ? existingPrescriptions
      : examinationData.prescriptions;

  const prescriptions = submittedPrescriptions.map((item) => {
    const previousItem = existingPrescriptions.find(
      (entry) =>
        trimString(entry?.medicine, 300).toLowerCase() ===
          trimString(item?.medicine, 300).toLowerCase() &&
        trimString(entry?.strength, 300).toLowerCase() ===
          trimString(item?.strength, 300).toLowerCase() &&
        trimString(entry?.form, 300).toLowerCase() ===
          trimString(item?.form, 300).toLowerCase()
    );
    return {
      ...item,
      id: previousItem?.id || previousItem?._id || item.id,
      _id: previousItem?._id || previousItem?.id || item._id,
      priceCents: previousItem?.priceCents || 0,
    };
  });

  const hasPrescriptions = prescriptions.length > 0;
  return {
    ...examinationData,
    prescriptions,
    prescriptionStatus: hasPrescriptions
      ? previous.prescriptionStatus || 'Pending'
      : previous.prescriptionStatus || '',
    prescriber: hasPrescriptions
      ? {
          name: trimString(user?.name, 120),
          qualification: trimString(user?.qualification, 120),
          registration: trimString(
            user?.registrationNo || user?.registration || user?.licenseNumber,
            120
          ),
          signedAt: new Date().toISOString(),
        }
      : previousPrescriber,
    prescriptionEvaluatedBy: previous.prescriptionEvaluatedBy || '',
    prescriptionEvaluatedAt: previous.prescriptionEvaluatedAt || null,
    prescriptionDispensedBy: previous.prescriptionDispensedBy || '',
    prescriptionDispensedAt: previous.prescriptionDispensedAt || null,
  };
};

const sortQueueByPriority = (entries) =>
  entries.sort(
    (left, right) =>
      Number(Boolean(right.isEmergency)) - Number(Boolean(left.isEmergency)) ||
      (priorityOrder[left.priority] ?? 2) - (priorityOrder[right.priority] ?? 2) ||
      new Date(left.arrivedAt || 0) - new Date(right.arrivedAt || 0)
  );

const getClinicDayBounds = (date = new Date()) => {
  const clinicDate = getClinicDateKey(date);
  const start = new Date(`${clinicDate}T00:00:00+03:00`);
  return { start, end: new Date(start.getTime() + 24 * 60 * 60 * 1000) };
};

const getExaminationDepartment = async (req) => {
  const userDepartment = trimString(req.user?.department, 120);
  if (userDepartment) return userDepartment;
  const activeDepts = await prisma.department.findMany({
    where: { status: 'Active' },
    select: { name: true },
    orderBy: { name: 'asc' },
  });
  const matched = activeDepts.find((d) => /examination/i.test(String(d.name || '')));
  return matched?.name || '';
};

const hydrateQueueAndVisits = async (queueRows, visitRows) => {
  const allPatients = await prisma.patient.findMany({
    select: {
      id: true,
      patientId: true,
      cardNumber: true,
      fullName: true,
      age: true,
      sex: true,
      universityIdNumber: true,
      academicDepartment: true,
      governmentIdNumber: true,
      phoneNumber: true,
      region: true,
      town: true,
      woreda: true,
      kebele: true,
      address: true,
      dormBlock: true,
      allergies: true,
      chronicConditions: true,
    },
  });

  const patientsById = new Map(allPatients.map((p) => [String(p.id), p]));
  const patientsByCode = new Map(
    allPatients.filter((p) => p.patientId).map((p) => [p.patientId, p])
  );

  const mapPatientSummary = (patient) => {
    if (!patient) return null;
    const id = String(patient.id);
    return {
      id,
      _id: id,
      cardNumber: patient.cardNumber || '',
      fullName: patient.fullName || '',
      age: patient.age ?? null,
      sex: patient.sex || '',
      universityIdNumber: patient.universityIdNumber || '',
      academicDepartment: patient.academicDepartment || '',
      governmentIdNumber: patient.governmentIdNumber || '',
      phoneNumber: patient.phoneNumber || '',
      region: patient.region || '',
      town: patient.town || '',
      woreda: patient.woreda || '',
      kebele: patient.kebele || '',
      address: patient.address || '',
      dormBlock: patient.dormBlock || '',
      allergies: Array.isArray(patient.allergies) ? patient.allergies : [],
      chronicConditions: Array.isArray(patient.chronicConditions) ? patient.chronicConditions : [],
    };
  };

  const visitMap = new Map();
  const hydratedVisits = (visitRows || []).map((rawVisit) => {
    const v = attachIdAliases(rawVisit);
    const p =
      (v.patientRecordId ? patientsById.get(String(v.patientRecordId)) : null) ||
      (v.patientId ? patientsByCode.get(v.patientId) : null) ||
      null;
    const enriched = {
      ...v,
      patientRecordId: mapPatientSummary(p),
    };
    visitMap.set(String(v.id), enriched);
    return enriched;
  });

  const extraVisitIds = [
    ...new Set(
      (queueRows || [])
        .map((q) => (q.visitId ? String(q.visitId) : ''))
        .filter((vid) => vid && !visitMap.has(vid) && isValidRecordId(vid))
    ),
  ];

  if (extraVisitIds.length) {
    const extraVisits = await prisma.clinicVisit.findMany({
      where: { id: { in: extraVisitIds } },
    });
    for (const rawV of extraVisits) {
      const v = attachIdAliases(rawV);
      const p =
        (v.patientRecordId ? patientsById.get(String(v.patientRecordId)) : null) ||
        (v.patientId ? patientsByCode.get(v.patientId) : null) ||
        null;
      visitMap.set(String(v.id), {
        ...v,
        patientRecordId: mapPatientSummary(p),
      });
    }
  }

  const hydratedQueue = (queueRows || []).map((rawQ) => {
    const q = attachIdAliases(rawQ);
    const linkedVisit = q.visitId ? visitMap.get(String(q.visitId)) || null : null;
    return {
      ...q,
      visitId: linkedVisit,
    };
  });

  return { hydratedQueue, hydratedVisits };
};

const toQueueItem = (queue, now = Date.now()) => {
  const visit = queue.visitId && typeof queue.visitId === 'object' ? queue.visitId : null;
  const arrivedAt = queue.arrivedAt ? new Date(queue.arrivedAt).getTime() : now;
  const waitFinishedAt =
    queue.inProgressAt ||
    queue.completedAt ||
    (queue.status === 'completed' ? queue.updatedAt : null);
  const waitUntil = waitFinishedAt ? new Date(waitFinishedAt).getTime() : now;
  const pRec =
    visit?.patientRecordId && typeof visit.patientRecordId === 'object'
      ? visit.patientRecordId
      : null;
  const labRequests = Array.isArray(visit?.examination?.labRequests)
    ? visit.examination.labRequests
    : [];
  const labResultReady = labRequests.some((request) =>
    ['Results Ready', 'Approved', 'Completed'].includes(String(request?.status || '').trim())
  );
  const labPending = labRequests.length > 0 && !labResultReady;

  return {
    id: String(queue.id ?? queue._id),
    visitId: visit?.id ? String(visit.id) : '',
    visitDate: visit?.visitDate || queue.arrivedAt || null,
    queueNumber: queue.queueNumber || '',
    patientId: queue.patientId || visit?.patientId || '',
    name: queue.patientName || visit?.patientName || 'Patient',
    studentId: pRec?.universityIdNumber || queue.patientId || visit?.patientId || '',
    cardNumber: pRec?.cardNumber || '',
    patientRecordId: pRec?.id ? String(pRec.id) : '',
    age: pRec?.age ?? null,
    sex: pRec?.sex || '',
    allergies: Array.isArray(pRec?.allergies) ? pRec.allergies : [],
    chronicConditions: Array.isArray(pRec?.chronicConditions) ? pRec.chronicConditions : [],
    academicDepartment: pRec?.academicDepartment || '',
    telephone: pRec?.phoneNumber || '',
    governmentIdNumber: pRec?.governmentIdNumber || '',
    region: pRec?.region || '',
    town: pRec?.town || '',
    woreda: pRec?.woreda || '',
    kebele: pRec?.kebele || '',
    address: pRec?.address || '',
    woredaKebele: [pRec?.woreda, pRec?.kebele].filter(Boolean).join(' / '),
    visitType: visit?.visitType || queue.visitType || '',
    labReturn: Boolean(queue.labReturn),
    labPending,
    labResultReady,
    labStatus: labResultReady ? 'Lab Result Ready' : labPending ? 'Lab Pending' : 'None',
    referred: Boolean(visit?.referred || visit?.examination?.referral?.department),
    department: queue.department || visit?.department || '',
    source: visit ? 'Card Room' : 'Clinic Queue',
    status: queue.status,
    priority: queue.priority,
    emergency: Boolean(queue.isEmergency || visit?.emergency || queue.priority === 'Emergency'),
    waitMinutes: Math.max(0, Math.floor((waitUntil - arrivedAt) / 60000)),
    arrivedAt: queue.arrivedAt,
    examination: visit?.examination || null,
  };
};

export const getExaminationDashboard = async (req, res) => {
  try {
    const department = await getExaminationDepartment(req);
    const clinicDate = getClinicDateKey();
    const { start, end } = getClinicDayBounds();

    const [allDayQueues, allDayVisits] = await Promise.all([
      prisma.queue.findMany({
        where: { clinicDate },
        orderBy: [{ arrivedAt: 'asc' }, { createdAt: 'asc' }],
        take: 500,
      }),
      prisma.clinicVisit.findMany({
        where: { visitDate: { gte: start, lt: end } },
        orderBy: { visitDate: 'desc' },
        take: 250,
      }),
    ]);

    const deptQueues = allDayQueues.filter((q) => !department || q.department === department);
    const deptVisits = allDayVisits.filter((v) => !department || v.department === department);

    const waiting = deptQueues.filter((q) => q.status === 'sent_to_examination').length;
    const called = deptQueues.filter((q) => q.status === 'called').length;
    const inConsultation = deptQueues.filter((q) => q.status === 'in_progress').length;
    const completedToday = deptQueues.filter((q) => q.status === 'completed').length;
    const totalInQueue = deptQueues.filter((q) => activeQueueStatusSet.has(q.status)).length;
    const emergency = deptQueues.filter(
      (q) =>
        activeQueueStatusSet.has(q.status) &&
        (q.priority === 'Emergency' || Boolean(q.isEmergency))
    ).length;

    const activeQueueRaw = deptQueues
      .filter((q) => activeQueueStatusSet.has(q.status))
      .slice(0, 250);
    const completedQueueRaw = deptQueues
      .filter((q) => q.status === 'completed')
      .sort((a, b) => new Date(b.completedAt || 0) - new Date(a.completedAt || 0))
      .slice(0, 250);
    const noShowQueueRaw = deptQueues
      .filter((q) => q.status === 'no_show')
      .sort((a, b) => new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0))
      .slice(0, 250);

    const { hydratedQueue, hydratedVisits } = await hydrateQueueAndVisits(
      [...activeQueueRaw, ...completedQueueRaw, ...noShowQueueRaw],
      deptVisits.slice(0, 100)
    );

    const activeHydrated = hydratedQueue.filter((q) => activeQueueStatusSet.has(q.status));
    const completedHydrated = hydratedQueue.filter((q) => q.status === 'completed');
    const noShowHydrated = hydratedQueue.filter((q) => q.status === 'no_show');
    const urgent = deptQueues.filter((q) =>
      activeQueueStatusSet.has(q.status)
      && (q.priority === 'Urgent' || q.priority === 'Emergency' || Boolean(q.isEmergency))
    ).length;
    const totalPatientsToday = deptQueues.length;

    const pendingWaitMinutes = activeHydrated
      .filter(({ status }) => status === 'sent_to_examination')
      .map(({ arrivedAt }) =>
        Math.max(0, (Date.now() - new Date(arrivedAt || Date.now()).getTime()) / 60000)
      );

    const diagnosisCountMap = new Map();
    const labCountMap = new Map();
    let totalVisits = 0;
    let newVisits = 0;
    let followUpVisits = 0;
    let sickLeaveGiven = 0;
    let referralsToday = 0;
    let labPending = 0;
    let labResultsReady = 0;
    let folderReady = 0;
    folderReady = deptQueues.filter((q) =>
      q.status === 'completed'
      && ['Pending Card Room Receipt', 'Pending Card Room'].includes(q.handoverStatus)
    ).length;

    for (const visit of deptVisits) {
      totalVisits += 1;
      if (visit.visitType === 'New Visit') newVisits += 1;
      if (visit.visitType === 'Follow-up Visit') followUpVisits += 1;

      const diag = typeof visit.diagnosis === 'string' ? visit.diagnosis.trim() : '';
      if (diag) {
        diagnosisCountMap.set(diag, (diagnosisCountMap.get(diag) || 0) + 1);
      }

      const exam =
        visit.examination && typeof visit.examination === 'object' ? visit.examination : {};
      if (Number(exam.sickLeaveDays || 0) > 0) sickLeaveGiven += 1;
      if (Boolean(visit.referred) || Boolean(exam.referral?.department)) referralsToday += 1;

      const labRequests = Array.isArray(exam.labRequests) ? exam.labRequests : [];
      if (labRequests.length) {
        const hasReadyResult = labRequests.some((item) =>
          ['Results Ready', 'Reviewed', 'Approved'].includes(String(item?.status || '').trim())
        );
        if (hasReadyResult) labResultsReady += 1;
        else labPending += 1;
      }
      for (const reqItem of labRequests) {
        const st = reqItem?.status || '';
        if (st) {
          labCountMap.set(st, (labCountMap.get(st) || 0) + 1);
        }
      }
    }

    const topDiagnoses = [...diagnosisCountMap.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
      .slice(0, 5);
    const activityLogs = await prisma.auditLog.findMany({
      where: {
        createdAt: { gte: start, lt: end },
        module: { in: ['examination', 'laboratory', 'referral', 'patient_management', 'queue_management'] },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 12,
      select: {
        id: true,
        action: true,
        details: true,
        userName: true,
        result: true,
        createdAt: true,
      },
    });

    return res.status(200).json({
      success: true,
      data: {
        department,
        clinicDate,
        metrics: {
          totalInQueue,
          waiting,
          called,
          inConsultation,
          completedToday,
          emergency,
          totalPatientsToday,
          urgent,
          labPending,
          labResultsReady,
          folderReady,
          avgWaitingTime: pendingWaitMinutes.length
            ? Math.round(
                pendingWaitMinutes.reduce((sum, minutes) => sum + minutes, 0) /
                  pendingWaitMinutes.length
              )
            : 0,
          referralsToday,
          sickLeaveGiven,
          totalVisits,
          newVisits,
          followUpVisits,
          labRequests: {
            pending: labCountMap.get('Pending') || 0,
            inProgress: labCountMap.get('In Progress') || 0,
            resultsReady: labCountMap.get('Results Ready') || 0,
          },
          topDiagnoses,
          recentActivities: activityLogs.map((log) => ({
            id: log.id,
            action: log.action,
            detail: log.details || log.action,
            staff: log.userName || 'Unknown staff',
            status: log.result || 'success',
            createdAt: log.createdAt,
          })),
        },
        queue: [...activeHydrated, ...completedHydrated, ...noShowHydrated].map((entry) =>
          toQueueItem(entry)
        ),
        visits: hydratedVisits,
      },
    });
  } catch (error) {
    console.error('Failed to load Examination Room dashboard:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Unable to load the Examination Room dashboard.' });
  }
};

export const getExaminationLabRequests = async (req, res) => {
  try {
    const department = await getExaminationDepartment(req);
    const roles = [
      req.user?.activeRole,
      req.user?.role,
      ...(Array.isArray(req.user?.roles) ? req.user.roles : []),
      req.user?.position,
      req.user?.department,
    ].map((role) => String(role || '').toLowerCase());
    const isLabStaff = roles.some((role) => role.includes('lab'));
    const { start, end } = getClinicDayBounds();
    const activeLabStatuses = new Set([
      'Pending',
      'Received',
      'Sample Collected',
      'In Progress',
      'Results Ready',
    ]);

    if (req.query?.history === 'true') {
      const fromValue = trimString(req.query?.from, 10);
      const toValue = trimString(req.query?.to, 10);
      const isClinicDate = (value) => {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
        const parsed = new Date(`${value}T00:00:00+03:00`);
        return !Number.isNaN(parsed.getTime()) && getClinicDateKey(parsed) === value;
      };
      if (!isClinicDate(fromValue) || !isClinicDate(toValue)) {
        return res.status(400).json({
          success: false,
          message: 'Provide valid from and to dates for the laboratory history.',
        });
      }

      const historyStart = new Date(`${fromValue}T00:00:00+03:00`);
      const historyEnd = new Date(`${toValue}T00:00:00+03:00`);
      if (historyEnd < historyStart) {
        return res.status(400).json({
          success: false,
          message: 'The laboratory history end date must be on or after the start date.',
        });
      }
      historyEnd.setTime(historyEnd.getTime() + 24 * 60 * 60 * 1000);

      const historicalVisits = await prisma.clinicVisit.findMany({
        where: {
          visitDate: { gte: historyStart, lt: historyEnd },
          ...(department && !isLabStaff ? { department } : {}),
        },
        orderBy: { visitDate: 'desc' },
        select: {
          id: true,
          visitId: true,
          patientId: true,
          patientName: true,
          visitDate: true,
          department: true,
          emergency: true,
          priority: true,
          examination: true,
          patient: {
            select: {
              cardNumber: true,
              fullName: true,
              age: true,
              sex: true,
            },
          },
        },
      });

      const shapedHistory = historicalVisits.flatMap((visit) => {
        const examination = visit.examination && typeof visit.examination === 'object'
          ? visit.examination
          : {};
        const labRequests = Array.isArray(examination.labRequests)
          ? examination.labRequests
          : [];
        if (!labRequests.length) return [];

        const patientRecordId = visit.patient
          ? {
              cardNumber: visit.patient.cardNumber || '',
              fullName: visit.patient.fullName || '',
              age: visit.patient.age ?? null,
              sex: visit.patient.sex || '',
            }
          : null;
        return [{
          id: String(visit.id),
          _id: String(visit.id),
          visitId: visit.visitId || String(visit.id),
          patientId: visit.patientId,
          patientName: patientRecordId?.fullName || visit.patientName,
          patientRecordId,
          visitDate: visit.visitDate,
          department: visit.department,
          emergency: visit.emergency,
          priority: visit.priority,
          examination: {
            labRequests,
            labRequestNumber: examination.labRequestNumber || '',
            labStatus: examination.labStatus || '',
            labRequestedBy: examination.labRequestedBy || '',
            labRequestedAt: examination.labRequestedAt || null,
            labTestedBy: examination.labTestedBy || '',
            labTechnicianSignature: examination.labTechnicianSignature || '',
            labEnteredAt: examination.labEnteredAt || null,
            labTechnicianNotes: examination.labTechnicianNotes || '',
            labDateOfReport: examination.labDateOfReport || null,
            labResultReadyAt: examination.labResultReadyAt || null,
            labApprovedBy: examination.labApprovedBy || '',
            labApprovedByDraft: examination.labApprovedByDraft || '',
            labReviewedAt: examination.labReviewedAt || null,
            labApprovedAt: examination.labApprovedAt || null,
          },
        }];
      });

      return res.status(200).json({ success: true, data: shapedHistory });
    }

    const [recentVisits, todayUpdatedVisits] = await Promise.all([
      prisma.clinicVisit.findMany({
        orderBy: { visitDate: 'desc' },
        take: 300,
      }),
      prisma.clinicVisit.findMany({
        where: { updatedAt: { gte: start, lt: end } },
        orderBy: { updatedAt: 'desc' },
        take: 300,
      }),
    ]);
    const rawVisits = [...new Map(
      [...recentVisits, ...todayUpdatedVisits].map((visit) => [String(visit.id), visit]),
    ).values()];

    const matchingVisits = rawVisits.filter((v) => {
      if (department && !isLabStaff && v.department !== department) return false;
      const exam = v.examination && typeof v.examination === 'object' ? v.examination : {};
      const labRequests = Array.isArray(exam.labRequests) ? exam.labRequests : [];
      if (!labRequests.length) return false;

      const vDate = new Date(v.visitDate);
      const isToday = vDate >= start && vDate < end;
      const hasActiveHeaderStatus = activeLabStatuses.has(exam.labStatus);
      const hasActiveItemStatus = labRequests.some((item) => activeLabStatuses.has(item?.status));
      const approvedAt = new Date(exam.labApprovedAt || exam.labReviewedAt || '');
      const completedToday = exam.labStatus === 'Reviewed'
        && approvedAt >= start
        && approvedAt < end;
      return hasActiveHeaderStatus || hasActiveItemStatus || isToday || completedToday;
    });

    const { hydratedVisits } = await hydrateQueueAndVisits(
      [],
      matchingVisits.slice(0, 200)
    );

    const shaped = hydratedVisits.map((v) => {
      const exam = v.examination && typeof v.examination === 'object' ? v.examination : {};
      return {
        ...v,
        examination: {
          labRequests: Array.isArray(exam.labRequests) ? exam.labRequests : [],
          labRequestNumber: exam.labRequestNumber || '',
          labStatus: exam.labStatus || '',
          labRequestedBy: exam.labRequestedBy || '',
          labRequestedAt: exam.labRequestedAt || null,
          labTestedBy: exam.labTestedBy || '',
          labTechnicianSignature: exam.labTechnicianSignature || '',
          labEnteredAt: exam.labEnteredAt || null,
          labTechnicianNotes: exam.labTechnicianNotes || '',
          labDateOfReport: exam.labDateOfReport || null,
          labResultReadyAt: exam.labResultReadyAt || null,
          labApprovedBy: exam.labApprovedBy || '',
          labApprovedByDraft: exam.labApprovedByDraft || '',
          labReviewedAt: exam.labReviewedAt || null,
          labApprovedAt: exam.labApprovedAt || null,
          labAcknowledgedAt: exam.labAcknowledgedAt || null,
          labAcknowledgedBy: exam.labAcknowledgedBy || '',
        },
      };
    });

    return res.status(200).json({ success: true, data: shaped });
  } catch (error) {
    console.error('Failed to load examination laboratory requests:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Unable to load laboratory requests.' });
  }
};

export const getExaminationReferrals = async (req, res) => {
  try {
    const department = await getExaminationDepartment(req);
    const search = trimString(req.query?.search, 120).toLowerCase();

    const rawVisits = await prisma.clinicVisit.findMany({
      orderBy: { visitDate: 'desc' },
      take: 600,
    });

    const candidateVisits = rawVisits.filter((v) => {
      if (department && v.department !== department) return false;
      const exam = v.examination && typeof v.examination === 'object' ? v.examination : {};
      const refDept =
        typeof exam.referral?.department === 'string' && exam.referral.department.trim().length > 0;
      return Boolean(v.referred) || refDept;
    });

    const { hydratedVisits } = await hydrateQueueAndVisits(
      [],
      candidateVisits.slice(0, 500)
    );

    const data = hydratedVisits.filter((visit) => {
      if (!search) return true;
      const pRec =
        visit.patientRecordId && typeof visit.patientRecordId === 'object'
          ? visit.patientRecordId
          : null;
      const exam =
        visit.examination && typeof visit.examination === 'object' ? visit.examination : {};
      return [
        visit.patientName,
        visit.patientId,
        pRec?.cardNumber,
        pRec?.fullName,
        pRec?.universityIdNumber,
        pRec?.governmentIdNumber,
        exam.referral?.department,
        exam.referral?.reason,
        visit.diagnosis,
      ].some((value) => String(value || '').toLowerCase().includes(search));
    });

    return res.status(200).json({ success: true, data });
  } catch (error) {
    console.error('Failed to load examination referrals:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Unable to load examination referrals.' });
  }
};

export const listExaminationQueue = async (req, res) => {
  try {
    const department = await getExaminationDepartment(req);
    const clinicDate = getClinicDateKey();
    const search = trimString(req.query?.search, 100).toLowerCase();
    const status = trimString(req.query?.status, 20);
    const priority = trimString(req.query?.priority, 20).toLowerCase();

    const allowedStatuses =
      status === 'called'
        ? new Set(['called'])
        : status === 'lab_pending' || status === 'lab_result_ready'
          ? new Set([...activeQueueStatuses, 'completed', 'no_show'])
        : status === 'in_progress'
        ? new Set(['in_progress'])
        : status === 'completed'
          ? new Set(['completed'])
          : status === 'no_show'
            ? new Set(['no_show'])
          : status === 'all'
            ? new Set([...activeQueueStatuses, 'completed', 'no_show'])
            : new Set(['sent_to_examination']);

    const rawQueue = await prisma.queue.findMany({
      where: { clinicDate },
      take: 300,
    });

    const filtered = rawQueue.filter((q) => {
      if (department && q.department !== department) return false;
      if (!allowedStatuses.has(q.status)) return false;
      return true;
    });

    const { hydratedQueue } = await hydrateQueueAndVisits(filtered.slice(0, 250), []);
    const searched = hydratedQueue
      .map((entry) => toQueueItem(entry))
      .filter((item) => {
        if (search) {
          const matchesSearch = [
            item.name,
            item.patientId,
            item.cardNumber,
            item.studentId,
            item.queueNumber,
          ].some((value) => String(value || '').toLowerCase().includes(search));
          if (!matchesSearch) return false;
        }
        if (priority === 'urgent') {
          if (!item.emergency && item.priority !== 'Urgent') return false;
        }
        if (priority === 'normal' && (item.emergency || item.priority !== 'Normal')) return false;
        if (status === 'lab_pending' && !item.labPending) return false;
        if (status === 'lab_result_ready' && !item.labResultReady) return false;
        return true;
      });
    return res
      .status(200)
      .json({ success: true, data: sortQueueByPriority(searched.map((item) => ({ ...item, arrivedAt: item.arrivedAt }))) });
  } catch (error) {
    console.error('Failed to load Examination Room queue:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Unable to load the Examination Room queue.' });
  }
};

export const updateExaminationQueue = async (req, res) => {
  const id = typeof req.params?.id === 'string' ? req.params.id.trim() : '';
  const action = trimString(req.body?.action, 20);

  if (!isValidRecordId(id) || !['call', 'start', 'skip', 'recall', 'escalate'].includes(action)) {
    return res.status(400).json({ success: false, message: 'Choose a valid queue action.' });
  }

  try {
    const department = await getExaminationDepartment(req);
    const clinicDate = getClinicDateKey();

    const existing = await prisma.queue.findUnique({ where: { id } });
    const allowedStatuses = action === 'call'
      ? new Set(['sent_to_examination'])
      : action === 'start'
        ? new Set(['called', 'sent_to_examination'])
        : action === 'skip'
          ? new Set(['sent_to_examination', 'called', 'in_progress'])
          : action === 'recall'
            ? new Set(['no_show'])
            : new Set(['sent_to_examination', 'called', 'in_progress']);
    if (
      !existing ||
      existing.clinicDate !== clinicDate ||
      (department && existing.department !== department) ||
      !allowedStatuses.has(existing.status)
    ) {
      return res.status(409).json({
        success: false,
        message: 'This queue entry has changed. Refresh the dashboard and try again.',
      });
    }

    const now = new Date();
    const updateData = action === 'call'
      ? { status: 'called', calledAt: now, inProgressAt: null }
      : action === 'start'
        ? { status: 'in_progress', calledAt: existing.calledAt || now, inProgressAt: now }
      : action === 'skip'
        ? { status: 'no_show', inProgressAt: null, completedAt: null }
        : action === 'recall'
          ? { status: 'sent_to_examination', inProgressAt: null, completedAt: null, arrivedAt: now }
          : {
            department: 'Emergency Room',
            status: 'sent_to_examination',
            priority: 'Emergency',
            isEmergency: true,
            inProgressAt: null,
            arrivedAt: now,
            returnedFromRoom: 'Examination Room',
          };

    const updatedQueue = await prisma.$transaction(async (transaction) => {
      const queue = await transaction.queue.update({
        where: { id: existing.id },
        data: updateData,
      });

      if (existing.visitId) {
        await transaction.clinicVisit.updateMany({
          where: { id: String(existing.visitId) },
          data: {
            status: visitStatusByQueueAction[action],
            ...(action === 'escalate'
              ? { department: 'Emergency Room', emergency: true, priority: 'Emergency' }
              : {}),
          },
        });
      }

      return queue;
    });

    try {
      await writeAuditEvent({
        req,
        action: `EXAMINATION_QUEUE_${action.toUpperCase()}`,
        entityType: 'queue',
        entityId: String(updatedQueue.id),
        details: `Queue entry ${
          updatedQueue.queueNumber || updatedQueue.patientId
        } was ${
          action === 'skip'
            ? 'marked No-Show'
            : action === 'call'
              ? 'called for consultation'
              : action === 'start'
                ? 'started examination'
              : action === 'escalate'
                ? 'escalated to the Emergency Room'
                : 'recalled to the queue'
        }.`,
      });
    } catch (auditError) {
      console.error('Examination queue action succeeded, but audit logging failed:', auditError);
    }

    let queuePayload = {
      ...toQueueItem(updatedQueue),
      visitId: String(updatedQueue.visitId || ''),
    };
    try {
      const { hydratedQueue } = await hydrateQueueAndVisits([updatedQueue], []);
      if (hydratedQueue[0]) queuePayload = toQueueItem(hydratedQueue[0]);
    } catch (hydrationError) {
      console.error('Examination queue action succeeded, but queue hydration failed:', hydrationError);
    }
    const io = req.app.get('io');
    io?.emit('clinic:queue-updated', queuePayload);
    io?.emit('queue:updated', queuePayload);
    if (action === 'escalate') io?.emit('patient:routed', queuePayload);

    return res.status(200).json({
      success: true,
      message: 'Queue updated.',
      data: queuePayload,
    });
  } catch (error) {
    console.error('Failed to update Examination Room queue:', error);
    return res.status(500).json({ success: false, message: 'Unable to update the queue.' });
  }
};

export const searchExaminationPatients = async (req, res) => {
  const search = trimString(req.query?.search, 100);
  if (search.length < 2) return res.status(200).json({ success: true, data: [] });

  try {
    const patients = await prisma.patient.findMany({
      where: {
        OR: [
          { patientId: { contains: search, mode: 'insensitive' } },
          { cardNumber: { contains: search, mode: 'insensitive' } },
          { fullName: { contains: search, mode: 'insensitive' } },
          { universityIdNumber: { contains: search, mode: 'insensitive' } },
          { governmentIdNumber: { contains: search, mode: 'insensitive' } },
        ],
      },
      select: {
        id: true,
        patientId: true,
        cardNumber: true,
        fullName: true,
        firstName: true,
        fatherName: true,
        grandfatherName: true,
        age: true,
        sex: true,
        dateOfBirth: true,
        createdAt: true,
        patientCategory: true,
        universityIdNumber: true,
        academicDepartment: true,
        governmentIdNumber: true,
        phoneNumber: true,
        region: true,
        town: true,
        woreda: true,
        kebele: true,
        address: true,
      },
      orderBy: { fullName: 'asc' },
      take: 25,
    });

    return res.status(200).json({ success: true, data: patients.map(attachIdAliases) });
  } catch (error) {
    console.error('Failed to search Examination Room patients:', error);
    return res.status(500).json({ success: false, message: 'Unable to search patient records.' });
  }
};

export const getExaminationPatientHistory = async (req, res) => {
  const id = typeof req.params?.id === 'string' ? req.params.id.trim() : '';
  if (!isValidRecordId(id)) {
    return res.status(400).json({ success: false, message: 'Patient reference is invalid.' });
  }

  try {
    const rawPatient = await prisma.patient.findUnique({
      where: { id },
      select: {
        id: true,
        patientId: true,
        cardNumber: true,
        fullName: true,
        firstName: true,
        fatherName: true,
        grandfatherName: true,
        age: true,
        sex: true,
        dobDay: true,
        dobMonth: true,
        dobYear: true,
        dateOfBirth: true,
        facilityName: true,
        dateOfRegistration: true,
        formVersion: true,
        folderStatus: true,
        createdAt: true,
        patientCategory: true,
        universityIdNumber: true,
        academicDepartment: true,
        governmentIdNumber: true,
        phoneNumber: true,
        region: true,
        town: true,
        woreda: true,
        kebele: true,
        address: true,
        dormBlock: true,
        houseNumber: true,
        allergies: true,
        chronicConditions: true,
        patientType: true,
        campus: true,
        emergencyContactName: true,
        emergencyContactPhone: true,
        updatedAt: true,
      },
    });

    if (!rawPatient) {
      return res.status(404).json({ success: false, message: 'Patient record not found.' });
    }

    const patient = attachIdAliases(rawPatient);
    const [visits, legacy] = await Promise.all([
      prisma.clinicVisit.findMany({
        where: {
          OR: [
            { patientRecordId: String(patient.id) },
            ...(patient.patientId ? [{ patientId: patient.patientId }] : []),
          ],
        },
        orderBy: { visitDate: 'desc' },
        select: {
          id: true,
          visitId: true,
          patientId: true,
          patientName: true,
          visitDate: true,
          department: true,
          visitType: true,
          priority: true,
          status: true,
          diagnosis: true,
          examination: true,
          emergencyCare: true,
          emergency: true,
        },
      }),
      prisma.patientRecord.findMany({
        where: { patientId: patient.patientId },
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          patientId: true,
          patientName: true,
          department: true,
          doctorName: true,
          diagnosis: true,
          createdAt: true,
        },
      }),
    ]);

    const permissions = await getActiveRolePermissions(req.user?.activeRole || req.user?.role);
    return res.status(200).json({
      success: true,
      data: {
        patient,
        visits: visits.map(attachIdAliases),
        legacy: legacy.map(attachIdAliases),
        canAddClinicalNotes: permissions.includes('clinical_records:create'),
      },
    });
  } catch (error) {
    console.error('Failed to load Examination Room patient history:', error);
    return res.status(500).json({ success: false, message: 'Unable to load patient history.' });
  }
};

const returnVisitToExaminationQueue = async (
  req,
  visit,
  client = prisma,
  { recordAudit = true } = {}
) => {
  const visitIdStr = String(visit.id ?? visit._id ?? '');
  const now = new Date();
  const clinicDate = getClinicDateKey(now);
  const actorId = String(req.user?.id ?? req.user?._id ?? '');

  const matchingQueues = await client.queue.findMany({
    where: { visitId: visitIdStr, clinicDate },
    orderBy: { createdAt: 'desc' },
    take: 1,
  });

  let queue;
  if (matchingQueues[0]) {
    queue = await client.queue.update({
      where: { id: matchingQueues[0].id },
      data: {
        status: 'sent_to_examination',
        labReturn: true,
        arrivedAt: now,
        inProgressAt: null,
        completedAt: null,
      },
    });
  } else {
    const activeDepts = await client.department.findMany({
      where: { status: 'Active' },
      select: { id: true, name: true, code: true },
      orderBy: { name: 'asc' },
    });

    const department =
      activeDepts.find((d) => d.name === visit.department) ||
      activeDepts.find((d) => /examination/i.test(String(d.name || ''))) ||
      null;

    if (!department) {
      throw new Error('No active Examination department is configured for lab returns.');
    }

    const prefix =
      String(department.code || 'EXAM')
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, '')
        .slice(0, 10) || 'EXAM';
    const sequence = await incrementQueueCounter(
      `department-queue-${prefix}-${clinicDate}`,
      client
    );

    queue = await client.queue.create({
      data: {
        patientId: visit.patientId,
        patientName: visit.patientName,
        visitId: visitIdStr,
        queueNumber: `${prefix}-${String(sequence).padStart(3, '0')}`,
        clinicDate,
        visitType: visit.visitType,
        priority: visit.priority,
        department: department.name,
        status: 'sent_to_examination',
        labReturn: true,
        arrivedAt: now,
        isEmergency: Boolean(visit.emergency || visit.priority === 'Emergency'),
        handoverStatus: 'With Room',
        ...(actorId ? { createdBy: actorId } : {}),
      },
    });
  }

  await client.clinicVisit.update({
    where: { id: visitIdStr },
    data: { status: visitStatusByQueueAction.recall },
  });

  if (recordAudit) {
    await writeAuditEvent({
      req,
      action: 'LAB_RESULTS_RETURNED_TO_EXAMINATION',
      entityType: 'queue',
      entityId: String(queue.id),
      details: `Approved laboratory results returned visit ${
        visit.visitId || visit.patientId
      } to the Examination queue.`,
    });
  }

  return attachIdAliases(queue);
};

const createReferralLogEntry = async ({
  visit,
  examinationData,
  user,
  client = prisma,
}) => {
  const visitIdStr = String(visit.id ?? visit._id ?? '');
  const referral = examinationData.referral || {};
  const referralDepartment = trimString(referral.department, 120);
  if (!referralDepartment) return null;

  const existing = await client.referralLog.findFirst({
    where: { examinationVisitId: visitIdStr },
  });
  if (existing) return attachIdAliases(existing);

  let patient = null;
  if (visit.patientRecordId && isValidRecordId(String(visit.patientRecordId))) {
    patient = await client.patient.findUnique({
      where: { id: String(visit.patientRecordId) },
      select: { cardNumber: true, patientId: true },
    });
  }
  if (!patient && visit.patientId) {
    patient = await client.patient.findFirst({
      where: { patientId: String(visit.patientId) },
      select: { cardNumber: true, patientId: true },
    });
  }

  const lastRecord = await client.referralLog.findFirst({
    orderBy: { serialNo: 'desc' },
    select: { serialNo: true },
  });
  const condition = String(examinationData.patientCondition || '').toLowerCase();
  const patientCondition = referral.emergency || condition === 'emergency'
    ? 'Emergency'
    : condition === 'sick leave' || Number(examinationData.sickLeaveDays || 0) > 0
      ? 'Sick leave'
      : 'Non emergency';
  const referralRemark = [trimString(referral.reason, 1000), trimString(referral.remark, 1000)]
    .filter(Boolean)
    .join(' — ');
  const created = await client.referralLog.create({
    data: {
      examinationVisitId: visitIdStr,
      serialNo: lastRecord ? Number(lastRecord.serialNo) + 1 : 1,
      patientCardNumber: patient?.cardNumber || patient?.patientId || visit.patientId || '',
      diseaseHmisClassification:
        trimString(examinationData.hmisDiagnosis, 100) ||
        trimString(examinationData.diagnosis, 100),
      patientCondition,
      referredByHealthProfession: trimString(
        [referral.referredBy || user?.name, referral.qualification || user?.qualification]
          .filter(Boolean)
          .join(' · '),
        200
      ),
      referredOrAmbulanceDriver: trimString(
        [referralDepartment, referral.ambulanceDriver].filter(Boolean).join(' — '),
        200
      ),
      time: trimString(referral.takeOffTime, 20),
      remark: referralRemark,
    },
  });

  return attachIdAliases(created);
};

const getVisitByReference = async (client, visitReference) => {
  const reference = trimString(visitReference, 128);
  if (!isValidRecordId(reference)) return null;
  return client.clinicVisit.findFirst({
    where: { OR: [{ id: reference }, { visitId: reference }] },
  });
};

const getInProgressExaminationQueue = async (client, visit, department) =>
  client.queue.findFirst({
    where: {
      visitId: String(visit.id),
      clinicDate: getClinicDateKey(),
      status: 'in_progress',
      ...(department ? { department } : {}),
    },
    orderBy: { createdAt: 'desc' },
  });

const validateExaminationPayload = (
  body = {},
  { requireHivTargetCode = false, requireCompletedFields = false } = {}
) => {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return 'Examination fields must be provided as an object.';
  }
  const opdError = validateOpdFields(body.opd, { requireHivTargetCode });
  if (opdError) return opdError;
  if (
    body.referral !== undefined &&
    body.referral !== null &&
    (typeof body.referral !== 'object' || Array.isArray(body.referral))
  ) {
    return 'Referral fields must be provided as an object.';
  }
  if (body.vitals && typeof body.vitals === 'object') {
    for (const [field, label] of [
      ['systolic', 'Systolic blood pressure'],
      ['diastolic', 'Diastolic blood pressure'],
      ['temperature', 'Temperature'],
      ['pulse', 'Pulse'],
      ['respiratoryRate', 'Respiratory rate'],
      ['weight', 'Weight'],
      ['height', 'Height'],
      ['spo2', 'Oxygen saturation'],
    ]) {
      const raw = String(body.vitals[field] ?? '').trim();
      if (raw && (!Number.isFinite(Number(raw)) || Number(raw) < 0)) {
        return `${label} must be a valid non-negative number.`;
      }
    }
  }
  if (
    body.sickLeaveDays !== undefined &&
    (!Number.isFinite(Number(body.sickLeaveDays)) ||
      Number(body.sickLeaveDays) < 0 ||
      Number(body.sickLeaveDays) > 365)
  ) {
    return 'Sick leave days must be a number between 0 and 365.';
  }
  if (
    requireCompletedFields &&
    (String(body.patientCondition || '').toLowerCase() === 'sick leave' ||
      Number(body.sickLeaveDays || 0) > 0)
  ) {
    if (!Number.isInteger(Number(body.sickLeaveDays)) || Number(body.sickLeaveDays) < 1) {
      return 'Enter at least 1 sick leave day.';
    }
    if (!trimString(body.sickLeaveStartDate, 20)) {
      return 'Enter the sick leave start date.';
    }
    if (!trimString(body.sickLeaveEndDate, 20)) {
      return 'Enter the sick leave end date.';
    }
    const sickLeaveStart = new Date(`${trimString(body.sickLeaveStartDate, 20)}T00:00:00`);
    const sickLeaveEnd = new Date(`${trimString(body.sickLeaveEndDate, 20)}T00:00:00`);
    if (
      Number.isNaN(sickLeaveStart.getTime()) ||
      Number.isNaN(sickLeaveEnd.getTime()) ||
      sickLeaveEnd < sickLeaveStart
    ) {
      return 'Sick leave end date must be on or after the start date.';
    }
    if (!trimString(body.sickLeaveReason, 300)) {
      return 'Enter the medical rest or excuse reason.';
    }
  }
  if (body.followUpDate) {
    const date = new Date(body.followUpDate);
    if (Number.isNaN(date.getTime())) return 'Follow-up date must be valid.';
  }
  return '';
};

const validateCompletedExamination = (body = {}) => {
  const requiredFields = [
    ['chiefComplaint', 'Enter the chief complaint.'],
    ['duration', 'Enter the symptom duration.'],
    ['historyOfPresentIllness', 'Complete the history of present illness.'],
    ['physicalExamination', 'Complete the physical examination findings.'],
    ['clinicalImpression', 'Enter the clinical impression.'],
    ['diagnosis', 'Enter the main diagnosis.'],
    ['hmisDiagnosis', 'Enter the HMIS morbidity code.'],
    ['hmisCategory', 'Select the HMIS category.'],
    ['treatmentPlan', 'Enter the clinical management and care instructions.'],
  ];
  const missing = requiredFields.find(([field]) => !trimString(body[field], 3000));
  if (missing) return missing[1];

  if (body.durationValue !== undefined || body.durationUnit !== undefined) {
    const durationValue = Number(body.durationValue);
    if (!Number.isFinite(durationValue) || durationValue <= 0) {
      return 'Enter a valid duration value greater than zero.';
    }
    if (!['Hours', 'Days', 'Weeks', 'Months'].includes(trimString(body.durationUnit, 20))) {
      return 'Choose a valid duration unit.';
    }
  }
  return '';
};

const buildExaminationRecord = (visit, body, user, enforceUppercaseHmisDx = true) => {
  const previous = visit.examination && typeof visit.examination === 'object'
    ? visit.examination
    : {};
  const examinationData = getExaminationData(body, user, enforceUppercaseHmisDx);
  const previousInjectionDressingOrders = Array.isArray(previous.injectionDressingOrders)
    ? previous.injectionDressingOrders
    : [];
  const previousOrderEntries = Array.isArray(previous.injectionDressingOrderEntries)
    ? previous.injectionDressingOrderEntries
    : [];
  const savedOrderHistory = previousOrderEntries.filter((order) => (
    order?.queueId || order?.status === 'Completed'
  ));
  const savedPendingOrders = previousOrderEntries.filter((order) => (
    !order?.queueId && order?.status !== 'Completed'
  ));
  return {
    ...previous,
    ...examinationData,
    ...preserveLabWorkflow(visit, examinationData, user),
    ...preservePrescriptionWorkflow(visit, examinationData, user),
    injectionDressingOrders: previousInjectionDressingOrders,
    injectionDressingOrderEntries: [
      ...savedOrderHistory,
      ...(examinationData.injectionDressingOrderEntries.length
        ? examinationData.injectionDressingOrderEntries
        : savedPendingOrders),
    ],
  };
};

const sendControllerError = (res, error, fallbackMessage) => {
  console.error(fallbackMessage, error);
  return res.status(error.statusCode || 500).json({
    success: false,
    message: error.statusCode ? error.message : fallbackMessage,
  });
};

export const getPrescriptionMedicineAvailability = async (req, res) => {
  const search = trimString(req.query?.search, 100);
  if (search.length < 2) {
    return res.status(200).json({ success: true, items: [] });
  }

  try {
    const inventory = await prisma.clinicInventory.findMany({
      where: { itemName: { contains: search, mode: 'insensitive' } },
      orderBy: { itemName: 'asc' },
      take: 25,
      select: {
        id: true,
        itemName: true,
        itemCode: true,
        category: true,
        quantity: true,
        unit: true,
        expiryDate: true,
        batches: true,
      },
    });
    const now = Date.now();
    const items = inventory.map((item) => {
      const batches = Array.isArray(item.batches)
        ? item.batches
            .filter((batch) => {
              const quantity = Number(batch?.quantity || 0);
              const expiry = batch?.expiryDate ? new Date(batch.expiryDate).getTime() : 0;
              return quantity > 0 && (!expiry || expiry >= now);
            })
            .map((batch) => ({
              batchNumber: trimString(batch.batchNumber || batch.batchNo, 100),
              quantity: Number(batch.quantity || 0),
              expiryDate: batch.expiryDate || null,
            }))
        : [];
      const availableQuantity = batches.length
        ? batches.reduce((total, batch) => total + batch.quantity, 0)
        : Number(item.quantity || 0) > 0 &&
            (!item.expiryDate || new Date(item.expiryDate).getTime() >= now)
          ? Number(item.quantity)
          : 0;
      return {
        id: String(item.id),
        itemName: item.itemName,
        itemCode: item.itemCode,
        category: item.category,
        availableQuantity,
        quantity: availableQuantity,
        unit: item.unit,
        expiryDate: item.expiryDate,
        status: availableQuantity > 0 ? 'in_stock' : 'out_of_stock',
        batches,
      };
    });
    return res.status(200).json({ success: true, items });
  } catch (error) {
    return sendControllerError(res, error, 'Unable to check medicine availability.');
  }
};

export const saveExaminationDraft = async (req, res) => {
  const reference = trimString(req.params?.visitId, 128);
  const routeEvents = {
    lab: 'lab:request-routed',
    prescription: 'prescription:order-routed',
    referral: 'referral:routed',
  };
  const hasRouteAction = Object.prototype.hasOwnProperty.call(req.body || {}, 'routeAction');
  const routeAction = trimString(req.body?.routeAction, 40);
  const routeEvent = Object.prototype.hasOwnProperty.call(routeEvents, routeAction)
    ? routeEvents[routeAction]
    : '';
  const validationError = validateExaminationPayload(req.body, {
    requireHivTargetCode: routeAction === 'prescription',
    requireCompletedFields: routeAction === 'prescription',
  });
  const prescriptionValidationError = routeAction === 'prescription'
    ? validateCompletedExamination(req.body || {})
    : '';
  if (!isValidRecordId(reference) || validationError || (hasRouteAction && !routeEvent)) {
    return res.status(400).json({
      success: false,
      message: validationError
        || (hasRouteAction && !routeEvent ? 'Choose a valid consultation route.' : 'Visit reference is invalid.'),
    });
  }
  if (prescriptionValidationError) {
    return res.status(400).json({ success: false, message: prescriptionValidationError });
  }

  try {
    const department = await getExaminationDepartment(req);
    const savedVisit = await prisma.$transaction(async (tx) => {
      const visit = await getVisitByReference(tx, reference);
      if (!visit) {
        const error = new Error('Examination visit not found.');
        error.statusCode = 404;
        throw error;
      }
      const queue = await getInProgressExaminationQueue(tx, visit, department);
      if (!queue) {
        const error = new Error('Call this patient into consultation before saving a draft.');
        error.statusCode = 409;
        throw error;
      }

      const settings = await tx.$queryRaw`
        SELECT "enforce_uppercase_hmis_dx"
        FROM "card_room_settings"
        WHERE "id" = 1
      `;
      const examination = buildExaminationRecord(
        visit,
        req.body,
        req.user,
        settings[0]?.enforce_uppercase_hmis_dx !== false
      );
      return tx.clinicVisit.update({
        where: { id: visit.id },
        data: {
          ...(Object.prototype.hasOwnProperty.call(req.body, 'diagnosis')
            ? { diagnosis: trimString(req.body.diagnosis, 2000) }
            : {}),
          examination,
        },
      });
    });

    await writeAuditEvent({
      req,
      action: 'EXAMINATION_DRAFT_SAVED',
      entityType: 'clinic_visit',
      entityId: String(savedVisit.id),
      details: `Saved an examination draft for visit ${savedVisit.visitId || savedVisit.patientId}.`,
    });
    const io = req.app?.get?.('io');
    io?.emit('consultation:draft-saved', {
      visitId: String(savedVisit.id),
      patientId: String(savedVisit.patientId || ''),
    });
    io?.emit('clinic:queue-updated');
    io?.emit('incoming:updated', { visitId: String(savedVisit.id) });
    if (routeEvent) {
      io?.emit(routeEvent, {
        visitId: String(savedVisit.id),
        queueId: String(savedVisit.queueEntry || ''),
        patientId: String(savedVisit.patientId || ''),
        clinicalContextSaved: true,
        individualFolderVersion: 'FMOH ver 02/02',
        patientCardVersion: 'FMOH Ver 02/02',
      });
    }
    if (Array.isArray(savedVisit.examination?.labRequests) && savedVisit.examination.labRequests.length) {
      const labRequestPayload = {
        visitId: String(savedVisit.id),
        queueId: String(savedVisit.queueEntry || ''),
        patientId: String(savedVisit.patientId || ''),
        labRequests: savedVisit.examination.labRequests,
      };
      io?.emit('lab:order-created', labRequestPayload);
      io?.emit('lab:request:created', labRequestPayload);
    }
    if (Array.isArray(savedVisit.examination?.injectionDressingOrders) &&
      savedVisit.examination.injectionDressingOrders.length) {
      req.app?.get?.('io')?.emit('treatment:order-created', {
        visitId: String(savedVisit.id),
        patientId: String(savedVisit.patientId || ''),
        orders: savedVisit.examination.injectionDressingOrders,
      });
    }
    return res.status(200).json({
      success: true,
      message: 'Examination draft saved.',
      data: attachIdAliases(savedVisit),
    });
  } catch (error) {
    return sendControllerError(res, error, 'Unable to save the examination draft.');
  }
};

export const sendInjectionDressingOrders = async (req, res) => {
  const reference = trimString(req.params?.visitId, 128);
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body)
    ? req.body
    : {};
  const rawOrders = Array.isArray(body.injectionDressingOrderEntries)
    ? body.injectionDressingOrderEntries
    : [];

  if (!isValidRecordId(reference)) {
    return res.status(400).json({ success: false, message: 'Visit reference is invalid.' });
  }
  if (!rawOrders.length || rawOrders.length > 20) {
    return res.status(400).json({
      success: false,
      message: 'Enter between 1 and 20 Injection & Dressing orders.',
    });
  }

  const orders = rawOrders.map((order) => ({
    type: choice(trimString(order?.type, 30), injectionDressingOrderTypes),
    description: trimString(order?.description, 300),
    dose: trimString(order?.dose, 120),
    site: trimString(order?.site, 120),
    instructions: trimString(order?.instructions, 500),
  }));
  if (orders.some((order) => !order.type || !order.description)) {
    return res.status(400).json({
      success: false,
      message: 'Each order needs a valid service type and ordered service description.',
    });
  }

  try {
    const examinationDepartment = await getExaminationDepartment(req);
    const clinicDate = getClinicDateKey();
    const actorId = String(req.user?.id || req.user?._id || '');
    const actorName = trimString(req.user?.name || req.user?.username, 120);
    const result = await prisma.$transaction(async (tx) => {
      const visit = await getVisitByReference(tx, reference);
      if (!visit) {
        const error = new Error('Examination visit not found.');
        error.statusCode = 404;
        throw error;
      }

      const examinationQueue = await getInProgressExaminationQueue(tx, visit, examinationDepartment);
      if (!examinationQueue) {
        const error = new Error('Call this patient into consultation before sending an Injection & Dressing order.');
        error.statusCode = 409;
        throw error;
      }

      const injectionDepartment = 'Injection & Dressing Room';
      let injectionQueue = await tx.queue.findFirst({
        where: {
          visitId: String(visit.id),
          clinicDate,
          department: injectionDepartment,
          status: { in: ['waiting', 'called', 'in_progress'] },
        },
        orderBy: { createdAt: 'desc' },
      });

      if (!injectionQueue) {
        const sequence = await incrementQueueCounter(`department-queue-INJ-${clinicDate}`, tx);
        injectionQueue = await tx.queue.create({
          data: {
            patientId: visit.patientId,
            patientName: visit.patientName,
            visitId: String(visit.id),
            queueNumber: `INJ-${String(sequence).padStart(3, '0')}`,
            clinicDate,
            visitType: visit.visitType,
            priority: visit.priority,
            department: injectionDepartment,
            status: 'waiting',
            arrivedAt: new Date(),
            handoverStatus: 'With Room',
            folderHandoverStatus: 'With Injection & Dressing',
            isEmergency: Boolean(visit.emergency || visit.priority === 'Emergency'),
            ...(actorId ? { createdBy: actorId } : {}),
          },
        });
      }

      const settings = await tx.$queryRaw`
        SELECT "enforce_uppercase_hmis_dx"
        FROM "card_room_settings"
        WHERE "id" = 1
      `;
      const savedExamination = buildExaminationRecord(
        visit,
        body,
        req.user,
        settings[0]?.enforce_uppercase_hmis_dx !== false
      );
      const previous = visit.examination && typeof visit.examination === 'object'
        ? visit.examination
        : {};
      const previousEntries = Array.isArray(previous.injectionDressingOrderEntries)
        ? previous.injectionDressingOrderEntries
        : [];
      const previousOrderHistory = previousEntries.filter((order) => (
        order?.queueId || order?.status === 'Completed'
      ));
      const previousOrders = Array.isArray(previous.injectionDressingOrders)
        ? previous.injectionDressingOrders
        : [];
      const orderedAt = new Date().toISOString();
      const savedOrders = orders.map((order) => ({
        ...order,
        id: crypto.randomUUID(),
        queueId: String(injectionQueue.id),
        status: 'Pending',
        orderedBy: actorName,
        orderedAt,
      }));

      await tx.clinicVisit.update({
        where: { id: String(visit.id) },
        data: {
          ...(typeof body.diagnosis === 'string'
            ? { diagnosis: trimString(body.diagnosis, 2000) }
            : {}),
          examination: {
            ...savedExamination,
            injectionDressingOrders: [
              ...previousOrders,
              ...orders.map((order) => `${order.type}: ${order.description}`),
            ],
            injectionDressingOrderEntries: [...previousOrderHistory, ...savedOrders],
          },
        },
      });

      return { visitId: String(visit.id), queue: injectionQueue };
    });

    await writeAuditEvent({
      req,
      action: 'INJECTION_DRESSING_ORDERS_SENT',
      entityType: 'queue',
      entityId: String(result.queue.id),
      details: `Sent Injection & Dressing orders for visit ${reference}.`,
    });
    const io = req.app?.get?.('io');
    io?.emit('treatment:order-created', {
      visitId: result.visitId,
      queueId: String(result.queue.id),
      department: 'Injection & Dressing Room',
    });
    io?.emit('clinic:queue-updated');
    return res.status(201).json({
      success: true,
      message: `Injection & Dressing orders sent to queue ${result.queue.queueNumber}.`,
      data: {
        visitId: result.visitId,
        queue: attachIdAliases(result.queue),
      },
    });
  } catch (error) {
    return sendControllerError(res, error, 'Unable to send Injection & Dressing orders.');
  }
};

export const getInjectionDressingQueue = async (req, res) => {
  try {
    const clinicDate = getClinicDateKey();
    const queues = await prisma.queue.findMany({
      where: {
        department: 'Injection & Dressing Room',
        clinicDate,
        status: { in: ['waiting', 'called', 'in_progress', 'completed'] },
      },
      orderBy: [{ status: 'asc' }, { arrivedAt: 'asc' }],
      include: {
        visit: {
          select: {
            id: true,
            patientId: true,
            patientName: true,
            visitDate: true,
            examination: true,
            patient: {
              select: {
                patientId: true,
                cardNumber: true,
                fullName: true,
                age: true,
                sex: true,
                universityIdNumber: true,
              },
            },
          },
        },
      },
    });

    const data = queues.map((queue) => {
      const visit = queue.visit;
      const examination = visit?.examination && typeof visit.examination === 'object'
        ? visit.examination
        : {};
      const patient = visit?.patient;
      const orders = Array.isArray(examination.injectionDressingOrderEntries)
        ? examination.injectionDressingOrderEntries
          .filter((order) => String(order?.queueId || '') === String(queue.id))
          .map((order) => ({
            id: String(order.id || ''),
            type: trimString(order.type, 30),
            description: trimString(order.description, 300),
            dose: trimString(order.dose, 120),
            site: trimString(order.site, 120),
            instructions: trimString(order.instructions, 500),
            status: trimString(order.status, 30),
            orderedBy: trimString(order.orderedBy, 120),
            orderedAt: order.orderedAt || null,
            processedBy: trimString(order.processedBy, 120),
            processedAt: order.processedAt || null,
            completionNotes: trimString(order.completionNotes, 1000),
          }))
        : [];
      return {
        id: String(queue.id),
        queueNumber: queue.queueNumber || '',
        status: queue.status,
        priority: queue.priority,
        arrivedAt: queue.arrivedAt,
        visitId: String(visit?.id || queue.visitId || ''),
        patient: {
          medicalRecordNumber: patient?.cardNumber || patient?.patientId || queue.patientId,
          studentId: patient?.universityIdNumber || '',
          fullName: patient?.fullName || queue.patientName,
          age: patient?.age ?? null,
          sex: patient?.sex || '',
        },
        orders,
      };
    });

    return res.status(200).json({ success: true, data });
  } catch (error) {
    console.error('Unable to load Injection & Dressing queue:', error);
    return res.status(500).json({
      success: false,
      message: 'Unable to load the Injection & Dressing queue.',
    });
  }
};

export const updateInjectionDressingQueue = async (req, res) => {
  const id = trimString(req.params?.id, 128);
  const action = trimString(req.body?.action, 20);
  const completionNotes = trimString(req.body?.completionNotes, 1000);
  if (!isValidRecordId(id) || !['call', 'start', 'complete'].includes(action)) {
    return res.status(400).json({ success: false, message: 'Choose a valid Injection & Dressing queue action.' });
  }

  try {
    const allowedStatuses = action === 'call'
      ? ['waiting']
      : action === 'start'
        ? ['waiting', 'called']
        : ['in_progress'];
    const now = new Date();
    const actorName = trimString(req.user?.name || req.user?.username, 120);
    const result = await prisma.$transaction(async (tx) => {
      const queue = await tx.queue.findFirst({
        where: {
          id,
          department: 'Injection & Dressing Room',
          clinicDate: getClinicDateKey(),
        },
      });
      if (!queue || !allowedStatuses.includes(queue.status)) {
        const error = new Error('This Injection & Dressing queue entry has changed. Refresh and try again.');
        error.statusCode = 409;
        throw error;
      }

      const queueUpdate = await tx.queue.updateMany({
        where: { id, status: { in: allowedStatuses } },
        data: action === 'call'
          ? { status: 'called', calledAt: now }
          : action === 'start'
            ? { status: 'in_progress', calledAt: queue.calledAt || now, inProgressAt: now }
            : { status: 'completed', completedAt: now },
      });
      if (queueUpdate.count !== 1) {
        const error = new Error('This Injection & Dressing queue entry has changed. Refresh and try again.');
        error.statusCode = 409;
        throw error;
      }

      if (action !== 'call' && queue.visitId) {
        const visit = await tx.clinicVisit.findUnique({
          where: { id: String(queue.visitId) },
          select: { id: true, examination: true },
        });
        const examination = visit?.examination && typeof visit.examination === 'object'
          ? visit.examination
          : {};
        const entries = Array.isArray(examination.injectionDressingOrderEntries)
          ? examination.injectionDressingOrderEntries
          : [];
        await tx.clinicVisit.update({
          where: { id: String(queue.visitId) },
          data: {
            examination: {
              ...examination,
              injectionDressingOrderEntries: entries.map((order) => (
                String(order?.queueId || '') !== id
                  ? order
                  : action === 'start'
                    ? { ...order, status: 'In Progress' }
                    : {
                        ...order,
                        status: 'Completed',
                        processedBy: actorName,
                        processedAt: now.toISOString(),
                        completionNotes,
                      }
              )),
            },
          },
        });
      }

      return tx.queue.findUnique({ where: { id } });
    });

    await writeAuditEvent({
      req,
      action: `INJECTION_DRESSING_QUEUE_${action.toUpperCase()}`,
      entityType: 'queue',
      entityId: String(result.id),
      details: `Updated Injection & Dressing queue ${result.queueNumber || result.id}: ${action}.`,
    });
    const io = req.app?.get?.('io');
    io?.emit('treatment:order-updated', {
      queueId: String(result.id),
      visitId: String(result.visitId || ''),
      status: result.status,
    });
    io?.emit('clinic:queue-updated');
    return res.status(200).json({
      success: true,
      message: action === 'complete' ? 'Injection & Dressing orders completed.' : 'Injection & Dressing queue updated.',
      data: attachIdAliases(result),
    });
  } catch (error) {
    return sendControllerError(res, error, 'Unable to update the Injection & Dressing queue.');
  }
};

export const submitExamination = async (req, res) => {
  const reference = trimString(req.params?.visitId, 128);
  const validationError = validateExaminationPayload(req.body, {
    requireHivTargetCode: true,
    requireCompletedFields: true,
  });
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const completionError = validateCompletedExamination(body);
  const diagnosis = trimString(body.diagnosis, 2000);
  const hmisDiagnosis = trimString(body.hmisDiagnosis, 100);
  const referral = body.referral && typeof body.referral === 'object' ? body.referral : {};
  const referredCode = trimString(body.opd?.referredCode, 20);
  if (
    !isValidRecordId(reference) ||
    validationError ||
    completionError ||
    !diagnosis ||
    !hmisDiagnosis ||
    (body.disposition === 'Refer' &&
      (!trimString(referral.department, 120) ||
        !trimString(referral.reason, 1000) ||
        !referredCode))
  ) {
    return res.status(400).json({
      success: false,
      message:
        validationError ||
        completionError ||
        (!isValidRecordId(reference)
          ? 'Visit reference is invalid.'
          : !diagnosis
            ? 'Enter a diagnosis before completing the examination.'
            : !hmisDiagnosis
              ? 'Enter the HMIS diagnosis before completing the examination.'
              : 'Complete the referral department, reason, and referral code.'),
    });
  }

  try {
    const department = await getExaminationDepartment(req);
    const now = new Date();
    const { savedVisit, completedQueue } = await prisma.$transaction(async (tx) => {
      const visit = await getVisitByReference(tx, reference);
      if (!visit) {
        const error = new Error('Examination visit not found.');
        error.statusCode = 404;
        throw error;
      }
      const queue = await getInProgressExaminationQueue(tx, visit, department);
      if (!queue) {
        const error = new Error('Call this patient into consultation before completing the examination.');
        error.statusCode = 409;
        throw error;
      }
      const settings = await tx.$queryRaw`
        SELECT "enforce_uppercase_hmis_dx"
        FROM "card_room_settings"
        WHERE "id" = 1
      `;
      const examination = buildExaminationRecord(
        visit,
        body,
        req.user,
        settings[0]?.enforce_uppercase_hmis_dx !== false
      );
      const updatedVisit = await tx.clinicVisit.update({
        where: { id: visit.id },
        data: {
          diagnosis,
          examination,
          referred: Boolean(trimString(examination.referral?.department, 120)),
          status: body.disposition === 'Escalate to Emergency' ? 'Routed' : 'Completed',
        },
      });
      const updatedQueue = await tx.queue.update({
        where: { id: queue.id },
        data: {
          status: body.disposition === 'Escalate to Emergency' ? 'sent_to_examination' : 'completed',
          completedAt: now,
          clinicalCompletedAt: now,
          returnedFromRoom: 'Examination Room',
          handoverStatus: body.disposition === 'Escalate to Emergency' ? 'Sent to Room' : 'Pending Card Room Receipt',
          ...(body.disposition === 'Escalate to Emergency'
            ? { department: 'Emergency Room', priority: 'Emergency', isEmergency: true }
            : {}),
        },
      });
      await createReferralLogEntry({
        visit: updatedVisit,
        examinationData: examination,
        user: req.user,
        client: tx,
      });
      return { savedVisit: updatedVisit, completedQueue: updatedQueue };
    });

    await writeAuditEvent({
      req,
      action: 'EXAMINATION_SUBMITTED',
      entityType: 'clinic_visit',
      entityId: String(savedVisit.id),
      details: `Completed examination for visit ${savedVisit.visitId || savedVisit.patientId}.`,
    });
    const io = req.app?.get?.('io');
    io?.emit('clinic:queue-updated');
    io?.emit('consultation:updated', {
      visitId: String(savedVisit.id),
      queueId: String(completedQueue.id),
      patientId: String(savedVisit.patientId || ''),
    });
    io?.emit('consultation:completed', {
      visitId: String(savedVisit.id),
      queueId: String(completedQueue.id),
      patientId: String(savedVisit.patientId || ''),
      folderReady: true,
      patientCardReady: true,
    });
    io?.emit('folder:return-ready', {
      visitId: String(savedVisit.id),
      queueId: String(completedQueue.id),
      patientId: String(savedVisit.patientId || ''),
    });
    io?.emit('folder:ready-for-return', {
      visitId: String(savedVisit.id),
      queueId: String(completedQueue.id),
      patientId: String(savedVisit.patientId || ''),
    });
    if (body.disposition === 'Refer' || body.disposition === 'Escalate to Emergency') {
      io?.emit('patient:referred', {
        visitId: String(savedVisit.id),
        queueId: String(completedQueue.id),
        patientId: String(savedVisit.patientId || ''),
        destination: body.disposition === 'Escalate to Emergency'
          ? 'Emergency Room'
          : trimString(referral.department, 120),
      });
    }
    return res.status(200).json({
      success: true,
      message: 'Examination completed.',
      data: {
        visit: attachIdAliases(savedVisit),
        queue: attachIdAliases(completedQueue),
      },
    });
  } catch (error) {
    return sendControllerError(res, error, 'Unable to complete the examination.');
  }
};

export const submitPrescription = async (req, res) => {
  const reference = trimString(req.params?.visitId, 128);
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const prescriptions = getExaminationData(body, req.user).prescriptions;
  const prescriberSignature =
    typeof body.prescriberSignature === 'string' ? body.prescriberSignature.trim() : '';
  if (
    prescriberSignature &&
    (
      prescriberSignature.length > 150000
      || !/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(prescriberSignature)
    )
  ) {
    return res.status(400).json({
      success: false,
      message: 'Prescriber signature must be a valid PNG image smaller than 150 KB.',
    });
  }
  if (
    !isValidRecordId(reference) ||
    !Array.isArray(body.prescriptions) ||
    !prescriptions.length ||
    prescriptions.some((item) => !trimString(item.medicine, 300))
  ) {
    return res.status(400).json({
      success: false,
      message: !isValidRecordId(reference)
        ? 'Visit reference is invalid.'
        : 'Enter at least one valid medicine before submitting the prescription.',
    });
  }

  try {
    const department = await getExaminationDepartment(req);
    const savedVisit = await prisma.$transaction(async (tx) => {
      const visit = await getVisitByReference(tx, reference);
      if (!visit) {
        const error = new Error('Prescription visit not found.');
        error.statusCode = 404;
        throw error;
      }
      const queue = await getInProgressExaminationQueue(tx, visit, department);
      if (!queue) {
        const error = new Error('Call this patient into consultation before submitting a prescription.');
        error.statusCode = 409;
        throw error;
      }

      const previous =
        visit.examination && typeof visit.examination === 'object' ? visit.examination : {};
      if (!hivTargetPopulationCodes.includes(previous.opd?.hivTargetCode)) {
        const error = new Error('Select a valid HIV target population category.');
        error.statusCode = 400;
        throw error;
      }
      if (
        previous.prescriptionStatus &&
        !['Pending', ''].includes(previous.prescriptionStatus)
      ) {
        const error = new Error('This prescription has already been processed and cannot be changed.');
        error.statusCode = 409;
        throw error;
      }
      const examinationData = getExaminationData(body, req.user);
      const prescriptionWorkflow = preservePrescriptionWorkflow(
        { ...visit, examination: previous },
        { ...examinationData, prescriptions },
        req.user
      );
      const now = new Date().toISOString();
      const updatedExamination = {
        ...previous,
        ...(typeof body.diagnosis === 'string'
          ? { diagnosis: trimString(body.diagnosis, 2000) }
          : {}),
        ...(typeof body.weight === 'string'
          ? {
              vitals: {
                ...(previous.vitals && typeof previous.vitals === 'object'
                  ? previous.vitals
                  : {}),
                weight: trimString(body.weight, 30),
              },
            }
          : {}),
        prescriptionPatientType:
          body.prescriptionPatientType === 'inpatient' ? 'inpatient' : 'outpatient',
        prescriptions: prescriptionWorkflow.prescriptions,
        prescriptionStatus: 'Pending',
        prescriber: {
          ...prescriptionWorkflow.prescriber,
          name: trimString(req.user?.name, 120),
          qualification: trimString(req.user?.qualification, 120),
          registration: trimString(
            req.user?.registrationNo || req.user?.registration || req.user?.licenseNumber,
            120
          ),
          signedAt: now,
          signatureDataUrl: prescriberSignature,
        },
        prescriptionEvaluatedBy: '',
        prescriptionEvaluatedAt: null,
        prescriptionDispensedBy: '',
        prescriptionDispensedAt: null,
        prescriptionAllergyVerification: '',
        prescriptionAllergyReviewedBy: '',
        prescriptionAllergyReviewedAt: null,
      };
      return tx.clinicVisit.update({
        where: { id: visit.id },
        data: { examination: updatedExamination },
      });
    });

    await writeAuditEvent({
      req,
      action: 'EXAMINATION_PRESCRIPTION_SUBMITTED',
      entityType: 'clinic_visit',
      entityId: String(savedVisit.id),
      details: `Submitted a prescription for visit ${savedVisit.visitId || savedVisit.patientId}.`,
    });
    req.app?.get?.('io')?.emit('clinic:prescription-updated', {
      visitId: String(savedVisit.id),
    });
    req.app?.get?.('io')?.emit('prescription:sent', {
      visitId: String(savedVisit.id),
      patientId: String(savedVisit.patientId || ''),
      prescriptions: savedVisit.examination?.prescriptions || [],
    });
    return res.status(201).json({
      success: true,
      message: 'Prescription sent to the clinic dispensary workflow.',
      data: attachIdAliases(savedVisit),
    });
  } catch (error) {
    return sendControllerError(res, error, 'Unable to submit the prescription.');
  }
};

export const updateLabProcessingStatus = async (req, res) => {
  const reference = trimString(req.params?.visitId, 128);
  const action = trimString(req.body?.action, 40);
  const transitions = {
    'receive-request': {
      from: ['Pending'],
      to: 'Received',
      timestamp: 'labRequestReceivedAt',
      message: 'Laboratory request received.',
      auditAction: 'LAB_REQUEST_RECEIVED',
    },
    'collect-sample': {
      from: ['Pending', 'Received'],
      to: 'Sample Collected',
      timestamp: 'labSampleCollectedAt',
      message: 'Laboratory sample collected.',
      auditAction: 'LAB_SAMPLE_COLLECTED',
    },
    'start-processing': {
      from: ['Sample Collected'],
      to: 'In Progress',
      timestamp: 'labInProgressAt',
      message: 'Laboratory processing started.',
      auditAction: 'LAB_PROCESSING_STARTED',
    },
  };
  const transition = transitions[action];
  if (!isValidRecordId(reference) || !transition) {
    return res.status(400).json({ success: false, message: 'Choose a valid laboratory action.' });
  }

  try {
    const savedVisit = await prisma.$transaction(async (tx) => {
      const visit = await getVisitByReference(tx, reference);
      if (!visit) {
        const error = new Error('Laboratory visit not found.');
        error.statusCode = 404;
        throw error;
      }
      const examination =
        visit.examination && typeof visit.examination === 'object' ? visit.examination : {};
      const requests = Array.isArray(examination.labRequests) ? examination.labRequests : [];
      if (!requests.length) {
        const error = new Error('This visit has no laboratory requests to process.');
        error.statusCode = 409;
        throw error;
      }
      const currentStatus = examination.labStatus || 'Pending';
      if (!transition.from.includes(currentStatus)) {
        const error = new Error(
          `Laboratory request must be ${transition.from.join(' or ')} before this action.`
        );
        error.statusCode = 409;
        throw error;
      }
      const now = new Date().toISOString();
      const updatedExamination = {
        ...examination,
        labStatus: transition.to,
        [transition.timestamp]: now,
        ...(action === 'start-processing'
          ? {
              labTestedBy: trimString(req.user?.name, 120),
              labTechnicianSignature: trimString(req.user?.name, 120),
            }
          : {}),
        labRequests: requests.map((item) => ({ ...item, status: transition.to })),
      };
      return tx.clinicVisit.update({
        where: { id: visit.id },
        data: { examination: updatedExamination },
      });
    });

    await writeAuditEvent({
      req,
      action: transition.auditAction,
      entityType: 'clinic_visit',
      entityId: String(savedVisit.id),
      details: `${transition.message} Visit ${savedVisit.visitId || savedVisit.patientId}.`,
    });
    const io = req.app?.get?.('io');
    const payload = { visitId: String(savedVisit.id) };
    io?.emit('clinic:lab-updated', payload);
    io?.emit('lab:request:updated', payload);
    return res.status(200).json({
      success: true,
      message: transition.message,
      data: attachIdAliases(savedVisit),
    });
  } catch (error) {
    return sendControllerError(res, error, 'Unable to update laboratory processing status.');
  }
};

export const saveLabResults = async (req, res) => {
  const reference = trimString(req.params?.visitId, 128);
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  if (!isValidRecordId(reference) || !Array.isArray(body.results)) {
    return res.status(400).json({
      success: false,
      message: 'Provide a valid visit reference and laboratory results list.',
    });
  }
  const signatureInput = typeof body.technicianSignature === 'string'
    ? body.technicianSignature.trim()
    : '';
  if (
    signatureInput.startsWith('data:')
    && (
      signatureInput.length > 80000
      || !/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(signatureInput)
    )
  ) {
    return res.status(400).json({
      success: false,
      message: 'Laboratory technician signature must be a valid PNG image under 80 KB.',
    });
  }
  const technicianSignature = signatureInput.startsWith('data:image/png;base64,')
    ? signatureInput
    : trimString(signatureInput, 120);

  try {
    const savedVisit = await prisma.$transaction(async (tx) => {
      const visit = await getVisitByReference(tx, reference);
      if (!visit) {
        const error = new Error('Laboratory visit not found.');
        error.statusCode = 404;
        throw error;
      }
      const examination =
        visit.examination && typeof visit.examination === 'object' ? visit.examination : {};
      const requests = Array.isArray(examination.labRequests) ? examination.labRequests : [];
      if (
        !requests.length ||
        !['In Progress', 'Results Ready'].includes(examination.labStatus)
      ) {
        const error = new Error('Laboratory results can only be saved while processing is active.');
        error.statusCode = 409;
        throw error;
      }
      const testedBy = trimString(body.testedBy || req.user?.name || examination.labTestedBy, 120);
      const savedSignature = technicianSignature
        || trimString(examination.labTechnicianSignature, 120);
      if (!testedBy || !savedSignature) {
        const error = new Error('Provide Tested and a laboratory technician signature before submitting.');
        error.statusCode = 400;
        throw error;
      }

      const resultsByCode = new Map(
        body.results.map((result) => [
          trimString(result?.testCode, 300),
          result && typeof result === 'object' ? result : {},
        ])
      );
      const requestIdentities = new Set(
        requests.flatMap((request) => [
          trimString(request.testCode, 300),
          trimString(request.testName, 300),
        ].filter(Boolean))
      );
      const updatedRequests = requests.map((request) => {
        const identity = trimString(request.testCode || request.testName, 300);
        const result = resultsByCode.get(identity);
        if (!result || !trimString(result.result, 2000)) return request;
        return {
          ...request,
          result: trimString(result.result, 2000),
          unit: trimString(result.unit, 80),
          referenceRange: trimString(result.referenceRange, 120),
          flag: trimString(result.flag, 30),
          status: 'Results Ready',
          dateOfReport: trimString(body.dateOfReport, 40),
        };
      });
      const additionalResults = body.results
        .filter((result) => result && typeof result === 'object' && result.addedByLab === true)
        .filter((result) => (
          !requestIdentities.has(trimString(result.testCode, 300))
          && !requestIdentities.has(trimString(result.testName, 300))
        ))
        .map((result) => {
          const testCode = trimString(result.testCode, 300);
          const testName = trimString(result.testName, 300);
          const value = trimString(result.result, 2000);
          if (!testCode || !testName || !value) {
            const error = new Error('Provide a test name and result for each additional laboratory test.');
            error.statusCode = 400;
            throw error;
          }
          return {
            testCode,
            testName,
            category: trimString(result.category, 120),
            result: value,
            unit: trimString(result.unit, 80),
            referenceRange: trimString(result.referenceRange, 120),
            flag: trimString(result.flag, 30),
            orderedByClinician: false,
            addedByLab: true,
            status: 'Results Ready',
            dateOfReport: trimString(body.dateOfReport, 40),
          };
        });
      if (!updatedRequests.some((request) => trimString(request.result, 2000)) && !additionalResults.length) {
        const error = new Error('Enter at least one test result before submitting.');
        error.statusCode = 400;
        throw error;
      }
      const dateOfReport = trimString(body.dateOfReport, 40);
      if (dateOfReport && Number.isNaN(new Date(dateOfReport).getTime())) {
        const error = new Error('Date of report must be valid.');
        error.statusCode = 400;
        throw error;
      }
      const now = new Date().toISOString();
      const updatedExamination = {
        ...examination,
        labRequests: [...updatedRequests, ...additionalResults],
        labStatus: 'Results Ready',
        labResultReadyAt: now,
        labEnteredAt: now,
        labDateOfReport: dateOfReport || now.slice(0, 10),
        labTestedBy: testedBy,
        labTechnicianSignature: savedSignature,
        labApprovedByDraft: body.approvedBy !== undefined
          ? trimString(body.approvedBy, 120)
          : examination.labApprovedByDraft || '',
        labTechnicianNotes: trimString(body.technicianNotes, 1000),
      };
      return tx.clinicVisit.update({
        where: { id: visit.id },
        data: { examination: updatedExamination },
      });
    });

    await writeAuditEvent({
      req,
      action: 'LAB_RESULTS_SAVED',
      entityType: 'clinic_visit',
      entityId: String(savedVisit.id),
      details: `Saved laboratory results for visit ${savedVisit.visitId || savedVisit.patientId}.`,
    });
    const io = req.app?.get?.('io');
    const requestingRoom = savedVisit.emergency
      || /emergency/i.test(String(savedVisit.department || ''))
      ? 'Emergency Room'
      : 'Examination Room';
    const payload = {
      visitId: String(savedVisit.id),
      patientId: String(savedVisit.patientId || ''),
      requestingRoom,
    };
    io?.emit('clinic:lab-updated', payload);
    io?.emit('lab:request:updated', payload);
    io?.emit('lab:result:submitted', payload);
    io?.emit('lab:result-ready', payload);
    return res.status(200).json({
      success: true,
      message: 'Laboratory results saved.',
      data: attachIdAliases(savedVisit),
    });
  } catch (error) {
    return sendControllerError(res, error, 'Unable to save laboratory results.');
  }
};

export const approveLabResults = async (req, res) => {
  const reference = trimString(req.params?.visitId, 128);
  if (!isValidRecordId(reference)) {
    return res.status(400).json({ success: false, message: 'Visit reference is invalid.' });
  }

  try {
    const now = new Date().toISOString();
    const { savedVisit, returnedQueue } = await prisma.$transaction(async (tx) => {
      const visit = await getVisitByReference(tx, reference);
      if (!visit) {
        const error = new Error('Laboratory visit not found.');
        error.statusCode = 404;
        throw error;
      }
      const examination =
        visit.examination && typeof visit.examination === 'object' ? visit.examination : {};
      const requests = Array.isArray(examination.labRequests) ? examination.labRequests : [];
      if (!requests.length || examination.labStatus !== 'Results Ready') {
        const error = new Error('Only completed laboratory results can be approved.');
        error.statusCode = 409;
        throw error;
      }
      if (
        requests.some(
          (item) =>
            !trimString(item.result, 300) ||
            !['Results Ready', 'Reviewed'].includes(item.status)
        )
      ) {
        const error = new Error('Enter and save all laboratory results before approving them.');
        error.statusCode = 409;
        throw error;
      }
      const approvedExamination = {
        ...examination,
        labStatus: 'Reviewed',
        labReviewedAt: now,
        labApprovedBy: trimString(req.user?.name, 120),
        labApprovedByDraft: '',
        labApprovedAt: now,
        labRequests: requests.map((item) => ({ ...item, status: 'Reviewed' })),
      };
      const updatedVisit = await tx.clinicVisit.update({
        where: { id: visit.id },
        data: { examination: approvedExamination },
      });
      const queue = await returnVisitToExaminationQueue(
        req,
        updatedVisit,
        tx,
        { recordAudit: false }
      );
      return { savedVisit: updatedVisit, returnedQueue: queue };
    });

    await writeAuditEvent({
      req,
      action: 'LAB_RESULTS_APPROVED',
      entityType: 'clinic_visit',
      entityId: String(savedVisit.id),
      details: `Approved laboratory results for visit ${savedVisit.visitId || savedVisit.patientId}.`,
    });
    await writeAuditEvent({
      req,
      action: 'LAB_RESULTS_RETURNED_TO_EXAMINATION',
      entityType: 'queue',
      entityId: String(returnedQueue.id),
      details: `Approved laboratory results returned visit ${
        savedVisit.visitId || savedVisit.patientId
      } to the Examination queue.`,
    });
    const io = req.app?.get?.('io');
    const payload = {
      visitId: String(savedVisit.id),
      queueId: String(returnedQueue?.id || ''),
    };
    io?.emit('clinic:lab-updated', payload);
    io?.emit('lab:request:updated', payload);
    io?.emit('clinic:queue-updated');
    io?.emit('lab:result-ready', payload);
    return res.status(200).json({
      success: true,
      message: 'Laboratory results approved and returned to the Examination queue.',
      data: {
        visit: attachIdAliases(savedVisit),
        queue: returnedQueue,
      },
    });
  } catch (error) {
    return sendControllerError(res, error, 'Unable to approve laboratory results.');
  }
};

export {
  validateOpdFields,
  getExaminationData,
  preserveLabWorkflow,
  preservePrescriptionWorkflow,
  returnVisitToExaminationQueue,
  createReferralLogEntry,
};
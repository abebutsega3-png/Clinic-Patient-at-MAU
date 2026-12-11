import prisma from '../db/db.js';
import { writeAuditEvent } from '../utils/auditLogger.js';
import { getPersistedLaboratorySettings } from '../services/laboratorySettings.js';

const clinicTimeZone = 'Africa/Addis_Ababa';
const completedStatuses = new Set(['Results Ready', 'Reviewed']);
const testResultFields = [
  'result',
  'unit',
  'referenceRange',
  'flag',
  'species',
  'stage',
  'parasiteCount',
  'slideId',
  'appearance',
  'consistency',
  'remark',
];

const labRegisterFieldsBySection = {
  parasitology: [
    'slideId',
    'hemoNegative',
    'hemoSpecies',
    'hemoStage',
    'hemoCount',
    'parasitologyOthers',
    'stoolAppearance',
    'stoolConsistency',
    'ovaParasites',
  ],
  urinalysis: ['urineMacroscopic', 'urineFindings', 'urineOthers'],
  hematology: ['wbc', 'hgb', 'hct', 'diffCount', 'esr', 'hematologyOthers'],
  bloodGlucoseRapid: ['fbsRbs', 'vdrlRpr', 'hcg', 'glucoseOthers'],
  serology: ['hPylori', 'hbsAg', 'serologyOthers'],
  bloodBank: ['bloodGroupRh', 'crossMatch', 'bloodBankOthers'],
  microbiology: ['widalWeilFelix', 'wetMount', 'microbiologyOthers', 'remark'],
  other: ['otherTests'],
};

const registrationSections = [
  {
    id: 'parasitology',
    name: 'PARASITOLOGY',
    aliases: ['parasitology', 'parasite', 'malaria', 'stool', 'ova', 'blood film', 'bf'],
  },
  {
    id: 'urinalysis',
    name: 'URINALYSIS',
    aliases: ['urinalysis', 'urine'],
  },
  {
    id: 'hematology',
    name: 'HEMATOLOGY',
    aliases: ['hematology', 'cbc', 'blood count', 'wbc', 'hgb', 'hct', 'diff', 'esr', 'platelet'],
  },
  {
    id: 'bloodGlucose',
    name: 'BLOOD GLUCOSE',
    aliases: ['fbs', 'rbs', 'blood glucose', 'blood chemistry', 'vdrl', 'rpr', 'hcg', 'pregnancy'],
  },
  {
    id: 'serology',
    name: 'SEROLOGY',
    aliases: ['serology', 'serum', 'h pylori', 'hpylori', 'hbs ag', 'hbsag', 'hepatitis', 'hiv', 'hcv', 'rf'],
  },
  {
    id: 'bloodBank',
    name: 'BLOOD BANK',
    aliases: ['blood bank', 'blood group', 'rh factor', 'cross match', 'crossmatch'],
  },
  {
    id: 'microbiology',
    name: 'MICROBIOLOGY',
    aliases: ['microbiology', 'bacteriology', 'widal', 'weil felix', 'wet mount', 'wet smear', 'afb', 'gram stain', 'koh'],
  },
  {
    id: 'other',
    name: 'OTHER / UNCLASSIFIED',
    aliases: [],
  },
];

const normalize = (value) => String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const trimString = (value, limit = 500) => (
  typeof value === 'string' ? value.trim().slice(0, limit) : ''
);
const isValidRecordId = (value) => (
  typeof value === 'string' && value.trim().length > 0 && value.trim().length <= 128
);

const sanitizeLabRegisterEntries = (value) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const safeEntries = {};
  Object.entries(labRegisterFieldsBySection).forEach(([sectionId, allowedFields]) => {
    const section = value[sectionId];
    if (!section || typeof section !== 'object' || Array.isArray(section)) return;
    const safeFields = {};
    allowedFields.forEach((field) => {
      if (typeof section[field] === 'string') safeFields[field] = section[field].slice(0, 2000);
    });
    if (Object.keys(safeFields).length) safeEntries[sectionId] = safeFields;
  });
  return safeEntries;
};

const dateKey = (value) => {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: clinicTimeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value: part }) => [type, part]));
  return `${values.year}-${values.month}-${values.day}`;
};

const isValidDateKey = (value) => (
  typeof value === 'string'
  && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && !Number.isNaN(new Date(`${value}T00:00:00+03:00`).getTime())
  && dateKey(new Date(`${value}T00:00:00+03:00`)) === value
);

const defaultDateRange = () => {
  const to = dateKey(new Date());
  const fromDate = new Date(`${to}T00:00:00+03:00`);
  fromDate.setUTCDate(fromDate.getUTCDate() - 29);
  return { from: dateKey(fromDate), to };
};

const requestedDateRange = (query = {}) => {
  const defaults = defaultDateRange();
  const from = trimString(query.from, 10) || defaults.from;
  const to = trimString(query.to, 10) || defaults.to;
  if (!isValidDateKey(from) || !isValidDateKey(to)) {
    const error = new Error('Provide valid from and to dates in YYYY-MM-DD format.');
    error.statusCode = 400;
    throw error;
  }
  if (to < from) {
    const error = new Error('The end date must be on or after the start date.');
    error.statusCode = 400;
    throw error;
  }
  const start = new Date(`${from}T00:00:00+03:00`);
  const end = new Date(`${to}T00:00:00+03:00`);
  end.setUTCDate(end.getUTCDate() + 1);
  return { from, to, start, end };
};

const errorResponse = (res, error, fallbackMessage) => {
  if (error?.code === 'P2034') {
    return res.status(409).json({
      success: false,
      message: 'The laboratory record changed during submission. Refresh and try again.',
    });
  }
  if (error?.statusCode) {
    return res.status(error.statusCode).json({ success: false, message: error.message });
  }
  console.error(fallbackMessage, error);
  return res.status(500).json({ success: false, message: fallbackMessage });
};

const examinationFor = (visit) => (
  visit?.examination && typeof visit.examination === 'object' && !Array.isArray(visit.examination)
    ? visit.examination
    : {}
);

const getVisitByReference = (client, reference) => client.clinicVisit.findFirst({
  where: { OR: [{ id: reference }, { visitId: reference }] },
});

const isLabStaff = (req) => [
  req.user?.activeRole,
  req.user?.role,
  ...(Array.isArray(req.user?.roles) ? req.user.roles : []),
  req.user?.position,
  req.user?.department,
].some((role) => String(role || '').toLowerCase().includes('lab'));

const getDepartmentScope = async (req) => {
  if (isLabStaff(req)) return '';
  const department = trimString(req.user?.department, 120);
  if (department) return department;
  const departments = await prisma.department.findMany({
    where: { status: 'Active' },
    select: { name: true },
    orderBy: { name: 'asc' },
  });
  return departments.find((item) => /examination/i.test(item.name || ''))?.name
    || 'Examination Room';
};

const roomForVisit = (visit) => (
  visit?.emergency || /emergency/i.test(String(visit?.department || ''))
    ? 'Emergency Room'
    : 'Examination Room'
);

export const applyLabAcknowledgement = (examination, acknowledgedAt, acknowledgedBy) => ({
  ...examinationFor({ examination }),
  labAcknowledgedAt: acknowledgedAt,
  labAcknowledgedBy: acknowledgedBy,
});

const acknowledgeCompletedLabResult = async (req, res, expectedRoom) => {
  const reference = trimString(req.params?.visitId, 128);
  if (!isValidRecordId(reference)) {
    return res.status(400).json({ success: false, message: 'Visit reference is invalid.' });
  }

  try {
    const acknowledgement = await prisma.$transaction(async (tx) => {
      const visit = await getVisitByReference(tx, reference);
      if (!visit) throw resultError('Laboratory visit not found.', 404);
      if (roomForVisit(visit) !== expectedRoom) {
        throw resultError(`This laboratory result was not sent to ${expectedRoom}.`, 403);
      }

      const examination = examinationFor(visit);
      const requests = Array.isArray(examination.labRequests) ? examination.labRequests : [];
      if (
        !completedStatuses.has(examination.labStatus)
        && !requests.some((request) => completedStatuses.has(request?.status))
      ) {
        throw resultError('Only completed laboratory results can be acknowledged.', 409);
      }
      if (!requests.some(hasResult)) {
        throw resultError('This laboratory result has no submitted test values to review.', 409);
      }

      if (examination.labAcknowledgedAt) {
        return {
          visit,
          acknowledgedAt: examination.labAcknowledgedAt,
          acknowledgedBy: examination.labAcknowledgedBy || '',
          alreadyAcknowledged: true,
        };
      }

      const acknowledgedAt = new Date().toISOString();
      const acknowledgedBy = trimString(req.user?.name || req.user?.username, 120);
      const updatedVisit = await tx.clinicVisit.update({
        where: { id: visit.id },
        data: {
          examination: applyLabAcknowledgement(examination, acknowledgedAt, acknowledgedBy),
        },
      });
      return { visit: updatedVisit, acknowledgedAt, acknowledgedBy, alreadyAcknowledged: false };
    }, { isolationLevel: 'Serializable' });

    if (acknowledgement.alreadyAcknowledged) {
      return res.status(200).json({
        success: true,
        message: 'Laboratory result was already acknowledged.',
        data: {
          visitId: String(acknowledgement.visit.id),
          labAcknowledgedAt: acknowledgement.acknowledgedAt,
          labAcknowledgedBy: acknowledgement.acknowledgedBy,
        },
      });
    }

    await writeAuditEvent({
      req,
      action: 'LAB_RESULT_ACKNOWLEDGED',
      entityType: 'clinic_visit',
      entityId: String(acknowledgement.visit.id),
      details: `Acknowledged a completed laboratory result received by ${expectedRoom}.`,
    });

    const payload = {
      visitId: String(acknowledgement.visit.id),
      patientId: String(acknowledgement.visit.patientId || ''),
      requestingRoom: expectedRoom,
      labAcknowledgedAt: acknowledgement.acknowledgedAt,
      labAcknowledgedBy: acknowledgement.acknowledgedBy,
    };
    const io = req.app?.get?.('io');
    io?.emit('lab:result:acknowledged', payload);
    io?.emit('clinic:lab-updated', payload);

    return res.status(200).json({
      success: true,
      message: 'Laboratory result acknowledged. Submitted test values remain unchanged.',
      data: {
        visitId: payload.visitId,
        labAcknowledgedAt: acknowledgement.acknowledgedAt,
        labAcknowledgedBy: acknowledgement.acknowledgedBy,
      },
    });
  } catch (error) {
    return errorResponse(res, error, 'Unable to acknowledge the laboratory result.');
  }
};

export const acknowledgeExaminationLabResult = (req, res) => (
  acknowledgeCompletedLabResult(req, res, 'Examination Room')
);

export const acknowledgeEmergencyLabResult = (req, res) => (
  acknowledgeCompletedLabResult(req, res, 'Emergency Room')
);

const testIdentityParts = (test) => [
  normalize(test?.testCode),
  normalize(test?.testName),
  normalize(test?.category),
].filter(Boolean);

const testMatchesAliases = (test, aliases) => {
  const identities = testIdentityParts(test);
  return aliases.some((alias) => {
    const key = normalize(alias);
    if (!key) return false;
    return identities.some((identity) => (
      identity === key
      || (key.length < 4 ? identity.startsWith(key) : identity.includes(key))
    ));
  });
};

export const classifyLaboratoryTest = (test) => {
  const priority = ['parasitology', 'bloodBank', 'bloodGlucose', 'urinalysis', 'microbiology', 'hematology', 'serology'];
  return priority
    .map((id) => registrationSections.find((section) => section.id === id))
    .find((section) => section && testMatchesAliases(test, section.aliases))
    ?.id || 'other';
};

const safeTest = (test) => {
  const safe = {
    testCode: trimString(test?.testCode, 300),
    testName: trimString(test?.testName, 300),
    category: trimString(test?.category, 120),
    status: trimString(test?.status, 40),
    priority: trimString(test?.priority, 30),
    orderedByClinician: test?.orderedByClinician !== false,
    addedByLab: test?.addedByLab === true,
  };
  testResultFields.forEach((field) => {
    const value = test?.[field];
    if (typeof value === 'string') safe[field] = value;
    else if (field === 'parasiteCount' && Number.isFinite(value)) safe[field] = value;
  });
  if (typeof test?.dateOfReport === 'string') safe.dateOfReport = test.dateOfReport;
  return safe;
};

const patientAddress = (patient) => (
  trimString(patient?.address, 500)
  || [
    patient?.region,
    patient?.town,
    patient?.woreda,
    patient?.kebele,
    patient?.dormBlock,
    patient?.houseNumber,
  ].map((part) => trimString(part, 100)).filter(Boolean).join(', ')
);

const shapeCompletedVisit = (visit, serialNo) => {
  const examination = examinationFor(visit);
  const patient = visit.patient || {};
  const requests = Array.isArray(examination.labRequests) ? examination.labRequests : [];
  const room = roomForVisit(visit);
  const remark = trimString(examination.labRemark || examination.labTechnicianNotes, 1000);
  const labStatus = completedStatuses.has(examination.labStatus)
    ? examination.labStatus
    : requests.find((request) => completedStatuses.has(request?.status))?.status;
  return {
    id: String(visit.id),
    _id: String(visit.id),
    visitId: visit.visitId || String(visit.id),
    patientId: String(visit.patientId || ''),
    patientName: patient.fullName || visit.patientName || 'Student',
    patientRecordId: {
      cardNumber: patient.cardNumber || visit.patientId || '',
      fullName: patient.fullName || visit.patientName || 'Student',
      age: patient.age ?? null,
      sex: patient.sex || '',
      phoneNumber: patient.phoneNumber || '',
      address: patientAddress(patient),
      region: patient.region || '',
      town: patient.town || '',
      woreda: patient.woreda || '',
      kebele: patient.kebele || '',
    },
    visitDate: visit.visitDate,
    department: room,
    emergency: room === 'Emergency Room',
    priority: visit.priority,
    registrationBook: {
      serialNo: examination.labSerialNo || examination.labSerialNumber || serialNo,
      dateOfTesting: examination.labResultReadyAt
        || examination.labEnteredAt
        || examination.labApprovedAt
        || visit.visitDate,
      patientIdCardNo: patient.cardNumber || visit.patientId || '',
      nameOfPatient: patient.fullName || visit.patientName || 'Student',
      opdWard: room,
      age: patient.age ?? null,
      sex: patient.sex || '',
      patientAddress: patientAddress(patient),
      remark,
      entries: sanitizeLabRegisterEntries(examination.labRegisterEntries),
    },
    examination: {
      labRequests: requests.map(safeTest),
      labRequestNumber: trimString(examination.labRequestNumber, 120),
      labStatus: trimString(labStatus, 40),
      labRequestedBy: trimString(examination.labRequestedBy, 120),
      labRequestedAt: examination.labRequestedAt || null,
      labTestedBy: trimString(examination.labTestedBy, 120),
      labTechnicianSignature: trimString(examination.labTechnicianSignature, 80000),
      labEnteredAt: examination.labEnteredAt || null,
      labTechnicianNotes: remark,
      labRemark: remark,
      labDateOfReport: examination.labDateOfReport || null,
      labResultReadyAt: examination.labResultReadyAt || null,
      labApprovedBy: trimString(examination.labApprovedBy || examination.labApprovedByDraft, 120),
      labReviewedAt: examination.labReviewedAt || null,
      labApprovedAt: examination.labApprovedAt || null,
      labSerialNo: examination.labSerialNo || examination.labSerialNumber || serialNo,
      labSlideId: trimString(examination.labSlideId || examination.labSlideID, 120),
    },
  };
};

const completedVisitWhere = (visit) => {
  const examination = examinationFor(visit);
  const requests = Array.isArray(examination.labRequests) ? examination.labRequests : [];
  const status = examination.labStatus || requests[0]?.status || '';
  return requests.length > 0 && (
    completedStatuses.has(status)
    || requests.some((request) => completedStatuses.has(request?.status))
  );
};

const loadVisitsForPeriod = async (req, range) => {
  const department = await getDepartmentScope(req);
  const visits = await prisma.clinicVisit.findMany({
    where: {
      visitDate: { gte: range.start, lt: range.end },
      ...(department ? { department } : {}),
    },
    orderBy: { visitDate: 'asc' },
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
          phoneNumber: true,
          address: true,
          region: true,
          town: true,
          woreda: true,
          kebele: true,
          dormBlock: true,
          houseNumber: true,
        },
      },
    },
  });
  return visits.filter(completedVisitWhere);
};

const resultError = (message, statusCode = 400) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

export const validateLabRegisterEntries = (body) => {
  if (!body || typeof body !== 'object' || Array.isArray(body) || !Array.isArray(body.entries)) {
    throw resultError('Provide register entries to save.');
  }
  if (!body.entries.length || body.entries.length > 500) {
    throw resultError('Provide between 1 and 500 register entries per save.');
  }

  const seen = new Set();
  return body.entries.map((entry) => {
    const visitId = trimString(entry?.visitId, 128);
    const sectionId = trimString(entry?.sectionId, 40);
    const allowedFields = labRegisterFieldsBySection[sectionId];
    if (!isValidRecordId(visitId)) throw resultError('A register entry has an invalid visit reference.');
    if (!allowedFields) throw resultError('A register entry has an unsupported laboratory section.');
    const identity = `${visitId}:${sectionId}`;
    if (seen.has(identity)) throw resultError('A section can only be saved once per visit in each request.');
    seen.add(identity);

    const fields = entry?.fields;
    if (!fields || typeof fields !== 'object' || Array.isArray(fields)) {
      throw resultError('Each register entry must contain section fields.');
    }
    const fieldEntries = Object.entries(fields);
    if (!fieldEntries.length || fieldEntries.length > allowedFields.length) {
      throw resultError('A register entry must contain valid fields for its section.');
    }

    const safeFields = {};
    fieldEntries.forEach(([field, value]) => {
      if (!allowedFields.includes(field)) {
        throw resultError(`The field "${field}" is not allowed in the ${sectionId} register section.`);
      }
      if (typeof value !== 'string' || value.length > 2000) {
        throw resultError('Register field values must be text no longer than 2,000 characters.');
      }
      safeFields[field] = value;
    });

    return { visitId, sectionId, fields: safeFields };
  });
};

const normalizedResultKey = (value) => normalize(value);

const validateSubmission = (body) => {
  if (!body || typeof body !== 'object' || Array.isArray(body) || !Array.isArray(body.results)) {
    throw resultError('Provide a list of laboratory results.');
  }
  if (body.results.length > 200) {
    throw resultError('A submission cannot contain more than 200 test results.');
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
    throw resultError('Laboratory technician signature must be a valid PNG image under 80 KB.');
  }
  const dateOfReport = trimString(body.dateOfReport, 40);
  if (dateOfReport && Number.isNaN(new Date(dateOfReport).getTime())) {
    throw resultError('Date of report must be valid.');
  }
  return {
    signature: signatureInput.startsWith('data:image/png;base64,')
      ? signatureInput
      : trimString(signatureInput, 120),
    testedBy: trimString(body.testedBy, 120),
    approvedBy: body.approvedBy !== undefined ? trimString(body.approvedBy, 120) : undefined,
    dateOfReport,
    remark: trimString(body.remark || body.technicianNotes, 1000),
    slideId: trimString(body.slideId, 120),
    results: body.results,
  };
};

const safeSubmittedFields = (result) => {
  const saved = {};
  testResultFields.forEach((field) => {
    const value = result?.[field];
    if (typeof value === 'string') saved[field] = trimString(value, field === 'result' ? 2000 : 500);
    else if (field === 'parasiteCount' && Number.isFinite(value) && value >= 0) saved[field] = value;
  });
  return saved;
};

const hasResult = (test) => Boolean(trimString(test?.result, 2000));

export const submitLabResults = async (req, res) => {
  const reference = trimString(req.params?.visitId, 128);
  if (!isValidRecordId(reference)) {
    return res.status(400).json({ success: false, message: 'Visit reference is invalid.' });
  }

  let submission;
  try {
    submission = validateSubmission(req.body);
    const now = new Date();
    const nowIso = now.toISOString();
    const savedVisit = await prisma.$transaction(async (tx) => {
      const visit = await getVisitByReference(tx, reference);
      if (!visit) throw resultError('Laboratory visit not found.', 404);
      const examination = examinationFor(visit);
      const requests = Array.isArray(examination.labRequests) ? examination.labRequests : [];
      if (!requests.length || examination.labStatus !== 'In Progress') {
        throw resultError('Results can only be submitted once while laboratory processing is in progress.', 409);
      }

      const testedBy = submission.testedBy || trimString(req.user?.name, 120)
        || trimString(examination.labTestedBy, 120);
      const signature = submission.signature || trimString(examination.labTechnicianSignature, 80000);
      if (!testedBy || !signature) {
        throw resultError('Provide the tester name and laboratory technician signature before submitting.');
      }

      const requestIdentities = new Set(requests.flatMap((request) => [
        normalizedResultKey(request.testCode),
        normalizedResultKey(request.testName),
      ].filter(Boolean)));
      const submissionKeys = new Set();
      const matchedRequestKeys = new Set();
      const submittedResults = submission.results.filter((result) => (
        result && typeof result === 'object' && !Array.isArray(result)
      ));
      if (submittedResults.length !== submission.results.length) {
        throw resultError('Each result must be an object.');
      }

      submittedResults.forEach((result) => {
        const code = trimString(result.testCode, 300);
        const name = trimString(result.testName, 300);
        const key = normalizedResultKey(code || name);
        if (!key) throw resultError('Each result must identify a test by code or name.');
        const identities = [code, name].map(normalizedResultKey).filter(Boolean);
        if (identities.some((identity) => submissionKeys.has(identity))) {
          throw resultError('Duplicate test results are not allowed.');
        }
        identities.forEach((identity) => submissionKeys.add(identity));
        const identityExists = [code, name].some((identity) => (
          identity && requestIdentities.has(normalizedResultKey(identity))
        ));
        if (identityExists) {
          const matchingRequest = requests.find((request) => (
            [request.testCode, request.testName].some((identity) => (
              identity && identities.includes(normalizedResultKey(identity))
            ))
          ));
          const requestKey = normalizedResultKey(matchingRequest?.testCode || matchingRequest?.testName);
          if (requestKey && matchedRequestKeys.has(requestKey)) {
            throw resultError('A requested test can only have one submitted result.');
          }
          if (requestKey) matchedRequestKeys.add(requestKey);
        }
        if (hasResult(result) && !identityExists && result.addedByLab !== true) {
          throw resultError(`The test "${name || code}" was not requested for this visit.`);
        }
      });

      const resultsByIdentity = new Map();
      submittedResults.forEach((result) => {
        [result.testCode, result.testName].forEach((identity) => {
          const key = normalizedResultKey(identity);
          if (key) resultsByIdentity.set(key, result);
        });
      });

      const updatedRequests = requests.map((request) => {
        const match = resultsByIdentity.get(normalizedResultKey(request.testCode))
          || resultsByIdentity.get(normalizedResultKey(request.testName));
        if (!match || !hasResult(match)) return request;
        return {
          ...request,
          ...safeSubmittedFields(match),
          status: 'Results Ready',
          dateOfReport: submission.dateOfReport || nowIso.slice(0, 10),
        };
      });
      const additionalResults = submittedResults
        .filter((result) => result.addedByLab === true)
        .filter((result) => ![result.testCode, result.testName].some((identity) => (
          identity && requestIdentities.has(normalizedResultKey(identity))
        )))
        .map((result) => {
          const testCode = trimString(result.testCode, 300);
          const testName = trimString(result.testName, 300);
          if (!testCode || !testName || !hasResult(result)) {
            throw resultError('Each additional test needs a code, name, and result.');
          }
          return {
            testCode,
            testName,
            category: trimString(result.category, 120),
            ...safeSubmittedFields(result),
            orderedByClinician: false,
            addedByLab: true,
            status: 'Results Ready',
            dateOfReport: submission.dateOfReport || nowIso.slice(0, 10),
          };
        });
      if (![...updatedRequests, ...additionalResults].some(hasResult)) {
        throw resultError('Enter at least one test result before submitting.');
      }

      const updatedExamination = {
        ...examination,
        labRequests: [...updatedRequests, ...additionalResults],
        labStatus: 'Results Ready',
        labResultReadyAt: nowIso,
        labEnteredAt: nowIso,
        labDateOfReport: submission.dateOfReport || nowIso.slice(0, 10),
        ...(submission.slideId ? { labSlideId: submission.slideId } : {}),
        labTestedBy: testedBy,
        labTechnicianSignature: signature,
        labApprovedByDraft: submission.approvedBy !== undefined
          ? submission.approvedBy
          : examination.labApprovedByDraft || '',
        labRemark: submission.remark || examination.labRemark || '',
        labTechnicianNotes: submission.remark
          || examination.labTechnicianNotes
          || examination.labRemark
          || '',
      };
      return tx.clinicVisit.update({
        where: { id: visit.id },
        data: { examination: updatedExamination },
      });
    }, { isolationLevel: 'Serializable' });

    await writeAuditEvent({
      req,
      action: 'LAB_RESULTS_SUBMITTED',
      entityType: 'clinic_visit',
      entityId: String(savedVisit.id),
      details: 'Submitted laboratory results for a clinic visit.',
    });
    const room = roomForVisit(savedVisit);
    const payload = {
      visitId: String(savedVisit.id),
      patientId: String(savedVisit.patientId || ''),
      requestingRoom: room,
    };
    const io = req.app?.get?.('io');
    io?.emit('clinic:lab-updated', payload);
    io?.emit('lab:request:updated', payload);
    io?.emit('lab:result:submitted', payload);
    io?.emit('lab:result-ready', payload);
    return res.status(200).json({
      success: true,
      message: 'Laboratory results submitted. This completed logbook record is read-only.',
      data: {
        id: String(savedVisit.id),
        _id: String(savedVisit.id),
        visitId: savedVisit.visitId || String(savedVisit.id),
        examination: {
          labStatus: 'Results Ready',
          labRequests: Array.isArray(savedVisit.examination?.labRequests)
            ? savedVisit.examination.labRequests.map(safeTest)
            : [],
          labResultReadyAt: savedVisit.examination?.labResultReadyAt || nowIso,
        },
      },
    });
  } catch (error) {
    return errorResponse(res, error, 'Unable to submit laboratory results.');
  }
};

export const resendCompletedLabResults = async (req, res) => {
  const reference = trimString(req.params?.visitId, 128);
  if (!isValidRecordId(reference)) {
    return res.status(400).json({ success: false, message: 'Visit reference is invalid.' });
  }

  try {
    const settings = await getPersistedLaboratorySettings(prisma);
    if (!settings.allowResendingCompletedResults) {
      throw resultError('Resending completed laboratory results is disabled in Laboratory Settings.', 403);
    }

    const visit = await getVisitByReference(prisma, reference);
    if (!visit) throw resultError('Laboratory visit not found.', 404);

    const examination = examinationFor(visit);
    const requests = Array.isArray(examination.labRequests) ? examination.labRequests : [];
    if (
      !completedStatuses.has(examination.labStatus)
      || !requests.length
      || requests.some((request) => !hasResult(request))
    ) {
      throw resultError('Only complete, previously submitted laboratory results can be resent.', 409);
    }

    const io = req.app?.get?.('io');
    if (!io) throw resultError('Laboratory result delivery is temporarily unavailable.', 503);

    const payload = {
      visitId: String(visit.id),
      patientId: String(visit.patientId || ''),
      requestingRoom: roomForVisit(visit),
    };
    io.emit('clinic:lab-updated', payload);
    io.emit('lab:request:updated', payload);
    io.emit('lab:result-ready', payload);

    return res.status(200).json({
      success: true,
      message: `Previously submitted results resent to ${payload.requestingRoom}.`,
      data: { visitId: payload.visitId, requestingRoom: payload.requestingRoom },
    });
  } catch (error) {
    return errorResponse(res, error, 'Unable to resend completed laboratory results.');
  }
};

export const getCompletedLabLogbook = async (req, res) => {
  try {
    const range = requestedDateRange(req.query);
    const visits = await loadVisitsForPeriod(req, range);
    const data = visits.map((visit, index) => shapeCompletedVisit(visit, index + 1));
    return res.status(200).json({
      success: true,
      count: data.length,
      period: { from: range.from, to: range.to },
      data,
    });
  } catch (error) {
    return errorResponse(res, error, 'Unable to load completed laboratory logbook records.');
  }
};

export const getAggregatedLabReport = async (req, res) => {
  try {
    const range = requestedDateRange(req.query);
    const visits = await loadVisitsForPeriod(req, range);
    const counts = new Map(registrationSections.map((section) => [section.id, {
      section: section.name,
      examinationRoom: 0,
      emergencyRoom: 0,
      total: 0,
    }]));
    counts.set('remark', {
      section: 'REMARK',
      examinationRoom: 0,
      emergencyRoom: 0,
      total: 0,
    });
    let totalTests = 0;
    let reportsByRoom = { examinationRoom: 0, emergencyRoom: 0 };

    visits.forEach((visit) => {
      const examination = examinationFor(visit);
      const room = roomForVisit(visit);
      const roomKey = room === 'Emergency Room' ? 'emergencyRoom' : 'examinationRoom';
      reportsByRoom[roomKey] += 1;
      const requests = Array.isArray(examination.labRequests) ? examination.labRequests : [];
      requests.forEach((test) => {
        const section = counts.get(classifyLaboratoryTest(test));
        if (!section) return;
        section[roomKey] += 1;
        section.total += 1;
        totalTests += 1;
      });
      if (trimString(examination.labRemark || examination.labTechnicianNotes, 1000)) {
        const remarkCount = counts.get('remark');
        remarkCount[roomKey] += 1;
        remarkCount.total += 1;
      }
    });

    const sections = [...counts.values()];
    const testSectionTotal = sections
      .filter((section) => section.section !== 'REMARK')
      .reduce((sum, section) => sum + section.total, 0);
    return res.status(200).json({
      success: true,
      data: {
        period: { from: range.from, to: range.to },
        totals: {
          completedReports: visits.length,
          tests: totalTests,
          examinationRoomReports: reportsByRoom.examinationRoom,
          emergencyRoomReports: reportsByRoom.emergencyRoom,
          sectionTestCount: testSectionTotal,
        },
        sections,
      },
    });
  } catch (error) {
    return errorResponse(res, error, 'Unable to build the laboratory registration report.');
  }
};

export const saveLabRegisterEntries = async (req, res) => {
  try {
    const settings = await getPersistedLaboratorySettings(prisma);
    if (!settings.allowManualRegisterSave) {
      throw resultError('Saving manual register entries is disabled in Laboratory Settings.', 403);
    }

    const entries = validateLabRegisterEntries(req.body);
    const savedEntries = await prisma.$transaction(async (tx) => {
      const saved = [];
      for (const entry of entries) {
        const visit = await getVisitByReference(tx, entry.visitId);
        if (!visit) throw resultError('Laboratory visit not found.', 404);
        if (!completedVisitWhere(visit)) {
          throw resultError('Manual register entries can only be saved for completed laboratory reports.', 409);
        }

        const examination = examinationFor(visit);
        const existingEntries = sanitizeLabRegisterEntries(examination.labRegisterEntries);
        const updatedEntries = {
          ...existingEntries,
          [entry.sectionId]: {
            ...(existingEntries[entry.sectionId] || {}),
            ...entry.fields,
          },
        };
        await tx.clinicVisit.update({
          where: { id: visit.id },
          data: {
            examination: {
              ...examination,
              labRegisterEntries: updatedEntries,
            },
          },
        });
        saved.push({
          visitId: String(visit.id),
          sectionId: entry.sectionId,
          fields: entry.fields,
        });
      }
      return saved;
    }, { isolationLevel: 'Serializable' });

    await writeAuditEvent({
      req,
      action: 'LAB_REGISTER_ENTRIES_SAVED',
      entityType: 'clinic_visit',
      details: 'Saved manual laboratory registration-book entries separately from submitted results.',
    });
    req.app?.get?.('io')?.emit('lab:register:updated', {
      visitIds: savedEntries.map((entry) => entry.visitId),
    });
    return res.status(200).json({
      success: true,
      message: 'Register entries saved.',
      data: { count: savedEntries.length, entries: savedEntries },
    });
  } catch (error) {
    return errorResponse(res, error, 'Unable to save laboratory registration-book entries.');
  }
};

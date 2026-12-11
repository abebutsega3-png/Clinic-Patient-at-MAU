import crypto from 'node:crypto';
import prisma from '../db/db.js';
import { writeAuditEvent } from '../utils/auditLogger.js';

const clinicTimeZone = 'Africa/Addis_Ababa';
const activeQueueStatuses = ['waiting', 'called', 'routed', 'sent_to_examination', 'in_progress'];
const activeQueueStatusSet = new Set(activeQueueStatuses);
const triagePriorities = ['Immediate', 'Very Urgent', 'Urgent', 'Standard', 'Non-Urgent'];
const patientCategories = ['Student', 'Staff', 'Other Authorized Patient'];

const isValidRecordId = (value) =>
  typeof value === 'string' && value.trim().length > 0 && value.trim().length <= 128;

const trim = (value, limit = 1000) =>
  typeof value === 'string' ? value.trim().slice(0, limit) : '';

const attachIdAliases = (record) => {
  if (!record || typeof record !== 'object') return record;
  const rawId = record.id ?? record._id;
  return rawId !== undefined ? { ...record, id: String(rawId), _id: String(rawId) } : record;
};

const isEmergencyDepartment = (department) => /^emergency/i.test(String(department || '').trim());

const clinicDateKey = (date = new Date()) => {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en', {
      timeZone: clinicTimeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
      .formatToParts(date)
      .map(({ type, value }) => [type, value])
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
};

const clinicDayBounds = (date = new Date()) => {
  const [year, month, day] = clinicDateKey(date).split('-').map(Number);
  const start = new Date(Date.UTC(year, month - 1, day) - 3 * 60 * 60 * 1000);
  return { start, end: new Date(start.getTime() + 24 * 60 * 60 * 1000) };
};

const nextSequence = async (key) => {
  const counter = await prisma.queueCounter.upsert({
    where: { key },
    create: { key, seq: 1 },
    update: { seq: { increment: 1 } },
  });
  return counter.seq;
};

const recordAudit = async (req, action, visit, details) => {
  try {
    await writeAuditEvent({
      req,
      action,
      details,
      entityType: 'ClinicVisit',
      entityId: String(visit?.id ?? visit?._id ?? ''),
    });
    return true;
  } catch (error) {
    console.error('Emergency care was saved, but its audit event could not be recorded:', error);
    return false;
  }
};

const pickPatientSummary = (patient) => {
  if (!patient) return null;
  const id = String(patient.id ?? patient._id ?? '');
  return {
    id,
    _id: id,
    patientId: patient.patientId || '',
    cardNumber: patient.cardNumber || '',
    fullName: patient.fullName || '',
    age: patient.age ?? null,
    sex: patient.sex || '',
    phoneNumber: patient.phoneNumber || '',
    patientCategory: patient.patientCategory || '',
    universityIdNumber: patient.universityIdNumber || '',
    allergies: Array.isArray(patient.allergies) ? patient.allergies : [],
    chronicConditions: Array.isArray(patient.chronicConditions) ? patient.chronicConditions : [],
  };
};

const hydrateVisitsWithPatients = async (visits) => {
  if (!Array.isArray(visits) || !visits.length) return [];
  const allPatients = await prisma.patient.findMany({
    select: {
      id: true,
      patientId: true,
      cardNumber: true,
      fullName: true,
      age: true,
      sex: true,
      phoneNumber: true,
      patientCategory: true,
      universityIdNumber: true,
      allergies: true,
      chronicConditions: true,
    },
  });
  const byId = new Map(allPatients.map((p) => [String(p.id), p]));
  const byPatientId = new Map(allPatients.filter((p) => p.patientId).map((p) => [p.patientId, p]));

  return visits.map((visit) => {
    const formatted = attachIdAliases(visit);
    const matched =
      (formatted.patientRecordId ? byId.get(String(formatted.patientRecordId)) : null) ||
      (formatted.patientId ? byPatientId.get(formatted.patientId) : null) ||
      null;
    return {
      ...formatted,
      patientRecordId: pickPatientSummary(matched),
    };
  });
};

const loadEmergencyVisit = async (visitId) => {
  const cleanId = trim(visitId, 128);
  if (!isValidRecordId(cleanId)) return null;
  const visit = await prisma.clinicVisit.findUnique({ where: { id: cleanId } });
  if (!visit || !visit.emergency || !isEmergencyDepartment(visit.department)) {
    return null;
  }
  return attachIdAliases(visit);
};

export const getEmergencyDashboard = async (req, res) => {
  try {
    const now = new Date();
    const { start, end } = clinicDayBounds(now);
    const clinicDate = clinicDateKey(now);

    const [todayEmergencyVisits, todayQueues] = await Promise.all([
      prisma.clinicVisit.findMany({
        where: {
          emergency: true,
          visitDate: { gte: start, lt: end },
        },
        select: {
          id: true,
          department: true,
          emergencyCare: true,
          emergencyResolved: true,
          referred: true,
          examination: true,
        },
      }),
      prisma.queue.findMany({
        where: { clinicDate },
        select: { id: true, department: true, status: true },
      }),
    ]);

    const erVisitsToday = todayEmergencyVisits.filter((v) => isEmergencyDepartment(v.department));
    const arrivalsToday = erVisitsToday.length;

    const activeQueue = todayQueues.filter(
      (q) => isEmergencyDepartment(q.department) && activeQueueStatusSet.has(q.status)
    ).length;

    let waitingForTriage = 0;
    let highPriority = 0;
    let referralsToday = 0;
    let pendingLabRequests = 0;
    const pendingLabStatuses = new Set(['Pending', 'Received', 'Sample Collected', 'In Progress']);

    for (const v of erVisitsToday) {
      const emCare = v.emergencyCare && typeof v.emergencyCare === 'object' ? v.emergencyCare : {};
      if (emCare.triagePriority === 'Pending') waitingForTriage += 1;
      if (
        ['Immediate', 'Very Urgent'].includes(emCare.triagePriority) &&
        !Boolean(v.emergencyResolved)
      ) {
        highPriority += 1;
      }
      if (Boolean(v.referred)) referralsToday += 1;

      const labRequests = Array.isArray(v.examination?.labRequests) ? v.examination.labRequests : [];
      pendingLabRequests += labRequests.filter((reqItem) =>
        pendingLabStatuses.has(reqItem?.status)
      ).length;
    }

    return res.status(200).json({
      success: true,
      data: {
        clinicDate,
        arrivalsToday,
        activeQueue,
        waitingForTriage,
        highPriority,
        referralsToday,
        pendingLabRequests,
      },
    });
  } catch (error) {
    console.error('Failed to load Emergency Room dashboard:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Unable to load Emergency Room dashboard data.' });
  }
};

export const getEmergencyQueue = async (req, res) => {
  try {
    const todayKey = clinicDateKey();
    const [queueRows, emergencyVisits, allPatients] = await Promise.all([
      prisma.queue.findMany({
        where: { clinicDate: todayKey },
        take: 200,
      }),
      prisma.clinicVisit.findMany({
        where: { emergency: true },
        select: {
          id: true,
          visitId: true,
          patientRecordId: true,
          patientId: true,
          patientName: true,
          visitDate: true,
          status: true,
          emergencyCare: true,
          examination: true,
          diagnosis: true,
          referred: true,
        },
      }),
      prisma.patient.findMany({
        select: {
          id: true,
          patientId: true,
          cardNumber: true,
          fullName: true,
          age: true,
          sex: true,
          phoneNumber: true,
          patientCategory: true,
          universityIdNumber: true,
          allergies: true,
          chronicConditions: true,
        },
      }),
    ]);

    const visitsById = new Map(emergencyVisits.map((v) => [String(v.id), attachIdAliases(v)]));
    const patientsById = new Map(allPatients.map((p) => [String(p.id), p]));
    const patientsByCode = new Map(allPatients.filter((p) => p.patientId).map((p) => [p.patientId, p]));

    const filteredQueue = queueRows
      .filter((q) => isEmergencyDepartment(q.department) && activeQueueStatusSet.has(q.status))
      .map((q) => {
        const formattedQ = attachIdAliases(q);
        const linkedVisit = formattedQ.visitId ? visitsById.get(String(formattedQ.visitId)) : null;
        if (!linkedVisit) return null;

        const matchedPatient =
          (linkedVisit.patientRecordId ? patientsById.get(String(linkedVisit.patientRecordId)) : null) ||
          (linkedVisit.patientId ? patientsByCode.get(linkedVisit.patientId) : null) ||
          null;

        const exam =
          linkedVisit.examination && typeof linkedVisit.examination === 'object'
            ? linkedVisit.examination
            : {};

        return {
          ...formattedQ,
          visitId: {
            ...linkedVisit,
            patientRecordId: pickPatientSummary(matchedPatient),
            examination: {
              chiefComplaint: exam.chiefComplaint || '',
            },
          },
          arrivalAt: linkedVisit.emergencyCare?.arrivalAt || formattedQ.arrivedAt,
        };
      })
      .filter(Boolean);

    const priorityOrder = { Emergency: 0, Urgent: 1, Normal: 2 };
    filteredQueue.sort(
      (left, right) =>
        Number(Boolean(right.isEmergency)) - Number(Boolean(left.isEmergency)) ||
        (priorityOrder[left.priority] ?? 2) - (priorityOrder[right.priority] ?? 2) ||
        new Date(left.arrivedAt || 0).getTime() - new Date(right.arrivedAt || 0).getTime()
    );

    return res.status(200).json({
      success: true,
      data: filteredQueue.slice(0, 100),
    });
  } catch (error) {
    console.error('Failed to load Emergency Room queue:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Unable to load the Emergency Room queue.' });
  }
};

export const getEmergencyLabResults = async (_req, res) => {
  try {
    const visits = await prisma.clinicVisit.findMany({
      where: { emergency: true },
      orderBy: { visitDate: 'desc' },
      take: 300,
      select: {
        id: true,
        visitId: true,
        patientId: true,
        patientName: true,
        visitDate: true,
        department: true,
        emergency: true,
        examination: true,
        patient: {
          select: {
            fullName: true,
            cardNumber: true,
            age: true,
            sex: true,
          },
        },
      },
    });

    const completedStatuses = new Set(['Results Ready', 'Reviewed', 'Approved', 'Completed']);
    const data = visits.flatMap((visit) => {
      const examination = visit.examination && typeof visit.examination === 'object'
        ? visit.examination
        : {};
      const tests = Array.isArray(examination.labRequests) ? examination.labRequests : [];
      const status = String(examination.labStatus || tests.find((test) => completedStatuses.has(test?.status))?.status || '');
      if (!completedStatuses.has(status) || !tests.some((test) => String(test?.result || '').trim())) {
        return [];
      }

      return [{
        visitId: String(visit.id),
        visitNumber: visit.visitId || String(visit.id),
        patientName: visit.patient?.fullName || visit.patientName || 'Patient',
        patientId: visit.patient?.cardNumber || visit.patientId || '',
        age: visit.patient?.age ?? null,
        sex: visit.patient?.sex || '',
        visitDate: visit.visitDate,
        requestingRoom: 'Emergency Room',
        requestNumber: examination.labRequestNumber || '',
        status,
        tests: tests.map((test) => ({
          testCode: test?.testCode || '',
          testName: test?.testName || test?.testCode || 'Laboratory test',
          category: test?.category || '',
          result: test?.result ?? '',
          unit: test?.unit || '',
          referenceRange: test?.referenceRange || '',
          flag: test?.flag || '',
          species: test?.species || '',
          stage: test?.stage || '',
          parasiteCount: test?.parasiteCount ?? '',
          remark: test?.remark || '',
        })),
        testedBy: examination.labTestedBy || '',
        technicianSignature: examination.labTechnicianSignature || '',
        dateOfReport: examination.labDateOfReport || examination.labResultReadyAt || null,
        approvedBy: examination.labApprovedBy || examination.labApprovedByDraft || '',
        technicianNotes: examination.labTechnicianNotes || '',
        acknowledgedAt: examination.labAcknowledgedAt || null,
        acknowledgedBy: examination.labAcknowledgedBy || '',
      }];
    });

    return res.status(200).json({ success: true, count: data.length, data });
  } catch (error) {
    console.error('Failed to load Emergency Room laboratory results:', error);
    return res.status(500).json({
      success: false,
      message: 'Unable to load completed Emergency Room laboratory results.',
    });
  }
};

export const getEmergencyHistory = async (req, res) => {
  try {
    const emergencyVisits = await prisma.clinicVisit.findMany({
      where: { emergency: true },
      take: 200,
      select: {
        id: true,
        visitId: true,
        patientId: true,
        patientName: true,
        patientRecordId: true,
        visitDate: true,
        department: true,
        status: true,
        priority: true,
        emergencyResolved: true,
        referred: true,
        emergencyCare: true,
        examination: true,
      },
    });

    const erVisits = emergencyVisits
      .filter((v) => isEmergencyDepartment(v.department))
      .sort((a, b) => {
        const aTime = new Date(a.emergencyCare?.arrivalAt || a.visitDate || 0).getTime();
        const bTime = new Date(b.emergencyCare?.arrivalAt || b.visitDate || 0).getTime();
        return bTime - aTime;
      })
      .slice(0, 100);

    const hydrated = await hydrateVisitsWithPatients(erVisits);
    const shaped = hydrated.map((v) => {
      const exam = v.examination && typeof v.examination === 'object' ? v.examination : {};
      return {
        ...v,
        examination: {
          chiefComplaint: exam.chiefComplaint || '',
          diagnosis: exam.diagnosis || '',
          referral: exam.referral || null,
        },
      };
    });

    return res.status(200).json({ success: true, data: shaped });
  } catch (error) {
    console.error('Failed to load Emergency Room history:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Unable to load Emergency Room history.' });
  }
};

export const registerEmergencyArrival = async (req, res) => {
  const input = req.body || {};
  const arrivalAt = new Date();
  const patientRef = trim(input.patientReference, 100);
  const newPatient = input.patient && typeof input.patient === 'object' ? input.patient : {};
  const fullName = trim(newPatient.fullName, 200);
  const patientCategory = trim(newPatient.patientCategory, 50);

  if (
    (!patientRef && (fullName.length < 2 || !patientCategories.includes(patientCategory))) ||
    (patientRef && patientRef.length < 2)
  ) {
    return res.status(400).json({
      success: false,
      message:
        'Select an existing patient ID or provide a patient name and category to register an emergency arrival.',
    });
  }

  let createdPatient = null;
  let visit = null;
  let queue = null;
  const currentUserId = String(req.user?.id ?? req.user?._id ?? '');

  try {
    let patient = null;
    if (patientRef) {
      if (isValidRecordId(patientRef)) {
        patient = await prisma.patient.findUnique({ where: { id: patientRef } });
      }
      if (!patient) {
        patient = await prisma.patient.findFirst({
          where: {
            OR: [
              { patientId: patientRef },
              { cardNumber: patientRef },
              { universityIdNumber: patientRef },
            ],
          },
        });
      }
      if (!patient) {
        return res
          .status(404)
          .json({ success: false, message: 'No patient was found for that ID.' });
      }
    } else {
      const year = Number(clinicDateKey(arrivalAt).slice(0, 4));
      const sequence = await nextSequence(`patient-${year}`);
      const suffix = String(sequence).padStart(6, '0');
      const dobValue = newPatient.dateOfBirth ? new Date(newPatient.dateOfBirth) : null;
      const validDob = dobValue && !Number.isNaN(dobValue.getTime()) ? dobValue : null;
      const parsedAge =
        newPatient.age !== '' &&
        newPatient.age !== undefined &&
        newPatient.age !== null &&
        Number.isInteger(Number(newPatient.age))
          ? Number(newPatient.age)
          : null;
      const uniId = trim(newPatient.universityIdNumber, 80);

      createdPatient = await prisma.patient.create({
        data: {
          patientId: `MAU-${year}-${suffix}`,
          cardNumber: `CARD-${year}-${suffix}`,
          fullName,
          patientType: 'New Patient',
          patientCategory,
          sex: ['Female', 'Male', 'Other'].includes(newPatient.sex) ? newPatient.sex : '',
          dateOfBirth: validDob,
          age: parsedAge,
          phoneNumber: trim(newPatient.phoneNumber, 30),
          emergencyContactName: trim(newPatient.emergencyContactName, 120),
          emergencyContactPhone: trim(newPatient.emergencyContactPhone, 30),
          ...(uniId ? { universityIdNumber: uniId } : {}),
          allergies: Array.isArray(newPatient.allergies)
            ? newPatient.allergies
                .map((value) => trim(value, 120))
                .filter(Boolean)
                .slice(0, 30)
            : [],
          ...(currentUserId ? { createdById: currentUserId, updatedById: currentUserId } : {}),
        },
      });
      patient = createdPatient;
    }

    const visitDateKey = clinicDateKey(arrivalAt).replaceAll('-', '');
    const visitSequence = await nextSequence(`visit-${visitDateKey}`);
    const visitId = `VIS-${visitDateKey}-${String(visitSequence).padStart(5, '0')}`;

    visit = await prisma.clinicVisit.create({
      data: {
        visitId,
        patientRecordId: String(patient.id),
        patientId: patient.patientId,
        patientName: patient.fullName,
        visitDate: arrivalAt,
        department: 'Emergency',
        visitType: 'Emergency Visit',
        priority: 'Emergency',
        status: 'Waiting',
        ...(currentUserId ? { registeredById: currentUserId } : {}),
        emergency: true,
        emergencyResolved: false,
        emergencyCare: {
          arrivalAt: arrivalAt.toISOString(),
          triagePriority: 'Pending',
          procedures: [],
        },
        examination: {
          chiefComplaint: trim(input.chiefComplaint, 1000),
          vitals: {},
          labRequests: [],
          prescriptions: [],
          prescriber: {},
        },
      },
    });

    const queueDate = clinicDateKey(arrivalAt);
    const queueSequence = await nextSequence(`department-queue-ER-${queueDate}`);
    queue = await prisma.queue.create({
      data: {
        patientId: patient.patientId,
        patientName: patient.fullName,
        visitId: String(visit.id),
        queueNumber: `ER-${String(queueSequence).padStart(3, '0')}`,
        clinicDate: queueDate,
        visitType: 'Emergency Visit',
        priority: 'Emergency',
        ...(currentUserId ? { createdById: currentUserId } : {}),
        department: 'Emergency Room',
        status: 'waiting',
        arrivedAt: arrivalAt,
        isEmergency: true,
        handoverStatus: 'With Room',
      },
    });

    const auditRecorded = await recordAudit(
      req,
      'EMERGENCY_ARRIVAL_REGISTERED',
      visit,
      'Registered an Emergency Room arrival without Card Room registration.'
    );

    return res.status(201).json({
      success: true,
      message: auditRecorded
        ? 'Emergency arrival recorded and prioritized for immediate triage.'
        : 'Emergency arrival recorded; its audit event could not be recorded.',
      data: {
        visit: attachIdAliases(visit),
        queue: attachIdAliases(queue),
        patient: { patientId: patient.patientId, fullName: patient.fullName },
      },
    });
  } catch (error) {
    if (queue?.id) {
      await prisma.queue
        .delete({ where: { id: queue.id } })
        .catch((cleanupError) =>
          console.error('Failed to clean up incomplete Emergency Room queue entry:', cleanupError)
        );
    }
    if (visit?.id) {
      await prisma.clinicVisit
        .delete({ where: { id: visit.id } })
        .catch((cleanupError) =>
          console.error('Failed to clean up incomplete Emergency Room visit:', cleanupError)
        );
    }
    if (createdPatient?.id) {
      await prisma.patient
        .delete({ where: { id: createdPatient.id } })
        .catch((cleanupError) =>
          console.error('Failed to clean up incomplete Emergency Room patient:', cleanupError)
        );
    }
    if (error?.code === 'P2002') {
      return res.status(409).json({
        success: false,
        message: 'A generated patient or visit ID already exists. Please retry the arrival.',
      });
    }
    console.error('Failed to register Emergency Room arrival:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Unable to save the Emergency Room arrival.' });
  }
};

export const updateEmergencyTriage = async (req, res) => {
  const {
    triagePriority,
    triageNotes,
    oxygenSaturation,
    consciousness,
    bloodPressure,
    temperature,
    pulse,
    respiratoryRate,
    weight,
  } = req.body || {};

  if (!triagePriorities.includes(triagePriority)) {
    return res
      .status(400)
      .json({ success: false, message: 'Select a valid triage priority.' });
  }

  const values = {
    bloodPressure,
    temperature,
    pulse,
    respiratoryRate,
    weight,
    oxygenSaturation,
  };
  if (
    Object.values(values).some(
      (value) => value !== undefined && (typeof value !== 'string' || value.length > 40)
    )
  ) {
    return res.status(400).json({
      success: false,
      message: 'Vital sign values must be text no longer than 40 characters.',
    });
  }

  try {
    const visit = await loadEmergencyVisit(req.params.visitId);
    if (!visit) {
      return res.status(404).json({ success: false, message: 'Emergency visit not found.' });
    }

    const currentUserId = String(req.user?.id ?? req.user?._id ?? '');
    const prevEmCare =
      visit.emergencyCare && typeof visit.emergencyCare === 'object' ? visit.emergencyCare : {};
    const prevExam =
      visit.examination && typeof visit.examination === 'object' ? visit.examination : {};
    const prevVitals =
      prevExam.vitals && typeof prevExam.vitals === 'object' ? prevExam.vitals : {};

    const updatedVisit = await prisma.clinicVisit.update({
      where: { id: visit.id },
      data: {
        emergencyCare: {
          ...prevEmCare,
          triagePriority,
          triageNotes: trim(triageNotes, 2000),
          oxygenSaturation: trim(oxygenSaturation, 40),
          consciousness: trim(consciousness, 100),
          triagedAt: new Date().toISOString(),
          triagedBy: currentUserId,
        },
        examination: {
          ...prevExam,
          vitals: {
            ...prevVitals,
            bloodPressure: trim(bloodPressure, 40),
            temperature: trim(temperature, 40),
            pulse: trim(pulse, 40),
            respiratoryRate: trim(respiratoryRate, 40),
            weight: trim(weight, 40),
          },
        },
      },
    });

    const queuePriority = ['Immediate', 'Very Urgent'].includes(triagePriority)
      ? 'Emergency'
      : triagePriority === 'Urgent'
        ? 'Urgent'
        : 'Normal';

    const visitQueues = await prisma.queue.findMany({
      where: { visitId: visit.id },
      select: { id: true, department: true, status: true },
    });
    const targetQueueIds = visitQueues
      .filter((q) => isEmergencyDepartment(q.department) && activeQueueStatusSet.has(q.status))
      .map((q) => q.id);

    if (targetQueueIds.length) {
      await prisma.queue.updateMany({
        where: { id: { in: targetQueueIds } },
        data: { priority: queuePriority, isEmergency: queuePriority === 'Emergency' },
      });
    }

    const auditRecorded = await recordAudit(
      req,
      'EMERGENCY_TRIAGE_RECORDED',
      updatedVisit,
      `Recorded ${triagePriority} triage and vital signs.`
    );

    return res.status(200).json({
      success: true,
      message: auditRecorded
        ? 'Triage and vital signs saved.'
        : 'Triage saved; its audit event could not be recorded.',
      data: attachIdAliases(updatedVisit),
    });
  } catch (error) {
    console.error('Failed to record Emergency Room triage:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Unable to save triage and vital signs.' });
  }
};

export const updateEmergencyExamination = async (req, res) => {
  const { chiefComplaint, history, findings, diagnosis, plan } = req.body || {};
  if (!trim(chiefComplaint, 1000) || !trim(findings, 4000)) {
    return res
      .status(400)
      .json({ success: false, message: 'Enter the chief complaint and examination findings.' });
  }

  try {
    const visit = await loadEmergencyVisit(req.params.visitId);
    if (!visit) {
      return res.status(404).json({ success: false, message: 'Emergency visit not found.' });
    }

    const prevExam =
      visit.examination && typeof visit.examination === 'object' ? visit.examination : {};
    const nextStatus =
      visit.status === 'Waiting' || visit.status === 'Called' ? 'In Service' : visit.status;

    const updatedVisit = await prisma.clinicVisit.update({
      where: { id: visit.id },
      data: {
        status: nextStatus,
        diagnosis: trim(diagnosis, 500),
        examination: {
          ...prevExam,
          chiefComplaint: trim(chiefComplaint, 1000),
          historyOfPresentIllness: trim(history, 4000),
          physicalExamination: trim(findings, 4000),
          doctorNotes: trim(plan, 4000),
        },
      },
    });

    const visitQueues = await prisma.queue.findMany({
      where: { visitId: visit.id },
      select: { id: true, department: true, status: true },
    });
    const targetQueueIds = visitQueues
      .filter(
        (q) =>
          isEmergencyDepartment(q.department) &&
          (q.status === 'waiting' || q.status === 'called')
      )
      .map((q) => q.id);

    if (targetQueueIds.length) {
      await prisma.queue.updateMany({
        where: { id: { in: targetQueueIds } },
        data: { status: 'in_progress', inProgressAt: new Date() },
      });
    }

    const auditRecorded = await recordAudit(
      req,
      'EMERGENCY_EXAMINATION_RECORDED',
      updatedVisit,
      'Recorded Emergency Room examination findings and plan.'
    );

    return res.status(200).json({
      success: true,
      message: auditRecorded
        ? 'Emergency examination saved.'
        : 'Examination saved; its audit event could not be recorded.',
      data: attachIdAliases(updatedVisit),
    });
  } catch (error) {
    console.error('Failed to save Emergency Room examination:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Unable to save the Emergency Room examination.' });
  }
};

export const updateEmergencyTreatment = async (req, res) => {
  const treatmentNotes = trim(req.body?.treatmentNotes, 4000);
  const disposition = trim(req.body?.disposition, 40) || 'Continue Monitoring';

  if (!treatmentNotes) {
    return res
      .status(400)
      .json({ success: false, message: 'Enter the treatment or stabilization provided.' });
  }
  if (!['Continue Monitoring', 'Discharge', 'Admit'].includes(disposition)) {
    return res
      .status(400)
      .json({ success: false, message: 'Select a valid emergency disposition.' });
  }

  try {
    const visit = await loadEmergencyVisit(req.params.visitId);
    if (!visit) {
      return res.status(404).json({ success: false, message: 'Emergency visit not found.' });
    }

    const prevEmCare =
      visit.emergencyCare && typeof visit.emergencyCare === 'object' ? visit.emergencyCare : {};
    const prevExam =
      visit.examination && typeof visit.examination === 'object' ? visit.examination : {};
    const isFinalDisposition = disposition !== 'Continue Monitoring';
    const completedAt = isFinalDisposition ? new Date() : null;

    const updatedVisit = await prisma.clinicVisit.update({
      where: { id: visit.id },
      data: {
        ...(isFinalDisposition ? { emergencyResolved: true, status: 'Completed' } : {}),
        emergencyCare: {
          ...prevEmCare,
          treatmentNotes,
        },
        examination: {
          ...prevExam,
          disposition: isFinalDisposition ? disposition : '',
        },
      },
    });

    if (isFinalDisposition) {
      const visitQueues = await prisma.queue.findMany({
        where: { visitId: visit.id },
        select: { id: true, department: true, status: true },
      });
      const targetQueueIds = visitQueues
        .filter((q) => isEmergencyDepartment(q.department) && activeQueueStatusSet.has(q.status))
        .map((q) => q.id);

      if (targetQueueIds.length) {
        await prisma.queue.updateMany({
          where: { id: { in: targetQueueIds } },
          data: {
            status: 'completed',
            completedAt,
            clinicalCompletedAt: completedAt,
            returnedFromRoom: 'Emergency Room',
            handoverStatus: 'Pending Card Room Receipt',
          },
        });
        req.app?.get?.('io')?.emit('incoming:updated', { visitId: String(updatedVisit.id) });
      }
    }

    const auditRecorded = await recordAudit(
      req,
      'EMERGENCY_TREATMENT_RECORDED',
      updatedVisit,
      'Recorded Emergency Room treatment or stabilization.'
    );

    return res.status(200).json({
      success: true,
      message: auditRecorded
        ? disposition === 'Continue Monitoring'
          ? 'Emergency treatment saved.'
          : `Emergency visit marked ${disposition.toLowerCase()}.`
        : 'Treatment saved; its audit event could not be recorded.',
      data: attachIdAliases(updatedVisit),
    });
  } catch (error) {
    console.error('Failed to save Emergency Room treatment:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Unable to save Emergency Room treatment.' });
  }
};

export const createEmergencyLabRequest = async (req, res) => {
  const testName = trim(req.body?.testName, 160);
  if (!testName) {
    return res.status(400).json({ success: false, message: 'Enter a laboratory test name.' });
  }

  try {
    const visit = await loadEmergencyVisit(req.params.visitId);
    if (!visit) {
      return res.status(404).json({ success: false, message: 'Emergency visit not found.' });
    }

    const prevExam =
      visit.examination && typeof visit.examination === 'object' ? visit.examination : {};
    const existingLabs = Array.isArray(prevExam.labRequests) ? prevExam.labRequests : [];
    const newLabId = crypto.randomUUID();

    const updatedVisit = await prisma.clinicVisit.update({
      where: { id: visit.id },
      data: {
        examination: {
          ...prevExam,
          labRequests: [
            ...existingLabs,
            {
              id: newLabId,
              _id: newLabId,
              testName,
              category: trim(req.body?.category, 100),
              priority: req.body?.priority === 'urgent' ? 'urgent' : 'normal',
              clinicalNote: trim(req.body?.clinicalNote, 1000),
              status: 'Pending',
            },
          ],
          labRequestedBy: req.user?.name || req.user?.username || '',
          labRequestedAt: new Date().toISOString(),
          labStatus: 'Pending',
        },
      },
    });

    const auditRecorded = await recordAudit(
      req,
      'EMERGENCY_LAB_REQUEST_CREATED',
      updatedVisit,
      'Created an Emergency Room laboratory request linked to the visit.'
    );
    req.app?.get?.('io')?.emit('lab:request:created', {
      visitId: String(updatedVisit.id),
      patientId: String(updatedVisit.patientId || ''),
      labRequests: updatedVisit.examination?.labRequests || [],
    });

    return res.status(201).json({
      success: true,
      message: auditRecorded
        ? 'Laboratory request sent to the clinic laboratory queue.'
        : 'Laboratory request saved; its audit event could not be recorded.',
      data: attachIdAliases(updatedVisit),
    });
  } catch (error) {
    console.error('Failed to create Emergency Room laboratory request:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Unable to create the laboratory request.' });
  }
};

export const createEmergencyPrescription = async (req, res) => {
  const medicine = trim(req.body?.medicine, 160);
  if (!medicine) {
    return res.status(400).json({ success: false, message: 'Enter a medication name.' });
  }

  try {
    const visit = await loadEmergencyVisit(req.params.visitId);
    if (!visit) {
      return res.status(404).json({ success: false, message: 'Emergency visit not found.' });
    }

    const prevExam =
      visit.examination && typeof visit.examination === 'object' ? visit.examination : {};
    const existingRx = Array.isArray(prevExam.prescriptions) ? prevExam.prescriptions : [];
    const prevPrescriber =
      prevExam.prescriber && typeof prevExam.prescriber === 'object' ? prevExam.prescriber : {};
    const newRxId = crypto.randomUUID();
    const cleanDose = trim(req.body?.dose, 100);

    const updatedVisit = await prisma.clinicVisit.update({
      where: { id: visit.id },
      data: {
        examination: {
          ...prevExam,
          prescriptions: [
            ...existingRx,
            {
              id: newRxId,
              _id: newRxId,
              medicine,
              strength: trim(req.body?.strength, 80),
              dose: cleanDose,
              dosage: cleanDose,
              frequency: trim(req.body?.frequency, 100),
              duration: trim(req.body?.duration, 100),
              quantity: trim(req.body?.quantity, 40),
              instructions: trim(req.body?.instructions, 1000),
            },
          ],
          prescriptionStatus: 'Pending',
          prescriber: {
            ...prevPrescriber,
            name: req.user?.name || req.user?.username || '',
            signedAt: new Date().toISOString(),
          },
        },
      },
    });

    const auditRecorded = await recordAudit(
      req,
      'EMERGENCY_PRESCRIPTION_CREATED',
      updatedVisit,
      'Created a medication prescription linked to the Emergency Room visit.'
    );

    return res.status(201).json({
      success: true,
      message: auditRecorded
        ? 'Prescription sent to the clinic dispensary workflow.'
        : 'Prescription saved; its audit event could not be recorded.',
      data: attachIdAliases(updatedVisit),
    });
  } catch (error) {
    console.error('Failed to create Emergency Room prescription:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Unable to create the prescription.' });
  }
};

export const createEmergencyProcedure = async (req, res) => {
  const type = trim(req.body?.type, 30);
  const name = trim(req.body?.name, 160);
  if (!['Injection', 'Dressing', 'Other'].includes(type) || !name) {
    return res
      .status(400)
      .json({ success: false, message: 'Choose a procedure type and enter its name.' });
  }

  try {
    const visit = await loadEmergencyVisit(req.params.visitId);
    if (!visit) {
      return res.status(404).json({ success: false, message: 'Emergency visit not found.' });
    }

    const orderedAt = new Date();
    const currentUserId = String(req.user?.id ?? req.user?._id ?? '');
    const prevEmCare =
      visit.emergencyCare && typeof visit.emergencyCare === 'object' ? visit.emergencyCare : {};
    const existingProcedures = Array.isArray(prevEmCare.procedures)
      ? prevEmCare.procedures
      : [];
    const newProcId = crypto.randomUUID();

    const updatedVisit = await prisma.clinicVisit.update({
      where: { id: visit.id },
      data: {
        emergencyCare: {
          ...prevEmCare,
          procedures: [
            ...existingProcedures,
            {
              id: newProcId,
              _id: newProcId,
              type,
              name,
              notes: trim(req.body?.notes, 1000),
              orderedAt: orderedAt.toISOString(),
              orderedBy: currentUserId,
            },
          ],
        },
      },
    });

    if (type === 'Injection' || type === 'Dressing') {
      const queueDate = clinicDateKey(orderedAt);
      const sequence = await nextSequence(`department-queue-ID-${queueDate}`);
      await prisma.queue.create({
        data: {
          patientId: visit.patientId,
          patientName: visit.patientName,
          visitId: String(visit.id),
          queueNumber: `ID-${String(sequence).padStart(3, '0')}`,
          clinicDate: queueDate,
          visitType: 'Emergency Visit',
          priority: visit.priority,
          ...(currentUserId ? { createdById: currentUserId } : {}),
          department: 'Injection and Dressing Room',
          status: 'waiting',
          arrivedAt: orderedAt,
          isEmergency: true,
        },
      });
    }

    const auditRecorded = await recordAudit(
      req,
      'EMERGENCY_PROCEDURE_ORDERED',
      updatedVisit,
      `Ordered an Emergency Room ${type.toLowerCase()} service.`
    );

    return res.status(201).json({
      success: true,
      message: auditRecorded
        ? `${type} order saved${
            type === 'Other' ? '.' : ' and sent to the Injection and Dressing Room queue.'
          }`
        : 'Procedure saved; its audit event could not be recorded.',
      data: attachIdAliases(updatedVisit),
    });
  } catch (error) {
    console.error('Failed to order Emergency Room procedure:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Unable to save the procedure order.' });
  }
};

export const createEmergencyReferral = async (req, res) => {
  const department = trim(req.body?.destination, 160);
  const reason = trim(req.body?.reason, 2000);
  if (!department || !reason) {
    return res
      .status(400)
      .json({ success: false, message: 'Enter the receiving hospital and referral reason.' });
  }

  try {
    const visit = await loadEmergencyVisit(req.params.visitId);
    if (!visit) {
      return res.status(404).json({ success: false, message: 'Emergency visit not found.' });
    }

    const referredAt = new Date();
    const prevExam =
      visit.examination && typeof visit.examination === 'object' ? visit.examination : {};

    const updatedVisit = await prisma.clinicVisit.update({
      where: { id: visit.id },
      data: {
        referred: true,
        emergencyResolved: true,
        status: 'Completed',
        examination: {
          ...prevExam,
          referral: {
            department,
            reason,
            referredBy: req.user?.name || req.user?.username || '',
            emergency: true,
            ambulanceDriver: trim(req.body?.transportContact, 120),
            takeOffTime: trim(req.body?.transferTime, 80),
            remark: trim(req.body?.documentation, 2000),
            referredAt: referredAt.toISOString(),
          },
        },
      },
    });

    const visitQueues = await prisma.queue.findMany({
      where: { visitId: visit.id },
      select: { id: true, department: true, status: true },
    });
    const targetQueueIds = visitQueues
      .filter((q) => isEmergencyDepartment(q.department) && activeQueueStatusSet.has(q.status))
      .map((q) => q.id);

    if (targetQueueIds.length) {
      await prisma.queue.updateMany({
        where: { id: { in: targetQueueIds } },
        data: {
          status: 'completed',
          completedAt: referredAt,
          clinicalCompletedAt: referredAt,
          returnedFromRoom: 'Emergency Room',
          handoverStatus: 'Pending Card Room Receipt',
        },
      });
      req.app?.get?.('io')?.emit('incoming:updated', { visitId: String(updatedVisit.id) });
    }

    const auditRecorded = await recordAudit(
      req,
      'EMERGENCY_REFERRAL_CREATED',
      updatedVisit,
      'Recorded external hospital referral and patient transfer documentation.'
    );

    return res.status(201).json({
      success: true,
      message: auditRecorded
        ? 'Referral and transfer documentation saved.'
        : 'Referral saved; its audit event could not be recorded.',
      data: attachIdAliases(updatedVisit),
    });
  } catch (error) {
    console.error('Failed to save Emergency Room referral:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Unable to save the Emergency Room referral.' });
  }
};
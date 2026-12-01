import prisma from '../db/db.js';

const clinicTimeZone = 'Africa/Addis_Ababa';

const isValidRecordId = (value) =>
  typeof value === 'string' && value.trim().length > 0 && value.trim().length <= 128;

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

const getDateRange = (value) => {
  const dateKey = value || getClinicDateKey();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
    return null;
  }
  const parsedDate = new Date(`${dateKey}T12:00:00Z`);
  if (Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== dateKey) {
    return null;
  }
  const start = new Date(`${dateKey}T00:00:00+03:00`);
  return { start, end: new Date(start.getTime() + 24 * 60 * 60 * 1000) };
};

const formatServiceDate = (value) =>
  new Intl.DateTimeFormat('en-GB', {
    timeZone: clinicTimeZone,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date(value));

const mapVisitToOpdRecord = (visit, patient = {}) => {
  const safePatient = patient && typeof patient === 'object' ? patient : {};
  const examination =
    visit.examination && typeof visit.examination === 'object' ? visit.examination : {};
  const opd = examination.opd && typeof examination.opd === 'object' ? examination.opd : {};
  const visitIdStr = String(visit.id ?? visit._id ?? '');
  const serviceDate = formatServiceDate(visit.visitDate);
  const address =
    safePatient.address ||
    [safePatient.dormBlock, safePatient.woreda, safePatient.kebele].filter(Boolean).join(', ');
  const rta = opd.rtaType || opd.accidentType;
  const visitType = String(visit.visitType || '').toLowerCase().startsWith('new')
    ? 'New'
    : 'Repeat';
  const patientType =
    String(examination.prescriptionPatientType || 'outpatient').toLowerCase() === 'inpatient'
      ? 'Inpatient'
      : 'Outpatient';

  return {
    id: visitIdStr,
    _id: visitIdStr,
    identification: safePatient.universityIdNumber || visit.patientId || '',
    mrn: safePatient.cardNumber || visit.patientId || '',
    patientName: safePatient.fullName || visit.patientName || '',
    diagnosis: visit.diagnosis || '',
    screening: `${opd.screenedForTb || opd.tbScreened ? 'Yes' : 'No'} · ${
      opd.tbScreeningResult || 'N/A'
    }`,
    serviceDate,
    ncodDiagnosis: examination.hmisDiagnosis || '',
    hivTbStatus: [
      `Offered: ${opd.hivTestOffered ? 'Yes' : 'No'}`,
      `Performed: ${opd.hivTestPerformed ? 'Yes' : 'No'}`,
      `Target: ${opd.hivTargetCode || opd.targetPopulation || '—'}`,
      `HIV: ${opd.hivTestResult || opd.hivResult || 'N/A'}`,
    ].join(' · '),
    visitType,
    patientType,
    testResults: `${opd.tbDiagnosticCode || '—'} / ${opd.tbResultCode || opd.tbResult || '—'}`,
    hivTestOffered: Boolean(opd.hivTestOffered),
    hivTestPerformed: Boolean(opd.hivTestPerformed),
    hivTargetCode: opd.hivTargetCode || opd.targetPopulation || '',
    hivTestResult: opd.hivTestResult || opd.hivResult || '',
    screenedForTb: Boolean(opd.screenedForTb || opd.tbScreened),
    tbScreeningResult: opd.tbScreeningResult || '',
    tbDiagnosticCode: opd.tbDiagnosticCode || '',
    tbResultCode: opd.tbResultCode || opd.tbResult || '',
    referredCode: opd.referredCode || '',
    age: safePatient.age ?? '',
    sex: safePatient.sex || '',
    roadTrafficAccident: rta && rta !== 'None' ? rta : 'No',
    referral:
      opd.referredCode ||
      (visit.referred || examination.referral?.department ? 'Yes' : 'No'),
    died: opd.died ? 'Yes' : 'No',
    address,
    date: serviceDate,
    doctorName: examination.examiner?.name || examination.prescriber?.name || '',
    doctorSignature: examination.examiner?.signedAt ? 'Signed electronically' : '',
  };
};

const attachPatientsToVisits = async (visits = []) => {
  if (!visits.length) return [];

  const patients = await prisma.patient.findMany({
    select: {
      id: true,
      patientId: true,
      cardNumber: true,
      fullName: true,
      age: true,
      sex: true,
      universityIdNumber: true,
      address: true,
      dormBlock: true,
      woreda: true,
      kebele: true,
    },
  });

  const byId = new Map(patients.map((p) => [String(p.id), p]));
  const byCode = new Map(patients.filter((p) => p.patientId).map((p) => [p.patientId, p]));

  return visits.map((visit) => {
    const patient =
      (visit.patientRecordId ? byId.get(String(visit.patientRecordId)) : null) ||
      (visit.patientId ? byCode.get(visit.patientId) : null) ||
      {};
    return mapVisitToOpdRecord(visit, patient);
  });
};

export const getOpdRegister = async (req, res) => {
  const range = getDateRange(String(req.query?.date || ''));
  if (!range) {
    return res.status(400).json({
      success: false,
      message: 'Enter the service date in YYYY-MM-DD format.',
    });
  }

  try {
    const visits = await prisma.clinicVisit.findMany({
      where: {
        status: 'Completed',
        visitDate: { gte: range.start, lt: range.end },
      },
      orderBy: { visitDate: 'asc' },
      take: 500,
    });

    const mapped = await attachPatientsToVisits(visits);
    const needle = String(req.query?.search || '').trim().slice(0, 120).toLowerCase();
    const data = needle
      ? mapped.filter((record) =>
          [record.identification, record.mrn, record.patientName, record.diagnosis].some(
            (value) => String(value || '').toLowerCase().includes(needle)
          )
        )
      : mapped;

    const summary = {
      totalPatients: data.length,
      newPatients: data.filter((record) => record.visitType === 'New').length,
      repeatPatients: data.filter((record) => record.visitType === 'Repeat').length,
      outpatientPatients: data.filter((record) => record.patientType === 'Outpatient').length,
      inpatientPatients: data.filter((record) => record.patientType === 'Inpatient').length,
      referralPatients: data.filter((record) => record.referral !== 'No').length,
    };

    return res.status(200).json({ success: true, summary, data });
  } catch (error) {
    console.error('Failed to load OPD register:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Unable to load the OPD register.' });
  }
};

export const syncOpdRegister = async (req, res) => {
  const visitId = typeof req.body?.visitId === 'string' ? req.body.visitId.trim() : '';
  if (!isValidRecordId(visitId)) {
    return res
      .status(400)
      .json({ success: false, message: 'Clinic visit reference is invalid.' });
  }

  try {
    const visit = await prisma.clinicVisit.findUnique({ where: { id: visitId } });
    if (!visit) {
      return res.status(404).json({ success: false, message: 'Clinic visit not found.' });
    }
    if (visit.status !== 'Completed') {
      return res.status(409).json({
        success: false,
        message: 'Complete the examination before syncing it to the OPD register.',
      });
    }

    const [mappedRecord] = await attachPatientsToVisits([visit]);
    const visitIdStr = String(visit.id ?? visit._id ?? '');
    req.app.get('io')?.emit('opd-register-updated', { visitId: visitIdStr });

    return res.status(200).json({
      success: true,
      message: 'Completed visit synchronized with the OPD register.',
      data: mappedRecord,
    });
  } catch (error) {
    console.error('Failed to sync visit with OPD register:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Unable to sync the visit with the OPD register.' });
  }
};
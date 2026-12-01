import prisma from '../db/db.js';
import { notifyClinicHeads } from '../utils/clinicHeadAlert.js';

const reportTypes = ['All', 'Outpatient', 'Inpatient', 'Referral Log Book'];
const datePattern = /^\d{4}-\d{2}-\d{2}$/;

const attachIdAliases = (record) => {
  if (!record || typeof record !== 'object') return record;
  const rawId = record.id ?? record._id;
  return rawId !== undefined ? { ...record, id: String(rawId), _id: String(rawId) } : record;
};

const parseDateRange = (startDate, endDate) => {
  if (!startDate && !endDate) return { start: null, end: null };
  if (!datePattern.test(startDate || '') || !datePattern.test(endDate || '') || startDate > endDate) {
    return null;
  }

  const startCheck = new Date(`${startDate}T00:00:00.000Z`);
  const endCheck = new Date(`${endDate}T00:00:00.000Z`);
  if (
    Number.isNaN(startCheck.getTime()) ||
    Number.isNaN(endCheck.getTime()) ||
    startCheck.toISOString().slice(0, 10) !== startDate ||
    endCheck.toISOString().slice(0, 10) !== endDate
  ) {
    return null;
  }

  return {
    start: new Date(`${startDate}T00:00:00+03:00`),
    end: new Date(`${endDate}T23:59:59.999+03:00`),
  };
};

const getFilteredReportData = async ({ startDate = '', endDate = '', search = '' } = {}) => {
  const range = parseDateRange(startDate, endDate);
  if (!range) {
    return {
      error: 'Choose a valid date range with a start date before or equal to the end date.',
    };
  }

  const [completedVisits, logs, allPatients] = await Promise.all([
    prisma.clinicVisit.findMany({
      where: {
        status: 'Completed',
        ...(range.start ? { visitDate: { gte: range.start, lte: range.end } } : {}),
      },
      orderBy: { visitDate: 'desc' },
      take: 1000,
      select: {
        id: true,
        visitId: true,
        patientRecordId: true,
        patientId: true,
        patientName: true,
        visitDate: true,
        status: true,
        diagnosis: true,
        examination: true,
      },
    }),
    prisma.referralLog.findMany({
      where: range.start ? { date: { gte: range.start, lte: range.end } } : {},
      orderBy: [{ date: 'desc' }, { serialNo: 'desc' }],
      take: 1000,
    }),
    prisma.patient.findMany({
      select: {
        id: true,
        patientId: true,
        cardNumber: true,
        fullName: true,
        age: true,
        sex: true,
      },
    }),
  ]);

  const patientsById = new Map(allPatients.map((p) => [String(p.id), p]));
  const patientsByCode = new Map(
    allPatients.filter((p) => p.patientId).map((p) => [p.patientId, p])
  );

  const visitIdsFromLogs = [
    ...new Set(
      logs
        .map((l) => (l.examinationVisitId ? String(l.examinationVisitId).trim() : ''))
        .filter(Boolean)
    ),
  ];

  const extraVisits = visitIdsFromLogs.length
    ? await prisma.clinicVisit.findMany({
        where: { id: { in: visitIdsFromLogs } },
        select: {
          id: true,
          patientRecordId: true,
          patientId: true,
          patientName: true,
          diagnosis: true,
          examination: true,
        },
      })
    : [];

  const visitsById = new Map();
  for (const v of completedVisits) {
    visitsById.set(String(v.id), v);
  }
  for (const v of extraVisits) {
    if (!visitsById.has(String(v.id))) {
      visitsById.set(String(v.id), v);
    }
  }

  const needle = String(search || '').trim().toLowerCase();
  const matches = (values) =>
    !needle || values.some((value) => String(value || '').toLowerCase().includes(needle));

  const outpatientRecords = [];
  const inpatientRecords = [];

  for (const visit of completedVisits) {
    const patient =
      (visit.patientRecordId ? patientsById.get(String(visit.patientRecordId)) : null) ||
      (visit.patientId ? patientsByCode.get(visit.patientId) : null) ||
      {};
    const examination =
      visit.examination && typeof visit.examination === 'object' ? visit.examination : {};
    const diagnosis = visit.diagnosis || examination.hmisDiagnosis || '';
    const notes = [examination.doctorNotes, examination.chiefComplaint].filter(Boolean).join(' · ');
    const isInpatient =
      examination.disposition === 'Admit' || examination.prescriptionPatientType === 'inpatient';

    const common = {
      date: visit.visitDate || null,
      mrn: patient.cardNumber || visit.patientId || '—',
      patientName: patient.fullName || visit.patientName || '—',
      ageSex:
        [patient.age, patient.sex]
          .filter((value) => value !== null && value !== undefined && value !== '')
          .join(' / ') || '—',
      diagnosisNotes: [diagnosis, notes].filter(Boolean).join(' — ') || '—',
      status: visit.status || '—',
    };

    if (!matches([common.mrn, common.patientName, diagnosis, notes])) continue;

    if (isInpatient) {
      inpatientRecords.push({
        admissionDate: common.date,
        mrn: common.mrn,
        patientName: common.patientName,
        ageSex: common.ageSex,
        wardOrStatus:
          examination.disposition === 'Admit'
            ? 'Admitted · Ward not recorded'
            : `Inpatient · ${common.status}`,
        diagnosisNotes: common.diagnosisNotes,
      });
    } else {
      outpatientRecords.push(common);
    }
  }

  const referralRecords = logs
    .map((log) => {
      const visit = log.examinationVisitId
        ? visitsById.get(String(log.examinationVisitId)) || {}
        : {};
      const patient =
        (visit.patientRecordId ? patientsById.get(String(visit.patientRecordId)) : null) ||
        (visit.patientId ? patientsByCode.get(visit.patientId) : null) ||
        {};
      const exam =
        visit.examination && typeof visit.examination === 'object' ? visit.examination : {};
      const diagnosis =
        log.diseaseHmisClassification || visit.diagnosis || exam.hmisDiagnosis || '';
      const reason = exam.referral?.reason || log.remark || diagnosis;

      return {
        date: log.date || null,
        mrn: patient.cardNumber || log.patientCardNumber || visit.patientId || '—',
        patientName: patient.fullName || visit.patientName || '—',
        referredTo: exam.referral?.department || log.referredOrAmbulanceDriver || '—',
        reasonSummary: reason || '—',
        status: log.patientCondition || 'Recorded',
        diagnosis,
      };
    })
    .filter((record) =>
      matches([
        record.mrn,
        record.patientName,
        record.diagnosis,
        record.referredTo,
        record.reasonSummary,
      ])
    );

  return {
    data: {
      outpatientRecords,
      inpatientRecords,
      referralRecords,
      summary: {
        outpatient: outpatientRecords.length,
        inpatient: inpatientRecords.length,
        referralLogBook: referralRecords.length,
      },
    },
  };
};

export const getExaminationReports = async (req, res) => {
  const filters = {
    startDate: String(req.query?.startDate || ''),
    endDate: String(req.query?.endDate || ''),
    search: String(req.query?.search || '').trim().slice(0, 120),
  };

  try {
    const result = await getFilteredReportData(filters);
    if (result.error) {
      return res.status(400).json({ success: false, message: result.error });
    }
    return res.status(200).json({ success: true, data: result.data });
  } catch (error) {
    console.error('Failed to load Examination Reports:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Unable to load Examination Reports.' });
  }
};

export const sendExaminationReportToClinicHead = async (req, res) => {
  const reportType = String(req.body?.reportType || '');
  if (!reportTypes.includes(reportType)) {
    return res.status(400).json({
      success: false,
      message: 'Choose All, Outpatient, Inpatient, or Referral Log Book.',
    });
  }

  const filters = {
    startDate: String(req.body?.startDate || ''),
    endDate: String(req.body?.endDate || ''),
    search: String(req.body?.search || '').trim().slice(0, 120),
  };

  try {
    const result = await getFilteredReportData(filters);
    if (result.error) {
      return res.status(400).json({ success: false, message: result.error });
    }

    const { data } = result;
    const reportRecords =
      reportType === 'Outpatient'
        ? { outpatientRecords: data.outpatientRecords }
        : reportType === 'Inpatient'
          ? { inpatientRecords: data.inpatientRecords }
          : reportType === 'Referral Log Book'
            ? { referralRecords: data.referralRecords }
            : data;

    const reportDate = filters.endDate
      ? new Date(`${filters.endDate}T12:00:00+03:00`)
      : new Date();
    const actorId = String(req.user?.id ?? req.user?._id ?? '');
    const actorName = req.user?.name || req.user?.username || 'Examination Room';

    const createdReport = await prisma.clinicDepartmentReport.create({
      data: {
        reportType: `Examination Report · ${reportType}`,
        periodType:
          filters.startDate && filters.startDate !== filters.endDate ? 'weekly' : 'daily',
        reportDate,
        periodStart: filters.startDate ? new Date(`${filters.startDate}T00:00:00+03:00`) : null,
        periodEnd: filters.endDate
          ? new Date(`${filters.endDate}T23:59:59.999+03:00`)
          : null,
        department: String(req.user?.department || '').trim() || 'Examination Room',
        title: `Examination Report - ${reportType}`,
        content: `Report sent to Clinic Head. Outpatients: ${data.summary.outpatient}; Inpatients: ${data.summary.inpatient}; Referral Log Book entries: ${data.summary.referralLogBook}.`,
        patientsServed: data.summary.outpatient + data.summary.inpatient,
        completedServices:
          data.summary.outpatient + data.summary.inpatient + data.summary.referralLogBook,
        ...(actorId ? { submittedById: actorId } : {}),
        submittedAt: new Date(),
        status: 'submitted',
        deliveryStatus: 'SENT',
        reportFilters: filters,
        reportSummary: data.summary,
        reportRecords,
        reviewHistory: [
          {
            action: 'submitted',
            status: 'submitted',
            actorId,
            actorName,
            actedAt: new Date().toISOString(),
          },
        ],
      },
    });

    const report = attachIdAliases(createdReport);
    let warning = '';

    try {
      await notifyClinicHeads({
        batchId: `examination-report-submitted:${report.id}`,
        title: 'Examination report submitted',
        message: `${report.department} sent an Examination ${reportType} report.`,
        targetPath: '/clinic-head/department-reports',
        priority: 'high',
        notificationType: 'clinic_workflow',
      });
      req.app
        .get('io')
        ?.emit('clinic:department-report-submitted', { reportId: String(report.id) });
    } catch (notificationError) {
      console.error(
        'Examination report was saved, but Clinic Head notification failed:',
        notificationError
      );
      warning = 'The report was saved, but the Clinic Head notification could not be sent.';
    }

    return res.status(201).json({
      success: true,
      message: 'Report sent to the Clinic Head.',
      data: {
        id: report.id,
        _id: report.id,
        status: report.deliveryStatus,
        submittedAt: report.submittedAt,
      },
      ...(warning ? { warning } : {}),
    });
  } catch (error) {
    console.error('Failed to send Examination Report to Clinic Head:', error);
    return res.status(500).json({
      success: false,
      message: 'Unable to send the report to the Clinic Head.',
    });
  }
};
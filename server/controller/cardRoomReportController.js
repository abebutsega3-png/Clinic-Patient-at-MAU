import prisma from '../db/db.js';
import { notifyClinicHeads } from '../utils/clinicHeadAlert.js';
import {
  getDefaultCardRoomReportPreferences,
  loadCardRoomReportPreferences,
} from './cardRoomSettingsController.js';

const clinicTimeZone = 'Africa/Addis_Ababa';
const presets = ['today', 'week', 'month', 'three-months', 'six-months', 'year', 'custom'];

const trim = (value, limit = 120) =>
  typeof value === 'string' ? value.trim().slice(0, limit) : '';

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

const shiftDate = (date, days) => {
  const shifted = new Date(`${date}T12:00:00.000Z`);
  shifted.setUTCDate(shifted.getUTCDate() + days);
  return shifted.toISOString().slice(0, 10);
};

const validDate = (value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

const clinicBoundary = (date) => {
  const utcDate = new Date(`${date}T00:00:00.000Z`);
  utcDate.setUTCHours(utcDate.getUTCHours() - 3);
  return utcDate.toISOString().replace('T', ' ').slice(0, 23);
};

const getCardRoomReportPreferences = async () => {
  try {
    return await loadCardRoomReportPreferences();
  } catch (error) {
    console.error('Unable to load Card Room report preferences; standard defaults will be used:', error);
    return getDefaultCardRoomReportPreferences();
  }
};

const applyReportPreferences = (reportData, preferences) => {
  const records = reportData.records.filter((record) => (
    (record.record_type === 'Registration' && preferences.includeNewRegistrations)
    || (record.record_type === 'Returning Visit' && preferences.includeReturningVisits)
  ));
  const newRegistrations = preferences.includeNewRegistrations
    ? reportData.summary.newRegistrations
    : 0;
  const returningStudentVisits = preferences.includeReturningVisits
    ? reportData.summary.returningStudentVisits
    : 0;
  return {
    summary: {
      newRegistrations,
      returningStudentVisits,
      totalAttendance: newRegistrations + returningStudentVisits,
    },
    records,
  };
};

const getPeriod = (req) => {
  const rawPreset = trim(req.query?.preset, 20);
  const preset = rawPreset || (req.query?.from || req.query?.to ? 'custom' : 'month');
  if (!presets.includes(preset)) return { error: 'Select a valid report period.' };

  const today = clinicDateKey();
  let from;
  let to = today;
  if (preset === 'today') {
    from = today;
  } else if (preset === 'week') {
    const weekday = new Date(`${today}T12:00:00.000Z`).getUTCDay();
    from = shiftDate(today, -((weekday + 6) % 7));
  } else if (preset === 'month') {
    from = `${today.slice(0, 7)}-01`;
  } else if (preset === 'three-months' || preset === 'six-months' || preset === 'year') {
    const monthCount = preset === 'three-months' ? 3 : preset === 'six-months' ? 6 : 12;
    const firstMonth = new Date(`${today}T12:00:00.000Z`);
    firstMonth.setUTCDate(1);
    firstMonth.setUTCMonth(firstMonth.getUTCMonth() - monthCount + 1);
    from = firstMonth.toISOString().slice(0, 10);
  } else {
    from = trim(req.query?.from, 10);
    to = trim(req.query?.to, 10);
  }

  if (!validDate(from) || !validDate(to) || from > to || to > today) {
    return { error: 'Choose a valid date range that ends no later than today.' };
  }
  return { period: { from, to, preset } };
};

const reportQuery = async ({ period }) => {
  const start = clinicBoundary(period.from);
  const end = clinicBoundary(shiftDate(period.to, 1));

  return prisma.$queryRaw`
    WITH visit_rows AS (
      SELECT to_jsonb(v) AS data FROM "clinic_visits" AS v
    ),
    patient_rows AS (
      SELECT to_jsonb(p) AS data FROM "patients" AS p
    ),
    queue_rows AS (
      SELECT to_jsonb(q) AS data FROM "queues" AS q
    ),
    transfer_rows AS (
      SELECT to_jsonb(t) AS data FROM "examination_card_room_transfers" AS t
    ),
    patient_record_rows AS (
      SELECT to_jsonb(r) AS data FROM "patient_records" AS r
    ),
    visit_records AS (
      SELECT
        COALESCE(
          NULLIF(v.data->>'visitDate', '')::timestamp,
          NULLIF(q.data->>'arrivedAt', '')::timestamp
        ) AS visit_date,
        COALESCE(
          NULLIF(p.data->>'patientId', ''),
          NULLIF(p.data->>'patient_id', ''),
          NULLIF(p.data->>'cardNumber', ''),
          NULLIF(v.data->>'patientId', ''),
          NULLIF(v.data->>'patient_id', '')
        ) AS mrn,
        COALESCE(
          NULLIF(p.data->>'universityIdNumber', ''),
          NULLIF(p.data->>'student_id_no', ''),
          NULLIF(p.data->>'studentId', ''),
          NULLIF(p.data->>'patientId', ''),
          ''
        ) AS student_id_no,
        COALESCE(
          NULLIF(p.data->>'fullName', ''),
          NULLIF(concat_ws(' ', p.data->>'firstName', p.data->>'fatherName', p.data->>'grandfatherName'), ''),
          NULLIF(v.data->>'patientName', ''),
          ''
        ) AS full_name,
        COALESCE(NULLIF(p.data->>'sex', ''), NULLIF(p.data->>'gender', ''), '') AS sex,
        COALESCE(
          NULLIF(p.data->>'academicDepartment', ''),
          NULLIF(p.data->>'academic_department', ''),
          NULLIF(p.data->>'department', ''),
          ''
        ) AS department,
        CASE
          WHEN lower(COALESCE(v.data->>'visitType', v.data->>'visit_type', q.data->>'visitType', q.data->>'visit_type', '')) IN ('new', 'new visit')
            THEN 'New'
          WHEN lower(COALESCE(v.data->>'visitType', v.data->>'visit_type', q.data->>'visitType', q.data->>'visit_type', '')) LIKE 'follow%'
            OR lower(COALESCE(v.data->>'visitType', v.data->>'visit_type', q.data->>'visitType', q.data->>'visit_type', '')) = 'returning'
            THEN 'Returning'
          WHEN lower(COALESCE(p.data->>'patientType', p.data->>'patient_type', '')) LIKE 'new%'
            OR lower(COALESCE(p.data->>'patientType', p.data->>'patient_type', '')) = 'newpatient'
            THEN 'New'
          ELSE 'Returning'
        END AS visit_type,
        CASE
          WHEN lower(COALESCE(
            q.data->>'returned_from_room',
            q.data->>'returnedFromRoom',
            q.data->>'department',
            t.data->>'sourceRoom',
            v.data->>'department',
            ''
          )) LIKE '%emerg%'
            THEN 'Emergency Room'
          WHEN lower(COALESCE(
            q.data->>'returned_from_room',
            q.data->>'returnedFromRoom',
            q.data->>'department',
            t.data->>'sourceRoom',
            v.data->>'department',
            ''
          )) LIKE '%exam%'
            THEN 'Examination Room'
          ELSE COALESCE(
            NULLIF(q.data->>'returned_from_room', ''),
            NULLIF(q.data->>'returnedFromRoom', ''),
            NULLIF(q.data->>'department', ''),
            NULLIF(t.data->>'sourceRoom', ''),
            NULLIF(v.data->>'department', ''),
            ''
          )
        END AS room_name,
        COALESCE(
          NULLIF(p.data->>'id', ''),
          NULLIF(v.data->>'patientRecordId', ''),
          NULLIF(v.data->>'patient_record_id', ''),
          ''
        ) AS patient_record_id,
        'Visit'::text AS record_type
      FROM visit_rows AS v
      LEFT JOIN patient_rows AS p
        ON NULLIF(p.data->>'id', '') = NULLIF(COALESCE(v.data->>'patientRecordId', v.data->>'patient_record_id'), '')
        OR NULLIF(COALESCE(p.data->>'patientId', p.data->>'patient_id'), '') = NULLIF(COALESCE(v.data->>'patientId', v.data->>'patient_id'), '')
      LEFT JOIN LATERAL (
        SELECT q.data
        FROM queue_rows AS q
        WHERE NULLIF(COALESCE(q.data->>'visitId', q.data->>'visit_id'), '') = NULLIF(COALESCE(v.data->>'id', v.data->>'_id'), '')
        ORDER BY NULLIF(COALESCE(q.data->>'arrivedAt', q.data->>'arrived_at'), '')::timestamp DESC NULLS LAST
        LIMIT 1
      ) AS q ON TRUE
      LEFT JOIN LATERAL (
        SELECT t.data
        FROM transfer_rows AS t
        WHERE NULLIF(COALESCE(t.data->>'visitId', t.data->>'visit_id'), '') = NULLIF(COALESCE(v.data->>'id', v.data->>'_id'), '')
        ORDER BY NULLIF(COALESCE(t.data->>'sentAt', t.data->>'sent_at'), '')::timestamp DESC NULLS LAST
        LIMIT 1
      ) AS t ON TRUE
      WHERE lower(COALESCE(p.data->>'patientCategory', p.data->>'patient_category', '')) = 'student'
        AND COALESCE(
          NULLIF(v.data->>'visitDate', '')::timestamp,
          NULLIF(q.data->>'arrivedAt', '')::timestamp
        ) >= ${start}::timestamp
        AND COALESCE(
          NULLIF(v.data->>'visitDate', '')::timestamp,
          NULLIF(q.data->>'arrivedAt', '')::timestamp
        ) < ${end}::timestamp
    ),
    queue_only_records AS (
      SELECT
        NULLIF(COALESCE(q.data->>'arrivedAt', q.data->>'arrived_at'), '')::timestamp AS visit_date,
        COALESCE(NULLIF(p.data->>'patientId', ''), NULLIF(q.data->>'patientId', ''), NULLIF(q.data->>'patient_id', ''), '') AS mrn,
        COALESCE(NULLIF(p.data->>'universityIdNumber', ''), NULLIF(p.data->>'student_id_no', ''), NULLIF(p.data->>'patientId', ''), '') AS student_id_no,
        COALESCE(NULLIF(p.data->>'fullName', ''), NULLIF(q.data->>'patientName', ''), '') AS full_name,
        COALESCE(NULLIF(p.data->>'sex', ''), NULLIF(p.data->>'gender', ''), '') AS sex,
        COALESCE(NULLIF(p.data->>'academicDepartment', ''), NULLIF(p.data->>'academic_department', ''), NULLIF(p.data->>'department', ''), '') AS department,
        CASE
          WHEN lower(COALESCE(q.data->>'visitType', q.data->>'visit_type', '')) IN ('new', 'new visit')
            OR lower(COALESCE(p.data->>'patientType', p.data->>'patient_type', '')) LIKE 'new%'
            THEN 'New'
          ELSE 'Returning'
        END AS visit_type,
        CASE
          WHEN lower(COALESCE(q.data->>'returned_from_room', q.data->>'returnedFromRoom', q.data->>'department', '')) LIKE '%emerg%' THEN 'Emergency Room'
          WHEN lower(COALESCE(q.data->>'returned_from_room', q.data->>'returnedFromRoom', q.data->>'department', '')) LIKE '%exam%' THEN 'Examination Room'
          ELSE COALESCE(NULLIF(q.data->>'returned_from_room', ''), NULLIF(q.data->>'returnedFromRoom', ''), NULLIF(q.data->>'department', ''), '')
        END AS room_name,
        COALESCE(NULLIF(p.data->>'id', ''), '') AS patient_record_id,
        'Visit'::text AS record_type
      FROM queue_rows AS q
      LEFT JOIN patient_rows AS p
        ON NULLIF(COALESCE(p.data->>'patientId', p.data->>'patient_id'), '') = NULLIF(COALESCE(q.data->>'patientId', q.data->>'patient_id'), '')
        OR NULLIF(p.data->>'id', '') = NULLIF(COALESCE(q.data->>'patientId', q.data->>'patient_id'), '')
      WHERE lower(COALESCE(p.data->>'patientCategory', p.data->>'patient_category', '')) = 'student'
        AND NULLIF(COALESCE(q.data->>'arrivedAt', q.data->>'arrived_at'), '')::timestamp >= ${start}::timestamp
        AND NULLIF(COALESCE(q.data->>'arrivedAt', q.data->>'arrived_at'), '')::timestamp < ${end}::timestamp
        AND NOT EXISTS (
          SELECT 1 FROM visit_rows AS v
          WHERE NULLIF(COALESCE(v.data->>'id', v.data->>'_id'), '') =
            NULLIF(COALESCE(q.data->>'visitId', q.data->>'visit_id'), '')
        )
    ),
    legacy_records AS (
      SELECT
        NULLIF(COALESCE(r.data->>'createdAt', r.data->>'created_at'), '')::timestamp AS visit_date,
        COALESCE(NULLIF(p.data->>'patientId', ''), NULLIF(r.data->>'patientId', ''), '') AS mrn,
        COALESCE(NULLIF(p.data->>'universityIdNumber', ''), NULLIF(p.data->>'student_id_no', ''), NULLIF(p.data->>'patientId', ''), '') AS student_id_no,
        COALESCE(NULLIF(p.data->>'fullName', ''), NULLIF(r.data->>'patientName', ''), '') AS full_name,
        COALESCE(NULLIF(p.data->>'sex', ''), NULLIF(p.data->>'gender', ''), '') AS sex,
        COALESCE(NULLIF(p.data->>'academicDepartment', ''), NULLIF(p.data->>'academic_department', ''), NULLIF(p.data->>'department', ''), '') AS department,
        CASE
          WHEN lower(COALESCE(p.data->>'patientType', p.data->>'patient_type', '')) LIKE 'new%'
            OR lower(COALESCE(p.data->>'patientType', p.data->>'patient_type', '')) = 'newpatient'
            THEN 'New'
          ELSE 'Returning'
        END AS visit_type,
        CASE
          WHEN lower(COALESCE(r.data->>'department', '')) LIKE '%emerg%' THEN 'Emergency Room'
          WHEN lower(COALESCE(r.data->>'department', '')) LIKE '%exam%' THEN 'Examination Room'
          ELSE COALESCE(NULLIF(r.data->>'department', ''), '')
        END AS room_name,
        COALESCE(NULLIF(p.data->>'id', ''), '') AS patient_record_id,
        'Legacy'::text AS record_type
      FROM patient_record_rows AS r
      LEFT JOIN patient_rows AS p
        ON NULLIF(COALESCE(p.data->>'patientId', p.data->>'patient_id'), '') = NULLIF(COALESCE(r.data->>'patientId', r.data->>'patient_id'), '')
      WHERE lower(COALESCE(p.data->>'patientCategory', p.data->>'patient_category', '')) = 'student'
        AND NULLIF(COALESCE(r.data->>'createdAt', r.data->>'created_at'), '')::timestamp >= ${start}::timestamp
        AND NULLIF(COALESCE(r.data->>'createdAt', r.data->>'created_at'), '')::timestamp < ${end}::timestamp
    ),
    all_records AS (
      SELECT * FROM visit_records
      UNION ALL
      SELECT * FROM queue_only_records
      UNION ALL
      SELECT * FROM legacy_records
    )
    SELECT
      visit_date,
      mrn,
      student_id_no,
      full_name,
      sex,
      department,
      visit_type,
      room_name,
      patient_record_id,
      record_type
    FROM all_records
    ORDER BY visit_date ASC NULLS LAST, full_name ASC
  `;
};

const buildCardRoomReportData = async (period) => {
  const registrationStart = new Date(`${period.from}T00:00:00.000Z`);
  const registrationEnd = new Date(`${shiftDate(period.to, 1)}T00:00:00.000Z`);
  const [records, registrations] = await Promise.all([
    reportQuery({ period }),
    prisma.patient.findMany({
      where: {
        patientCategory: 'Student',
        dateOfRegistration: { gte: registrationStart, lt: registrationEnd },
      },
      select: {
        id: true,
        patientId: true,
        universityIdNumber: true,
        fullName: true,
        sex: true,
        academicDepartment: true,
        dateOfRegistration: true,
      },
      orderBy: [{ dateOfRegistration: 'asc' }, { id: 'asc' }],
    }),
  ]);

  const routedRoomByPatient = new Map();
  for (const record of records) {
    if (record.patient_record_id && trim(record.room_name) && !routedRoomByPatient.has(record.patient_record_id)) {
      routedRoomByPatient.set(record.patient_record_id, trim(record.room_name, 120));
    }
  }
  const registrationRows = registrations.map((patient) => ({
    visit_date: patient.dateOfRegistration,
    mrn: patient.patientId,
    student_id_no: patient.universityIdNumber || '',
    full_name: patient.fullName,
    sex: patient.sex || '',
    department: patient.academicDepartment || '',
    visit_type: 'New Registration',
    room_name: routedRoomByPatient.get(patient.id) || 'Not recorded',
    patient_record_id: patient.id,
    record_type: 'Registration',
  }));
  const returningVisitRows = records
    .filter((record) => record.visit_type === 'Returning')
    .map((record) => ({
      visit_date: record.visit_date,
      mrn: record.mrn,
      student_id_no: record.student_id_no,
      full_name: record.full_name,
      sex: record.sex,
      department: record.department,
      visit_type: 'Returning Visit',
      room_name: record.room_name || 'Not recorded',
      patient_record_id: record.patient_record_id,
      record_type: 'Returning Visit',
    }));
  const reportRecords = [...registrationRows, ...returningVisitRows].sort(
    (left, right) =>
      new Date(left.visit_date || 0).getTime() - new Date(right.visit_date || 0).getTime()
  );
  const returningStudentVisits = returningVisitRows.length;
  const summary = {
    newRegistrations: registrationRows.length,
    returningStudentVisits,
    totalAttendance: registrationRows.length + returningStudentVisits,
  };
  return { summary, records: reportRecords };
};

export const getCardRoomReportData = async (req, res) => {
  const periodResult = getPeriod(req);
  if (periodResult.error) {
    return res.status(400).json({ success: false, message: periodResult.error });
  }

  try {
    const activeRole = String(req.user?.activeRole || req.user?.role || '')
      .trim()
      .toLowerCase()
      .replace(/[_-]+/g, ' ')
      .replace(/\s+/g, ' ');
    const [reportData, preferenceResult] = await Promise.all([
      buildCardRoomReportData(periodResult.period),
      getCardRoomReportPreferences(),
    ]);
    const preferences = preferenceResult;
    const configuredReport = applyReportPreferences(reportData, preferences);
    return res.status(200).json({
      success: true,
      data: {
        period: periodResult.period,
        summary: configuredReport.summary,
        preferences,
        ...(activeRole === 'card chief' ? { records: configuredReport.records } : {}),
      },
    });
  } catch (error) {
    console.error('Failed to generate Card Room Report:', error);
    return res.status(500).json({ success: false, message: 'Unable to generate Card Room Report.' });
  }
};

export const submitCardRoomReportToClinicHead = async (req, res) => {
  const periodResult = getPeriod(req);
  if (periodResult.error) {
    return res.status(400).json({ success: false, message: periodResult.error });
  }

  try {
    const { from, to, preset } = periodResult.period;
    const [reportData, preferenceResult] = await Promise.all([
      buildCardRoomReportData(periodResult.period),
      getCardRoomReportPreferences(),
    ]);
    const preferences = preferenceResult;
    const { summary } = applyReportPreferences(reportData, preferences);
    const submittedAt = new Date();
    const actorId = String(req.user?.id ?? req.user?._id ?? '');
    const actorName = trim(req.user?.name || req.user?.username, 120) || 'Card Room';
    const periodType = preset === 'today'
      ? 'daily'
      : preset === 'week'
        ? 'weekly'
        : preset === 'month'
          ? 'monthly'
          : 'custom';
    const report = await prisma.clinicDepartmentReport.create({
      data: {
        reportType: 'Card Room Attendance Report',
        periodType,
        reportDate: new Date(`${to}T12:00:00+03:00`),
        periodStart: new Date(`${from}T00:00:00+03:00`),
        periodEnd: new Date(new Date(`${shiftDate(to, 1)}T00:00:00+03:00`).getTime() - 1),
        department: trim(req.user?.department, 120) || 'Card Room',
        title: `New Registration & Returning Visit Report · ${from} to ${to}`,
        content: `New registrations: ${summary.newRegistrations}; returning visits: ${summary.returningStudentVisits}; combined total: ${summary.totalAttendance}.`,
        patientsServed: summary.totalAttendance,
        completedServices: summary.totalAttendance,
        ...(actorId ? { submittedBy: actorId } : {}),
        submittedAt,
        status: 'submitted',
        deliveryStatus: 'SENT',
        reportFilters: { preset, from, to },
        reportSummary: summary,
        reportRecords: {},
        reviewHistory: [{
          action: 'submitted',
          status: 'submitted',
          actorId,
          actorName,
          actedAt: submittedAt.toISOString(),
        }],
      },
    });

    let warning = '';
    try {
      await notifyClinicHeads({
        batchId: `card-room-attendance-report-submitted:${report.id}`,
        title: 'Card Room attendance report submitted',
        message: `Card Room submitted its New Registration & Returning Visit Report for ${from} to ${to}.`,
        targetPath: '/clinic-head/department-reports',
        priority: 'normal',
        notificationType: 'clinic_workflow',
      });
      req.app?.get?.('io')?.emit('clinic:department-report-submitted', { reportId: String(report.id) });
    } catch (notificationError) {
      console.error('Card Room attendance report was saved, but Clinic Head notification failed:', notificationError);
      warning = 'The report was saved, but the Clinic Student Head notification could not be sent.';
    }

    return res.status(201).json({
      success: true,
      message: 'Report sent to the Clinic Student Head.',
      ...(warning ? { warning } : {}),
      data: {
        id: report.id,
        status: report.deliveryStatus,
        submittedAt: report.submittedAt,
      },
    });
  } catch (error) {
    console.error('Failed to submit Card Room attendance report to Clinic Head:', error);
    return res.status(500).json({
      success: false,
      message: 'Unable to send the report to the Clinic Student Head.',
    });
  }
};

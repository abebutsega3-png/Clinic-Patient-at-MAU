import prisma from '../db/db.js';
import { getActiveRolePermissions } from './cardRoomController.js';

const clinicTimeZone = 'Africa/Addis_Ababa';
const rooms = ['Examination Room', 'Emergency Room'];
const visitTypes = ['New', 'Returning'];
const handoverStatuses = [
  'Pending Card Room Receipt',
  'Received & Archived',
  'Discrepancy Reported',
];
const presets = ['today', 'week', 'month', 'custom'];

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
  } else {
    from = trim(req.query?.from, 10);
    to = trim(req.query?.to, 10);
  }

  if (!validDate(from) || !validDate(to) || from > to || to > today) {
    return { error: 'Choose a valid date range that ends no later than today.' };
  }
  return { period: { from, to, preset } };
};

const buildBreakdown = (records, field) => {
  const counts = new Map();
  for (const record of records) {
    const label = trim(record[field], 200).toLocaleUpperCase();
    if (label) counts.set(label, (counts.get(label) || 0) + 1);
  }
  return [...counts.entries()]
    .map(([label, count]) => ({ label, count }))
    .sort((left, right) => right.count - left.count || left.label.localeCompare(right.label));
};

const reportQuery = async ({ period, room, visitType, department, handoverStatus, canViewClinicalRecords }) => {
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
        NULLIF(COALESCE(p.data->>'age', p.data->>'age_years'), '')::integer AS age,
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
        CASE WHEN ${canViewClinicalRecords} THEN upper(COALESCE(
          NULLIF(v.data->'examination'->>'mainDx', ''),
          NULLIF(v.data->'examination'->>'main_dx', ''),
          NULLIF(v.data->'examination'->>'mainDiagnosis', ''),
          NULLIF(v.data->'examination'->>'diagnosis', ''),
          NULLIF(v.data->'emergencyCare'->>'mainDx', ''),
          NULLIF(v.data->'emergencyCare'->>'diagnosis', ''),
          NULLIF(v.data->>'diagnosis', ''),
          ''
        )) ELSE '' END AS main_dx,
        CASE WHEN ${canViewClinicalRecords} THEN upper(COALESCE(
          NULLIF(v.data->'examination'->>'hmisDx', ''),
          NULLIF(v.data->'examination'->>'hmis_dx', ''),
          NULLIF(v.data->'examination'->>'hmisDiagnosis', ''),
          NULLIF(v.data->'emergencyCare'->>'hmisDx', ''),
          NULLIF(v.data->'emergencyCare'->>'hmis_dx', ''),
          NULLIF(v.data->'emergencyCare'->>'hmisDiagnosis', ''),
          ''
        )) ELSE '' END AS hmis_dx,
        CASE
          WHEN COALESCE(q.data->>'handover_status', q.data->>'handoverStatus', t.data->>'handover_status', t.data->>'handoverStatus') = 'Discrepancy Reported'
            THEN 'Discrepancy Reported'
          WHEN COALESCE(q.data->>'handover_status', q.data->>'handoverStatus', t.data->>'handover_status', t.data->>'handoverStatus') = 'Received & Archived'
            OR q.data->>'status' = 'RECEIVED_BY_CARD_ROOM'
            OR t.data->>'status' = 'RECEIVED_BY_CARD_ROOM'
            THEN 'Received & Archived'
          WHEN COALESCE(q.data->>'handover_status', q.data->>'handoverStatus') IS NOT NULL
            THEN COALESCE(q.data->>'handover_status', q.data->>'handoverStatus')
          WHEN t.data IS NOT NULL THEN 'Pending Card Room Receipt'
          ELSE 'Not Applicable'
        END AS handover_status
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
        NULLIF(COALESCE(p.data->>'age', p.data->>'age_years'), '')::integer AS age,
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
        ''::text AS main_dx,
        ''::text AS hmis_dx,
        CASE
          WHEN COALESCE(q.data->>'handover_status', q.data->>'handoverStatus') = 'Discrepancy Reported' THEN 'Discrepancy Reported'
          WHEN COALESCE(q.data->>'handover_status', q.data->>'handoverStatus') = 'Received & Archived' THEN 'Received & Archived'
          WHEN COALESCE(q.data->>'handover_status', q.data->>'handoverStatus') IS NOT NULL THEN COALESCE(q.data->>'handover_status', q.data->>'handoverStatus')
          ELSE 'Not Applicable'
        END AS handover_status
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
        NULLIF(COALESCE(p.data->>'age', p.data->>'age_years'), '')::integer AS age,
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
        CASE WHEN ${canViewClinicalRecords} THEN upper(COALESCE(NULLIF(r.data->>'diagnosis', ''), '')) ELSE '' END AS main_dx,
        ''::text AS hmis_dx,
        'Recorded'::text AS handover_status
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
      age,
      department,
      visit_type,
      room_name,
      main_dx,
      hmis_dx,
      handover_status
    FROM all_records
    WHERE (${room} = 'all' OR room_name = ${room})
      AND (${visitType} = 'all' OR visit_type = ${visitType})
      AND (${department} = '' OR lower(department) = lower(${department}))
      AND (${handoverStatus} = 'all' OR handover_status = ${handoverStatus})
    ORDER BY visit_date ASC NULLS LAST, full_name ASC
  `;
};

export const getCardRoomReportData = async (req, res) => {
  const periodResult = getPeriod(req);
  if (periodResult.error) {
    return res.status(400).json({ success: false, message: periodResult.error });
  }

  const room = trim(req.query?.room, 60) || 'all';
  const visitType = trim(req.query?.visit_type, 20) || 'all';
  const department = trim(req.query?.department, 120);
  const handoverStatus = trim(req.query?.handover_status, 60) || 'all';
  if (
    (room !== 'all' && !rooms.includes(room)) ||
    (visitType !== 'all' && !visitTypes.includes(visitType)) ||
    (handoverStatus !== 'all' && !handoverStatuses.includes(handoverStatus))
  ) {
    return res.status(400).json({ success: false, message: 'One or more Card Room report filters are invalid.' });
  }

  try {
    const rolePermissions = await getActiveRolePermissions(req.user?.activeRole || req.user?.role);
    const canViewClinicalRecords = rolePermissions.includes('clinical_records:view');
    const [records, departments] = await Promise.all([
      reportQuery({
        period: periodResult.period,
        room,
        visitType,
        department,
        handoverStatus,
        canViewClinicalRecords,
      }),
      prisma.$queryRaw`
        SELECT DISTINCT department
        FROM (
          SELECT COALESCE(
            NULLIF(to_jsonb(p)->>'academicDepartment', ''),
            NULLIF(to_jsonb(p)->>'academic_department', ''),
            NULLIF(to_jsonb(p)->>'department', '')
          ) AS department
          FROM "patients" AS p
          WHERE lower(COALESCE(to_jsonb(p)->>'patientCategory', to_jsonb(p)->>'patient_category', '')) = 'student'
        ) AS student_departments
        WHERE department IS NOT NULL AND department <> ''
        ORDER BY department
      `,
    ]);

    const summary = {
      totalVisits: records.length,
      examinationRoomCount: records.filter((record) => record.room_name === 'Examination Room').length,
      emergencyRoomCount: records.filter((record) => record.room_name === 'Emergency Room').length,
      newStudentVisits: records.filter((record) => record.visit_type === 'New').length,
      returningStudentVisits: records.filter((record) => record.visit_type === 'Returning').length,
      receivedAndArchivedCount: records.filter((record) => record.handover_status === 'Received & Archived').length,
      pendingHandoverCount: records.filter((record) => record.handover_status === 'Pending Card Room Receipt').length,
      discrepancyCount: records.filter((record) => record.handover_status === 'Discrepancy Reported').length,
    };

    return res.status(200).json({
      success: true,
      data: {
        period: periodResult.period,
        summary,
        hmisBreakdown: buildBreakdown(records, 'hmis_dx'),
        mainDxBreakdown: buildBreakdown(records, 'main_dx'),
        departments: departments.map(({ department: name }) => name),
        records,
        clinicalRecordsRestricted: !canViewClinicalRecords,
      },
    });
  } catch (error) {
    console.error('Failed to generate Card Room Report:', error);
    return res.status(500).json({ success: false, message: 'Unable to generate Card Room Report.' });
  }
};

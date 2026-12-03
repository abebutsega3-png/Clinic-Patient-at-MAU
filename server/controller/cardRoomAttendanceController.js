import { Prisma } from '../generated/prisma/client.js';
import prisma from '../db/db.js';

const recordColumns = Prisma.sql`
  "id", "user_id", "staff_name", "staff_role", "unit_name",
  to_char("attendance_date", 'YYYY-MM-DD') AS "attendance_date",
  "status", "check_in_at", "check_out_at", "absence_reason", "created_at", "updated_at"
`;

const getStaffSnapshot = (user) => {
  const staffName = [user?.name, user?.username, user?.email]
    .map((value) => String(value ?? '').trim())
    .find(Boolean) || 'Card Room Staff';

  return {
    userId: String(user?.id ?? user?._id ?? ''),
    staffName: staffName.slice(0, 150),
    staffRole: String(user?.activeRole || user?.role || '').trim().slice(0, 100) || null,
    unitName: String(user?.unitName || user?.unit || user?.room || user?.department || 'Card Room')
      .trim()
      .slice(0, 100) || 'Card Room',
  };
};

const respondWithDatabaseError = (res, error, action) => {
  console.error(`Failed to ${action} Card Room attendance:`, error);
  return res.status(500).json({
    success: false,
    message: `Unable to ${action} attendance.`,
  });
};

const emitAttendanceUpdate = (req) => {
  const io = req.app?.get?.('io');
  if (!io) return;
  try {
    io.emit('cardRoomAttendance:updated');
  } catch (error) {
    console.error('Card Room attendance was saved, but the live update could not be emitted:', error);
  }
};

export const getMyCardRoomAttendance = async (req, res) => {
  const { userId } = getStaffSnapshot(req.user);
  if (!userId) {
    return res.status(401).json({ success: false, message: 'Authentication is required.' });
  }

  try {
    const [todayRows, history] = await Promise.all([
      prisma.$queryRaw`
        SELECT ${recordColumns}
        FROM "card_room_attendance"
        WHERE "user_id" = ${userId} AND "attendance_date" = CURRENT_DATE
        LIMIT 1
      `,
      prisma.$queryRaw`
        SELECT ${recordColumns}
        FROM "card_room_attendance"
        WHERE "user_id" = ${userId}
          AND "attendance_date" >= CURRENT_DATE - INTERVAL '29 days'
          AND "attendance_date" <= CURRENT_DATE
        ORDER BY "attendance_date" DESC
      `,
    ]);

    return res.status(200).json({
      success: true,
      data: { today: todayRows[0] || null, history },
    });
  } catch (error) {
    return respondWithDatabaseError(res, error, 'load');
  }
};

export const markCardRoomAttendancePresent = async (req, res) => {
  const { userId, staffName, staffRole, unitName } = getStaffSnapshot(req.user);
  if (!userId) {
    return res.status(401).json({ success: false, message: 'Authentication is required.' });
  }

  try {
    const rows = await prisma.$queryRaw`
      INSERT INTO "card_room_attendance"
        ("user_id", "staff_name", "staff_role", "unit_name", "attendance_date", "status", "check_in_at", "absence_reason")
      VALUES
        (${userId}, ${staffName}, ${staffRole}, ${unitName}, CURRENT_DATE, 'Present', CURRENT_TIMESTAMP, NULL)
      ON CONFLICT ("user_id", "attendance_date")
      DO UPDATE SET
        "staff_name" = EXCLUDED."staff_name",
        "staff_role" = EXCLUDED."staff_role",
        "unit_name" = EXCLUDED."unit_name",
        "status" = 'Present',
        "check_in_at" = COALESCE("card_room_attendance"."check_in_at", CURRENT_TIMESTAMP),
        "absence_reason" = NULL,
        "updated_at" = CURRENT_TIMESTAMP
      WHERE "card_room_attendance"."check_out_at" IS NULL
      RETURNING ${recordColumns}
    `;

    if (!rows.length) {
      return res.status(409).json({
        success: false,
        message: 'Attendance has already been checked out for today.',
      });
    }

    emitAttendanceUpdate(req);
    return res.status(200).json({ success: true, data: rows[0] });
  } catch (error) {
    return respondWithDatabaseError(res, error, 'check in');
  }
};

export const markCardRoomAttendanceCheckOut = async (req, res) => {
  const { userId, staffName, staffRole, unitName } = getStaffSnapshot(req.user);
  if (!userId) {
    return res.status(401).json({ success: false, message: 'Authentication is required.' });
  }

  try {
    const rows = await prisma.$queryRaw`
      INSERT INTO "card_room_attendance"
        ("user_id", "staff_name", "staff_role", "unit_name", "attendance_date", "status", "check_out_at")
      VALUES
        (${userId}, ${staffName}, ${staffRole}, ${unitName}, CURRENT_DATE, 'Present', CURRENT_TIMESTAMP)
      ON CONFLICT ("user_id", "attendance_date")
      DO UPDATE SET
        "check_out_at" = COALESCE("card_room_attendance"."check_out_at", CURRENT_TIMESTAMP),
        "updated_at" = CURRENT_TIMESTAMP
      WHERE "card_room_attendance"."status" = 'Present'
      RETURNING ${recordColumns}
    `;

    if (!rows.length) {
      return res.status(409).json({
        success: false,
        message: 'An absent record cannot be checked out. Mark Present first.',
      });
    }

    emitAttendanceUpdate(req);
    return res.status(200).json({ success: true, data: rows[0] });
  } catch (error) {
    return respondWithDatabaseError(res, error, 'check out');
  }
};

export const markCardRoomAttendanceAbsent = async (req, res) => {
  const { userId, staffName, staffRole, unitName } = getStaffSnapshot(req.user);
  const absenceReason = typeof req.body?.absence_reason === 'string'
    ? req.body.absence_reason.trim()
    : '';

  if (!userId) {
    return res.status(401).json({ success: false, message: 'Authentication is required.' });
  }
  if (!absenceReason) {
    return res.status(400).json({ success: false, message: 'An absence reason is required.' });
  }
  if (absenceReason.length > 1000) {
    return res.status(400).json({ success: false, message: 'The absence reason must be 1,000 characters or fewer.' });
  }

  try {
    const rows = await prisma.$queryRaw`
      INSERT INTO "card_room_attendance"
        ("user_id", "staff_name", "staff_role", "unit_name", "attendance_date", "status", "absence_reason")
      VALUES
        (${userId}, ${staffName}, ${staffRole}, ${unitName}, CURRENT_DATE, 'Absent', ${absenceReason})
      ON CONFLICT ("user_id", "attendance_date")
      DO UPDATE SET
        "staff_name" = EXCLUDED."staff_name",
        "staff_role" = EXCLUDED."staff_role",
        "unit_name" = EXCLUDED."unit_name",
        "status" = 'Absent',
        "check_in_at" = NULL,
        "check_out_at" = NULL,
        "absence_reason" = EXCLUDED."absence_reason",
        "updated_at" = CURRENT_TIMESTAMP
      WHERE "card_room_attendance"."check_in_at" IS NULL
      RETURNING ${recordColumns}
    `;

    if (!rows.length) {
      return res.status(409).json({
        success: false,
        message: 'Attendance is already checked in and cannot be changed to Absent.',
      });
    }

    emitAttendanceUpdate(req);
    return res.status(200).json({ success: true, data: rows[0] });
  } catch (error) {
    return respondWithDatabaseError(res, error, 'mark absent');
  }
};

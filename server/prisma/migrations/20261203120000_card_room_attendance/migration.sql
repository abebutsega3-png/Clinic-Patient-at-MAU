CREATE TABLE IF NOT EXISTS "card_room_attendance" (
  "id" SERIAL PRIMARY KEY,
  "user_id" TEXT NOT NULL,
  "staff_name" VARCHAR(150) NOT NULL,
  "staff_role" VARCHAR(100),
  "unit_name" VARCHAR(100) NOT NULL DEFAULT 'Card Room',
  "attendance_date" DATE NOT NULL DEFAULT CURRENT_DATE,
  "status" VARCHAR(20) NOT NULL DEFAULT 'Present',
  "check_in_at" TIMESTAMP(3),
  "check_out_at" TIMESTAMP(3),
  "absence_reason" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "card_room_attendance_status_check"
    CHECK ("status" IN ('Present', 'Absent')),
  CONSTRAINT "card_room_attendance_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "card_room_attendance_user_id_attendance_date_key"
    UNIQUE ("user_id", "attendance_date")
);

CREATE INDEX IF NOT EXISTS "card_room_attendance_attendance_date_idx"
  ON "card_room_attendance" ("attendance_date" DESC);

CREATE INDEX IF NOT EXISTS "card_room_attendance_status_date_idx"
  ON "card_room_attendance" ("status", "attendance_date" DESC);

CREATE TABLE IF NOT EXISTS "card_room_settings" (
  "id" INTEGER PRIMARY KEY DEFAULT 1,
  "mrn_prefix" VARCHAR(30) NOT NULL DEFAULT 'MAU-2026-',
  "exam_queue_prefix" VARCHAR(20) NOT NULL DEFAULT 'EXAM-',
  "emergency_queue_prefix" VARCHAR(20) NOT NULL DEFAULT 'EMER-',
  "reset_queue_daily" BOOLEAN NOT NULL DEFAULT TRUE,
  "default_routing_room" VARCHAR(50) NOT NULL DEFAULT 'Examination Room',
  "require_dx_before_archive" BOOLEAN NOT NULL DEFAULT TRUE,
  "enforce_uppercase_hmis_dx" BOOLEAN NOT NULL DEFAULT TRUE,
  "clinic_header_title" VARCHAR(180) NOT NULL DEFAULT 'MEKDELA AMBA UNIVERSITY — TULU AWULIYA CAMPUS STUDENT CLINIC',
  "unit_display_name" VARCHAR(80) NOT NULL DEFAULT 'Card Room',
  "print_layout_mode" VARCHAR(40) NOT NULL DEFAULT 'combined',
  "enable_realtime_sync" BOOLEAN NOT NULL DEFAULT TRUE,
  "delayed_folder_alert_hours" INTEGER NOT NULL DEFAULT 4,
  "compact_table_mode" BOOLEAN NOT NULL DEFAULT FALSE,
  "updated_by" VARCHAR(120),
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "card_room_settings_singleton_check" CHECK ("id" = 1),
  CONSTRAINT "card_room_settings_default_routing_room_check"
    CHECK ("default_routing_room" IN ('Examination Room', 'Emergency Room')),
  CONSTRAINT "card_room_settings_print_layout_mode_check"
    CHECK ("print_layout_mode" IN ('combined', 'separate')),
  CONSTRAINT "card_room_settings_delayed_folder_alert_hours_check"
    CHECK ("delayed_folder_alert_hours" >= 1)
);

INSERT INTO "card_room_settings" ("id")
VALUES (1)
ON CONFLICT ("id") DO NOTHING;

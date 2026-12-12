ALTER TABLE "card_room_settings"
  ADD COLUMN IF NOT EXISTS "individual_folder_form_label" VARCHAR(120) NOT NULL DEFAULT 'FMOH ver 02/02',
  ADD COLUMN IF NOT EXISTS "patient_card_form_label" VARCHAR(150) NOT NULL DEFAULT 'PATIENT CARD FMOH Ver 02/02 Federal',
  ADD COLUMN IF NOT EXISTS "enable_pending_folder_return_alerts" BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS "notify_exam_incoming_folders" BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS "notify_emergency_incoming_folders" BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS "enable_incoming_folder_notifications" BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS "incoming_folder_receipt_mode" VARCHAR(20) NOT NULL DEFAULT 'exam-er',
  ADD COLUMN IF NOT EXISTS "include_new_registrations" BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS "include_returning_visits" BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS "report_export_pdf_enabled" BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS "report_export_csv_enabled" BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS "default_report_period" VARCHAR(20) NOT NULL DEFAULT 'month',
  ADD COLUMN IF NOT EXISTS "default_report_export_format" VARCHAR(10) NOT NULL DEFAULT 'csv';

ALTER TABLE "card_room_settings"
  ALTER COLUMN "clinic_header_title" SET DEFAULT 'MAU Campus Student Clinic',
  ALTER COLUMN "unit_display_name" SET DEFAULT 'Mekdela Amba University',
  ALTER COLUMN "require_dx_before_archive" SET DEFAULT FALSE;

UPDATE "card_room_settings"
SET
  "clinic_header_title" = CASE
    WHEN "clinic_header_title" = 'MEKDELA AMBA UNIVERSITY — TULU AWULIYA CAMPUS STUDENT CLINIC'
      THEN 'MAU Campus Student Clinic'
    ELSE "clinic_header_title"
  END,
  "unit_display_name" = CASE
    WHEN "unit_display_name" = 'Card Room' THEN 'Mekdela Amba University'
    ELSE "unit_display_name"
  END,
  "require_dx_before_archive" = FALSE;

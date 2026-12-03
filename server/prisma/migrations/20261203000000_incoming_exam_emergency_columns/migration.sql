ALTER TABLE "queues"
  ADD COLUMN IF NOT EXISTS "handover_status" VARCHAR(40) NOT NULL DEFAULT 'Pending Card Room Receipt',
  ADD COLUMN IF NOT EXISTS "returned_from_room" VARCHAR(60),
  ADD COLUMN IF NOT EXISTS "clinical_completed_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "received_by_card_room_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "received_by_staff_name" VARCHAR(120),
  ADD COLUMN IF NOT EXISTS "handover_issue_note" TEXT;

ALTER TABLE "examination_card_room_transfers"
  ADD COLUMN IF NOT EXISTS "handover_status" VARCHAR(40) NOT NULL DEFAULT 'Pending Card Room Receipt',
  ADD COLUMN IF NOT EXISTS "returned_from_room" VARCHAR(60),
  ADD COLUMN IF NOT EXISTS "clinical_completed_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "received_by_card_room_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "received_by_staff_name" VARCHAR(120),
  ADD COLUMN IF NOT EXISTS "handover_issue_note" TEXT;

ALTER TABLE "patients"
  ADD COLUMN IF NOT EXISTS "folder_status" VARCHAR(40) NOT NULL DEFAULT 'In Card Room';

ALTER TYPE "QueueStatus" ADD VALUE IF NOT EXISTS 'returned';

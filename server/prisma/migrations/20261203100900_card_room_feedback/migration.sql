CREATE TABLE IF NOT EXISTS "card_room_feedback" (
  "id" SERIAL PRIMARY KEY,
  "sender_unit" VARCHAR(80) NOT NULL,
  "target_unit" VARCHAR(80) NOT NULL,
  "category" VARCHAR(60) NOT NULL,
  "priority" VARCHAR(20) NOT NULL DEFAULT 'Normal',
  "status" VARCHAR(30) NOT NULL DEFAULT 'Open',
  "student_ref" VARCHAR(120),
  "message" TEXT NOT NULL,
  "response_note" TEXT,
  "resolved_by" VARCHAR(120),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "resolved_at" TIMESTAMP(3)
);

CREATE INDEX IF NOT EXISTS "card_room_feedback_status_created_at_idx"
  ON "card_room_feedback" ("status", "created_at");

CREATE INDEX IF NOT EXISTS "card_room_feedback_target_status_created_at_idx"
  ON "card_room_feedback" ("target_unit", "status", "created_at");

CREATE INDEX IF NOT EXISTS "card_room_feedback_sender_created_at_idx"
  ON "card_room_feedback" ("sender_unit", "created_at");

CREATE INDEX IF NOT EXISTS "card_room_feedback_student_ref_idx"
  ON "card_room_feedback" ("student_ref");

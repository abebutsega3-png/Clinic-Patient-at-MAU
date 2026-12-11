CREATE TABLE "laboratory_room_settings" (
  "id" INTEGER NOT NULL DEFAULT 1,
  "settings" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "updated_by" VARCHAR(120),
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "laboratory_room_settings_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "laboratory_room_settings_singleton_check" CHECK ("id" = 1)
);

INSERT INTO "laboratory_room_settings" ("id")
VALUES (1)
ON CONFLICT ("id") DO NOTHING;

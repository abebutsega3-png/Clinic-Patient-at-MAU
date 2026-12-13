ALTER TABLE "shifts"
ADD COLUMN "history" JSONB NOT NULL DEFAULT '[]'::jsonb;

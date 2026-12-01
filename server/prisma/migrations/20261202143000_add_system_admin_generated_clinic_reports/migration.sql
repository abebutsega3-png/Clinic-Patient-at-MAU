CREATE TABLE "system_admin_generated_clinic_reports" (
    "id" TEXT NOT NULL,
    "reportType" TEXT NOT NULL,
    "title" VARCHAR(180) NOT NULL,
    "periodStart" TIMESTAMP(3) NOT NULL,
    "periodEnd" TIMESTAMP(3) NOT NULL,
    "reportData" JSONB NOT NULL,
    "filters" JSONB,
    "status" TEXT NOT NULL DEFAULT 'GENERATED',
    "generatedById" TEXT,
    "recipientId" TEXT,
    "sentAt" TIMESTAMP(3),
    "viewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "system_admin_generated_clinic_reports_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "system_admin_reports_generated_idx"
    ON "system_admin_generated_clinic_reports"("generatedById", "createdAt");

CREATE INDEX "system_admin_reports_recipient_status_idx"
    ON "system_admin_generated_clinic_reports"("recipientId", "status", "createdAt");

ALTER TABLE "system_admin_generated_clinic_reports"
    ADD CONSTRAINT "system_admin_reports_generatedById_fkey"
    FOREIGN KEY ("generatedById") REFERENCES "users"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "system_admin_generated_clinic_reports"
    ADD CONSTRAINT "system_admin_reports_recipientId_fkey"
    FOREIGN KEY ("recipientId") REFERENCES "users"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;

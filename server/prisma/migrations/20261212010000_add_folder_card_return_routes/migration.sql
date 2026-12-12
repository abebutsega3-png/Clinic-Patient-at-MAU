CREATE TABLE "folder_card_return_routes" (
    "id" TEXT NOT NULL,
    "patientRecordId" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "mrn" TEXT NOT NULL,
    "patientName" TEXT NOT NULL,
    "visitId" TEXT NOT NULL,
    "source" VARCHAR(40) NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'READY',
    "documents" JSONB,
    "snapshot" JSONB,
    "transferId" TEXT,
    "sentBy" TEXT,
    "sentByName" VARCHAR(120),
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "returnedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "folder_card_return_routes_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "folder_card_return_routes_patientRecordId_fkey"
        FOREIGN KEY ("patientRecordId") REFERENCES "patients"("id")
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "folder_card_return_routes_visitId_fkey"
        FOREIGN KEY ("visitId") REFERENCES "clinic_visits"("id")
        ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "folder_card_return_routes_status_sentAt_idx"
    ON "folder_card_return_routes"("status", "sentAt");

CREATE INDEX "folder_card_return_routes_patientRecordId_visitId_idx"
    ON "folder_card_return_routes"("patientRecordId", "visitId");

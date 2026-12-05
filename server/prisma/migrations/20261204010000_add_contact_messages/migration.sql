CREATE TYPE "contact_message_status" AS ENUM ('NEW', 'READ', 'IN_PROGRESS', 'RESOLVED');

CREATE TABLE "contact_messages" (
  "id" TEXT NOT NULL,
  "fullName" VARCHAR(120) NOT NULL,
  "studentId" VARCHAR(50),
  "email" VARCHAR(254) NOT NULL,
  "phone" VARCHAR(30),
  "subject" VARCHAR(160) NOT NULL,
  "message" TEXT NOT NULL,
  "status" "contact_message_status" NOT NULL DEFAULT 'NEW',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "contact_messages_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "contact_messages_status_createdAt_idx"
  ON "contact_messages"("status", "createdAt");

CREATE INDEX "contact_messages_createdAt_idx"
  ON "contact_messages"("createdAt");

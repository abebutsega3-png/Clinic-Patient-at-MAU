CREATE TABLE "shift_requests" (
  "id" TEXT NOT NULL,
  "requestNumber" TEXT NOT NULL,
  "requestType" TEXT NOT NULL,
  "requesterUserId" TEXT NOT NULL,
  "requesterName" TEXT NOT NULL,
  "requesterRole" TEXT NOT NULL,
  "requesterRoom" TEXT NOT NULL DEFAULT '',
  "currentAssignmentId" TEXT NOT NULL,
  "currentShiftId" TEXT NOT NULL,
  "currentStartDate" TIMESTAMP(3) NOT NULL,
  "currentEndDate" TIMESTAMP(3),
  "currentWorkingDays" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "requestedShiftId" TEXT NOT NULL,
  "swapPartnerUserId" TEXT,
  "swapPartnerName" TEXT NOT NULL DEFAULT '',
  "swapPartnerRole" TEXT NOT NULL DEFAULT '',
  "swapPartnerRoom" TEXT NOT NULL DEFAULT '',
  "swapPartnerAssignmentId" TEXT,
  "swapPartnerShiftId" TEXT,
  "swapPartnerStartDate" TIMESTAMP(3),
  "swapPartnerEndDate" TIMESTAMP(3),
  "swapPartnerWorkingDays" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "effectiveDate" TIMESTAMP(3) NOT NULL,
  "endDate" TIMESTAMP(3),
  "workingDays" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "reason" VARCHAR(1000) NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'Pending',
  "decisionNote" VARCHAR(1000) NOT NULL DEFAULT '',
  "reviewedById" TEXT,
  "reviewedByName" TEXT NOT NULL DEFAULT '',
  "reviewedAt" TIMESTAMP(3),
  "history" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "shift_requests_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "shift_requests_requesterUserId_fkey"
    FOREIGN KEY ("requesterUserId") REFERENCES "users"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "shift_requests_swapPartnerUserId_fkey"
    FOREIGN KEY ("swapPartnerUserId") REFERENCES "users"("id")
    ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "shift_requests_reviewedById_fkey"
    FOREIGN KEY ("reviewedById") REFERENCES "users"("id")
    ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "shift_requests_currentAssignmentId_fkey"
    FOREIGN KEY ("currentAssignmentId") REFERENCES "shift_assignments"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "shift_requests_swapPartnerAssignmentId_fkey"
    FOREIGN KEY ("swapPartnerAssignmentId") REFERENCES "shift_assignments"("id")
    ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "shift_requests_currentShiftId_fkey"
    FOREIGN KEY ("currentShiftId") REFERENCES "shifts"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "shift_requests_requestedShiftId_fkey"
    FOREIGN KEY ("requestedShiftId") REFERENCES "shifts"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "shift_requests_swapPartnerShiftId_fkey"
    FOREIGN KEY ("swapPartnerShiftId") REFERENCES "shifts"("id")
    ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "shift_requests_requestNumber_key"
  ON "shift_requests"("requestNumber");
CREATE INDEX "shift_requests_status_createdAt_idx"
  ON "shift_requests"("status", "createdAt");
CREATE INDEX "shift_requests_requestType_status_createdAt_idx"
  ON "shift_requests"("requestType", "status", "createdAt");
CREATE INDEX "shift_requests_requesterUserId_createdAt_idx"
  ON "shift_requests"("requesterUserId", "createdAt");
CREATE INDEX "shift_requests_swapPartnerUserId_createdAt_idx"
  ON "shift_requests"("swapPartnerUserId", "createdAt");
CREATE INDEX "shift_requests_currentAssignmentId_idx"
  ON "shift_requests"("currentAssignmentId");
CREATE INDEX "shift_requests_swapPartnerAssignmentId_idx"
  ON "shift_requests"("swapPartnerAssignmentId");

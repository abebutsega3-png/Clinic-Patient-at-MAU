-- CreateEnum
CREATE TYPE "ProcurementRequestType" AS ENUM ('Purchase', 'Leave');

-- CreateEnum
CREATE TYPE "ProcurementUrgency" AS ENUM ('Routine', 'Urgent');

-- CreateEnum
CREATE TYPE "ProcurementLeaveType" AS ENUM ('Annual', 'Sick', 'Emergency');

-- CreateEnum
CREATE TYPE "ProcurementRequestStatus" AS ENUM ('Pending', 'Approved', 'Rejected');

-- Cast existing values in place so the migration preserves request data.
ALTER TABLE "requests_and_procurement"
  ALTER COLUMN "status" DROP DEFAULT,
  ALTER COLUMN "requestType" TYPE "ProcurementRequestType"
    USING "requestType"::"ProcurementRequestType",
  ALTER COLUMN "urgency" TYPE "ProcurementUrgency"
    USING "urgency"::"ProcurementUrgency",
  ALTER COLUMN "leaveType" TYPE "ProcurementLeaveType"
    USING "leaveType"::"ProcurementLeaveType",
  ALTER COLUMN "status" TYPE "ProcurementRequestStatus"
    USING "status"::"ProcurementRequestStatus",
  ALTER COLUMN "status" SET DEFAULT 'Pending';


CREATE TABLE "permissions" (
  "id" TEXT NOT NULL,
  "key" VARCHAR(120) NOT NULL,
  "name" VARCHAR(120) NOT NULL,
  "module" VARCHAR(80) NOT NULL,
  "action" VARCHAR(40) NOT NULL,
  "description" VARCHAR(500) NOT NULL DEFAULT '',
  "status" VARCHAR(20) NOT NULL DEFAULT 'Active',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "permissions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "permissions_key_key" ON "permissions"("key");
CREATE INDEX "permissions_module_status_idx" ON "permissions"("module", "status");
CREATE INDEX "permissions_status_createdAt_idx" ON "permissions"("status", "createdAt");

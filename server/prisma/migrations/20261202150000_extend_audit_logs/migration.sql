ALTER TABLE "audit_logs"
  ADD COLUMN "username" TEXT,
  ADD COLUMN "department" TEXT,
  ADD COLUMN "departmentId" TEXT,
  ADD COLUMN "module" TEXT,
  ADD COLUMN "userAgent" TEXT,
  ADD COLUMN "metadata" JSONB;

UPDATE "audit_logs" AS audit
SET
  "username" = NULLIF(user_record."username", ''),
  "department" = NULLIF(user_record."department", ''),
  "departmentId" = user_record."departmentId"
FROM "users" AS user_record
WHERE audit."userId" = user_record."id";

UPDATE "audit_logs"
SET "module" = CASE
  WHEN upper("action") LIKE 'AUTH_%'
    OR upper("action") LIKE 'LOGIN_%'
    OR upper("action") LIKE 'LOGOUT%'
    OR upper("action") LIKE 'UNAUTHORIZED%'
    OR upper("action") LIKE 'ACCESS_DENIED%'
    OR lower(COALESCE("entityType", '')) = 'authentication'
    THEN 'authentication'
  WHEN upper("action") LIKE 'USER_%'
    OR lower(COALESCE("entityType", '')) IN ('user', 'users')
    THEN 'user_management'
  WHEN upper("action") LIKE 'ROLE_%'
    OR upper("action") LIKE 'PERMISSION_%'
    OR lower(COALESCE("entityType", '')) IN ('role', 'roles', 'role_permission')
    THEN 'roles_permissions'
  WHEN upper("action") LIKE 'DEPARTMENT_%'
    OR lower(COALESCE("entityType", '')) IN ('department', 'departments')
    THEN 'department_management'
  WHEN upper("action") LIKE 'MASTER_DATA_%'
    OR lower(COALESCE("entityType", '')) = 'master_data'
    THEN 'clinic_configuration'
  WHEN lower(COALESCE("entityType", '')) LIKE '%patient%'
    OR lower(COALESCE("entityType", '')) LIKE '%visit%'
    THEN 'patient_management'
  WHEN lower(COALESCE("entityType", '')) LIKE '%queue%'
    THEN 'queue_management'
  WHEN lower(COALESCE("entityType", '')) LIKE '%exam%'
    THEN 'examination'
  WHEN lower(COALESCE("entityType", '')) LIKE '%lab%'
    THEN 'laboratory'
  WHEN lower(COALESCE("entityType", '')) LIKE '%referral%'
    THEN 'referral'
  WHEN lower(COALESCE("entityType", '')) LIKE '%inventory%'
    OR lower(COALESCE("entityType", '')) LIKE '%dispens%'
    THEN 'inventory'
  WHEN upper("action") LIKE 'REPORT_%'
    OR lower(COALESCE("entityType", '')) LIKE '%report%'
    THEN 'reports_analytics'
  WHEN lower(COALESCE("entityType", '')) LIKE '%notification%'
    THEN 'notifications'
  WHEN lower(COALESCE("entityType", '')) LIKE '%attendance%'
    OR lower(COALESCE("entityType", '')) LIKE '%staff%'
    THEN 'staff_management'
  ELSE 'system'
END
WHERE "module" IS NULL;

CREATE INDEX "audit_logs_module_createdAt_idx" ON "audit_logs"("module", "createdAt");
CREATE INDEX "audit_logs_result_createdAt_idx" ON "audit_logs"("result", "createdAt");
CREATE INDEX "audit_logs_departmentId_createdAt_idx" ON "audit_logs"("departmentId", "createdAt");
CREATE INDEX "audit_logs_username_createdAt_idx" ON "audit_logs"("username", "createdAt");

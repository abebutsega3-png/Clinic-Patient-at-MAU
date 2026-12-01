import prisma from '../db/db.js';

const SENSITIVE_FIELD = /password|token|secret|hash|authorization|cookie|credential|diagnosis|symptom|treatment|medical|clinical|prescription|labresult|patientname/i;
const SAFE_METADATA_FIELDS = new Set(['httpMethod', 'route', 'statusCode', 'requestId', 'source']);

const cleanText = (value, limit = 500) => (
  typeof value === 'string'
    ? value
      .replace(/((?:password|token|secret|authorization|cookie|credential)\s*[:=]\s*)[^\s,;]+/gi, '$1[REDACTED]')
      .trim()
      .slice(0, limit)
    : ''
);
export const sanitizeAuditText = cleanText;

const scalarValue = (value) => {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string') return cleanText(value);
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  return null;
};

export function sanitizeAuditChanges(changes) {
  if (!Array.isArray(changes)) return [];
  return changes
    .slice(0, 100)
    .map((change) => {
      if (!change || typeof change !== 'object') return null;
      const field = cleanText(change.field, 80);
      if (!field || SENSITIVE_FIELD.test(field)) return null;
      return {
        field,
        from: scalarValue(change.from ?? change.oldValue),
        to: scalarValue(change.to ?? change.newValue),
      };
    })
    .filter(Boolean);
}

export function inferAuditModule({ module, action = '', entityType = '', route = '' } = {}) {
  if (module) return cleanText(String(module), 80).toLowerCase().replaceAll(' ', '_');
  const actionText = String(action).toLowerCase();
  const entityText = String(entityType).toLowerCase();
  const routeText = String(route).toLowerCase();
  const context = `${actionText} ${entityText} ${routeText}`;
  if (/auth|login|logout|unauthorized|access_denied/.test(context)) return 'authentication';
  if (/user/.test(context)) return 'user_management';
  if (/role|permission/.test(context)) return 'roles_permissions';
  if (/department/.test(context)) return 'department_management';
  if (/master_data|clinic_config/.test(context)) return 'clinic_configuration';
  if (/queue/.test(context)) return 'queue_management';
  if (/examination|consultation|opd/.test(context)) return 'examination';
  if (/laboratory|lab_/.test(context)) return 'laboratory';
  if (/referral/.test(context)) return 'referral';
  if (/inventory|dispens|pharmacy|requisition/.test(context)) return 'inventory';
  if (/report/.test(context)) return 'reports_analytics';
  if (/notification|announcement/.test(context)) return 'notifications';
  if (/attendance|staff|shift|roster/.test(context)) return 'staff_management';
  if (/patient|visit|card_room/.test(context)) return 'patient_management';
  if (/system_setting|backup|restore/.test(context)) return 'system_settings';
  return 'system';
}

export function sanitizeAuditMetadata(metadata) {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return undefined;
  const safe = {};
  for (const [key, value] of Object.entries(metadata)) {
    if (!SAFE_METADATA_FIELDS.has(key)) continue;
    if (typeof value === 'string') safe[key] = cleanText(value, key === 'route' ? 240 : 120);
    else if (typeof value === 'number' && Number.isFinite(value)) safe[key] = value;
  }
  return Object.keys(safe).length ? safe : undefined;
}

export const writeAuditEvent = async ({
  req,
  action,
  result = 'success',
  details = '',
  entityType = '',
  entityId = null,
  changes = [],
  module,
  metadata,
  actor = req?.user,
  actorName,
  actorRole,
}) => {
  const actorId = actor?.id ?? actor?._id ?? null;
  const normalizedEntityId =
    entityId === null || entityId === undefined ? null : cleanText(String(entityId), 128) || null;
  const route = req?.originalUrl?.split('?')[0] || req?.path || '';
  const safeResult = ['success', 'failure', 'warning'].includes(String(result).toLowerCase())
    ? String(result).toLowerCase()
    : 'warning';
  const normalizedMetadata = sanitizeAuditMetadata(metadata);

  const created = await prisma.auditLog.create({
    data: {
      userId: actorId ? String(actorId) : null,
      userName: cleanText(actorName || actor?.name || actor?.username || 'Unknown user', 120),
      username: cleanText(actor?.username || '', 120) || null,
      userRole: cleanText(actorRole || actor?.activeRole || actor?.role || 'Unknown', 80),
      department: cleanText(actor?.departmentDepartment?.name || actor?.department || '', 120) || null,
      departmentId: actor?.departmentId ? cleanText(String(actor.departmentId), 128) : null,
      action: cleanText(action, 80) || 'UNKNOWN_ACTION',
      module: inferAuditModule({ module, action, entityType, route }),
      result: safeResult,
      details: cleanText(details) || null,
      ipAddress: cleanText(req?.ip || '', 64) || null,
      userAgent: cleanText(req?.get?.('user-agent') || req?.headers?.['user-agent'] || '', 512) || null,
      entityType: cleanText(entityType, 80) || null,
      entityId: normalizedEntityId,
      changes: sanitizeAuditChanges(changes),
      ...(normalizedMetadata ? { metadata: normalizedMetadata } : {}),
    },
  });

  if (req) req.auditEventRecorded = true;
  return {
    ...created,
    _id: created.id,
  };
};

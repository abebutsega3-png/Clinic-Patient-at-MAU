import { writeAuditEvent } from '../utils/auditLogger.js';

const MUTATION_ACTIONS = {
  POST: 'CREATE',
  PUT: 'UPDATE',
  PATCH: 'UPDATE',
  DELETE: 'DELETE',
};

const MODULE_PATTERNS = [
  [/\/auth(?:\/|$)/, 'authentication'],
  [/\/(?:admin\/)?users?(?:\/|$)/, 'user_management'],
  [/\/(?:roles|permissions)(?:\/|$)/, 'roles_permissions'],
  [/\/departments?(?:\/|$)/, 'department_management'],
  [/\/master-data(?:\/|$)/, 'clinic_configuration'],
  [/\/queues?(?:\/|$)/, 'queue_management'],
  [/\/(?:examination|consultation|opd)(?:\/|$)/, 'examination'],
  [/\/(?:laboratory|lab)(?:\/|$)/, 'laboratory'],
  [/\/referrals?(?:\/|$)/, 'referral'],
  [/\/(?:inventory|dispensary|pharmacy|requisitions?)(?:\/|$)/, 'inventory'],
  [/\/reports?(?:\/|$)/, 'reports_analytics'],
  [/\/(?:notifications|announcements)(?:\/|$)/, 'notifications'],
  [/\/(?:system-settings|clinic-head\/settings|backup|restore)(?:\/|$)/, 'system_settings'],
  [/\/(?:attendance|staff|shifts?|roster)(?:\/|$)/, 'staff_management'],
  [/\/contact(?:\/|$)/, 'contact_messages'],
  [/\/(?:patients?|visits?|card-room)(?:\/|$)/, 'patient_management'],
  [/\/emergency(?:\/|$)/, 'emergency'],
  [/\/approvals?(?:\/|$)/, 'clinic_workflow'],
];

export function classifyAuditRoute(path) {
  const normalizedPath = String(path || '').toLowerCase();
  return MODULE_PATTERNS.find(([pattern]) => pattern.test(normalizedPath))?.[1] || 'system';
}

function routeTemplate(req) {
  const routePath = req.route?.path;
  if (typeof routePath === 'string') {
    return `${req.baseUrl || ''}${routePath}`.slice(0, 240);
  }
  return String(req.originalUrl || req.path || '')
    .split('?')[0]
    .replace(/\/(?:\d+|[a-z0-9_-]{20,})(?=\/|$)/gi, '/:id')
    .slice(0, 240);
}

function entityIdFromParams(params = {}) {
  const entry = Object.entries(params).find(([key, value]) => (
    /^(id|.*Id)$/i.test(key) && typeof value === 'string' && value.length <= 128
  ));
  return entry?.[1] || null;
}

export default function auditMutationMiddleware(req, res, next) {
  const action = MUTATION_ACTIONS[req.method];
  if (!action || !String(req.originalUrl || '').startsWith('/api/')) return next();

  const originalJson = res.json;
  res.json = function captureCreatedRecordId(body) {
    const candidate = body?.data?.id ?? body?.data?._id ?? body?.id ?? body?._id;
    if (typeof candidate === 'string' && candidate.length <= 128) {
      req.auditEntityId = candidate;
    }
    return originalJson.call(this, body);
  };

  res.once('finish', () => {
    if (req.auditEventRecorded || !req.user?.id) return;

    const route = routeTemplate(req);
    const module = classifyAuditRoute(route);
    const result = res.statusCode >= 400 ? 'failure' : 'success';
    const statusCode = res.statusCode;
    void writeAuditEvent({
      req,
      action,
      module,
      entityType: module,
      entityId: entityIdFromParams(req.params) || req.auditEntityId,
      result,
      details: `${action} ${module.replaceAll('_', ' ')} request returned HTTP ${statusCode}.`,
      metadata: {
        httpMethod: req.method,
        route,
        statusCode,
      },
    }).catch((error) => {
      console.error('Automatic audit event could not be persisted.', {
        action,
        module,
        statusCode,
        errorCode: error?.code || 'UNKNOWN',
      });
    });
  });

  return next();
}

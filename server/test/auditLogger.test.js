import assert from 'node:assert/strict';
import test from 'node:test';
import {
  inferAuditModule,
  sanitizeAuditChanges,
  sanitizeAuditMetadata,
  sanitizeAuditText,
} from '../utils/auditLogger.js';

test('classifies audit events by module and route context', () => {
  assert.equal(inferAuditModule({ action: 'AUTH_LOGIN_FAILED' }), 'authentication');
  assert.equal(inferAuditModule({ route: '/api/laboratory/requests' }), 'laboratory');
  assert.equal(inferAuditModule({ module: 'Staff Management' }), 'staff_management');
});

test('keeps safe scalar changes and excludes sensitive fields and values', () => {
  assert.deepEqual(sanitizeAuditChanges([
    { field: 'status', from: 'pending', to: 'approved' },
    { field: 'passwordHash', from: 'old', to: 'new' },
    { field: 'patientDiagnosis', from: 'private', to: 'private' },
    { field: 'notes', from: 'token=abc123', to: { unexpected: 'object' } },
  ]), [
    { field: 'status', from: 'pending', to: 'approved' },
    { field: 'notes', from: 'token=[REDACTED]', to: null },
  ]);
});

test('allows only approved metadata and redacts credentials in audit text', () => {
  assert.deepEqual(sanitizeAuditMetadata({
    httpMethod: 'PATCH',
    route: '/api/users/:id',
    statusCode: 204,
    email: 'not permitted',
  }), {
    httpMethod: 'PATCH',
    route: '/api/users/:id',
    statusCode: 204,
  });
  assert.equal(sanitizeAuditText('Authentication failed for token=secret-value'), 'Authentication failed for token=[REDACTED]');
});

import assert from 'node:assert/strict';
import test from 'node:test';
import {
  resolveAuditLogPagination,
  resolveReportFilters,
} from '../services/systemAdminReportAnalyticsService.js';

test('resolves supported preset report periods', () => {
  for (const range of ['today', 'this_week', 'this_month', 'this_year']) {
    const filters = resolveReportFilters({ range });
    assert.equal(filters.range, range);
    assert.ok(filters.start instanceof Date);
    assert.ok(filters.end instanceof Date);
    assert.ok(filters.start <= filters.end);
  }
});

test('validates custom report date ranges', () => {
  const filters = resolveReportFilters({
    range: 'custom',
    startDate: '2026-01-01',
    endDate: '2026-01-31',
    departmentId: 'department-id',
  });
  assert.equal(filters.start.toISOString(), '2026-01-01T00:00:00.000Z');
  assert.equal(filters.end.toISOString(), '2026-01-31T23:59:59.999Z');
  assert.equal(filters.departmentId, 'department-id');
});

test('rejects invalid, reversed, and overlong custom periods', () => {
  for (const query of [
    { range: 'unsupported' },
    { range: 'custom', startDate: '2026-02-31', endDate: '2026-03-01' },
    { range: 'custom', startDate: '2026-02-02', endDate: '2026-02-01' },
    { range: 'custom', startDate: '2025-01-01', endDate: '2026-01-02' },
  ]) {
    assert.throws(() => resolveReportFilters(query), (error) => error.statusCode === 400);
  }
});

test('supports five audit log rows per page and normalizes pagination', () => {
  assert.deepEqual(resolveAuditLogPagination({ page: '2', limit: '5' }), { page: 2, limit: 5 });
  assert.deepEqual(resolveAuditLogPagination({ page: '0', limit: '2' }), { page: 1, limit: 5 });
  assert.deepEqual(resolveAuditLogPagination({ page: '3', limit: '500' }), { page: 3, limit: 100 });
});

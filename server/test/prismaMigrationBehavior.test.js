import assert from 'node:assert/strict';
import test from 'node:test';
import { buildProcurementRequestData } from '../controller/RequestsAndProcurementController.js';
import { stockSummary } from '../controller/inventoryController.js';

test('procurement requests flatten nested leave data into Prisma scalar fields', () => {
  const data = buildProcurementRequestData({
    requesterName: 'Clinic staff',
    requestType: 'Leave',
    leave: {
      type: 'Sick',
      startDate: '2026-04-10T00:00:00.000Z',
      endDate: '2026-04-11T00:00:00.000Z',
      reason: 'Medical leave',
    },
    approvedAt: '2026-04-09T00:00:00.000Z',
  });

  assert.equal(data.leaveType, 'Sick');
  assert.equal(data.reason, 'Medical leave');
  assert.equal(data.startDate.toISOString(), '2026-04-10T00:00:00.000Z');
  assert.equal(data.endDate.toISOString(), '2026-04-11T00:00:00.000Z');
  assert.equal('leave' in data, false);
  assert.equal('approvedAt' in data, false);
});

test('procurement request input rejects invalid dates and quantities', () => {
  assert.throws(
    () => buildProcurementRequestData({ leave: { startDate: 'not-a-date' } }),
    /startDate must be a valid date/
  );
  assert.throws(
    () => buildProcurementRequestData({ quantity: 'not-a-number' }),
    /quantity must be a valid number/
  );
});

test('dispensary stock totals and status match the Mongoose save behavior', () => {
  assert.deepEqual(stockSummary(0, 3), { totalAmount: 0, status: 'Out of Stock' });
  assert.deepEqual(stockSummary(9, 3), { totalAmount: 27, status: 'Low Stock' });
  assert.deepEqual(stockSummary(10, 3), { totalAmount: 30, status: 'Available' });
});

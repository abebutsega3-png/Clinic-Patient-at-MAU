import assert from 'node:assert/strict';
import test from 'node:test';
import { createContactSubmissionRateLimiter } from '../middleware/contactSubmissionRateLimit.js';
import { validateContactMessage } from '../utils/contactMessageValidation.js';

const validPayload = {
  fullName: '  Test Student  ',
  studentId: '',
  email: '  STUDENT@example.edu  ',
  phone: '',
  subject: '  Clinic hours  ',
  message: '  Could you share the clinic hours?  ',
};

test('contact message validation trims values and normalizes optional fields', () => {
  const result = validateContactMessage(validPayload);

  assert.equal(result.valid, true);
  assert.deepEqual(result.data, {
    fullName: 'Test Student',
    studentId: null,
    email: 'student@example.edu',
    phone: null,
    subject: 'Clinic hours',
    message: 'Could you share the clinic hours?',
  });
});

test('contact message validation rejects missing required fields and malformed email', () => {
  const result = validateContactMessage({
    fullName: 'A',
    email: 'invalid-email',
    subject: '',
    message: 'short',
  });

  assert.equal(result.valid, false);
  assert.equal(result.data, null);
  assert.ok(result.errors.some((error) => error.includes('Full name')));
  assert.ok(result.errors.some((error) => error.toLowerCase().includes('email')));
  assert.ok(result.errors.some((error) => error.includes('Subject')));
});

test('contact message validation strips control characters and enforces maximum lengths', () => {
  const result = validateContactMessage({
    ...validPayload,
    message: `Hello\u0000 there`,
    subject: 's'.repeat(161),
  });

  assert.equal(result.valid, false);
  assert.ok(result.errors.some((error) => error.includes('Subject')));
});

test('contact submission limiter returns 429 after the configured request count', () => {
  const limiter = createContactSubmissionRateLimiter({ limit: 1, intervalMs: 60_000 });
  let continued = 0;
  let responseStatus = 0;
  let retryAfter = '';
  const req = { ip: '192.0.2.1' };
  const res = {
    set: (key, value) => { if (key === 'Retry-After') retryAfter = value; },
    status: (status) => {
      responseStatus = status;
      return { json: (body) => body };
    },
  };

  limiter(req, res, () => { continued += 1; });
  const limited = limiter(req, res, () => { continued += 1; });

  assert.equal(continued, 1);
  assert.equal(responseStatus, 429);
  assert.ok(Number(retryAfter) > 0);
  assert.match(limited.message, /try again later/i);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_LABORATORY_SETTINGS,
  normalizeLaboratorySettings,
  validateLaboratorySettings,
} from '../services/laboratorySettings.js';

test('laboratory settings default to safe operational controls', () => {
  const settings = normalizeLaboratorySettings({ allowResendingCompletedResults: 'yes' });

  assert.equal(settings.allowResendingCompletedResults, false);
  assert.equal(settings.requireConfirmationBeforeSending, true);
  assert.equal(settings.allowManualRegisterSave, true);
  assert.equal(settings.defaultReportPeriod, 'This Month');
  assert.deepEqual(settings.referenceRangeNotes, DEFAULT_LABORATORY_SETTINGS.referenceRangeNotes);
});

test('settings validation rejects unknown controls, invalid toggles, and invalid typography', () => {
  assert.throws(
    () => validateLaboratorySettings({ mutateLabRequests: true }),
    /Unsupported laboratory setting/,
  );
  assert.throws(
    () => validateLaboratorySettings({ allowResendingCompletedResults: 'true' }),
    /must be true or false/,
  );
  assert.throws(
    () => validateLaboratorySettings({ registerTypography: 'Comic Sans' }),
    /supported register typography/,
  );
});

test('section reference notes are allowlisted and bounded', () => {
  const normalized = validateLaboratorySettings({
    referenceRangeNotes: {
      hematology: 'Use clinic reference interval.',
    },
  });
  assert.equal(normalized.referenceRangeNotes.hematology, 'Use clinic reference interval.');
  assert.equal(normalized.referenceRangeNotes.parasitology, '');
  assert.throws(
    () => validateLaboratorySettings({ referenceRangeNotes: { patientNotes: 'do not accept' } }),
    /Unsupported reference range section/,
  );
});

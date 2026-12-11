import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyLabAcknowledgement,
  classifyLaboratoryTest,
  validateLabRegisterEntries,
} from '../controller/laboratoryController.js';

test('maps registration-book tests to the requested sections', () => {
  const cases = [
    [{ testCode: 'STOOL_DIRECT', testName: 'Direct', category: 'Stool exam' }, 'parasitology'],
    [{ testCode: 'URINE_PROTEIN', testName: 'Protein', category: 'Urinalysis' }, 'urinalysis'],
    [{ testCode: 'WBC', testName: 'WBC', category: 'Hematology' }, 'hematology'],
    [{ testCode: 'FBS', testName: 'FBS', category: 'Blood chemistry' }, 'bloodGlucose'],
    [{ testCode: 'PREGNANCY', testName: 'Pregnancy Test', category: 'Urinalysis' }, 'bloodGlucose'],
    [{ testCode: 'H_PYLORI', testName: 'H. pylori', category: 'Serology' }, 'serology'],
    [{ testCode: 'BLOOD_GROUP', testName: 'Blood Group', category: 'Hematology' }, 'bloodBank'],
    [{ testCode: 'WIDAL', testName: 'Widal', category: 'Serology' }, 'microbiology'],
    [{ testCode: 'URINE_GLUCOSE', testName: 'Glucose', category: 'Urinalysis' }, 'urinalysis'],
    [{ testCode: 'UNLISTED', testName: 'Unlisted test' }, 'other'],
  ];

  cases.forEach(([request, expectedSection]) => {
    assert.equal(classifyLaboratoryTest(request), expectedSection);
  });
});

test('accepts blank manual register fields without changing source result fields', () => {
  const entries = validateLabRegisterEntries({
    entries: [{
      visitId: 'visit-1',
      sectionId: 'bloodGlucoseRapid',
      fields: { fbsRbs: '', vdrlRpr: 'Negative', hcg: '' },
    }],
  });

  assert.deepEqual(entries, [{
    visitId: 'visit-1',
    sectionId: 'bloodGlucoseRapid',
    fields: { fbsRbs: '', vdrlRpr: 'Negative', hcg: '' },
  }]);
});

test('rejects attempts to include fields outside the selected register section', () => {
  assert.throws(() => validateLabRegisterEntries({
    entries: [{
      visitId: 'visit-1',
      sectionId: 'bloodGlucoseRapid',
      fields: { labRequests: 'modified' },
    }],
  }), /not allowed/);
});

test('acknowledging a result changes only receipt metadata, not submitted lab values or notes', () => {
  const submittedTests = [{ testCode: 'WBC', result: '6.2', unit: 'x10^9/L' }];
  const previous = {
    labRequests: submittedTests,
    labTechnicianNotes: 'Sample acceptable',
    encounterNotes: 'Existing clinical note',
  };
  const acknowledged = applyLabAcknowledgement(previous, '2026-12-11T12:00:00.000Z', 'Clinician');

  assert.deepEqual(acknowledged.labRequests, submittedTests);
  assert.equal(acknowledged.labTechnicianNotes, previous.labTechnicianNotes);
  assert.equal(acknowledged.encounterNotes, previous.encounterNotes);
  assert.equal(acknowledged.labAcknowledgedAt, '2026-12-11T12:00:00.000Z');
  assert.equal(acknowledged.labAcknowledgedBy, 'Clinician');
});

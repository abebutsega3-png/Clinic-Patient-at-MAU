import test from 'node:test';
import assert from 'node:assert/strict';
import { getPatientCardNoteRows } from './patientCardNotes.js';

test('returns only the authored encounter note and excludes structured clinical fields', () => {
  const rows = getPatientCardNoteRows({
    id: 'visit-1',
    visitDate: '2025-01-02T00:00:00.000Z',
    chiefComplaint: 'Headache',
    mainDx: 'MIGRAINE',
    treatment: 'Medication',
    examination: {
      doctorNotes: 'Patient reports improvement after treatment.\nContinue follow-up.',
      historyOfPresentIllness: 'Sudden onset, moderate severity.',
      clinicalImpression: 'Migraine',
      physicalExamination: 'Normal',
      vitals: { pulse: 72 },
    },
  });

  assert.deepEqual(rows, [{
    id: 'visit-1-note',
    date: '2025-01-02T00:00:00.000Z',
    note: 'Patient reports improvement after treatment.\nContinue follow-up.',
    kind: 'encounter',
  }]);
});

test('preserves separately saved Patient Card notes without duplicating appended note text', () => {
  const rows = getPatientCardNoteRows({
    id: 'visit-2',
    visitDate: '2025-02-01T00:00:00.000Z',
    folderNotes: [{ id: 'folder-note-1', date: '07/02/25', note: 'Return for review.' }],
    examination: {
      encounterNotes: 'Initial examination note.\nReturn for review.',
    },
  });

  assert.deepEqual(rows, [
    {
      id: 'visit-2-note',
      date: '2025-02-01T00:00:00.000Z',
      note: 'Initial examination note.',
      kind: 'encounter',
    },
    {
      id: 'folder-note-1',
      date: '07/02/25',
      note: 'Return for review.',
      kind: 'folder',
    },
  ]);
});

test('does not turn structured fields or normalized summaries into card notes', () => {
  assert.deepEqual(getPatientCardNoteRows({
    encounterNotes: 'Generated room and diagnosis summary',
    chiefComplaint: 'Cough',
    diagnosis: 'URI',
    examination: {
      historyOfPresentIllness: 'Three days',
      treatmentPlan: 'Rest',
    },
  }), []);
});

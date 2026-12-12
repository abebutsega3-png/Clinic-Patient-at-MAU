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

test('includes Emergency Room encounter notes in the Patient Card history', () => {
  const rows = getPatientCardNoteRows({
    id: 'emergency-visit',
    visitDate: '2025-03-04T00:00:00.000Z',
    emergencyCare: {
      triageNotes: 'Emergency assessment and treatment documented.',
    },
  });

  assert.deepEqual(rows, [{
    id: 'emergency-visit-note',
    date: '2025-03-04T00:00:00.000Z',
    note: 'Emergency assessment and treatment documented.',
    kind: 'encounter',
  }]);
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

test('keeps handwritten Patient Card notes but excludes generated laboratory result summaries', () => {
  const laboratoryResult = [
    'Laboratory Result [LR-20261209-FBON00]',
    'Date: 10/12/26',
    'MRN: CARD-2026-000047 · Student ID: 6789',
    'Tested by: laboratory staff',
    'HIV: result',
  ].join('\n');

  assert.deepEqual(getPatientCardNoteRows({
    id: 'visit-3',
    examination: {
      encounterNotes: `Handwritten examination note.\n${laboratoryResult}`,
      folderNotes: [
        { id: 'handwritten-note', date: '11/12/26', note: 'Handwritten examination note.' },
        { id: 'generated-lab-result', date: '10/12/26', note: laboratoryResult },
      ],
    },
  }), [{
    id: 'handwritten-note',
    date: '11/12/26',
    note: 'Handwritten examination note.',
    kind: 'folder',
  }]);
});

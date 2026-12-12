const asObject = (value) =>
  value && typeof value === 'object' && !Array.isArray(value) ? value : {};

const firstNote = (...values) =>
  values.find((value) => typeof value === 'string' && value.trim()) || '';

const isGeneratedLaboratoryResult = (value) =>
  typeof value === 'string' && /^\s*Laboratory Result\s+\[LR-[^\]\r\n]+\]/i.test(value);

const collectFolderNotes = (visit, examination) => {
  const seen = new Set();
  return [...(Array.isArray(visit.folderNotes) ? visit.folderNotes : []),
    ...(Array.isArray(examination.folderNotes) ? examination.folderNotes : [])]
    .filter((entry) => {
      if (!entry || typeof entry.note !== 'string' || !entry.note.trim()) return false;
      const key = `${entry.id || ''}:${entry.note}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
};

export const getPatientCardNoteRows = (visit = {}) => {
  const examination = asObject(visit.examination);
  const emergencyCare = asObject(visit.emergencyCare);
  const savedFolderNotes = collectFolderNotes(visit, examination);
  const generatedLabNotes = savedFolderNotes.filter((entry) => isGeneratedLaboratoryResult(entry.note));
  const folderNotes = savedFolderNotes.filter((entry) => !isGeneratedLaboratoryResult(entry.note));
  let encounterNote = firstNote(
    examination.doctorNotes,
    examination.doctor_notes,
    examination.encounterNotes,
    examination.encounter_notes,
    emergencyCare.doctorNotes,
    emergencyCare.doctor_notes,
    emergencyCare.encounterNotes,
    emergencyCare.encounter_notes,
    emergencyCare.triageNotes,
    emergencyCare.triage_notes,
    visit.writtenEncounterNotes,
  );

  generatedLabNotes.forEach((entry) => {
    encounterNote = encounterNote.replace(entry.note, '').trim();
  });
  if (isGeneratedLaboratoryResult(encounterNote)) encounterNote = '';

  for (const entry of [...folderNotes].reverse()) {
    const savedNote = entry.note;
    const appendedNote = `\n${savedNote}`;
    if (encounterNote.endsWith(appendedNote)) {
      encounterNote = encounterNote.slice(0, -appendedNote.length);
    } else if (encounterNote === savedNote) {
      encounterNote = '';
    }
  }

  const visitDate = examination.encounterNoteDate
    || examination.encounter_note_date
    || visit.encounterNoteDate
    || visit.encounterDate
    || visit.visitDate;
  const rows = [];
  const seenNotes = new Set();

  if (encounterNote.trim()) {
    rows.push({
      id: `${visit.id || visit.visitId || 'visit'}-note`,
      date: visitDate,
      note: encounterNote,
      kind: 'encounter',
    });
    seenNotes.add(encounterNote.trim());
  }

  folderNotes.forEach((entry, index) => {
    const note = entry.note;
    if (seenNotes.has(note.trim())) return;
    rows.push({
      id: entry.id || `${visit.id || visit.visitId || 'visit'}-folder-note-${index}`,
      date: entry.date || entry.createdAt || visit.visitDate || visit.encounterDate,
      note,
      kind: 'folder',
    });
    seenNotes.add(note.trim());
  });

  return rows;
};

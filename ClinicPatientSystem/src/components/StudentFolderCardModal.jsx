import { useState } from 'react';
import { Printer, X } from 'lucide-react';
import { useAuth } from './context/AuthContext.jsx';
import IndividualFolderPaper from './IndividualFolderPaper.jsx';
import { getPatientCardNoteRows } from '../utils/patientCardNotes.js';

const formatDate = (value) => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
    timeZone: 'Africa/Addis_Ababa',
  }).format(date);
};

const isValidNoteDate = (value) => {
  const match = /^(\d{2})\/(\d{2})\/(\d{2})$/.exec(value);
  if (!match) return false;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = 2000 + Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year
    && date.getUTCMonth() === month - 1
    && date.getUTCDate() === day;
};

const displayValue = (value) => {
  if (Array.isArray(value)) return value.filter(Boolean).join(', ');
  if (value === null || value === undefined || value === '') return '—';
  return String(value);
};

const formatEncounterDate = (value) => (
  typeof value === 'string' && /^\d{2}\/\d{2}\/\d{2}$/.test(value)
    ? value
    : formatDate(value)
);

export default function StudentFolderCardModal({
  patient,
  history,
  historyLoading,
  historyError,
  currentVisitId,
  apiBase,
  canAddNotes,
  onClose,
  onAction,
  actionLabel,
  actionDisabled = false,
  onNoteSaved,
  handwrittenNotes = false,
}) {
  const { token, expireSession } = useAuth();
  const [note, setNote] = useState('');
  const [noteDate, setNoteDate] = useState(() => formatDate(new Date()));
  const [savingNote, setSavingNote] = useState(false);
  const [noteError, setNoteError] = useState('');
  const [noteNotice, setNoteNotice] = useState('');
  const [savedVisits, setSavedVisits] = useState(null);
  const record = history?.patient || patient || {};
  const sourceVisits = savedVisits || history?.visits || [];
  const visits = [
    ...sourceVisits,
    ...(history?.legacy || []).map((entry) => ({
      ...entry,
      id: `legacy-${entry.id}`,
      visitDate: entry.createdAt,
      examination: {},
    })),
  ].sort((first, second) =>
    new Date(first.visitDate || first.encounterDate || 0)
      - new Date(second.visitDate || second.encounterDate || 0)
  );
  const fullName = record.fullName || [
    record.firstName,
    record.fatherName,
    record.grandfatherName,
  ].filter(Boolean).join(' ');
  const patientRecordId = record.id || record._id || patient?.patientRecordId || '';

  const saveNote = async (event) => {
    event.preventDefault();
    const cleanNote = note.trim();
    if (!cleanNote || !currentVisitId || savingNote) return;
    if (!isValidNoteDate(noteDate)) {
      setNoteError('Enter the date in DD/MM/YY format.');
      return;
    }

    setSavingNote(true);
    setNoteError('');
    setNoteNotice('');
    try {
      const response = await fetch(
        `${apiBase}/patients/${encodeURIComponent(patientRecordId)}/clinical-notes`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            note: cleanNote,
            noteDate,
            visitId: currentVisitId,
          }),
        }
      );
      const result = await response.json().catch(() => null);
      if (response.status === 401) {
        expireSession();
        throw new Error(result?.message || 'Your session has expired. Sign in again.');
      }
      if (!response.ok || !result?.success || !result.data?.note || !result.data?.visitId) {
        throw new Error(result?.message || `Unable to save the Patient Card note (${response.status}).`);
      }

      setSavedVisits((existingVisits) => {
        const source = existingVisits || history?.visits || [];
        return source.map((visit) => {
          if (String(visit.id || visit._id) !== String(result.data.visitId)) return visit;
          const examination = visit.examination && typeof visit.examination === 'object'
            ? visit.examination
            : {};
          const previousNotes = typeof examination.encounterNotes === 'string'
            ? examination.encounterNotes.trim()
            : '';
          return {
            ...visit,
            examination: {
              ...examination,
              encounterNotes: [previousNotes, cleanNote].filter(Boolean).join('\n'),
              encounterNoteDate: noteDate,
              folderNotes: [
                ...(Array.isArray(examination.folderNotes) ? examination.folderNotes : []),
                result.data.note,
              ],
            },
          };
        });
      });
      setNote('');
      setNoteNotice(result.message || 'Patient Card note saved.');
      try {
        await onNoteSaved?.({
          visitId: String(result.data.visitId),
          note: result.data.note,
          noteDate,
        });
      } catch (routeError) {
        setNoteError(`Patient Card note was saved, but Folder & Card Return routing failed: ${routeError.message || 'Please try again.'}`);
      }
    } catch (saveError) {
      setNoteError(saveError.message || 'Unable to save the Patient Card note.');
    } finally {
      setSavingNote(false);
    }
  };

  return (
    <div className="fixed inset-x-0 bottom-0 top-[72px] z-20 flex items-center justify-center bg-slate-950/60 p-3 sm:p-5 lg:left-64 lg:z-50" role="dialog" aria-modal="true" aria-labelledby="student-folder-card-title">
      <div className="max-h-[calc(100dvh-6rem)] w-full max-w-5xl overflow-y-auto rounded-2xl bg-slate-50 p-3 shadow-2xl sm:max-h-[calc(100dvh-7rem)] sm:p-5">
        <header className="mb-4 flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-teal-700">MAU Tulu Awuliya Campus Student Clinic</p>
            <h2 id="student-folder-card-title" className="mt-1 text-xl font-bold text-slate-900">
              {fullName || 'Student'} · MRN {record.patientId || record.medicalRecordNumber || '—'}
            </h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close folder and Patient Card" className="rounded-lg p-2 text-slate-500 hover:bg-white hover:text-slate-900">
            <X size={19} aria-hidden="true" />
          </button>
        </header>

        {(historyLoading || historyError) && (
          <div className="mb-3">
            {historyLoading && <p role="status" className="rounded-lg border border-sky-200 bg-sky-50 p-3 text-sm text-sky-800">Loading the saved Individual Folder and Patient Card…</p>}
            {historyError && <p role="alert" className="mt-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{historyError}</p>}
          </div>
        )}

        <div className="space-y-4">
          <IndividualFolderPaper
            className="student-folder-paper mx-auto w-full max-w-3xl"
            facilityName={record.facilityName || 'MAU Campus Student Clinic'}
            registrationDate={formatDate(record.dateOfRegistration || record.createdAt)}
            medicalRecordNumber={record.patientId || record.medicalRecordNumber}
            firstName={record.firstName || fullName}
            fatherName={record.fatherName}
            grandfatherName={record.grandfatherName}
            sex={record.sex}
            dobDay={record.dobDay}
            dobMonth={record.dobMonth}
            dobYear={record.dobYear}
            dateOfBirth={formatDate(record.dateOfBirth)}
            age={record.age == null || record.age === '' ? '' : `${record.age} years`}
            address={record.address}
            region={record.region}
            woredaSubcity={record.woreda || record.woredaSubcity}
            department={record.academicDepartment || record.departmentFaculty}
            kebele={record.kebele}
            studentIdNumber={record.universityIdNumber}
            phoneNumber={record.phoneNumber}
          />

          <section className="student-folder-paper mx-auto w-full max-w-3xl border border-slate-700 bg-[#fffdf7] p-3 text-slate-950 shadow-sm sm:p-5">
            <header className="border-b border-slate-600 pb-2 text-center">
              <h3 className="font-extrabold tracking-wide">MEKDELA AMBA UNIVERSITY</h3>
              <p className="mt-1 font-bold tracking-widest">PATIENT CARD</p>
              <p className="mt-1 font-semibold text-slate-700">FMOH Ver 02/02 Federal · Inside Individual Folder</p>
            </header>
            <dl className="mt-2 grid grid-cols-2 border-b border-slate-700 sm:grid-cols-4">
              {[
                ['MEDICAL RECORD NUMBER', record.patientId || record.medicalRecordNumber],
                ['NAME', fullName],
                ['AGE', record.age == null ? '' : `${record.age} years`],
                ['SEX', record.sex],
              ].map(([label, value]) => (
                <div key={label} className="min-w-0 border-b border-r border-slate-400 px-2 py-1.5 last:border-r-0 sm:border-b-0">
                  <dt className="font-bold tracking-wide text-slate-600">{label}</dt>
                  <dd className="mt-0.5 min-h-5 break-words font-semibold text-slate-900">{displayValue(value)}</dd>
                </div>
              ))}
            </dl>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full table-fixed border-collapse text-left">
                <thead>
                  <tr>
                    <th className="w-[20%] border border-slate-600 px-2 py-1.5 font-bold text-slate-800">Date<br />(DD/MM/YY)</th>
                    <th className="border border-slate-600 px-2 py-1.5 font-bold text-slate-800">Clinical / Encounter Notes</th>
                  </tr>
                </thead>
                <tbody>
                  {visits.map((visit) => {
                    const noteRows = getPatientCardNoteRows(visit);
                    const rows = noteRows.length
                      ? noteRows
                      : [{ id: `${visit.id || visit._id}-empty-note`, date: visit.visitDate || visit.encounterDate, note: '' }];
                    return rows.map((row) => (
                      <tr key={row.id} className="break-inside-avoid align-top">
                        <td className="whitespace-nowrap border border-slate-500 px-2 py-2 font-semibold">
                          {formatEncounterDate(row.date)}
                        </td>
                        <td className="border border-slate-500 px-2 py-2">
                          <p className={`whitespace-pre-wrap break-words text-slate-900 ${handwrittenNotes ? 'student-folder-handwriting' : ''}`}>{row.note}</p>
                        </td>
                      </tr>
                    ));
                  })}
                  {!visits.length && (
                    <tr>
                      <td className="border border-slate-500 px-2 py-2" />
                      <td className="border border-slate-500 px-2 py-2 text-slate-500">
                        {historyLoading
                          ? 'Loading Patient Card encounters…'
                          : historyError
                            ? 'Patient Card encounters could not be loaded.'
                            : 'No Patient Card encounters have been recorded in this folder.'}
                      </td>
                    </tr>
                  )}
                  {canAddNotes && (
                    <tr className="align-top">
                      <td className="border border-slate-500 px-2 py-2">
                        <label htmlFor="student-folder-note-date" className="sr-only">Date (DD/MM/YY)</label>
                        <input
                          id="student-folder-note-date"
                          value={noteDate}
                          onChange={(event) => {
                            setNoteDate(event.target.value);
                            setNoteError('');
                          }}
                          inputMode="numeric"
                          maxLength={8}
                          aria-label="Date (DD/MM/YY)"
                          className="w-full border-0 bg-transparent px-0 py-1 font-semibold text-slate-900 outline-none focus:ring-0"
                        />
                      </td>
                      <td className="border border-slate-500 p-0">
                        <form onSubmit={saveNote} className="p-2">
                          <label htmlFor="student-folder-note" className="sr-only">
                            Clinical / Encounter Notes{handwrittenNotes ? ' (by hand)' : ''}
                          </label>
                          <textarea
                            id="student-folder-note"
                            value={note}
                            onChange={(event) => {
                              setNote(event.target.value);
                              event.currentTarget.style.height = 'auto';
                              event.currentTarget.style.height = `${event.currentTarget.scrollHeight}px`;
                              setNoteError('');
                              setNoteNotice('');
                            }}
                            rows={7}
                            maxLength={5000}
                            spellCheck={false}
                            placeholder={handwrittenNotes
                              ? 'Write clinical / encounter notes by hand...'
                              : 'Type clinical / encounter notes here...'}
                            style={{
                              lineHeight: '1.65rem',
                              backgroundImage: 'linear-gradient(to bottom, transparent calc(100% - 1px), #cbd5e1 1px)',
                              backgroundSize: '100% 1.65rem',
                            }}
                            className={`w-full resize-none overflow-hidden border-0 bg-transparent px-2 py-0 text-slate-900 outline-none focus:ring-0 ${handwrittenNotes ? 'student-folder-handwriting' : ''}`}
                          />
                          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-2 pt-2">
                            <div>
                              {noteError && <p role="alert" className="text-rose-700">{noteError}</p>}
                              {note.trim() && !isValidNoteDate(noteDate) && !noteError && <p role="alert" className="text-rose-700">Enter the date in DD/MM/YY format.</p>}
                              {noteNotice && <p role="status" className="text-teal-800">{noteNotice}</p>}
                            </div>
                            <button
                              type="submit"
                              disabled={!note.trim() || !currentVisitId || savingNote || !isValidNoteDate(noteDate)}
                              className="rounded bg-teal-700 px-3 py-1.5 font-bold text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              {savingNote ? 'Saving…' : 'Save note'}
                            </button>
                          </div>
                        </form>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <footer className="mt-2 border-t border-slate-500 pt-2 text-slate-800">
              <p className="font-bold">Notes: Encounter notes must include:</p>
              <ol className="list-decimal space-y-0.5 pl-4">
                <li>Main diagnosis, written as Main Dx, followed by diagnosis according to the provider&apos;s clinical judgment (free diagnosis).</li>
                <li>Other diagnosis, if any.</li>
                <li>HMIS disease classification, written as HMIS Dx, corresponding to the Main Dx. It must be assigned by the health professional and written clearly in capital letters.</li>
              </ol>
              <p className="mt-1">Time may be written with date when required.</p>
              <p className="mt-1 text-right font-bold">FMOH Ver 02/02 Federal</p>
            </footer>
          </section>
        </div>

        <footer className="mt-4 flex flex-wrap justify-end gap-2 rounded-xl border border-slate-200 bg-white p-3">
          <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-4 py-2 font-semibold text-slate-700 hover:bg-slate-50">
            <Printer size={15} aria-hidden="true" /> Print
          </button>
          <button type="button" onClick={onClose} className="rounded-lg border border-slate-300 px-4 py-2 font-bold text-slate-700">Close</button>
          {onAction && actionLabel && (
            <button type="button" onClick={onAction} disabled={actionDisabled} className="rounded-lg bg-teal-700 px-4 py-2 font-bold text-white hover:bg-teal-800 disabled:opacity-50">
              {actionLabel}
            </button>
          )}
        </footer>
      </div>
      <style>{`
        .student-folder-paper,
        .student-folder-paper * {
          font-family: "Times New Roman", Times, serif !important;
          font-size: 12pt !important;
        }
        .student-folder-paper .student-folder-handwriting {
          font-family: "Caveat", "Patrick Hand", cursive !important;
          font-size: 16pt !important;
        }
        @media print {
          body * { visibility: hidden !important; }
          [role="dialog"], [role="dialog"] * { visibility: visible !important; }
          [role="dialog"] { position: absolute !important; inset: 0 !important; width: 100% !important; }
        }
      `}</style>
    </div>
  );
}

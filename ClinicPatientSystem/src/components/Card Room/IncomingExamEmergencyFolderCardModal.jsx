import { Printer, X } from 'lucide-react';
import IndividualFolderPaper from '../IndividualFolderPaper.jsx';
import { getPatientCardNoteRows } from '../../utils/patientCardNotes.js';

const hasValue = (value) => {
  if (value === null || value === undefined || value === '') return false;
  if (Array.isArray(value)) return value.some(hasValue);
  if (typeof value === 'object') return Object.values(value).some(hasValue);
  return true;
};

const firstValue = (...values) => values.find(hasValue) ?? '';

const formatValue = (value) => {
  if (!hasValue(value)) return '';
  if (Array.isArray(value)) {
    return value.map(formatValue).filter(Boolean).join(', ');
  }
  if (typeof value === 'object') {
    return Object.entries(value)
      .filter(([, entryValue]) => hasValue(entryValue))
      .map(([key, entryValue]) => `${key}: ${formatValue(entryValue)}`)
      .join(' · ');
  }
  return String(value);
};

const valueOrDash = (value) => formatValue(value) || '—';

const formatEncounterDate = (value) => {
  if (!value) return '—';
  if (/^\d{2}\/\d{2}\/\d{2}$/.test(String(value))) return String(value);
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
    timeZone: 'Africa/Addis_Ababa',
  }).format(date);
};

export default function IncomingExamEmergencyFolderCardModal({
  record,
  history,
  historyLoading,
  historyError,
  actionError,
  onClose,
  onConfirm,
  confirming,
}) {
  if (!record) return null;

  const handlePrint = () => window.print();
  const sourceFolder = record.folder || {};
  const folder = {
    ...sourceFolder,
    formVersion: firstValue(history?.formVersion, sourceFolder.formVersion, 'FMHO ver 02/02'),
    mrn: firstValue(history?.patientId, history?.cardNumber, sourceFolder.mrn, record.mrn),
    studentIdNo: firstValue(history?.universityIdNumber, sourceFolder.studentIdNo, record.studentIdNo),
    fullName: firstValue(history?.fullName, sourceFolder.fullName, record.studentName),
    firstName: firstValue(history?.firstName, sourceFolder.firstName),
    fatherName: firstValue(history?.fatherName, sourceFolder.fatherName),
    grandfatherName: firstValue(history?.grandfatherName, sourceFolder.grandfatherName),
    sex: firstValue(history?.sex, sourceFolder.sex, record.sex),
    age: firstValue(history?.age, sourceFolder.age, record.age),
    academicDepartment: firstValue(history?.academicDepartment, history?.campus, sourceFolder.academicDepartment),
    phoneNumber: firstValue(history?.phoneNumber, sourceFolder.phoneNumber),
    region: firstValue(history?.region, sourceFolder.region),
    town: firstValue(history?.town, sourceFolder.town),
    woreda: firstValue(history?.woreda, sourceFolder.woreda),
    kebele: firstValue(history?.kebele, sourceFolder.kebele),
    folderStatus: firstValue(history?.folderStatus, sourceFolder.folderStatus),
  };
  const historyEncounters = history?.history || [];
  const isCurrentEncounter = (encounter) => [
    encounter.id,
    encounter.visitId,
  ].some((reference) => reference && [
    record.visitId,
    record.visitReference,
  ].some((currentReference) => currentReference && String(reference) === String(currentReference)));
  const currentEncounterIncluded = historyEncounters.some(isCurrentEncounter);
  const encounters = currentEncounterIncluded
    ? historyEncounters
    : [...historyEncounters, record];
  return (
    <div className="fixed inset-x-0 bottom-0 top-[72px] z-20 flex items-center justify-center overflow-y-auto bg-slate-950/60 p-3 sm:p-6 lg:left-64 lg:z-50">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="incoming-card-title"
        className="my-auto max-h-[calc(100dvh-6rem)] w-full max-w-4xl overflow-y-auto rounded-2xl bg-white shadow-2xl sm:max-h-[calc(100dvh-7rem)] print:max-h-none print:max-w-none print:overflow-visible print:rounded-none print:shadow-none"
      >
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 print:hidden">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-teal-700">Individual Folder · {folder.formVersion || 'FMHO ver 02/02'}</p>
            <h2 id="incoming-card-title" className="mt-1 text-lg font-bold text-slate-900">
              {folder.fullName || 'Patient Card'}
            </h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close patient card" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100">
            <X size={19} aria-hidden="true" />
          </button>
        </div>

        <article className="mx-auto max-w-3xl p-5 text-slate-950 sm:p-8 print:max-w-none print:p-8">
          <IndividualFolderPaper
            className="mx-auto w-full max-w-3xl"
            facilityName={history?.facilityName || 'MAU Campus Student Clinic'}
            registrationDate={formatEncounterDate(history?.dateOfRegistration || history?.createdAt)}
            medicalRecordNumber={folder.mrn}
            firstName={folder.firstName || folder.fullName}
            fatherName={folder.fatherName}
            grandfatherName={folder.grandfatherName}
            sex={folder.sex}
            dobDay={history?.dobDay}
            dobMonth={history?.dobMonth}
            dobYear={history?.dobYear}
            dateOfBirth={formatEncounterDate(history?.dateOfBirth)}
            age={folder.age == null || folder.age === '' ? '' : `${folder.age} years`}
            address={history?.address}
            region={folder.region}
            woredaSubcity={history?.woredaSubcity || folder.woreda}
            department={folder.academicDepartment || history?.departmentFaculty}
            kebele={folder.kebele}
            studentIdNumber={history?.universityIdNumber || folder.studentIdNo}
            phoneNumber={folder.phoneNumber}
          />

          <section className="mt-6">
            <header className="border-b-2 border-slate-900 pb-3 text-center">
              <h2 className="text-lg font-extrabold tracking-wide">MEKDELA AMBA UNIVERSITY</h2>
              <p className="mt-1 text-sm font-bold">PATIENT CARD (FMOH Ver 02/02 Federal)</p>
            </header>
            {historyError && <p role="alert" className="mt-3 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">{historyError}</p>}
            {actionError && <p role="alert" className="mt-3 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">{actionError}</p>}
            {historyLoading && <p role="status" className="mt-3 rounded-lg bg-slate-100 p-3 text-xs text-slate-600">Loading the student’s permanent patient-card history…</p>}
            <dl className="mt-3 grid grid-cols-2 border border-slate-700 sm:grid-cols-4">
              {[
                ['MEDICAL RECORD NUMBER', folder.mrn],
                ['NAME', folder.fullName],
                ['AGE', folder.age == null ? '' : `${folder.age} years`],
                ['SEX', folder.sex],
              ].map(([label, value]) => (
                <div key={label} className="min-w-0 border-b border-r border-slate-400 px-2 py-2 last:border-r-0 sm:border-b-0">
                  <dt className="text-[9px] font-bold tracking-wide text-slate-600">{label}</dt>
                  <dd className="mt-0.5 min-h-5 break-words font-semibold text-slate-950">{valueOrDash(value)}</dd>
                </div>
              ))}
            </dl>
            <div className="mt-3">
              <table className="w-full table-fixed border-collapse text-left text-xs">
                <thead>
                  <tr>
                    <th className="w-[20%] border border-slate-700 px-2 py-2 text-left font-bold text-slate-900">Date<br />(DD/MM/YY)</th>
                    <th className="border border-slate-700 px-2 py-2 text-left font-bold text-slate-900">Clinical / Encounter Notes</th>
                  </tr>
                </thead>
                <tbody>
                  {encounters.map((encounter) => {
                    const isCurrent = isCurrentEncounter(encounter);
                    const noteRows = getPatientCardNoteRows({
                      ...encounter,
                      writtenEncounterNotes: isCurrent
                        ? record.writtenEncounterNotes
                        : encounter.writtenEncounterNotes,
                    });
                    const rows = noteRows.length
                      ? noteRows
                      : [{
                          id: `${encounter.id || encounter.visitId || record.visitId}-empty-note`,
                          date: encounter.encounterDate || encounter.visitDate,
                          note: '',
                        }];
                    return (
                      rows.map((row) => (
                        <tr key={row.id} className="break-inside-avoid align-top">
                          <td className="break-words border border-slate-700 px-2 py-3 align-top">
                            {formatEncounterDate(row.date || encounter.encounterDate || encounter.visitDate || (isCurrent ? record.clinicalCompletedAt : ''))}
                          </td>
                          <td className="border border-slate-700 px-2 py-3 align-top">
                            <p className="whitespace-pre-wrap break-words text-slate-950">{row.note}</p>
                          </td>
                        </tr>
                      ))
                    );
                  })}
                  {!encounters.length && (
                    <tr>
                      <td className="border border-slate-700 px-2 py-3" />
                      <td className="border border-slate-700 px-2 py-3 text-slate-500">No Patient Card encounters have been recorded in this folder.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <section className="mt-5 border border-slate-800 p-3 text-xs leading-5">
            <h3 className="font-bold uppercase">Clinical note guidelines</h3>
            <ol className="mt-1 list-decimal space-y-0.5 pl-5">
              <li>Write the main diagnosis as “Main Dx” followed by the provider’s clinical diagnosis.</li>
              <li>Record any other diagnosis when applicable.</li>
              <li>Write “HMIS Dx” followed by the applicable disease classification in clear CAPITAL LETTERS.</li>
            </ol>
          </section>

          <footer className="mt-5 border-t border-slate-400 pt-2 text-center text-xs font-semibold">
            FMOH Ver 02/02 Federal
          </footer>
        </article>

        <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-4 print:hidden">
          <button type="button" onClick={handlePrint} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100">
            <Printer size={16} aria-hidden="true" /> Print
          </button>
          {record.handoverStatus !== 'Received & Archived' && (
            <button type="button" onClick={() => onConfirm(record)} disabled={confirming} className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50">
              {confirming ? 'Confirming…' : 'Confirm Folder Received'}
            </button>
          )}
        </div>
      </section>
      <style>{`
        @media print {
          body * { visibility: hidden !important; }
          [role="dialog"], [role="dialog"] * { visibility: visible !important; }
          [role="dialog"] { position: absolute !important; inset: 0 !important; width: 100% !important; }
        }
      `}</style>
    </div>
  );
}

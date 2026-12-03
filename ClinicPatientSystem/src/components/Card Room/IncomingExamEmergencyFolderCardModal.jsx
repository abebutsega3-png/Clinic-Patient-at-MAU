import { Printer, X } from 'lucide-react';

const valueOrDash = (value) =>
  value === null || value === undefined || value === '' ? '—' : String(value);

const formatEncounterDate = (value) => {
  if (!value) return '—';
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
  const folder = record.folder || {};
  const historyEncounters = history?.history || [];
  const currentEncounterIncluded = historyEncounters.some(
    (encounter) =>
      encounter.id === record.visitId ||
      encounter.visitId === record.visitReference ||
      encounter.visitId === record.visitId
  );
  const encounters = currentEncounterIncluded
    ? historyEncounters
    : [...historyEncounters, record];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/60 p-3 sm:p-6">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="incoming-card-title"
        className="my-auto max-h-[95vh] w-full max-w-4xl overflow-y-auto rounded-2xl bg-white shadow-2xl print:max-h-none print:max-w-none print:overflow-visible print:rounded-none print:shadow-none"
      >
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 print:hidden">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-teal-700">Individual Folder · {folder.formVersion || 'FMOH ver 02/02'}</p>
            <h2 id="incoming-card-title" className="mt-1 text-lg font-bold text-slate-900">
              {record.studentName || 'Patient Card'}
            </h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close patient card" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100">
            <X size={19} aria-hidden="true" />
          </button>
        </div>

        <article className="mx-auto max-w-3xl p-5 text-slate-950 sm:p-8 print:max-w-none print:p-8">
          <section>
            <header className="border-b-2 border-slate-900 pb-3 text-center">
              <h1 className="text-lg font-extrabold tracking-wide">MEKDELA AMBA UNIVERSITY</h1>
              <p className="mt-1 text-sm font-bold">INDIVIDUAL FOLDER ({folder.formVersion || 'FMOH ver 02/02'})</p>
            </header>
            <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 border-b border-slate-400 pb-4 text-xs sm:grid-cols-3">
              {[
                ['MRN', folder.mrn || record.mrn],
                ['Student ID No.', folder.studentIdNo || record.studentIdNo],
                ['First Name', folder.firstName],
                ["Father's Name", folder.fatherName],
                ["Grandfather's Name", folder.grandfatherName],
                ['Sex', folder.sex || record.sex],
                ['Age', folder.age == null ? record.age : `${folder.age} years`],
                ['Department', folder.academicDepartment],
                ['Phone Number', folder.phoneNumber],
                ['Region', folder.region],
                ['Woreda / Subcity', folder.woreda],
                ['Kebele', folder.kebele],
                ['Folder Status', folder.folderStatus],
              ].map(([label, value]) => (
                <div key={label} className="border-b border-slate-200 pb-1">
                  <dt className="font-bold text-slate-600">{label}</dt>
                  <dd className="mt-0.5 break-words font-medium">{valueOrDash(value)}</dd>
                </div>
              ))}
            </dl>
          </section>

          <section className="mt-6">
            <header className="border-b-2 border-slate-900 pb-3 text-center">
              <h2 className="text-lg font-extrabold tracking-wide">MEKDELA AMBA UNIVERSITY</h2>
              <p className="mt-1 text-sm font-bold">PATIENT CARD (FMOH Ver 02/02)</p>
            </header>
            {historyError && <p role="alert" className="mt-3 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">{historyError}</p>}
            {actionError && <p role="alert" className="mt-3 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">{actionError}</p>}
            {historyLoading && <p role="status" className="mt-3 rounded-lg bg-slate-100 p-3 text-xs text-slate-600">Loading the student’s permanent patient-card history…</p>}
            {history?.clinicalRecordsRestricted && <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">Clinical details are restricted for your role. Contact an administrator if this card needs clinical verification.</p>}
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[760px] border-collapse text-left text-xs">
                <thead>
                  <tr className="bg-slate-100 uppercase">
                    <th className="border border-slate-700 px-2 py-2">Date (DD/MM/YY)</th>
                    <th className="border border-slate-700 px-2 py-2">Room / Provider</th>
                    <th className="border border-slate-700 px-2 py-2">Encounter Notes</th>
                    <th className="border border-slate-700 px-2 py-2">Main Dx</th>
                    <th className="border border-slate-700 px-2 py-2">Other Diagnosis</th>
                    <th className="border border-slate-700 px-2 py-2">HMIS Dx</th>
                    <th className="border border-slate-700 px-2 py-2">Handover</th>
                  </tr>
                </thead>
                <tbody>
                  {encounters.map((encounter) => {
                    const isCurrentEncounter =
                      encounter.id === record.visitId ||
                      encounter.visitId === record.visitReference ||
                      encounter.visitId === record.visitId;
                    return (
                      <tr key={encounter.id || encounter.visitId || record.visitId} className="align-top">
                        <td className="border border-slate-700 px-2 py-3">{formatEncounterDate(encounter.encounterDate || encounter.visitDate)}</td>
                        <td className="border border-slate-700 px-2 py-3">
                          <p>{valueOrDash(encounter.roomName || encounter.queue?.department || (isCurrentEncounter ? record.originatingRoom : ''))}</p>
                          <p className="mt-1">{valueOrDash(encounter.providerName || encounter.provider || (isCurrentEncounter ? record.providerName : ''))}</p>
                        </td>
                        <td className="border border-slate-700 px-2 py-3 uppercase">{valueOrDash(encounter.encounterNotes || (isCurrentEncounter ? record.encounterNotes : '')).toUpperCase()}</td>
                        <td className="border border-slate-700 px-2 py-3 uppercase">{valueOrDash(encounter.mainDx || encounter.diagnosis || (isCurrentEncounter ? record.mainDx : '')).toUpperCase()}</td>
                        <td className="border border-slate-700 px-2 py-3 uppercase">{valueOrDash(encounter.otherDiagnosis || (isCurrentEncounter ? record.otherDx : '')).toUpperCase()}</td>
                        <td className="border border-slate-700 px-2 py-3 uppercase">{valueOrDash(encounter.hmisDx || encounter.hmisDiagnosis || (isCurrentEncounter ? record.hmisDx : '')).toUpperCase()}</td>
                        <td className="border border-slate-700 px-2 py-3">
                          <p>{valueOrDash(encounter.queue?.handoverStatus || (isCurrentEncounter ? record.handoverStatus : ''))}</p>
                          {encounter.queue?.receivedByStaffName && <p className="mt-1">Received by {encounter.queue.receivedByStaffName}</p>}
                        </td>
                      </tr>
                    );
                  })}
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
            FMOH Ver 02/02 Folder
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

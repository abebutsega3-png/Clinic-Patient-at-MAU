import { useEffect, useState } from 'react';
import { ArrowRight, Pencil, Printer, X } from 'lucide-react';

const isFolderAvailable = (status) =>
  ['In Card Room', 'Available', 'Available in Card Room'].includes(status);

const displayName = (value) => String(value || '')
  .trim()
  .toLocaleLowerCase()
  .replace(/(^|[\s'-])([a-z])/g, (_, separator, letter) => `${separator}${letter.toLocaleUpperCase()}`);

const displayDate = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '—'
    : new Intl.DateTimeFormat('en-GB', {
        day: '2-digit',
        month: '2-digit',
        year: '2-digit',
        timeZone: 'Africa/Addis_Ababa',
      }).format(date);
};

const displayValue = (value) => value === null || value === undefined || value === '' ? 'Not recorded' : value;

export default function IndividualFolderAndCardDetailModal({
  folder,
  encounters = [],
  clinicalRecordsRestricted = false,
  onClose,
  onEdit,
  onRoute,
}) {
  const [printTarget, setPrintTarget] = useState('');
  const studentName = displayName(folder.full_name || [
    folder.first_name,
    folder.father_name,
    folder.grandfather_name,
  ].filter(Boolean).join(' '));
  const available = isFolderAvailable(folder.folder_status);

  const print = (target) => {
    setPrintTarget(target);
    window.requestAnimationFrame(() => window.print());
  };

  useEffect(() => {
    const resetPrintTarget = () => setPrintTarget('');
    window.addEventListener('afterprint', resetPrintTarget);
    return () => window.removeEventListener('afterprint', resetPrintTarget);
  }, []);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/60 p-3 sm:p-5"
      data-print-target={printTarget}
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <style>{`
        @media print {
          @page { size: A4 portrait; margin: 10mm; }
          body * { visibility: hidden !important; }
          [data-print-target="folder"] .individual-folder-print,
          [data-print-target="folder"] .individual-folder-print *,
          [data-print-target="card"] .individual-card-print,
          [data-print-target="card"] .individual-card-print * { visibility: visible !important; }
          [data-print-target="folder"] .individual-folder-print,
          [data-print-target="card"] .individual-card-print { position: absolute; inset: 0 auto auto 0; width: 100%; max-width: none; margin: 0; }
          .individual-folder-no-print { display: none !important; }
        }
      `}</style>
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="individual-folder-detail-title"
        className="my-auto max-h-[calc(100vh-1.5rem)] w-full max-w-6xl overflow-y-auto rounded-2xl bg-slate-50 p-3 shadow-2xl sm:max-h-[calc(100vh-2.5rem)] sm:p-5"
      >
        <header className="individual-folder-no-print mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-teal-700">FMOH ver 02/02 · Individual Folder</p>
            <h2 id="individual-folder-detail-title" className="mt-1 text-xl font-bold text-slate-900">{studentName}</h2>
            <p className="mt-1 text-sm text-slate-500">MRN {folder.mrn} · Student ID {folder.student_id_no || '—'}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close folder details" className="rounded-lg p-2 text-slate-500 hover:bg-white hover:text-slate-900">
            <X size={19} aria-hidden="true" />
          </button>
        </header>

        <section className="individual-folder-print rounded-xl border-2 border-slate-300 bg-white p-4 sm:p-6">
          <header className="border-b-2 border-slate-500 pb-3 text-center">
            <h3 className="text-base font-extrabold tracking-wide text-slate-950">MEKDELA AMBA UNIVERSITY</h3>
            <p className="mt-0.5 text-sm font-bold tracking-widest text-slate-800">INDIVIDUAL FOLDER</p>
            <p className="mt-1 text-xs font-semibold text-slate-600">FMOH ver 02/02</p>
          </header>
          <h4 className="mt-4 text-sm font-bold text-slate-900">Student Folder Details</h4>
          <dl className="mt-3 grid gap-x-5 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
            {[
              ['Medical Record Number', folder.mrn],
              ['Student ID No.', folder.student_id_no],
              ['First name', displayName(folder.first_name)],
              ["Father's name", displayName(folder.father_name)],
              ["Grandfather's name", displayName(folder.grandfather_name)],
              ['Sex', displayName(folder.sex)],
              ['Age', folder.age == null ? '' : `${folder.age} years`],
              ['Department', folder.department],
              ['Phone number', folder.phone_number],
              ['Region', folder.region],
              ['Woreda / Subcity', folder.woreda_subcity],
              ['Kebele', folder.kebele],
              ['Folder status', folder.folder_status],
              ['Created', displayDate(folder.created_at)],
            ].map(([label, value]) => (
              <div key={label} className="min-w-0 border-b border-slate-100 pb-2">
                <dt className="text-[11px] font-medium text-slate-500">{label}</dt>
                <dd className="mt-0.5 break-words text-sm font-semibold text-slate-800">{displayValue(value)}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="individual-card-print mt-4 rounded-xl border-2 border-slate-300 bg-white p-4 sm:p-6">
          <header className="border-b-2 border-slate-500 pb-3 text-center">
            <h3 className="text-base font-extrabold tracking-wide text-slate-950">MEKDELA AMBA UNIVERSITY</h3>
            <p className="mt-0.5 text-sm font-bold tracking-widest text-slate-800">PATIENT CARD</p>
            <p className="mt-1 text-xs font-semibold text-slate-600">FMOH Ver 02/02 · Contained in the Individual Folder</p>
          </header>
          <dl className="mt-3 grid grid-cols-2 border border-slate-300 sm:grid-cols-4">
            {[
              ['NAME', studentName],
              ['MEDICAL RECORD NUMBER', folder.mrn],
              ['AGE', folder.age == null ? '' : `${folder.age} years`],
              ['SEX', displayName(folder.sex)],
            ].map(([label, value]) => (
              <div key={label} className="border-b border-r border-slate-300 px-2 py-2 last:border-r-0 sm:border-b-0">
                <dt className="text-[9px] font-bold tracking-wide text-slate-600">{label}</dt>
                <dd className="mt-0.5 min-h-4 break-words text-xs font-semibold text-slate-900">{value || ''}</dd>
              </div>
            ))}
          </dl>

          {clinicalRecordsRestricted && (
            <p className="individual-folder-no-print mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              Clinical notes, diagnoses, and provider details require clinical-record access. Encounter dates, rooms, and statuses remain visible.
            </p>
          )}
          <div className="mt-3">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="bg-slate-100">
                  <th className="w-[18%] border border-slate-500 px-2 py-2 text-left text-[10px] font-bold text-slate-800">Date (DD/MM/YY)</th>
                  <th className="border border-slate-500 px-2 py-2 text-left text-[10px] font-bold text-slate-800">Clinical Encounter Notes</th>
                </tr>
              </thead>
              <tbody>
                {encounters.length ? encounters.map((encounter) => (
                  <tr key={encounter.id} className="break-inside-avoid align-top">
                    <td className="whitespace-nowrap border border-slate-400 px-2 py-2 text-xs font-semibold">{displayDate(encounter.visit_date)}</td>
                    <td className="border border-slate-400 px-2 py-2">
                      <dl className="grid gap-x-4 gap-y-1.5 sm:grid-cols-2">
                        {[
                          ['Room', encounter.room_name],
                          ['Queue / Visit ID', encounter.queue_number || encounter.visit_id],
                          ['Encounter Notes', encounter.encounter_notes],
                          ['Main Dx', encounter.main_dx],
                          ['Other Diagnosis', encounter.other_diagnosis],
                          ['HMIS Dx', encounter.hmis_dx],
                          ['Provider', encounter.provider_name],
                          ['Status', encounter.handover_status || encounter.status || 'Recorded'],
                        ].map(([label, value]) => (
                          <div key={label} className={label === 'Encounter Notes' ? 'sm:col-span-2' : ''}>
                            <dt className="inline text-[9px] font-bold text-slate-600">{label}: </dt>
                            <dd className={`inline whitespace-pre-wrap break-words text-[10px] text-slate-900 ${label === 'HMIS Dx' ? 'font-bold uppercase' : ''}`}>{displayValue(value)}</dd>
                          </div>
                        ))}
                      </dl>
                    </td>
                  </tr>
                )) : (
                  <tr><td colSpan={2} className="border border-slate-400 px-3 py-6 text-center text-sm text-slate-500">No Patient Card encounters have been recorded in this folder.</td></tr>
                )}
              </tbody>
            </table>
          </div>
          <footer className="mt-4 border-t border-slate-400 pt-2 text-[9px] leading-4 text-slate-800">
            <p className="font-bold">Notes Encounter Notes Must Include:</p>
            <ol className="list-decimal space-y-0.5 pl-4">
              <li>Main diagnosis, written as Main Dx, according to the provider's clinical judgment.</li>
              <li>Other diagnosis, if any.</li>
              <li>HMIS Dx must correspond to the HMIS disease classification, be assigned by the health professional, and be written clearly in capital letters.</li>
            </ol>
            <p className="mt-1 text-right font-bold">FMOH Ver 02/02 Folder</p>
          </footer>
        </section>

        <div className="individual-folder-no-print mt-4 flex flex-wrap justify-between gap-2">
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => print('folder')} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100">
              <Printer size={15} aria-hidden="true" /> Print Folder
            </button>
            <button type="button" onClick={() => print('card')} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100">
              <Printer size={15} aria-hidden="true" /> Print Card
            </button>
            <button type="button" onClick={onEdit} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100">
              <Pencil size={15} aria-hidden="true" /> Edit Details
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {available && (
              <button type="button" onClick={onRoute} className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-3 py-2 text-sm font-semibold text-white hover:bg-teal-800">
                Route Student <ArrowRight size={15} aria-hidden="true" />
              </button>
            )}
            <button type="button" onClick={onClose} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100">Close</button>
          </div>
        </div>
      </section>
    </div>
  );
}

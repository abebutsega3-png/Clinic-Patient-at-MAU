import { useEffect, useState } from 'react';
import { ArrowRight, Printer, X } from 'lucide-react';
import { useAuth } from '../../components/context/AuthContext.jsx';
import IndividualFolderPaper from '../IndividualFolderPaper.jsx';
import { getPatientCardNoteRows } from '../../utils/patientCardNotes.js';
import { fetchCardRoomSettings } from '../../services/cardRoomSettingsApi.js';

const defaultFormSettings = {
  clinicHeaderTitle: 'MAU Campus Student Clinic',
  unitDisplayName: 'Mekdela Amba University',
  individualFolderFormLabel: 'FMOH ver 02/02',
  patientCardFormLabel: 'PATIENT CARD FMOH Ver 02/02 Federal',
  printLayoutMode: 'combined',
};

const isFolderAvailable = (status) =>
  ['In Card Room', 'Available', 'Available in Card Room'].includes(status);

const displayName = (value) => String(value || '')
  .trim()
  .toLocaleLowerCase()
  .replace(/(^|[\s'-])([a-z])/g, (_, separator, letter) => `${separator}${letter.toLocaleUpperCase()}`);

const displayDate = (value) => {
  if (!value) return '—';
  if (typeof value === 'string' && /^\d{2}\/\d{2}\/\d{2}$/.test(value)) return value;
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

export default function IndividualFolderAndCardDetailModal({
  folder,
  encounters = [],
  clinicalRecordsRestricted = false,
  onClose,
  onEdit,
  onRoute,
}) {
  const { token } = useAuth();
  const [printTarget, setPrintTarget] = useState('');
  const [formSettings, setFormSettings] = useState(defaultFormSettings);
  const [settingsError, setSettingsError] = useState('');
  const studentName = displayName(
    [folder.first_name, folder.father_name].filter(Boolean).join(' ') ||
    String(folder.full_name || '').trim().split(/\s+/).slice(0, 2).join(' ')
  );
  const available = isFolderAvailable(folder.folder_status);
  const patientCardRows = encounters.flatMap((encounter) => {
    const noteRows = getPatientCardNoteRows(encounter);
    return noteRows.length
      ? noteRows
      : [{
          id: `${encounter.id}-empty-note`,
          date: encounter.visit_date || encounter.visitDate || encounter.encounterDate,
          note: '',
        }];
  });

  const print = (target) => {
    setPrintTarget(target);
    window.requestAnimationFrame(() => window.print());
  };

  useEffect(() => {
    const resetPrintTarget = () => setPrintTarget('');
    window.addEventListener('afterprint', resetPrintTarget);
    return () => window.removeEventListener('afterprint', resetPrintTarget);
  }, []);

  useEffect(() => {
    if (!token) return undefined;
    const controller = new AbortController();
    fetchCardRoomSettings(token, controller.signal)
      .then((settings) => {
        setFormSettings({ ...defaultFormSettings, ...settings });
        setSettingsError('');
      })
      .catch((loadError) => {
        if (!controller.signal.aborted) {
          setSettingsError(loadError.message || 'Unable to load the saved folder and card labels.');
        }
      });
    return () => controller.abort();
  }, [token]);

  return (
    <div
      className="fixed inset-x-0 bottom-0 top-[72px] z-20 flex items-center justify-center overflow-y-auto bg-slate-950/60 p-3 sm:p-5 lg:left-64 lg:z-50"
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
          [data-print-target="card"] .individual-card-print *,
          [data-print-target="combined"] .individual-folder-print,
          [data-print-target="combined"] .individual-folder-print *,
          [data-print-target="combined"] .individual-card-print,
          [data-print-target="combined"] .individual-card-print * { visibility: visible !important; }
          [data-print-target="folder"] .individual-folder-print,
          [data-print-target="card"] .individual-card-print { position: absolute; inset: 0 auto auto 0; width: 100%; max-width: none; margin: 0; }
          [data-print-target="combined"] .individual-folder-print,
          [data-print-target="combined"] .individual-card-print { position: static; width: 100%; max-width: none; margin: 0; }
          [data-print-target="combined"] .individual-card-print { break-before: page; }
          .individual-folder-no-print { display: none !important; }
        }
      `}</style>
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="individual-folder-detail-title"
        className="my-auto max-h-[calc(100dvh-6rem)] w-full max-w-6xl overflow-y-auto rounded-2xl bg-slate-50 p-3 shadow-2xl sm:max-h-[calc(100dvh-7rem)] sm:p-5"
      >
        <header className="individual-folder-no-print mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-teal-700">{formSettings.individualFolderFormLabel} · Individual Folder</p>
            <h2 id="individual-folder-detail-title" className="mt-1 text-xl font-bold text-slate-900">{studentName}</h2>
            <p className="mt-1 text-sm text-slate-500">MRN {folder.mrn} · Student ID {folder.student_id_no || '—'}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close folder details" className="rounded-lg p-2 text-slate-500 hover:bg-white hover:text-slate-900">
            <X size={19} aria-hidden="true" />
          </button>
        </header>

        {settingsError && (
          <p role="alert" className="individual-folder-no-print mb-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
            {settingsError} Showing the standard form labels.
          </p>
        )}

        <IndividualFolderPaper
          className="individual-folder-print rounded-xl"
          universityName={formSettings.unitDisplayName}
          folderFormLabel={formSettings.individualFolderFormLabel}
          facilityName={formSettings.clinicHeaderTitle}
          registrationDate={folder.created_at ? displayDate(folder.created_at) : ''}
          medicalRecordNumber={folder.mrn}
          firstName={displayName(folder.first_name) || studentName}
          fatherName={displayName(folder.father_name)}
          grandfatherName={displayName(folder.grandfather_name)}
          sex={displayName(folder.sex)}
          dateOfBirth={folder.date_of_birth ? displayDate(folder.date_of_birth) : ''}
          age={folder.age == null ? '' : `${folder.age} years`}
          address={folder.address}
          region={folder.region}
          woredaSubcity={folder.woreda_subcity}
          department={folder.department}
          kebele={folder.kebele}
          studentIdNumber={folder.student_id_no}
          phoneNumber={folder.phone_number}
        />

        <section className="individual-card-print mt-4 rounded-xl border-2 border-slate-300 bg-white p-4 sm:p-6">
          <header className="border-b-2 border-slate-500 pb-3 text-center">
            <h3 className="text-base font-extrabold tracking-wide text-slate-950">{formSettings.unitDisplayName}</h3>
            <p className="mt-0.5 text-sm font-bold tracking-widest text-slate-800">PATIENT CARD</p>
            <p className="mt-1 text-xs font-semibold text-slate-600">{formSettings.patientCardFormLabel} · Contained in the Individual Folder</p>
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
                {patientCardRows.length ? patientCardRows.map((row) => (
                  <tr key={row.id} className="break-inside-avoid align-top">
                    <td className="whitespace-nowrap border border-slate-400 px-2 py-2 text-xs font-semibold">{displayDate(row.date)}</td>
                    <td className="border border-slate-400 px-2 py-2">
                      <p className="whitespace-pre-wrap break-words text-[10px] text-slate-900">{row.note}</p>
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
            <p className="mt-1 text-right font-bold">{formSettings.patientCardFormLabel}</p>
          </footer>
        </section>

        <div className="individual-folder-no-print mt-4 flex flex-wrap justify-between gap-2">
          <div className="flex flex-wrap gap-2">
            {formSettings.printLayoutMode === 'combined' ? (
              <button type="button" onClick={() => print('combined')} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100">
                <Printer size={15} aria-hidden="true" /> Print Folder &amp; Card
              </button>
            ) : (
              <>
                <button type="button" onClick={() => print('folder')} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100">
                  <Printer size={15} aria-hidden="true" /> Print Folder
                </button>
                <button type="button" onClick={() => print('card')} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100">
                  <Printer size={15} aria-hidden="true" /> Print Card
                </button>
              </>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {available && onRoute && (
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

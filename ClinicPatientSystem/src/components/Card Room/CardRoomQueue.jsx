import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Clock3,
  Eye,
  ArrowLeftRight,
  PhoneCall,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Send,
  Users,
  X,
} from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { io } from 'socket.io-client';
import mauLogo from '../../assets/image8.png';

const PAGE_SIZE = 20;
const queueStatuses = [
  ['waiting', 'Waiting'],
  ['called', 'Called'],
  ['routed', 'Routed to Department'],
  ['sent_to_examination', 'Sent to Examination'],
  ['in_progress', 'In Progress'],
  ['completed', 'Completed'],
  ['no_show', 'No-show'],
  ['cancelled', 'Cancelled'],
  ['returned', 'Returned'],
];
const queueStatusFilters = [
  ['waiting', 'Waiting'],
  ['in_progress', 'In Progress'],
  ['returned', 'Returned'],
  ['cancelled', 'Cancelled'],
];

const getClinicDate = () => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Africa/Addis_Ababa',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
}).format(new Date());

const formatTime = (date) => {
  if (!date) return '—';
  const parsed = new Date(date);
  return Number.isNaN(parsed.getTime())
    ? '—'
    : new Intl.DateTimeFormat('en', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Addis_Ababa' }).format(parsed);
};

const formatDate = (date) => {
  if (!date) return '—';
  const parsed = new Date(date);
  return Number.isNaN(parsed.getTime())
    ? '—'
    : new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'Africa/Addis_Ababa' }).format(parsed);
};

const formatPatientCardDate = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Addis_Ababa',
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
  }).format(date);
};

const titleCase = (value) => String(value || '')
  .trim()
  .toLocaleLowerCase()
  .replace(/(^|[\s'-])([a-z])/g, (_, separator, letter) => `${separator}${letter.toLocaleUpperCase()}`);

const departmentLabel = (value) => String(value || '')
  .trim()
  .split(/\s+/)
  .map((word) => /^[A-Z0-9]{2,4}$/.test(word)
    ? word
    : word.length <= 3 && word === word.toLocaleLowerCase()
      ? word.toLocaleUpperCase()
      : titleCase(word))
  .join(' ');

const isEmergencyRoom = (department) => /^emergency/i.test(String(department || '').trim());

const folderStatusLabel = (status) => (
  status === 'Returned' || status === 'Returned to Card Room'
    ? 'Returned to Card Room'
    : status || 'In Card Room'
);

const canEscalateQueue = (queue, isToday) => Boolean(
  queue &&
  isToday &&
  ['waiting', 'called', 'routed', 'sent_to_examination'].includes(queue.status) &&
  !['returned', 'cancelled', 'completed', 'no_show'].includes(queue.status) &&
  !(isEmergencyRoom(queue.department) && queue.priority === 'Emergency')
);

const canSendQueueFolder = (queue, isToday) => Boolean(
  queue &&
  isToday &&
  queue.folderHandoverStatus === 'In Card Room' &&
  ['waiting', 'called', 'routed', 'sent_to_examination', 'in_progress'].includes(queue.status)
);

const readErrorMessage = async (response) => {
  const result = await response.json().catch(() => ({}));
  return result.message || `Request failed (${response.status}).`;
};

const statusLabel = (status, department = '') => status === 'routed'
  ? `Routed to ${department || 'Department'}`
  : status === 'returned'
    ? 'Returned to Card Room'
    : queueStatuses.find(([value]) => value === status)?.[1] || status;

const statusClasses = {
  waiting: 'bg-amber-50 text-amber-800 ring-amber-200',
  called: 'bg-sky-50 text-sky-800 ring-sky-200',
  routed: 'bg-teal-50 text-teal-800 ring-teal-200',
  sent_to_examination: 'bg-teal-50 text-teal-800 ring-teal-200',
  in_progress: 'bg-violet-50 text-violet-800 ring-violet-200',
  completed: 'bg-slate-100 text-slate-700 ring-slate-200',
  returned: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  no_show: 'bg-orange-50 text-orange-800 ring-orange-200',
  cancelled: 'bg-rose-50 text-rose-800 ring-rose-200',
};

function QueueFolderLogo() {
  const [logoError, setLogoError] = useState(false);

  return logoError ? (
    <span role="img" aria-label="Mekdela Amba University logo unavailable" className="mx-auto flex h-16 w-16 items-center justify-center rounded-full border border-slate-400 text-xs font-black text-slate-700">MAU</span>
  ) : (
    <img
      src={mauLogo}
      alt="Mekdela Amba University Logo"
      onError={() => setLogoError(true)}
      className="mx-auto h-16 w-16 object-contain"
    />
  );
}

function QueueDetails({ queue, token, onClose }) {
  const patient = queue.patient || {};
  const [history, setHistory] = useState(null);
  const [historyLoading, setHistoryLoading] = useState(Boolean(patient.id));
  const [historyError, setHistoryError] = useState('');
  useEffect(() => {
    if (!patient.id) return undefined;
    let active = true;
    fetch(`/api/card-room/patients/${encodeURIComponent(patient.id)}/history`, {
      headers: { Authorization: `Bearer ${token}` },
    }).then(async (response) => {
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.success) throw new Error(result.message || 'Unable to load folder history.');
      if (active) setHistory(result.data);
    }).catch((error) => {
      if (active) setHistoryError(error.message || 'Unable to load folder history.');
    }).finally(() => {
      if (active) setHistoryLoading(false);
    });
    return () => { active = false; };
  }, [patient.id, token]);
  const folder = history || patient;
  const address = [
    folder.region,
    folder.woredaSubcity || folder.woreda,
    folder.kebele,
  ].filter(Boolean).join(', ') || folder.address;
  const fullName = folder.fullName || titleCase(queue.patientName);
  const birthDate = [folder.dobDay, folder.dobMonth, folder.dobYear].every(
    (part) => part !== null && part !== undefined && part !== ''
  )
    ? `${folder.dobDay}/${folder.dobMonth}/${folder.dobYear} E.C.`
    : formatDate(folder.dateOfBirth);
  const folderFields = [
    ['Name of Facility', folder.facilityName || 'MAU Campus Student Clinic'],
    ['Medical Record Number', folder.medicalRecordNumber || folder.patientId || queue.patientId],
    ['Date of Registration', formatDate(folder.dateOfRegistration || folder.createdAt)],
    ['Name', fullName],
    ["Father's Name", folder.fatherName],
    ["Grandfather's Name", folder.grandfatherName],
    ['Sex', folder.sex],
    ['Date of Birth (E.C.)', birthDate],
    ['Age', folder.age == null ? '' : `${folder.age} years`],
    ['Region', folder.region],
    ['Woreda / Subcity', folder.woredaSubcity || folder.woreda],
    ['Kebele', folder.kebele],
    ['Department', folder.academicDepartment || folder.departmentFaculty || patient.academicDepartment],
    ['Student ID / ID.no.', folder.universityIdNumber],
    ['Phone Number', folder.phoneNumber],
    ['Address', address],
  ];
  const visitFields = [
    ['Queue number', queue.queueNumber],
    ['Visit ID', queue.visit?.visitId],
    ['Visit type', queue.visitType],
    ['Assigned room', departmentLabel(queue.department)],
    ['Priority', queue.priority],
    ['Queue status', statusLabel(queue.displayStatus || queue.status, queue.department)],
    ['Folder & Patient Card', folderStatusLabel(queue.folderHandoverStatus)],
    ['Check-in date / time', `${formatDate(queue.arrivedAt)} · ${formatTime(queue.arrivedAt)}`],
    ['Routing / handover note', queue.routingNote],
  ];
  const cardHistory = Array.isArray(history?.history) ? history.history : [];

  return (
    <>
      <style>{`
        @media print {
          body * { visibility: hidden !important; }
          .queue-print-document, .queue-print-document * { visibility: visible !important; }
          .queue-print-document { position: absolute; inset: 0 auto auto 0; display: block !important; width: 100%; padding: 16px; }
          .queue-print-page { margin: 0 auto !important; max-width: 100% !important; break-after: page; page-break-after: always; }
          .queue-print-page:last-child { break-after: auto; page-break-after: auto; }
          .queue-details-no-print { display: none !important; }
          .queue-print-document img { visibility: visible !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        }
      `}</style>
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4" role="presentation" onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}>
        <section role="dialog" aria-modal="true" aria-labelledby="queue-details-title" className="max-h-[90vh] w-full max-w-5xl overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl sm:p-6">
          <div className="queue-details-no-print flex items-start justify-between gap-4">
            <div>
              <p className="text-xs font-bold tracking-wide text-blue-800">MEKDELA AMBA UNIVERSITY</p>
              <h2 id="queue-details-title" className="mt-1 text-xl font-bold text-slate-900">Individual Folder &amp; Patient Card</h2>
              <p className="mt-1 text-xs text-slate-500">FMOH ver 02/02 · Queue {queue.queueNumber || '—'}</p>
            </div>
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-3 py-2 text-sm font-semibold text-white hover:bg-teal-800">
                <Printer size={16} aria-hidden="true" /> Print Folder &amp; Card
              </button>
              <button type="button" onClick={onClose} aria-label="Close queue details" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><X size={18} /></button>
            </div>
          </div>
          <div className="queue-print-document space-y-4">
            <section className="queue-print-page mt-5 border-2 border-slate-700 bg-[#fffdf7] p-4 text-slate-950 sm:p-7">
              <header className="border-b border-slate-600 pb-4 text-center">
                <QueueFolderLogo />
                <h3 className="mt-2 text-sm font-extrabold tracking-wide sm:text-base">MEKDELA AMBA UNIVERSITY</h3>
                <p className="mt-2 text-lg font-black tracking-wide">INDIVIDUAL FOLDER</p>
                <p className="mt-1 text-[10px] font-semibold text-slate-600">FMHO ver 02/02 · Student Health Service · Card Room</p>
              </header>
              <dl className="mt-3 grid gap-x-7 sm:grid-cols-2">
                {folderFields.map(([label, value]) => (
                  <div key={label} className="flex min-h-10 min-w-0 items-end gap-2 border-b border-slate-500 py-2">
                    <dt className="shrink-0 text-[9px] font-semibold uppercase text-slate-700 sm:text-[10px]">{label}</dt>
                    <dd className="min-w-0 flex-1 break-words text-xs font-semibold text-slate-950 sm:text-sm">{value || ''}</dd>
                  </div>
                ))}
              </dl>
              <p className="mt-5 text-right text-[9px] font-bold tracking-wide">FMHO ver 02/02</p>
            </section>
            <section className="queue-details-no-print mt-4 rounded-xl border border-slate-200">
              <div className="border-b border-slate-100 bg-slate-50 px-4 py-2">
                <h3 className="text-sm font-bold text-slate-900">Current Visit &amp; Handover</h3>
              </div>
              <dl className="grid gap-x-5 gap-y-3 p-4 sm:grid-cols-2 lg:grid-cols-3">
                {visitFields.map(([label, value]) => (
                  <div key={label} className="min-w-0">
                    <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">{label}</dt>
                    <dd className="mt-0.5 break-words text-sm font-medium text-slate-800">{value || 'Not recorded'}</dd>
                  </div>
                ))}
                {queue.cancellationReason && (
                  <div className="sm:col-span-2 lg:col-span-3">
                    <dt className="text-xs font-medium text-slate-500">Cancellation reason</dt>
                    <dd className="mt-1 text-sm font-medium text-slate-800">{queue.cancellationReason}</dd>
                  </div>
                )}
              </dl>
            </section>
            <section className="queue-print-page mt-5 border-2 border-slate-700 bg-[#fffdf7] p-3 text-slate-950 sm:p-5">
              <header className="border-b border-slate-600 pb-3 text-center">
                <QueueFolderLogo />
                <h3 className="mt-2 text-sm font-extrabold tracking-wide">MEKDELA AMBA UNIVERSITY</h3>
                <p className="mt-1 text-xs font-bold tracking-widest">PATIENT CARD</p>
                <p className="mt-1 text-[9px] font-semibold text-slate-700">FMOH Ver 02/02 Federal · Inside Individual Folder</p>
                {history && (
                  <p className="mt-1 text-[9px] text-slate-600">
                    {history.totalVisits || 0} {history.totalVisits === 1 ? 'recorded visit' : 'recorded visits'}
                  </p>
                )}
              </header>
              <dl className="mt-3 grid grid-cols-2 border border-slate-700 sm:grid-cols-4">
                {[
                  ['MEDICAL RECORD NUMBER', folder.medicalRecordNumber || folder.patientId || queue.patientId],
                  ['NAME', fullName],
                  ['AGE', folder.age == null ? '' : `${folder.age} years`],
                  ['SEX', folder.sex],
                ].map(([label, value]) => (
                  <div key={label} className="min-w-0 border-b border-r border-slate-400 px-2 py-2 last:border-r-0 sm:border-b-0">
                    <dt className="text-[9px] font-bold tracking-wide text-slate-600">{label}</dt>
                    <dd className="mt-1 min-h-4 break-words text-xs font-semibold text-slate-900">{value || ''}</dd>
                  </div>
                ))}
              </dl>
              {historyLoading && <p className="queue-details-no-print mt-3 text-sm text-slate-500">Loading Patient Card history…</p>}
              {historyError && <p role="alert" className="queue-details-no-print mt-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{historyError}</p>}
              {history?.clinicalRecordsRestricted && (
                <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                  Clinical notes and diagnoses require clinical-record access; visit dates remain available.
                </p>
              )}
              <div className="mt-3 overflow-x-auto">
                <table className="w-full min-w-[480px] border-collapse text-left">
                  <thead>
                    <tr>
                      <th className="w-[20%] select-none border border-slate-600 px-2 py-1.5 text-[9px] font-bold text-slate-800">Date (DD/MM/YY)</th>
                      <th className="select-none border border-slate-600 px-2 py-1.5 text-[9px] font-bold text-slate-800">Clinical / Encounter Notes</th>
                    </tr>
                  </thead>
                  <tbody>
                    {historyLoading || historyError || !history || cardHistory.length === 0 ? (
                      <tr>
                        <td className="h-8 border border-slate-600 px-2 text-[10px] text-slate-600">
                          {cardHistory.length ? '' : '—'}
                        </td>
                        <td className="border border-slate-600 px-2 py-2 text-[10px] text-slate-600">
                          {historyLoading ? 'Loading Patient Card history…'
                            : historyError ? 'Patient Card history could not be loaded.'
                              : history?.clinicalRecordsRestricted ? 'Clinical details restricted.'
                                : 'No Patient Card encounters have been recorded in this folder.'}
                        </td>
                      </tr>
                    ) : cardHistory.map((visit) => {
                      const examination = visit.examination && typeof visit.examination === 'object'
                        ? visit.examination
                        : {};
                      const vitals = examination.vitals && typeof examination.vitals === 'object'
                        ? Object.entries(examination.vitals)
                            .filter(([, value]) => value !== null && value !== undefined && value !== '')
                            .map(([label, value]) => `${label}: ${value}`)
                            .join(' · ')
                        : '';
                      const noteFields = [
                        ['Chief Complaint', visit.chiefComplaint || examination.chiefComplaint],
                        ['HPI', examination.historyOfPresentIllness],
                        ['Encounter Notes', visit.encounterNotes || examination.encounterNotes],
                        ['Main Dx', visit.mainDx || visit.diagnosis],
                        ['Other Dx', visit.otherDiagnosis],
                        ['Treatment', visit.treatment],
                        ['HMIS Dx', visit.hmisDx || visit.hmisDiagnosis],
                        ['Physical Examination', examination.physicalExamination],
                        ['Vital Signs', vitals],
                        ['Provider', visit.providerName || visit.provider],
                      ].filter(([, value]) => value !== null && value !== undefined && String(value).trim());
                      const visitStatus = String(visit.queue?.status || visit.status || '')
                        .toLowerCase()
                        .replace(/[\s-]+/g, '_');
                      const hasClinicalDetails = noteFields.some(([label]) => label !== 'Provider');
                      const isPendingRouteWithoutNotes = [
                        'waiting',
                        'called',
                        'routed',
                        'sent_to_examination',
                        'in_progress',
                      ].includes(visitStatus) && !hasClinicalDetails;
                      return (
                        <tr key={visit.id} className="break-inside-avoid align-top">
                          <td className="select-none whitespace-nowrap border border-slate-600 px-2 py-2 text-[10px] font-semibold">
                            {formatPatientCardDate(visit.encounterDate || visit.visitDate)}
                          </td>
                          <td className="border border-slate-600 px-2 py-2">
                            {!isPendingRouteWithoutNotes && (
                              <>
                                <dl className="mb-1 flex flex-wrap gap-x-3 gap-y-1 text-[9px] text-slate-600">
                                  <div><dt className="inline font-bold">Room: </dt><dd className="inline">{departmentLabel(visit.roomName || visit.department) || 'Clinic visit'}</dd></div>
                                  <div><dt className="inline font-bold">Status: </dt><dd className="inline">{statusLabel(visit.queue?.status || visit.status, visit.roomName || visit.department)}</dd></div>
                                </dl>
                                {history.clinicalRecordsRestricted ? (
                                  <span className="text-[10px] text-slate-500">Clinical details restricted</span>
                                ) : noteFields.length ? (
                                  <dl className="space-y-1">
                                    {noteFields.map(([label, value]) => (
                                      <div key={label}>
                                        <dt className="inline text-[8px] font-bold text-slate-700">{label}: </dt>
                                        <dd className="inline whitespace-pre-wrap break-words text-[9px] font-medium uppercase text-slate-950">{String(value)}</dd>
                                      </div>
                                    ))}
                                  </dl>
                                ) : (
                                  <span className="text-[10px] text-slate-500">Clinical encounter notes have not been recorded yet.</span>
                                )}
                              </>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                    {Array.from({ length: Math.max(0, 7 - cardHistory.length) }, (_, index) => (
                      <tr key={`blank-card-line-${index}`}>
                        <td className="h-8 border border-slate-600 px-2" aria-label="Blank encounter date line" />
                        <td className="h-8 border border-slate-600 px-2" aria-label="Blank encounter note line" />
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <footer className="mt-3 border-t border-slate-500 pt-2 text-[8px] leading-3.5 text-slate-800">
                <p className="font-bold">Notes: Encounter notes must include:</p>
                <ol className="list-decimal space-y-0.5 pl-4">
                  <li>Main diagnosis, written as Main Dx, followed by diagnosis according to the provider&apos;s clinical judgment.</li>
                  <li>Other diagnosis, if any.</li>
                  <li>HMIS disease classification, written as HMIS Dx, corresponding to the Main Dx. It must be assigned by the health professional and written clearly in capital letters.</li>
                </ol>
                <p className="mt-1">Time may be written with date when required.</p>
                <p className="mt-1 text-right font-bold">FMOH Ver 02/02 Federal</p>
              </footer>
            </section>
          </div>
          <div className="queue-details-no-print mt-6 flex justify-end">
            <button type="button" onClick={onClose} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">Close</button>
          </div>
        </section>
      </div>
    </>
  );
}

function CancelQueueDialog({ queue, saving, error, onCancel, onClose }) {
  const [reason, setReason] = useState('');
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget && !saving) onClose();
    }}>
      <form role="dialog" aria-modal="true" aria-labelledby="cancel-queue-title" onSubmit={(event) => {
        event.preventDefault();
        onCancel(queue, reason);
      }} className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
        <h2 id="cancel-queue-title" className="text-lg font-bold text-slate-900">Cancel queue entry</h2>
        <p className="mt-1 text-sm text-slate-600">Queue {queue.queueNumber || queue.patientId}. Record why this entry is being cancelled.</p>
        {error && <p role="alert" className="mt-4 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
        <label className="mt-4 block text-sm font-medium text-slate-700">
          Cancellation reason *
          <textarea required minLength={3} maxLength={300} value={reason} onChange={(event) => setReason(event.target.value)} rows={3} className="mt-1.5 w-full resize-y rounded-lg border border-slate-300 px-3 py-2.5 font-normal outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100" />
        </label>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={saving} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 disabled:opacity-60">Keep in queue</button>
          <button type="submit" disabled={saving || reason.trim().length < 3} className="rounded-lg bg-rose-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">{saving ? 'Cancelling…' : 'Confirm cancellation'}</button>
        </div>
      </form>
    </div>
  );
}

function ChangeRoomDialog({
  queue,
  departments,
  selectedDepartment,
  setSelectedDepartment,
  selectedPriority,
  setSelectedPriority,
  routingNote,
  setRoutingNote,
  saving,
  onSave,
  onClose,
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-end bg-slate-950/30 p-3 sm:p-5" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget && !saving) onClose();
    }}>
      <form role="dialog" aria-modal="true" aria-labelledby="change-room-title" onSubmit={(event) => {
        event.preventDefault();
        onSave(queue, selectedDepartment, selectedPriority, routingNote);
      }} className="max-h-[calc(100dvh-1.5rem)] w-full max-w-xs overflow-y-auto rounded-xl border border-blue-200 bg-white p-2.5 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2">
            <ArrowLeftRight size={18} className="mt-0.5 text-blue-800" />
            <div>
              <h2 id="change-room-title" className="text-sm font-extrabold text-slate-900">Route / Re-Route Patient</h2>
              <p className="mt-0.5 text-[11px] leading-4 text-slate-600">Student: <span className="font-bold">{titleCase(queue.patientName || queue.patientId)}</span> ({queue.queueNumber || 'Queue entry'})</p>
              <p className="text-[11px] leading-4 text-slate-600">Current Room: <span className="font-semibold">{departmentLabel(queue.department) || 'Not assigned'}</span></p>
            </div>
          </div>
          <button type="button" onClick={onClose} disabled={saving} aria-label="Close routing panel" className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 disabled:opacity-50"><X size={17} /></button>
        </div>
        <div className="mt-2 space-y-2">
          <label className="grid grid-cols-[84px_minmax(0,1fr)] items-center gap-2 text-xs font-bold text-slate-700">
            <span>New Room</span>
            <select required value={selectedDepartment} onChange={(event) => {
              const room = event.target.value;
              setSelectedDepartment(room);
              setSelectedPriority((current) => room === 'Emergency Room'
                ? current === 'Emergency' ? current : 'Emergency'
                : current === 'Emergency' ? 'Urgent' : current);
            }} className="w-full min-w-0 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold">
              <option value="">Select a room</option>
              {departments.map((department) => <option key={department._id || department.code} value={department.name}>{department.name}</option>)}
            </select>
          </label>
          <label className="grid grid-cols-[84px_minmax(0,1fr)] items-center gap-2 text-xs font-bold text-slate-700">
            <span>Priority</span>
            <select value={selectedPriority} onChange={(event) => {
              const priority = event.target.value;
              if (priority === 'Emergency') setSelectedDepartment('Emergency Room');
              setSelectedPriority(priority);
            }} className="w-full min-w-0 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold">
              <option>Normal</option>
              <option>Urgent</option>
              <option>Emergency</option>
            </select>
          </label>
        </div>
        <label className="mt-2 grid grid-cols-[84px_minmax(0,1fr)] items-start gap-2 text-xs font-bold text-slate-700">
          <span className="pt-1.5">Note (Optional)</span>
          <textarea maxLength={500} rows={2} value={routingNote} onChange={(event) => setRoutingNote(event.target.value)} placeholder="Add an optional handoff note..." className="h-10 min-w-0 w-full resize-y rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs leading-4 font-normal" />
        </label>
        <p className="mt-2 rounded-lg bg-teal-50 px-3 py-2 text-[11px] leading-4 text-teal-900">
          Routing sends the Individual Folder and Patient Card to the selected room and marks handover as “Sent to Room”.
        </p>
        <div className="mt-2 flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={saving} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 disabled:opacity-60">Cancel</button>
          <button type="submit" disabled={saving || !selectedDepartment || (selectedDepartment === queue.department && selectedPriority === queue.priority && routingNote === (queue.routingNote || '') && queue.folderHandoverStatus === 'Sent to Room')} className="rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60">{saving ? 'Routing…' : 'Route Patient'}</button>
        </div>
      </form>
    </div>
  );
}

export default function CardRoomQueue() {
  const { token } = useAuth();
  const location = useLocation();
  const [date, setDate] = useState(getClinicDate);
  const [searchInput, setSearchInput] = useState(location.state?.registeredQueueNumber || '');
  const [search, setSearch] = useState(location.state?.registeredQueueNumber || '');
  const [status, setStatus] = useState('');
  const [priority, setPriority] = useState('');
  const [visitType, setVisitType] = useState('');
  const [roomFilter, setRoomFilter] = useState('');
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);
  const [liveConnected, setLiveConnected] = useState(false);
  const [page, setPage] = useState(1);
  const [refreshKey, setRefreshKey] = useState(0);
  const [queues, setQueues] = useState([]);
  const [summary, setSummary] = useState(null);
  const [pagination, setPagination] = useState({ page: 1, pages: 1, total: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState(location.state?.queueNotice || '');
  const [savingId, setSavingId] = useState('');
  const [cancelTarget, setCancelTarget] = useState(null);
  const [cancelError, setCancelError] = useState('');
  const [details, setDetails] = useState(null);
  const [departments, setDepartments] = useState([]);
  const [transferTarget, setTransferTarget] = useState(null);
  const [selectedDepartment, setSelectedDepartment] = useState('');
  const [selectedPriority, setSelectedPriority] = useState('Normal');
  const [routingNote, setRoutingNote] = useState('');
  const [clock, setClock] = useState(0);
  const [selectedQueueId, setSelectedQueueId] = useState('');
  const clinicDate = getClinicDate();
  const selectedQueue = queues.find((queue) => queue._id === selectedQueueId) || queues[0] || null;

  useEffect(() => {
    const socket = io('/', { path: '/socket.io' });
    const handleConnect = () => setLiveConnected(true);
    const handleDisconnect = () => setLiveConnected(false);
    const handleQueueChanged = () => setRefreshKey((key) => key + 1);
    socket.on('connect', handleConnect);
    socket.on('disconnect', handleDisconnect);
    socket.on('clinic:queue-updated', handleQueueChanged);
    return () => {
      socket.off('connect', handleConnect);
      socket.off('disconnect', handleDisconnect);
      socket.off('clinic:queue-updated', handleQueueChanged);
      socket.disconnect();
    };
  }, []);

  useEffect(() => {
    let active = true;
    const loadDepartments = async () => {
      try {
        const response = await fetch('/api/master-data/catalog/department', {
          headers: { Authorization: 'Bearer ' + token },
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok || !result.success || !Array.isArray(result.data)) {
          throw new Error(result.message || `Unable to load clinic departments (${response.status}).`);
        }
        if (active) {
          setDepartments(result.data.filter((department) =>
            department.usesQueue && ['Examination Room', 'Emergency Room'].includes(department.name)
          ));
        }
      } catch (loadError) {
        if (active) setError(loadError.message || 'Unable to load clinic departments.');
      }
    };
    void loadDepartments();
    return () => { active = false; };
  }, [token]);

  useEffect(() => {
    const timer = setInterval(() => {
      setClock(Date.now());
      setRefreshKey((key) => key + 1);
    }, 15000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      setPage(1);
      setSearch(searchInput.trim());
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    let active = true;
    const loadQueue = async () => {
      setLoading(true);
      setError('');
      const params = new URLSearchParams({ date, page: String(page), limit: String(PAGE_SIZE) });
      if (search) params.set('search', search);
      if (status) params.set('status', status);
      if (priority) params.set('priority', priority);
      if (visitType) params.set('visitType', visitType);
      if (roomFilter) params.set('room', roomFilter);
      try {
        const response = await fetch(`/api/card-room/queue?${params}`, {
          headers: { Authorization: 'Bearer ' + token },
        });
        if (!response.ok) throw new Error(await readErrorMessage(response));
        const result = await response.json();
        if (!result.success || !Array.isArray(result.data)) throw new Error(result.message || 'The queue response was incomplete.');
        if (active) {
          setClock(Date.now());
          setQueues(result.data);
          setSummary(result.summary || null);
          setPagination(result.pagination || { page: 1, pages: 1, total: result.data.length });
        }
      } catch (loadError) {
        if (active) setError(loadError.message || 'Unable to load the Card Room queue.');
      } finally {
        if (active) setLoading(false);
      }
    };
    void loadQueue();
    return () => { active = false; };
  }, [date, page, search, status, priority, visitType, roomFilter, token, refreshKey]);

  const updateQueue = async (queue, updates, cancellationReason = '') => {
    if (savingId) return false;
    setSavingId(queue._id);
    setError('');
    setCancelError('');
    setNotice('');
    try {
      const routeUpdate = ['room', 'destinationRoom', 'department', 'priority', 'routingNote', 'folderHandoverStatus']
        .some((key) => Object.prototype.hasOwnProperty.call(updates, key));
      const endpoint = routeUpdate ? 'route' : 'status';
      const response = await fetch(`/api/card-room/queue/${encodeURIComponent(queue._id)}/${endpoint}`, {
        method: 'PATCH',
        headers: {
          Authorization: 'Bearer ' + token,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ ...updates, cancellationReason }),
      });
      if (!response.ok) throw new Error(await readErrorMessage(response));
      const result = await response.json();
      if (!result.success) throw new Error(result.message || 'Unable to update this queue entry.');
      setNotice(result.message || 'Queue entry updated.');
      setCancelTarget(null);
      setTransferTarget(null);
      setRefreshKey((key) => key + 1);
      return true;
    } catch (actionError) {
      const message = actionError.message || 'Unable to update this queue entry.';
      if (updates.status === 'cancelled') setCancelError(message);
      else setError(message);
      return false;
    } finally {
      setSavingId('');
    }
  };

  const cards = [
    { label: 'Total Checked In Today', value: summary?.totalCheckedInToday, icon: Users, tone: 'border-blue-200 bg-blue-50 text-blue-800', iconTone: 'bg-blue-100 text-blue-700', subtext: summary ? `New: ${summary.newPatients || 0}  |  Returning: ${summary.returningPatients || 0}` : '' },
    { label: 'Waiting in Queue', value: summary?.waitingInQueue, icon: Clock3, tone: 'border-emerald-200 bg-emerald-50 text-emerald-800', iconTone: 'bg-emerald-100 text-emerald-700' },
    { label: 'In Examination Room', value: summary?.inExaminationRoom, icon: CheckCircle2, tone: 'border-violet-200 bg-violet-50 text-violet-800', iconTone: 'bg-violet-100 text-violet-700' },
    { label: 'In Emergency Room', value: summary?.inEmergencyRoom, icon: AlertTriangle, tone: 'border-rose-200 bg-rose-50 text-rose-800', iconTone: 'bg-rose-100 text-rose-700' },
    { label: 'Completed / Returned', value: summary?.completedReturned, icon: CheckCircle2, tone: 'border-teal-200 bg-teal-50 text-teal-800', iconTone: 'bg-teal-100 text-teal-700' },
  ];
  const selectedCanManage = selectedQueue && date === clinicDate && ['waiting', 'called'].includes(selectedQueue.status);
  const selectedCanChangeRoom = selectedQueue && date === clinicDate && ['waiting', 'called', 'routed', 'sent_to_examination'].includes(selectedQueue.status);
  const selectedCanEscalate = canEscalateQueue(selectedQueue, date === clinicDate);
  const selectedCanSendFolder = canSendQueueFolder(selectedQueue, date === clinicDate);

  const openRoomTransfer = (queue) => {
    setTransferTarget(queue);
    setSelectedDepartment(queue.department || '');
    setSelectedPriority(queue.priority === 'Emergency' && !isEmergencyRoom(queue.department) ? 'Urgent' : queue.priority || 'Normal');
    setRoutingNote(queue.routingNote || '');
  };

  return (
    <div className="mx-auto w-full min-w-0 max-w-[1600px] space-y-3">
      <header className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-slate-900 shadow-sm">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-blue-100 text-blue-700"><Users size={25} aria-hidden="true" /></span>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-blue-700">Mekdela Amba University · Card Room</p>
            <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">Queue &amp; Room Routing</h1>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to="/card-room/patients" className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-xs font-bold text-white shadow-sm hover:bg-blue-500 sm:text-sm"><Plus size={16} /> Register New Student</Link>
          <Link to="/card-room/returning-patients" className="inline-flex items-center gap-1.5 rounded-lg border border-blue-300/60 bg-blue-900/20 px-3 py-2 text-xs font-bold text-white hover:bg-blue-900/40 sm:text-sm"><Search size={15} /> Returning Student Lookup</Link>
        </div>
      </header>

      {error && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
          <span>{error}</span>
          <button type="button" onClick={() => setRefreshKey((key) => key + 1)} className="font-semibold underline">Try again</button>
        </div>
      )}
      {notice && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">{notice}</p>}

      <section aria-label="Queue summary" className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {cards.map(({ label, value, icon: Icon, tone, iconTone, subtext }) => (
          <article key={label} className={`min-h-[82px] rounded-xl border p-3 shadow-sm ${tone}`}>
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate text-xs font-bold sm:text-sm">{label}</p>
                <p className="mt-0.5 text-2xl font-extrabold leading-none sm:text-3xl">{loading && summary == null ? <span className="inline-block h-8 w-10 animate-pulse rounded bg-white/70" /> : value ?? 0}</p>
                {subtext && <p className="mt-1 text-[10px] font-semibold">{subtext}</p>}
              </div>
              <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${iconTone}`}><Icon size={21} aria-hidden="true" /></span>
            </div>
          </article>
        ))}
      </section>

      <section className="overflow-hidden rounded-xl border border-blue-100 bg-white shadow-sm">
        <form onSubmit={(event) => event.preventDefault()} className="space-y-3 border-b border-blue-100 bg-white p-3 sm:p-4">
          <div className="flex flex-wrap items-center gap-2.5">
            <label className="relative min-w-[240px] flex-1 basis-[280px]">
              <span className="sr-only">Search by student name, student ID, medical record number, or queue number</span>
              <Search size={17} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
              <input value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder="Search by Name, Student ID, MRN, or Queue No." className="w-full rounded-lg border border-slate-300 py-2.5 pl-9 pr-3 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100" />
            </label>
            <div className="flex flex-wrap items-center gap-1.5" aria-label="Filter by room">
              <span className="mr-0.5 text-[11px] font-extrabold text-slate-700">Room</span>
              {[['', 'All'], ['Examination Room', 'Examination Room'], ['Emergency Room', 'Emergency Room']].map(([value, label]) => (
                <button key={value || 'all'} type="button" aria-pressed={roomFilter === value} onClick={() => { setRoomFilter(value); setPage(1); }} className={`rounded-lg border px-2.5 py-2 text-[11px] font-bold transition-colors ${roomFilter === value ? 'border-blue-600 bg-blue-600 text-white shadow-sm' : 'border-slate-200 bg-white text-slate-700 hover:bg-blue-50'}`}>{label}</button>
              ))}
            </div>
            <label className="sr-only" htmlFor="queue-date">Queue date</label>
            <input id="queue-date" aria-label="Queue date" type="date" value={date} max={clinicDate} onChange={(event) => { setDate(event.target.value || clinicDate); setPage(1); }} className="w-[148px] rounded-lg border border-slate-300 bg-white px-2.5 py-2.5 text-xs font-semibold text-slate-700" />
            <button type="button" onClick={() => setRefreshKey((key) => key + 1)} disabled={loading} className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2.5 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-60">
              <RefreshCw size={15} className={loading ? 'animate-spin' : ''} aria-hidden="true" /> Refresh
            </button>
            <span className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-2.5 text-[11px] font-bold ${liveConnected ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-amber-200 bg-amber-50 text-amber-800'}`}>
              <span className={`h-2 w-2 rounded-full ${liveConnected ? 'animate-pulse bg-emerald-500' : 'bg-amber-500'}`} /> {liveConnected ? 'Live' : 'Reconnecting'}
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
            <div className="flex flex-wrap items-center gap-1.5" aria-label="Filter by queue status">
              <span className="mr-0.5 text-[11px] font-extrabold text-slate-700">Status</span>
              {[['', 'All'], ...queueStatusFilters].map(([value, label]) => (
                <button key={value || 'all-status'} type="button" aria-pressed={status === value} onClick={() => { setStatus(value); setPage(1); }} className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-bold transition-colors ${status === value ? 'border-blue-600 bg-blue-600 text-white shadow-sm' : 'border-slate-200 bg-white text-slate-700 hover:bg-blue-50'}`}>{label}</button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-2 text-[11px] font-bold text-slate-600">
                Priority
                <select value={priority} onChange={(event) => { setPriority(event.target.value); setPage(1); }} className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700">
                  <option value="">All priorities</option><option>Normal</option><option>Urgent</option><option>Emergency</option>
                </select>
              </label>
              <button type="button" aria-expanded={showAdvancedFilters} onClick={() => setShowAdvancedFilters((current) => !current)} className="rounded-lg border border-slate-300 px-3 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-50">{showAdvancedFilters ? 'Hide filters' : 'More filters'}</button>
            </div>
          </div>
          {showAdvancedFilters && (
            <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-2">
              <label className="text-[11px] font-bold text-slate-600">
                Visit type
                <select value={visitType} onChange={(event) => { setVisitType(event.target.value); setPage(1); }} className="ml-2 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium">
                  <option value="">All visit types</option><option>New Visit</option><option>Follow-up Visit</option><option>Emergency Visit</option>
                </select>
              </label>
            </div>
          )}
        </form>

        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-blue-100 bg-blue-50/50 px-3 py-2">
          <div>
            <h2 className="text-sm font-bold text-slate-900">Today’s Queue <span className="font-medium text-slate-500">· {formatDate(`${date}T12:00:00+03:00`)} · {pagination.total || 0} patients</span></h2>
          </div>
          <p className="text-[11px] font-medium text-slate-500">Emergency and urgent cases are prioritized</p>
        </div>

        {loading ? (
          <p className="p-8 text-center text-sm text-slate-500">Loading queue from the clinic database…</p>
        ) : queues.length === 0 ? (
          <div className="p-10 text-center">
            <ClipboardListIcon />
            <h3 className="mt-3 font-semibold text-slate-900">No queue entries found</h3>
            <p className="mt-1 text-sm text-slate-500">Try another date or filter, or register a visit to add a queue entry.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] table-fixed text-left text-xs xl:min-w-0">
              <colgroup>
                <col style={{ width: '3%' }} />
                <col style={{ width: '8%' }} />
                <col style={{ width: '20%' }} />
                <col style={{ width: '11%' }} />
                <col style={{ width: '9%' }} />
                <col style={{ width: '11%' }} />
                <col style={{ width: '9%' }} />
                <col style={{ width: '10%' }} />
                <col style={{ width: '19%' }} />
              </colgroup>
              <thead className="bg-blue-50 text-[10px] uppercase tracking-wide text-slate-700">
                <tr>
                  <th className="border-b border-blue-100 px-2 py-2 font-bold">#</th>
                  <th className="border-b border-blue-100 px-2 py-2 font-bold">Queue No.</th>
                  <th className="border-b border-blue-100 px-2 py-2 font-bold">Student Patient</th>
                  <th className="border-b border-blue-100 px-2 py-2 font-bold">Assigned Room</th>
                  <th className="border-b border-blue-100 px-2 py-2 font-bold">Priority</th>
                  <th className="border-b border-blue-100 px-2 py-2 font-bold">Folder Handover</th>
                  <th className="border-b border-blue-100 px-2 py-2 font-bold">Check-in / Wait</th>
                  <th className="border-b border-blue-100 px-2 py-2 font-bold">Status</th>
                  <th className="border-b border-blue-100 px-2 py-2 font-bold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-blue-100">
                {queues.map((queue, index) => {
                  const displayStatus = queue.displayStatus || queue.status;
                  const isToday = date === clinicDate;
                  const canManage = isToday && ['waiting', 'called'].includes(queue.status);
                  const canChangeRoom = isToday && ['waiting', 'called', 'routed', 'sent_to_examination'].includes(queue.status);
                  const canEscalate = canEscalateQueue(queue, isToday);
                  const waitEnd = queue.inProgressAt || queue.completedAt || clock || queue.arrivedAt;
                  const elapsedMinutes = Math.max(0, Math.floor((new Date(waitEnd).getTime() - new Date(queue.arrivedAt).getTime()) / 60000));
                  const isSelected = selectedQueue?._id === queue._id;
                  const canSendFolder = canSendQueueFolder(queue, isToday);
                  return (
                    <tr key={queue._id} className={`${isSelected ? 'bg-blue-50/70' : queue.priority === 'Emergency' ? 'bg-rose-50/40' : queue.priority === 'Urgent' ? 'bg-orange-50/30' : 'bg-white'} transition-colors hover:bg-blue-50/50`}>
                      <td className="border-r border-blue-50 px-1 py-2 text-center font-bold text-slate-600">{(page - 1) * PAGE_SIZE + index + 1}</td>
                      <td className="whitespace-nowrap px-2 py-2">
                        <button type="button" onClick={() => setSelectedQueueId(queue._id)} aria-label={`Select queue ${queue.queueNumber || ''}`} className={`rounded-md px-2 py-1 font-extrabold ring-1 ring-inset ${isSelected ? 'bg-blue-100 text-blue-900 ring-blue-300' : 'bg-slate-100 text-slate-800 ring-slate-200 hover:bg-blue-100'}`}>{queue.queueNumber || '—'}</button>
                      </td>
                      <td className="px-2 py-2">
                        <p className="break-words font-bold text-slate-900">{titleCase(queue.patientName) || 'Name unavailable'}</p>
                        <p className="mt-0.5 break-all text-[10px] text-slate-600">ID: {queue.patient?.universityIdNumber || '—'} <span className="text-slate-300">|</span> MRN: {queue.patientId || '—'}</p>
                        <span className={`mt-1 inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ${queue.patientFlow === 'New' ? 'bg-sky-100 text-sky-800' : 'bg-indigo-100 text-indigo-800'}`}>{queue.patientFlow || 'Returning'}</span>
                      </td>
                      <td className="px-2 py-2">
                        <span className={`inline-flex max-w-full items-center gap-1 rounded-lg px-2 py-1.5 text-[10px] font-bold leading-4 ${isEmergencyRoom(queue.department) ? 'bg-rose-100 text-rose-800' : 'bg-blue-100 text-blue-800'}`}>
                        {isEmergencyRoom(queue.department) ? <AlertTriangle size={14} className="shrink-0" /> : <CheckCircle2 size={14} className="shrink-0" />}
                        <span className="min-w-0 break-words">{departmentLabel(queue.department) || '—'}</span>
                        </span>
                      </td>
                      <td className="px-2 py-2">
                        <span className={`inline-flex max-w-full items-center rounded-lg px-2 py-1.5 text-[10px] font-extrabold ${queue.priority === 'Emergency' ? 'bg-rose-100 text-rose-800' : queue.priority === 'Urgent' ? 'bg-orange-100 text-orange-800' : 'bg-emerald-100 text-emerald-800'}`}>
                          {queue.priority === 'Emergency' && <AlertTriangle size={13} className="mr-1" />}{queue.priority || 'Normal'}
                        </span>
                      </td>
                      <td className="px-2 py-2">
                        <span className={`inline-flex max-w-full items-center gap-1 rounded-full px-2 py-1 text-[10px] font-semibold leading-4 ${folderStatusLabel(queue.folderHandoverStatus) === 'Returned to Card Room' ? 'bg-emerald-50 text-emerald-800' : queue.folderHandoverStatus === 'Sent to Room' ? 'bg-teal-50 text-teal-800' : 'bg-slate-100 text-slate-700'}`}>
                          {folderStatusLabel(queue.folderHandoverStatus) === 'Returned to Card Room' || queue.folderHandoverStatus === 'Sent to Room' ? <CheckCircle2 size={13} className="shrink-0" /> : <Clock3 size={13} className="shrink-0" />}
                          <span className="min-w-0 break-words">{folderStatusLabel(queue.folderHandoverStatus)}</span>
                        </span>
                      </td>
                      <td className="px-2 py-2 text-[10px] font-semibold text-slate-700">
                        <p>{formatTime(queue.arrivedAt)}</p>
                        <p className={`mt-0.5 ${elapsedMinutes > 25 ? 'font-extrabold text-rose-700' : 'text-slate-500'}`}>{!['completed', 'cancelled', 'no_show', 'returned'].includes(queue.status) && Number.isFinite(elapsedMinutes) ? `${elapsedMinutes} min` : '—'}</p>
                      </td>
                      <td className="px-2 py-2"><span className={`inline-flex max-w-full rounded-lg px-2 py-1.5 text-[10px] font-extrabold leading-4 ring-1 ring-inset ${statusClasses[displayStatus] || statusClasses.waiting}`}>{statusLabel(displayStatus, departmentLabel(queue.department))}</span></td>
                      <td className="px-2 py-2">
                        <div className="flex min-w-0 flex-wrap gap-1">
                          <button type="button" onClick={() => setDetails(queue)} title="View folder and patient card history" aria-label={`View folder and patient cards for ${queue.queueNumber || titleCase(queue.patientName)}`} className="rounded-md border border-blue-200 bg-white p-1.5 text-blue-800 shadow-sm hover:bg-blue-50"><Eye size={15} /></button>
                          {canManage && queue.status === 'waiting' && (
                            <button type="button" onClick={() => void updateQueue(queue, { status: 'called' })} title="Call patient" aria-label={`Call ${queue.queueNumber}`} disabled={Boolean(savingId)} className="rounded-md border border-sky-200 bg-white p-1.5 text-sky-800 shadow-sm hover:bg-sky-50 disabled:opacity-60"><PhoneCall size={15} /></button>
                          )}
                          {canManage && queue.status === 'called' && (
                            <button type="button" onClick={() => void updateQueue(queue, { status: /examination/i.test(queue.department || '') ? 'sent_to_examination' : 'routed' })} title={`Send to ${departmentLabel(queue.department) || 'room'}`} aria-label={`Send ${queue.queueNumber} to room`} disabled={Boolean(savingId)} className="rounded-md border border-teal-200 bg-white p-1.5 text-teal-800 shadow-sm hover:bg-teal-50 disabled:opacity-60"><Send size={15} /></button>
                          )}
                          {canEscalate && (
                            <button type="button" onClick={() => void updateQueue(queue, { room: 'Emergency Room', priority: 'Emergency' })} title="Escalate to Emergency" aria-label={`Escalate ${queue.queueNumber} to Emergency`} disabled={Boolean(savingId)} className="rounded-md border border-rose-200 bg-white p-1.5 text-rose-700 shadow-sm hover:bg-rose-50 disabled:opacity-60"><AlertTriangle size={15} /></button>
                          )}
                          {canSendFolder && (
                            <button type="button" onClick={() => void updateQueue(queue, { folderHandoverStatus: 'Sent to Room' })} title="Confirm folder sent" aria-label={`Confirm folder sent for ${queue.queueNumber}`} disabled={Boolean(savingId)} className="rounded-md border border-emerald-200 bg-white p-1.5 text-emerald-700 shadow-sm hover:bg-emerald-50 disabled:opacity-60"><CheckCircle2 size={15} /></button>
                          )}
                          {canManage && (
                            <>
                              <label className="sr-only" htmlFor={`priority-${queue._id}`}>Priority for {queue.patientName || queue.queueNumber}</label>
                              <select id={`priority-${queue._id}`} aria-label={`Set priority for ${titleCase(queue.patientName) || queue.queueNumber}`} value={queue.priority || 'Normal'} onChange={(event) => void updateQueue(queue, { priority: event.target.value })} disabled={Boolean(savingId)} className="w-[86px] max-w-full rounded-md border border-slate-200 bg-white px-1.5 py-1.5 text-[10px] font-semibold text-slate-700 disabled:opacity-60">
                                {isEmergencyRoom(queue.department)
                                  ? <><option value="Normal">Normal</option><option value="Urgent">Urgent</option><option value="Emergency">Emergency</option></>
                                  : <><option value="Normal">Normal</option><option value="Urgent">Urgent</option></>}
                              </select>
                              {queue.status === 'called' && <button type="button" onClick={() => void updateQueue(queue, { status: 'no_show' })} title="Mark no-show" aria-label={`Mark ${queue.queueNumber} no-show`} disabled={Boolean(savingId)} className="rounded-md border border-orange-200 bg-white p-1.5 text-orange-800 shadow-sm hover:bg-orange-50 disabled:opacity-60"><Ban size={15} /></button>}
                            </>
                          )}
                          {canChangeRoom && <button type="button" onClick={() => openRoomTransfer(queue)} disabled={Boolean(savingId) || departments.length === 0} title="Route / Re-route room" aria-label={`Route ${queue.queueNumber}`} className="rounded-md border border-blue-200 bg-white p-1.5 text-blue-800 shadow-sm hover:bg-blue-50 disabled:opacity-60"><ArrowLeftRight size={15} /></button>}
                          {date === clinicDate && ['sent_to_examination', 'routed'].includes(queue.status) && (
                            <button type="button" onClick={() => void updateQueue(queue, { status: 'in_progress' })} title="Start service" aria-label={`Start service for ${queue.queueNumber}`} disabled={Boolean(savingId)} className="rounded-md border border-violet-200 bg-white p-1.5 text-violet-800 shadow-sm hover:bg-violet-50 disabled:opacity-60"><CheckCircle2 size={15} /></button>
                          )}
                          {date === clinicDate && queue.status === 'in_progress' && (
                            <button type="button" onClick={() => void updateQueue(queue, { status: 'completed' })} title="Complete visit" aria-label={`Complete visit for ${queue.queueNumber}`} disabled={Boolean(savingId)} className="rounded-md border border-emerald-200 bg-white p-1.5 text-emerald-800 shadow-sm hover:bg-emerald-50 disabled:opacity-60"><CheckCircle2 size={15} /></button>
                          )}
                          {date === clinicDate && ['completed', 'cancelled'].includes(queue.status) && queue.folderHandoverStatus === 'Sent to Room' && (
                            <button type="button" onClick={() => void updateQueue(queue, queue.status === 'completed' ? { status: 'returned' } : { folderHandoverStatus: 'Returned to Card Room' })} title="Return folder to Card Room" aria-label={`Return folder for ${queue.queueNumber}`} disabled={Boolean(savingId)} className="rounded-md border border-emerald-200 bg-white p-1.5 text-emerald-800 shadow-sm hover:bg-emerald-50 disabled:opacity-60"><CheckCircle2 size={15} /></button>
                          )}
                          {canManage && (
                            <button type="button" onClick={() => { setCancelTarget(queue); setCancelError(''); }} disabled={Boolean(savingId)} title="Cancel queue entry" aria-label={`Cancel ${queue.queueNumber || titleCase(queue.patientName)}`} className="rounded-md border border-rose-200 p-1.5 text-rose-700 hover:bg-rose-50 disabled:opacity-60"><Ban size={15} /></button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {selectedQueue && (
          <section aria-label="Queue management actions" className="border-t border-blue-100 bg-blue-50/70 px-3 py-3">
            <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
              <div className="min-w-0 xl:w-56 xl:shrink-0">
                <h3 className="text-sm font-extrabold text-blue-950">Queue Management Actions</h3>
                <p className="mt-0.5 truncate text-xs text-slate-600" title={`${titleCase(selectedQueue.patientName) || selectedQueue.queueNumber} · ${selectedQueue.queueNumber || 'Queue entry'}`}>
                  Selected: <span className="font-bold text-slate-800">{titleCase(selectedQueue.patientName) || selectedQueue.queueNumber}</span> · {selectedQueue.queueNumber || 'Queue entry'}
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:flex xl:flex-wrap xl:justify-end">
                <button type="button" onClick={() => openRoomTransfer(selectedQueue)} disabled={!selectedCanChangeRoom || Boolean(savingId) || departments.length === 0} className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg bg-blue-700 px-2.5 py-2 text-[11px] font-bold text-white shadow-sm hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"><ArrowLeftRight size={14} /> Route / Re-Route</button>
                {selectedCanEscalate && (
                  <button type="button" onClick={() => void updateQueue(selectedQueue, { room: 'Emergency Room', priority: 'Emergency' })} disabled={Boolean(savingId)} className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg bg-rose-700 px-2.5 py-2 text-[11px] font-bold text-white shadow-sm hover:bg-rose-800 disabled:cursor-not-allowed disabled:opacity-50"><AlertTriangle size={14} /> Escalate to Emergency</button>
                )}
                <button type="button" onClick={() => void updateQueue(selectedQueue, { folderHandoverStatus: 'Sent to Room' })} disabled={!selectedCanSendFolder || Boolean(savingId)} className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg bg-emerald-700 px-2.5 py-2 text-[11px] font-bold text-white shadow-sm hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"><CheckCircle2 size={14} /> Confirm Folder Sent</button>
                <button type="button" onClick={() => setDetails(selectedQueue)} className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg bg-violet-700 px-2.5 py-2 text-[11px] font-bold text-white shadow-sm hover:bg-violet-800"><Eye size={14} /> View Folder & Patient Cards</button>
                <button type="button" onClick={() => {
                  if (selectedQueue.status === 'called') void updateQueue(selectedQueue, { status: 'no_show' });
                  else {
                    setCancelTarget(selectedQueue);
                    setCancelError('');
                  }
                }} disabled={!selectedCanManage || Boolean(savingId)} className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-slate-200 px-2.5 py-2 text-[11px] font-bold text-slate-800 shadow-sm hover:bg-slate-300 disabled:cursor-not-allowed disabled:opacity-50"><Ban size={14} /> Cancel / Mark No-Show</button>
              </div>
            </div>
          </section>
        )}

        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-blue-100 px-4 py-3">
          <p className="text-xs text-slate-500">Page {pagination.page || page} of {Math.max(1, pagination.pages || 1)}</p>
          <div className="flex gap-2">
            <button type="button" onClick={() => setPage((current) => Math.max(1, current - 1))} disabled={loading || page <= 1} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-semibold text-slate-700 disabled:opacity-40">Previous</button>
            <button type="button" onClick={() => setPage((current) => Math.min(pagination.pages || 1, current + 1))} disabled={loading || page >= (pagination.pages || 1)} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-semibold text-slate-700 disabled:opacity-40">Next</button>
          </div>
        </footer>
      </section>

      {details && <QueueDetails key={details._id} queue={details} token={token} onClose={() => setDetails(null)} />}
      {cancelTarget && <CancelQueueDialog queue={cancelTarget} saving={savingId === cancelTarget._id} error={cancelError} onCancel={(queue, reason) => updateQueue(queue, { status: 'cancelled' }, reason)} onClose={() => { if (!savingId) setCancelTarget(null); }} />}
      {transferTarget && <ChangeRoomDialog
        queue={transferTarget}
        departments={departments}
        selectedDepartment={selectedDepartment}
        setSelectedDepartment={setSelectedDepartment}
        selectedPriority={selectedPriority}
        setSelectedPriority={setSelectedPriority}
        routingNote={routingNote}
        setRoutingNote={setRoutingNote}
        saving={savingId === transferTarget._id}
        onSave={(queue, room, nextPriority, note) => updateQueue(queue, {
          room,
          priority: nextPriority,
          routingNote: note,
          folderHandoverStatus: 'Sent to Room',
        })}
        onClose={() => { if (!savingId) setTransferTarget(null); }}
      />}
    </div>
  );
}

function ClipboardListIcon() {
  return <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100 text-slate-400"><Users size={22} aria-hidden="true" /></div>;
}

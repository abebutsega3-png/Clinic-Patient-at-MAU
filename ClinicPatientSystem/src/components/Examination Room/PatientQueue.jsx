import { useEffect, useEffectEvent, useMemo, useState } from 'react';
import { io } from 'socket.io-client';
import {
  Ambulance,
  ClipboardList,
  Clock3,
  FolderOpen,
  RotateCcw,
  Search,
  Stethoscope,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import mauLogo from '../../assets/image8.png';

const getArrivalTime = (patient) => patient.arrivedAt || patient.arrivalTime || patient.createdAt;

const arrivalTimestamp = (patient) => {
  const value = getArrivalTime(patient);
  const timestamp = value ? new Date(value).getTime() : Number.POSITIVE_INFINITY;
  return Number.isNaN(timestamp) ? Number.POSITIVE_INFINITY : timestamp;
};

const formatDateTime = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
};

const formatDate = (value) => {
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

const statusForPatient = (patient) => {
  if (patient.status === 'in_progress') return 'In Consultation';
  if (patient.status === 'completed') return 'Completed';
  return 'Waiting';
};

const statusStyle = (status) => {
  if (status === 'In Consultation') return 'bg-blue-50 text-blue-700 ring-blue-200';
  if (status === 'Completed') return 'bg-emerald-50 text-emerald-700 ring-emerald-200';
  return 'bg-amber-50 text-amber-800 ring-amber-200';
};

const isWaiting = (patient) => ['sent_to_examination', 'called', 'routed'].includes(patient.status);
const isInConsultation = (patient) => patient.status === 'in_progress';
const isNoShow = (patient) => patient.status === 'no_show';

function FolderField({ label, value, paper = false }) {
  const displayValue = Array.isArray(value) ? value.filter(Boolean).join(', ') : value;
  const hasValue = displayValue !== undefined && displayValue !== null && displayValue !== '';
  return (
    <div className="min-w-0">
      <dt className={`text-[10px] font-bold uppercase tracking-wide ${paper ? 'text-slate-600' : 'text-slate-400'}`}>{label}</dt>
      <dd className={`mt-1 break-words text-sm font-semibold ${paper ? 'min-h-7 border-b border-slate-500 pb-1 text-slate-950' : 'text-slate-800'}`}>{hasValue ? displayValue : '—'}</dd>
    </div>
  );
}

function ExaminationFolderLogo() {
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

export default function PatientQueue({
  error,
  notice,
  queue = [],
  queuePageRows = [],
  matchingQueue = [],
  loading = false,
  liveConnected = false,
  onRefresh,
  queueSearch = '',
  setQueueSearch,
  queueStatus = 'all',
  setQueueStatus,
  queuePage = 1,
  queuePageCount = 1,
  queuePageSize = 10,
  setQueuePage,
  selectedQueueId,
  onSelectQueuePatient,
  busyQueueId,
  onStartSelectedConsultation,
  onSkipPatient,
  onRecallPatient,
  onEscalatePatient,
}) {
  const { token } = useAuth();
  const [socketStatus, setSocketStatus] = useState(liveConnected ? 'Connected' : 'Connecting');
  const [folderPatient, setFolderPatient] = useState(null);
  const [folderHistory, setFolderHistory] = useState(null);
  const [folderHistoryLoading, setFolderHistoryLoading] = useState(false);
  const [folderHistoryError, setFolderHistoryError] = useState('');
  const refreshQueue = useEffectEvent(() => onRefresh?.());

  useEffect(() => {
    if (!token) return undefined;
    const socket = io('/', { path: '/socket.io', auth: { token } });
    const refresh = () => refreshQueue();
    const handleConnect = () => {
      setSocketStatus('Connected');
      refresh();
    };
    const handleDisconnect = () => setSocketStatus('Reconnecting');
    const handleReconnectAttempt = () => setSocketStatus('Reconnecting');

    socket.on('connect', handleConnect);
    socket.on('disconnect', handleDisconnect);
    socket.on('reconnect_attempt', handleReconnectAttempt);
    socket.on('patient:routed-to-exam', refresh);
    socket.on('patient:routed', refresh);
    socket.on('queue:updated', refresh);

    return () => {
      socket.off('connect', handleConnect);
      socket.off('disconnect', handleDisconnect);
      socket.off('reconnect_attempt', handleReconnectAttempt);
      socket.off('patient:routed-to-exam', refresh);
      socket.off('patient:routed', refresh);
      socket.off('queue:updated', refresh);
      socket.disconnect();
    };
  }, [token]);

  const openFolder = (patient) => {
    const patientRecordId = typeof patient.patientRecordId === 'object'
      ? patient.patientRecordId?.id || patient.patientRecordId?._id
      : patient.patientRecordId;
    setFolderHistory(null);
    setFolderHistoryLoading(Boolean(patientRecordId));
    setFolderHistoryError(patientRecordId ? '' : 'This queue entry is not linked to an Individual Folder.');
    setFolderPatient(patient);
  };

  const closeFolder = () => {
    setFolderPatient(null);
    setFolderHistory(null);
    setFolderHistoryLoading(false);
    setFolderHistoryError('');
  };

  const folderRecordId = typeof folderPatient?.patientRecordId === 'object'
    ? folderPatient.patientRecordId?.id || folderPatient.patientRecordId?._id
    : folderPatient?.patientRecordId;

  useEffect(() => {
    if (!folderPatient || !folderRecordId) return undefined;

    const controller = new AbortController();
    const loadFolderHistory = async () => {
      try {
        const response = await fetch(`/api/examination/patients/${encodeURIComponent(folderRecordId)}/history`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });
        const result = await response.json().catch(() => null);
        if (!response.ok || !result?.success || !result.data?.patient) {
          throw new Error(result?.message || `Unable to load the Individual Folder (${response.status}).`);
        }
        setFolderHistory(result.data);
      } catch (loadError) {
        if (!controller.signal.aborted) {
          setFolderHistoryError(loadError.message || 'Unable to load the Individual Folder and Patient Card.');
        }
      } finally {
        if (!controller.signal.aborted) setFolderHistoryLoading(false);
      }
    };

    void loadFolderHistory();
    return () => controller.abort();
  }, [folderPatient, folderRecordId, token]);

  const sortedRows = useMemo(
    () => [...queuePageRows].sort((first, second) =>
      arrivalTimestamp(first) - arrivalTimestamp(second)
      || String(first.queueNumber || '').localeCompare(
        String(second.queueNumber || ''),
        undefined,
        { numeric: true, sensitivity: 'base' },
      )),
    [queuePageRows],
  );

  const tabs = [
    ['all', 'All'],
    ['waiting', 'Waiting'],
    ['in_progress', 'In Consultation'],
    ['completed', 'Completed'],
  ];

  const startConsultation = (patient) => {
    closeFolder();
    onStartSelectedConsultation?.(patient);
  };

  const record = folderHistory?.patient || (
    folderPatient?.patientRecordId && typeof folderPatient.patientRecordId === 'object'
      ? folderPatient.patientRecordId
      : {}
  );
  const cardVisits = [
    ...(folderHistory?.visits || []),
    ...(folderHistory?.legacy || []).map((entry) => ({
      ...entry,
      visitDate: entry.createdAt,
    })),
  ].sort(
    (first, second) => new Date(first.visitDate || 0) - new Date(second.visitDate || 0)
  );

  return (
    <section className="mx-auto max-w-[1600px] space-y-3 text-slate-900">
      {error && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p>}
      {notice && <p role="status" className="rounded-lg border border-teal-200 bg-teal-50 px-4 py-3 text-sm text-teal-800">{notice}</p>}

      <header className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-l-4 border-teal-600 px-4 py-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-teal-700">Examination Room</p>
            <h1 className="mt-1 flex items-center gap-2 text-xl font-bold text-[#081b33]">
              <Users size={21} className="text-teal-600" />
              Incoming Routed Queue
            </h1>
            <p className="mt-1 text-xs text-slate-500">Patients routed from the Card Room, shown in arrival order.</p>
          </div>
          <div className="flex items-center gap-2">
            <span className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-bold ${
              socketStatus === 'Connected' ? 'bg-teal-50 text-teal-700' : 'bg-amber-50 text-amber-700'
            }`}>
              <span className={`h-2 w-2 rounded-full ${socketStatus === 'Connected' ? 'animate-pulse bg-teal-500' : 'bg-amber-500'}`} />
              {socketStatus}
            </span>
            <button type="button" onClick={() => onRefresh?.()} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50">
              Refresh
            </button>
          </div>
        </div>

        <div className="grid gap-3 border-t border-slate-100 bg-slate-50 p-3 sm:grid-cols-[minmax(240px,1fr)_auto]">
          <label className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 shadow-sm">
            <Search size={16} className="text-slate-400" />
            <span className="sr-only">Search by MRN, Student ID, or full name</span>
            <input
              type="search"
              value={queueSearch}
              onChange={(event) => {
                setQueueSearch?.(event.target.value);
                setQueuePage?.(1);
              }}
              placeholder="Search MRN, Student ID, or full name"
              className="min-w-0 flex-1 py-2.5 text-sm outline-none placeholder:text-slate-400"
            />
          </label>
          <button
            type="button"
            onClick={() => {
              setQueueSearch?.('');
              setQueueStatus?.('all');
              setQueuePage?.(1);
            }}
            className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-bold text-slate-600 hover:bg-slate-100"
          >
            Clear
          </button>
        </div>

        <div className="flex gap-1 overflow-x-auto border-t border-slate-100 px-3" role="tablist" aria-label="Queue status filters">
          {tabs.map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={queueStatus === value}
              onClick={() => {
                setQueueStatus?.(value);
                setQueuePage?.(1);
              }}
              className={`whitespace-nowrap border-b-2 px-4 py-3 text-sm font-bold ${
                queueStatus === value ? 'border-teal-600 text-teal-700' : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </header>

      <article className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] text-left text-xs">
            <thead className="bg-[#081b33] text-white">
              <tr>
                {['Queue # & Arrival Time', 'MRN', 'Student ID', 'Full Name', 'Gender / Age', 'Status', 'Action'].map((label) => (
                  <th key={label} scope="col" className="whitespace-nowrap px-3 py-3 font-bold">{label}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {sortedRows.map((patient) => {
                const status = statusForPatient(patient);
                const waiting = isWaiting(patient);
                const inConsultation = isInConsultation(patient);
                const noShow = isNoShow(patient);
                return (
                  <tr
                    key={patient.id}
                    onClick={() => onSelectQueuePatient?.(patient.id)}
                    aria-selected={selectedQueueId === patient.id}
                    className={`border-l-4 transition ${
                      selectedQueueId === patient.id ? 'border-teal-600 bg-teal-50/50' : 'border-transparent hover:bg-slate-50'
                    }`}
                  >
                    <td className="whitespace-nowrap px-3 py-3">
                      <p className="font-black text-[#081b33]">{patient.queueNumber || '—'}</p>
                      <p className="mt-1 flex items-center gap-1 text-[10px] text-slate-500">
                        <Clock3 size={11} /> {formatDateTime(getArrivalTime(patient))}
                      </p>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 font-semibold text-slate-700">{patient.cardNumber || patient.patientId || '—'}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-slate-600">{patient.studentId || '—'}</td>
                    <td className="px-3 py-3 font-bold text-slate-900">{patient.name || '—'}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-slate-600">{patient.sex || '—'} / {patient.age ?? '—'}</td>
                    <td className="px-3 py-3">
                      <span className={`whitespace-nowrap rounded-full px-2.5 py-1 text-[10px] font-black ring-1 ring-inset ${statusStyle(status)}`}>
                        {status}
                      </span>
                    </td>
                    <td className="px-3 py-3" onClick={(event) => event.stopPropagation()}>
                      <div className="flex min-w-[340px] flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openFolder(patient)}
                          className="inline-flex items-center gap-1 rounded-md border border-teal-200 px-2.5 py-2 text-[10px] font-black text-teal-800 hover:bg-teal-50"
                        >
                          <FolderOpen size={13} /> Open Folder
                        </button>
                        {(waiting || inConsultation) && (
                          <button
                            type="button"
                            disabled={Boolean(busyQueueId)}
                            onClick={() => startConsultation(patient)}
                            className="inline-flex items-center gap-1 rounded-md bg-[#081b33] px-2.5 py-2 text-[10px] font-black text-white hover:bg-slate-800 disabled:opacity-50"
                          >
                            <Stethoscope size={13} /> {inConsultation ? 'Continue Consultation' : 'Start Consultation'}
                          </button>
                        )}
                        {(waiting || inConsultation) && (
                          <button
                            type="button"
                            disabled={Boolean(busyQueueId)}
                            onClick={() => onSkipPatient?.(patient)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2 py-2 text-[10px] font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                          >
                            <X size={12} /> Skip / No-Show
                          </button>
                        )}
                        {noShow && (
                          <button
                            type="button"
                            disabled={Boolean(busyQueueId)}
                            onClick={() => onRecallPatient?.(patient)}
                            className="inline-flex items-center gap-1 rounded-md border border-teal-300 px-2 py-2 text-[10px] font-bold text-teal-800 hover:bg-teal-50 disabled:opacity-50"
                          >
                            <RotateCcw size={12} /> Recall
                          </button>
                        )}
                        {(waiting || inConsultation) && (
                          <button
                            type="button"
                            disabled={Boolean(busyQueueId)}
                            onClick={() => onEscalatePatient?.(patient)}
                            className="inline-flex items-center gap-1 rounded-md border border-rose-200 px-2 py-2 text-[10px] font-bold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                          >
                            <Ambulance size={12} /> Escalate to Emergency
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {loading && <tr><td colSpan="7" className="px-4 py-12 text-center text-sm text-slate-500">Loading routed patients…</td></tr>}
              {!loading && !sortedRows.length && (
                <tr>
                  <td colSpan="7" className="px-4 py-12 text-center text-sm text-slate-500">
                    {queue.length ? 'No patients match the selected filters.' : 'No patients are currently routed to Examination.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-4 py-3 text-xs">
          <span className="text-slate-500">
            Showing {matchingQueue.length ? (queuePage - 1) * queuePageSize + 1 : 0}–
            {Math.min(queuePage * queuePageSize, matchingQueue.length)} of {matchingQueue.length}
          </span>
          <div className="flex items-center gap-2">
            <button type="button" aria-label="Previous page" disabled={queuePage <= 1} onClick={() => setQueuePage?.((page) => Math.max(1, page - 1))} className="rounded-md border border-slate-200 p-2 disabled:opacity-40">Previous</button>
            <span className="font-bold text-slate-700">{queuePage} / {Math.max(1, queuePageCount)}</span>
            <button type="button" aria-label="Next page" disabled={queuePage >= queuePageCount} onClick={() => setQueuePage?.((page) => Math.min(queuePageCount, page + 1))} className="rounded-md border border-slate-200 p-2 disabled:opacity-40">Next</button>
          </div>
        </div>
      </article>

      {folderPatient && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3" role="dialog" aria-modal="true" aria-labelledby="individual-folder-title">
          <div className="max-h-[92vh] w-full max-w-4xl overflow-hidden rounded-xl bg-white shadow-2xl">
            <header className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <p className="text-xs font-bold text-teal-700">MAU Tulu Awuliya Campus Student Clinic</p>
                <h2 id="individual-folder-title" className="mt-1 text-lg font-black text-[#081b33]">Individual Folder · FMOH ver 02/02</h2>
                <p className="mt-1 text-xs text-slate-500">{record.fullName || folderPatient.name || 'Student'} · MRN {record.patientId || folderPatient.patientId || record.cardNumber || '—'}</p>
              </div>
              <button type="button" onClick={closeFolder} aria-label="Close folder" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><X size={20} /></button>
            </header>
            <div className="max-h-[68vh] space-y-5 overflow-y-auto p-5">
              {folderHistoryLoading && (
                <p role="status" className="rounded-lg border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-800">
                  Loading the saved Individual Folder and Patient Card…
                </p>
              )}
              {folderHistoryError && (
                <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
                  {folderHistoryError}
                </p>
              )}
              <section className="rounded-lg border-2 border-slate-800 bg-[#fffdf7] p-4 shadow-sm sm:p-6">
                <header className="mb-5 border-b-2 border-slate-800 pb-4 text-center">
                  <ExaminationFolderLogo />
                  <p className="mt-2 text-[10px] font-bold uppercase tracking-[0.18em] text-slate-700">Mekdela Amba University</p>
                  <h3 className="mt-1 text-lg font-black uppercase tracking-wide text-slate-950">Individual Folder</h3>
                  <p className="mt-1 text-xs font-bold text-slate-700">FMHO ver 02/02</p>
                  <p className="mt-1 text-[10px] text-slate-600">{record.facilityName || 'MAU Campus Student Clinic'}</p>
                </header>
                <div className="mb-4 grid gap-4 border-b border-slate-400 pb-4 sm:grid-cols-2">
                  <FolderField paper label="Medical Record Number" value={record.patientId || folderPatient.patientId} />
                  <FolderField paper label="Date of Registration" value={formatDate(record.dateOfRegistration || record.createdAt)} />
                </div>
                <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
                  <FolderField paper label="Full Name" value={record.fullName || folderPatient.name} />
                  <FolderField paper label="Father's Name" value={record.fatherName} />
                  <FolderField paper label="Grandfather's Name" value={record.grandfatherName} />
                  <FolderField paper label="Sex" value={record.sex || folderPatient.sex} />
                  <FolderField
                    paper
                    label="Date of Birth E.C."
                    value={record.dobDay && record.dobMonth && record.dobYear
                      ? `${record.dobDay}/${record.dobMonth}/${record.dobYear} E.C.`
                      : formatDate(record.dateOfBirth)}
                  />
                  <FolderField paper label="Age" value={record.age ?? folderPatient.age} />
                  <FolderField paper label="Region" value={record.region || folderPatient.region} />
                  <FolderField paper label="Town" value={record.town || folderPatient.town} />
                  <FolderField paper label="Woreda / Subcity" value={record.woreda || folderPatient.woreda} />
                  <FolderField paper label="Kebele" value={record.kebele || folderPatient.kebele} />
                  <FolderField paper label="Department" value={record.academicDepartment || folderPatient.academicDepartment} />
                  <FolderField paper label="Student ID No." value={record.universityIdNumber || folderPatient.studentId} />
                  <FolderField paper label="Phone Number" value={record.phoneNumber || folderPatient.telephone} />
                  <FolderField paper label="Government ID" value={record.governmentIdNumber || folderPatient.governmentIdNumber} />
                  <FolderField paper label="Address" value={record.address || folderPatient.address} />
                </dl>
              </section>

              <section className="rounded-lg border border-teal-200 bg-white p-4">
                <div className="mb-4 flex items-center justify-between border-b border-teal-100 pb-3">
                  <div className="flex items-center gap-2">
                    <ClipboardList size={17} className="text-teal-700" />
                    <h3 className="font-black text-[#081b33]">Attached Patient Card</h3>
                  </div>
                  <span className="rounded-full bg-teal-50 px-3 py-1 text-[10px] font-bold text-teal-700">FMOH Ver 02/02 Federal</span>
                </div>
                <div className="border-2 border-slate-800 bg-[#fffdf7] p-4 sm:p-5">
                  <header className="mb-4 border-b-2 border-slate-800 pb-4 text-center">
                    <ExaminationFolderLogo />
                    <p className="mt-2 text-[10px] font-bold uppercase tracking-[0.18em] text-slate-700">Mekdela Amba University</p>
                    <h3 className="mt-1 text-base font-black uppercase tracking-wide text-slate-950">Patient Card</h3>
                    <p className="mt-1 text-xs font-bold text-slate-700">FMOH Ver 02/02 Federal</p>
                  </header>
                  <dl className="mb-4 grid grid-cols-2 gap-x-5 gap-y-3 border-b border-slate-400 pb-4 sm:grid-cols-4">
                    <FolderField paper label="Medical Record Number" value={record.patientId || folderPatient.patientId} />
                    <FolderField paper label="Name" value={record.fullName || folderPatient.name} />
                    <FolderField paper label="Age" value={record.age ?? folderPatient.age} />
                    <FolderField paper label="Sex" value={record.sex || folderPatient.sex} />
                  </dl>
                {folderHistoryLoading ? (
                  <p className="py-6 text-center text-sm text-slate-500">Loading Patient Card entries…</p>
                ) : folderHistoryError ? (
                  <p className="py-4 text-sm text-slate-600">Patient Card entries could not be loaded.</p>
                ) : cardVisits.length ? (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[560px] border-collapse text-left">
                      <thead>
                        <tr className="bg-slate-100">
                          <th className="w-[20%] select-none border border-slate-500 px-2 py-2 text-[10px] font-bold text-slate-800">Date (DD/MM/YY)</th>
                          <th className="select-none border border-slate-500 px-2 py-2 text-[10px] font-bold text-slate-800">Clinical / Encounter Notes</th>
                        </tr>
                      </thead>
                      <tbody>
                        {cardVisits.map((visit) => {
                          const examination = visit.examination && typeof visit.examination === 'object'
                            ? visit.examination
                            : {};
                          const vitalSigns = examination.vitals && typeof examination.vitals === 'object'
                            ? Object.entries(examination.vitals)
                                .filter(([, value]) => value !== null && value !== undefined && value !== '')
                                .map(([label, value]) => `${label}: ${value}`)
                                .join(' · ')
                            : '';
                          const physicalExamDetails = examination.physicalExaminationDetails
                            && typeof examination.physicalExaminationDetails === 'object'
                            ? Object.entries(examination.physicalExaminationDetails)
                                .filter(([, value]) => value !== null && value !== undefined && value !== '')
                                .map(([label, value]) => `${label}: ${value}`)
                                .join(' · ')
                            : '';
                          const noteFields = [
                            ['Main Dx', visit.diagnosis || examination.mainDiagnosis || examination.mainDx],
                            ['Other Dx', examination.otherDiagnosis],
                            ['Treatment', examination.treatmentPlan || examination.managementNotes || examination.treatment],
                            ['HMIS Dx', examination.hmisDiagnosis || examination.hmisDx],
                            ['Chief Complaint', examination.chiefComplaint],
                            ['HPI', examination.historyOfPresentIllness],
                            ['Clinical Impression', examination.clinicalImpression],
                            ['Physical Examination', examination.physicalExamination],
                            ['Physical Exam Details', physicalExamDetails],
                            ['Vital Signs', vitalSigns],
                            ['Disposition', examination.disposition],
                            ['Follow-Up Date', examination.followUpDate],
                          ].filter(([, value]) => value !== null && value !== undefined && String(value).trim());
                          const visitStatus = String(visit.status || '')
                            .replace(/([a-z])([A-Z])/g, '$1_$2')
                            .toLowerCase()
                            .replace(/[\s-]+/g, '_');
                          const isPendingRouteWithoutNotes = [
                            'waiting',
                            'called',
                            'routed',
                            'sent_to_examination',
                            'in_service',
                            'in_progress',
                          ].includes(visitStatus) && noteFields.length === 0;
                          return (
                            <tr key={visit.id || visit._id} className="align-top">
                              <td className="select-none whitespace-nowrap border border-slate-500 px-2 py-2 text-xs font-semibold text-slate-800">
                                {formatDate(visit.visitDate)}
                              </td>
                              <td className="border border-slate-500 px-2 py-2">
                                {isPendingRouteWithoutNotes ? null : noteFields.length ? (
                                  <dl className="space-y-1">
                                  {noteFields.map(([label, value]) => (
                                    <div key={label} className="text-[10px]">
                                      <dt className="inline font-bold text-slate-600">{label}: </dt>
                                      <dd className="inline whitespace-pre-wrap break-words text-slate-800">{String(value)}</dd>
                                    </div>
                                  ))}
                                  </dl>
                                ) : (
                                  <span className="text-[10px] text-slate-500">Clinical encounter notes have not been recorded yet.</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="rounded-lg bg-slate-50 px-3 py-5 text-center text-sm text-slate-600">No Patient Card encounters are recorded in this folder.</p>
                )}
                <footer className="mt-3 border-t border-slate-300 pt-2 text-[9px] leading-4 text-slate-600">
                  <p>Encounter notes include the Main Dx, any Other Dx, treatment, and HMIS Dx assigned by the health professional.</p>
                  <p className="mt-1 text-right font-bold">FMOH Ver 02/02 Federal</p>
                </footer>
                </div>
              </section>

            </div>
            <footer className="flex flex-wrap justify-end gap-2 border-t border-slate-200 px-5 py-4">
              <button type="button" onClick={closeFolder} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-bold text-slate-700">Close</button>
              {(isWaiting(folderPatient) || isInConsultation(folderPatient)) && (
                <button type="button" onClick={() => startConsultation(folderPatient)} disabled={Boolean(busyQueueId)} className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-sm font-bold text-white hover:bg-teal-800 disabled:opacity-50">
                  <Stethoscope size={15} /> {isInConsultation(folderPatient) ? 'Continue Consultation' : 'Start Consultation'}
                </button>
              )}
            </footer>
          </div>
        </div>
      )}
    </section>
  );
}

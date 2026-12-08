import { useEffect, useEffectEvent, useMemo, useState } from 'react';
import { io } from 'socket.io-client';
import {
  Ambulance,
  Clock3,
  FolderOpen,
  RotateCcw,
  Search,
  Stethoscope,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import StudentFolderCardModal from '../StudentFolderCardModal.jsx';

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
  const [handoverIssueAlert, setHandoverIssueAlert] = useState('');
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
    const handleHandoverIssue = (payload = {}) => {
      if (payload.originatingRoom !== 'Examination Room') return;
      const student = payload.patientName || payload.patientId || 'A student';
      setHandoverIssueAlert(
        `Card Room reported a folder issue for ${student}: ${payload.handoverIssueNote || 'Review the returned folder.'}`
      );
      refresh();
    };

    socket.on('connect', handleConnect);
    socket.on('disconnect', handleDisconnect);
    socket.on('reconnect_attempt', handleReconnectAttempt);
    socket.on('patient:routed-to-exam', refresh);
    socket.on('patient:routed', refresh);
    socket.on('queue:updated', refresh);
    socket.on('incoming:issue_flagged', handleHandoverIssue);

    return () => {
      socket.off('connect', handleConnect);
      socket.off('disconnect', handleDisconnect);
      socket.off('reconnect_attempt', handleReconnectAttempt);
      socket.off('patient:routed-to-exam', refresh);
      socket.off('patient:routed', refresh);
      socket.off('queue:updated', refresh);
      socket.off('incoming:issue_flagged', handleHandoverIssue);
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

  return (
    <section className="mx-auto max-w-[1600px] space-y-3 text-slate-900">
      {error && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p>}
      {notice && <p role="status" className="rounded-lg border border-teal-200 bg-teal-50 px-4 py-3 text-sm text-teal-800">{notice}</p>}
      {handoverIssueAlert && (
        <div role="alert" className="flex items-start justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950">
          <span>{handoverIssueAlert}</span>
          <button type="button" onClick={() => setHandoverIssueAlert('')} aria-label="Dismiss folder issue alert" className="shrink-0 rounded p-1 hover:bg-amber-100">
            <X size={15} aria-hidden="true" />
          </button>
        </div>
      )}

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
        <StudentFolderCardModal
          key={folderRecordId || folderPatient.visitId}
          patient={folderPatient}
          history={folderHistory}
          historyLoading={folderHistoryLoading}
          historyError={folderHistoryError}
          currentVisitId={folderPatient.visitId}
          apiBase="/api/examination"
          canAddNotes={Boolean(folderHistory?.canAddClinicalNotes)}
          onClose={closeFolder}
          onAction={(isWaiting(folderPatient) || isInConsultation(folderPatient))
            ? () => startConsultation(folderPatient)
            : undefined}
          actionLabel={isInConsultation(folderPatient) ? 'Continue Consultation' : 'Start Consultation'}
          actionDisabled={Boolean(busyQueueId)}
        />
      )}
    </section>
  );
}

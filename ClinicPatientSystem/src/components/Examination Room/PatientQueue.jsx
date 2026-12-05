import { useEffect, useMemo, useState } from 'react';
import { io } from 'socket.io-client';
import {
  Activity,
  AlertTriangle,
  Ambulance,
  Bell,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Clock3,
  FolderOpen,
  PhoneCall,
  RotateCcw,
  Search,
  Stethoscope,
  UserRoundCheck,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';

const formatTime = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
};

const formatDate = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString();
};

const statusForPatient = (patient) => {
  if (patient.labResultReady) return 'Lab Result Ready';
  if (patient.labPending) return 'Lab Pending';
  if (patient.status === 'no_show') return 'No-Show';
  if (patient.status === 'in_progress') return 'In Consultation';
  if (patient.status === 'completed') return 'Completed';
  if (patient.status === 'sent_to_examination') return 'Waiting';
  return String(patient.status || 'Waiting').replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
};

const statusStyle = (status) => {
  if (status === 'Urgent' || status === 'Emergency') return 'bg-rose-100 text-rose-700 ring-1 ring-inset ring-rose-200';
  if (status === 'Lab Result Ready') return 'bg-teal-100 text-teal-800 ring-1 ring-inset ring-teal-200';
  if (status === 'Lab Pending') return 'bg-violet-100 text-violet-700 ring-1 ring-inset ring-violet-200';
  if (status === 'In Consultation') return 'bg-blue-100 text-blue-700 ring-1 ring-inset ring-blue-200';
  if (status === 'No-Show') return 'bg-slate-200 text-slate-700 ring-1 ring-inset ring-slate-300';
  if (status === 'Completed') return 'bg-emerald-100 text-emerald-700 ring-1 ring-inset ring-emerald-200';
  return 'bg-amber-100 text-amber-800 ring-1 ring-inset ring-amber-200';
};

export default function PatientQueue({
  error,
  notice,
  queue,
  metrics,
  queuePageRows,
  matchingQueue,
  loading,
  liveConnected,
  onRefresh,
  queueSearch,
  setQueueSearch,
  queueStatus,
  setQueueStatus,
  queuePriority,
  setQueuePriority,
  queuePage,
  queuePageCount,
  queuePageSize,
  setQueuePage,
  selectedQueueId,
  onSelectQueuePatient,
  selectedQueuePatient,
  busyQueueId,
  onStartSelectedConsultation,
  onCallPatient,
  onSkipPatient,
  onRecallPatient,
  onEscalatePatient,
}) {
  const { token } = useAuth();
  const [now, setNow] = useState(0);
  const [socketStatus, setSocketStatus] = useState(liveConnected ? 'Connected' : 'Disconnected');
  const [documentPatient, setDocumentPatient] = useState(null);
  const [documentTab, setDocumentTab] = useState('folder');

  useEffect(() => {
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!liveConnected) setSocketStatus((status) => status === 'Reconnecting' ? status : 'Disconnected');
  }, [liveConnected]);

  useEffect(() => {
    if (!token) return undefined;
    const socket = io('/', { path: '/socket.io', auth: { token } });
    const refresh = () => onRefresh?.();
    const handleConnect = () => {
      setSocketStatus('Connected');
      refresh();
    };
    const handleReconnectAttempt = () => setSocketStatus('Reconnecting');
    const handleDisconnect = () => setSocketStatus('Disconnected');
    socket.on('connect', handleConnect);
    socket.on('reconnect_attempt', handleReconnectAttempt);
    socket.on('disconnect', handleDisconnect);
    socket.io.on('reconnect_attempt', () => setSocketStatus('Reconnecting'));
    socket.io.on('reconnect', () => setSocketStatus('Connected'));
    socket.io.on('reconnect_error', () => setSocketStatus('Reconnecting'));
    socket.io.on('reconnect_failed', () => setSocketStatus('Disconnected'));
    socket.on('queue:updated', refresh);
    socket.on('patient:routed', refresh);
    socket.on('lab:result-ready', refresh);
    return () => {
      socket.off('connect', handleConnect);
      socket.off('disconnect', handleDisconnect);
      socket.off('reconnect_attempt', handleReconnectAttempt);
      socket.off('queue:updated', refresh);
      socket.off('patient:routed', refresh);
      socket.off('lab:result-ready', refresh);
      socket.disconnect();
    };
  }, [token, onRefresh]);

  const sortedRows = useMemo(() => {
    const priorityRank = (patient) => {
      if (patient.emergency || patient.priority === 'Emergency') return 0;
      if (patient.priority === 'Urgent') return 1;
      return 2;
    };
    return [...queuePageRows].sort((first, second) =>
      priorityRank(first) - priorityRank(second)
      || new Date(first.arrivedAt || 0).getTime() - new Date(second.arrivedAt || 0).getTime()
      || String(first.queueNumber || '').localeCompare(String(second.queueNumber || ''), undefined, { numeric: true }),
    );
  }, [queuePageRows]);

  const liveWaitingMinutes = (patient) => {
    if (!patient.arrivedAt) return Number(patient.waitMinutes) || 0;
    const finish = patient.status === 'completed' || patient.status === 'no_show'
      ? patient.completedAt || patient.updatedAt
      : patient.status === 'in_progress'
        ? patient.inProgressAt
        : null;
    const end = finish ? new Date(finish).getTime() : now;
    return Math.max(0, Math.floor((end - new Date(patient.arrivedAt).getTime()) / 60000));
  };

  const formatWait = (minutes) => {
    const value = Math.max(0, Number(minutes) || 0);
    return value < 60 ? `${value} min` : `${Math.floor(value / 60)}h ${value % 60}m`;
  };

  const openDocuments = (patient) => {
    setDocumentPatient(patient);
    setDocumentTab('folder');
  };

  const tabs = [
    ['all', 'All'],
    ['waiting', 'Waiting'],
    ['called', 'Called'],
    ['lab_pending', 'Lab Pending'],
    ['lab_result_ready', 'Lab Result Ready'],
    ['in_progress', 'In Consultation'],
    ['completed', 'Completed'],
  ];

  const summaryCards = [
    {
      key: 'all',
      label: 'Total in Queue',
      value: metrics?.totalInQueue ?? 0,
      status: 'all',
      priority: 'all',
      icon: Users,
      color: 'border-slate-300 text-slate-700',
    },
    {
      key: 'waiting',
      label: 'Waiting Patients',
      value: metrics?.waiting ?? 0,
      status: 'waiting',
      priority: 'all',
      icon: Clock3,
      color: 'border-amber-300 text-amber-700',
    },
    {
      key: 'urgent',
      label: 'Urgent Patients',
      value: metrics?.urgent ?? 0,
      status: 'all',
      priority: 'urgent',
      icon: AlertTriangle,
      color: 'border-rose-300 text-rose-700',
    },
    {
      key: 'in_progress',
      label: 'In Consultation',
      value: metrics?.inConsultation ?? 0,
      status: 'in_progress',
      priority: 'all',
      icon: Stethoscope,
      color: 'border-blue-300 text-blue-700',
    },
    {
      key: 'lab_pending',
      label: 'Lab Pending',
      value: metrics?.labPending ?? 0,
      status: 'lab_pending',
      priority: 'all',
      icon: ClipboardList,
      color: 'border-violet-300 text-violet-700',
    },
    {
      key: 'lab_result_ready',
      label: 'Lab Results Ready',
      value: metrics?.labResultsReady ?? 0,
      status: 'lab_result_ready',
      priority: 'all',
      icon: CheckCircle2,
      color: 'border-teal-300 text-teal-700',
    },
    {
      key: 'completed',
      label: 'Completed Today',
      value: metrics?.completedToday ?? 0,
      status: 'completed',
      priority: 'all',
      icon: CheckCircle2,
      color: 'border-emerald-300 text-emerald-700',
    },
    {
      key: 'referred',
      label: 'Referred Patients',
      value: metrics?.referralsToday ?? 0,
      status: 'all',
      priority: 'all',
      icon: Ambulance,
      color: 'border-indigo-300 text-indigo-700',
    },
  ];

  return (
    <section className="mx-auto max-w-[1600px] space-y-3 text-slate-900">
      {error && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p>}
      {notice && <p role="status" className="rounded-lg border border-teal-200 bg-teal-50 px-4 py-3 text-sm text-teal-800">{notice}</p>}

      <header className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-l-4 border-teal-600 px-4 py-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-teal-700">Examination Room</p>
            <h1 className="mt-1 flex items-center gap-2 text-xl font-bold text-[#081b33]">
              <Users size={22} className="text-teal-600" />
              Patient Queue
            </h1>
            <p className="mt-1 text-xs text-slate-500">
              Manage patients received from Card Room, monitor examination progress, and coordinate patient flow.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <span className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600">
              <CalendarDays size={14} className="text-teal-600" />
              {new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date())}
            </span>
            <span className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-bold ${
              socketStatus === 'Connected'
                ? 'bg-teal-50 text-teal-700'
                : socketStatus === 'Reconnecting'
                  ? 'bg-amber-50 text-amber-700'
                  : 'bg-slate-100 text-slate-500'
            }`}>
              <span className={`h-2 w-2 rounded-full ${
                socketStatus === 'Connected'
                  ? 'animate-pulse bg-teal-500'
                  : socketStatus === 'Reconnecting'
                    ? 'animate-pulse bg-amber-500'
                    : 'bg-slate-400'
              }`} />
              {socketStatus}
            </span>
            <button type="button" aria-label="Notifications" title="Notifications" className="relative rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50">
              <Bell size={16} />
            </button>
            <button type="button" onClick={() => onRefresh?.()} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50">
              <Activity size={14} /> Refresh
            </button>
          </div>
        </div>

        <div className="grid gap-3 border-t border-slate-100 bg-slate-50 p-3 lg:grid-cols-[minmax(240px,1fr)_auto_auto]">
          <label className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 shadow-sm">
            <Search size={16} className="text-slate-400" />
            <span className="sr-only">Search patient queue</span>
            <input
              type="search"
              value={queueSearch}
              onChange={(event) => { setQueueSearch(event.target.value); setQueuePage(1); }}
              placeholder="Search MRN, Student ID, or name"
              className="min-w-0 flex-1 py-2.5 text-sm outline-none placeholder:text-slate-400"
            />
          </label>
          <select
            value={queuePriority}
            onChange={(event) => { setQueuePriority(event.target.value); setQueuePage(1); }}
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700"
            aria-label="Filter queue priority"
          >
            <option value="all">All Priority</option>
            <option value="emergency">Emergency / Urgent</option>
            <option value="urgent">Urgent</option>
            <option value="normal">Normal</option>
          </select>
          <button
            type="button"
            onClick={() => { setQueueSearch(''); setQueueStatus('all'); setQueuePriority('all'); setQueuePage(1); }}
            className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-bold text-slate-600 hover:bg-slate-100"
          >
            Clear Filters
          </button>
        </div>

        <div className="flex gap-1 overflow-x-auto border-t border-slate-100 px-3" role="tablist" aria-label="Queue status filters">
          {tabs.map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={queueStatus === value}
              onClick={() => { setQueueStatus(value); setQueuePage(1); }}
              className={`whitespace-nowrap border-b-2 px-4 py-3 text-sm font-bold ${queueStatus === value ? 'border-teal-600 text-teal-700' : 'border-transparent text-slate-500 hover:text-slate-800'}`}
            >
              {label}
            </button>
          ))}
        </div>
      </header>

      <div className="grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-8" aria-label="Queue summary">
        {summaryCards.map((card) => {
          const Icon = card.icon;
          const active = queueStatus === card.status && queuePriority === card.priority;
          return (
            <button
              type="button"
              key={card.key}
              onClick={() => {
                setQueueStatus(card.status);
                setQueuePriority(card.priority);
                setQueuePage(1);
              }}
              className={`rounded-xl border bg-white p-3 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md ${card.color} ${active ? 'ring-2 ring-teal-500 ring-offset-1' : ''}`}
            >
              <div className="flex items-center justify-between gap-2">
                <Icon size={16} />
                {loading && <span className="h-4 w-4 animate-pulse rounded bg-slate-200" />}
              </div>
              <p className="mt-2 text-2xl font-black text-[#081b33]">{loading ? '—' : card.value}</p>
              <p className="mt-1 min-h-8 text-[11px] font-bold leading-4 text-slate-500">{card.label}</p>
            </button>
          );
        })}
      </div>

      <div className="grid gap-3 xl:grid-cols-[minmax(0,1.75fr)_minmax(280px,0.65fr)]">
        <article className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1180px] text-left text-xs">
              <thead className="bg-[#081b33] text-white">
                <tr>
                  {['Queue Number', 'MRN', 'Student ID', 'Full Name', 'Gender / Age', 'Arrival Time', 'Waiting Duration', 'Priority', 'Status', 'Actions'].map((label) => (
                    <th key={label} scope="col" className="whitespace-nowrap px-3 py-3 font-bold">{label}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {sortedRows.map((patient) => {
                  const status = statusForPatient(patient);
                  const priority = patient.emergency ? 'Urgent' : patient.priority || 'Normal';
                  const waiting = liveWaitingMinutes(patient);
                  const isWaiting = patient.status === 'sent_to_examination';
                  const isInConsultation = patient.status === 'in_progress';
                  const isNoShow = patient.status === 'no_show';
                  return (
                    <tr
                      key={patient.id}
                      onClick={() => onSelectQueuePatient(patient.id)}
                      className={`cursor-pointer border-l-4 transition ${patient.labResultReady ? 'border-teal-500 bg-teal-50/60' : patient.emergency ? 'border-rose-500 bg-rose-50/40' : selectedQueueId === patient.id ? 'border-teal-600 bg-teal-50/40' : 'border-transparent hover:bg-slate-50'}`}
                    >
                      <td className="whitespace-nowrap px-3 py-3 font-black text-[#081b33]">{patient.queueNumber || '—'}</td>
                      <td className="whitespace-nowrap px-3 py-3 font-semibold text-slate-700">{patient.cardNumber || patient.patientId || '—'}</td>
                      <td className="whitespace-nowrap px-3 py-3 text-slate-600">{patient.studentId || '—'}</td>
                      <td className="px-3 py-3">
                        <button type="button" onClick={(event) => { event.stopPropagation(); openDocuments(patient); }} className="font-bold text-slate-900 underline-offset-2 hover:text-teal-700 hover:underline">
                          {patient.name}
                        </button>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-slate-600">{patient.sex || '—'} / {patient.age ?? '—'}</td>
                      <td className="whitespace-nowrap px-3 py-3 text-slate-600">{formatTime(patient.arrivedAt)}</td>
                      <td className="whitespace-nowrap px-3 py-3">
                        <span className={`inline-flex items-center gap-1 font-bold ${waiting >= 30 ? 'text-rose-700' : 'text-slate-700'}`}>
                          <Clock3 size={13} /> {formatWait(waiting)}
                        </span>
                      </td>
                      <td className="px-3 py-3">
                        <span className={`rounded-full px-2.5 py-1 text-[10px] font-black ${statusStyle(priority)}`}>{priority}</span>
                      </td>
                      <td className="px-3 py-3">
                        <span className={`rounded-full px-2.5 py-1 text-[10px] font-black ${statusStyle(status)}`}>{status}</span>
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex min-w-[250px] flex-wrap items-center gap-1.5" onClick={(event) => event.stopPropagation()}>
                          {isWaiting && (
                            <button type="button" disabled={Boolean(busyQueueId)} onClick={() => onCallPatient?.(patient)} className="inline-flex items-center gap-1 rounded-md bg-teal-700 px-2.5 py-2 text-[10px] font-black text-white hover:bg-teal-800 disabled:opacity-50">
                              <PhoneCall size={13} /> Call
                            </button>
                          )}
                          {isInConsultation && (
                            <button type="button" disabled={Boolean(busyQueueId)} onClick={() => onSkipPatient?.(patient)} className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2.5 py-2 text-[10px] font-black text-slate-700 hover:bg-slate-100 disabled:opacity-50">
                              <X size={13} /> Skip / No-Show
                            </button>
                          )}
                          {isNoShow && (
                            <button type="button" disabled={Boolean(busyQueueId)} onClick={() => onRecallPatient?.(patient)} className="inline-flex items-center gap-1 rounded-md border border-teal-300 px-2.5 py-2 text-[10px] font-black text-teal-800 hover:bg-teal-50 disabled:opacity-50">
                              <RotateCcw size={13} /> Recall
                            </button>
                          )}
                          {(isWaiting || isInConsultation || patient.labResultReady) && (
                            <button type="button" disabled={Boolean(busyQueueId)} onClick={() => { openDocuments(patient); }} className="inline-flex items-center gap-1 rounded-md border border-blue-300 px-2.5 py-2 text-[10px] font-black text-blue-800 hover:bg-blue-50 disabled:opacity-50">
                              <FolderOpen size={13} /> Folder & Card
                            </button>
                          )}
                          {(isWaiting || isInConsultation) && (
                            <button
                              type="button"
                              disabled={Boolean(busyQueueId)}
                              onClick={() => {
                                if (patient.status === 'sent_to_examination') onCallPatient?.(patient);
                                else onStartSelectedConsultation?.(patient);
                              }}
                              className="inline-flex items-center gap-1 rounded-md bg-[#081b33] px-2.5 py-2 text-[10px] font-black text-white hover:bg-slate-800 disabled:opacity-50"
                            >
                              <Stethoscope size={13} /> Examine
                            </button>
                          )}
                          {(isWaiting || isInConsultation) && (
                            <button
                              type="button"
                              disabled={Boolean(busyQueueId)}
                              onClick={() => {
                                if (window.confirm(`Escalate ${patient.name} to the Emergency Room?`)) onEscalatePatient?.(patient);
                              }}
                              className="inline-flex items-center gap-1 rounded-md border border-rose-300 px-2.5 py-2 text-[10px] font-black text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                            >
                              <Ambulance size={13} /> Emergency
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {loading && <tr><td colSpan="10" className="px-4 py-12 text-center text-sm text-slate-500">Loading Examination Room queue…</td></tr>}
                {!loading && !sortedRows.length && <tr><td colSpan="10" className="px-4 py-12 text-center text-sm text-slate-500">{queue.length ? 'No patients match the selected filters.' : 'No patients are currently routed to Examination.'}</td></tr>}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-4 py-3 text-xs">
            <span className="text-slate-500">
              Showing {matchingQueue.length ? (queuePage - 1) * queuePageSize + 1 : 0}–
              {Math.min(queuePage * queuePageSize, matchingQueue.length)} of {matchingQueue.length}
            </span>
            <div className="flex items-center gap-2">
              <button type="button" aria-label="Previous page" disabled={queuePage <= 1} onClick={() => setQueuePage((page) => Math.max(1, page - 1))} className="rounded-md border border-slate-200 p-2 disabled:opacity-40"><ChevronLeft size={14} /></button>
              <span className="font-bold text-slate-700">{queuePage} / {queuePagePageCount(queuePageCount)}</span>
              <button type="button" aria-label="Next page" disabled={queuePage >= queuePageCount} onClick={() => setQueuePage((page) => Math.min(queuePageCount, page + 1))} className="rounded-md border border-slate-200 p-2 disabled:opacity-40"><ChevronRight size={14} /></button>
            </div>
          </div>
        </article>

        <aside className="h-fit overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="flex items-center gap-2 border-b border-slate-100 bg-[#081b33] px-4 py-3 text-white">
            <UserRoundCheck size={18} />
            <h2 className="text-sm font-black">Patient Card</h2>
          </div>
          {selectedQueuePatient ? (
            <div>
              <div className="flex items-center gap-3 p-4">
                <div className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-teal-100 text-sm font-black text-teal-800">
                  {(selectedQueuePatient.name || 'P').split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase()}
                </div>
                <div className="min-w-0">
                  <h3 className="truncate font-black text-[#081b33]">{selectedQueuePatient.name}</h3>
                  <p className="mt-1 text-xs text-slate-500">MRN: {selectedQueuePatient.cardNumber || selectedQueuePatient.patientId || '—'}</p>
                </div>
              </div>
              <dl className="grid grid-cols-2 gap-px border-y border-slate-100 bg-slate-100 text-xs">
                {[
                  ['Student ID', selectedQueuePatient.studentId],
                  ['Queue Number', selectedQueuePatient.queueNumber],
                  ['Gender / Age', `${selectedQueuePatient.sex || '—'} / ${selectedQueuePatient.age ?? '—'}`],
                  ['Visit Type', selectedQueuePatient.visitType],
                  ['Arrival', formatTime(selectedQueuePatient.arrivedAt)],
                  ['Waiting', formatWait(liveWaitingMinutes(selectedQueuePatient))],
                  ['Priority', selectedQueuePatient.emergency ? 'Urgent' : selectedQueuePatient.priority],
                  ['Status', statusForPatient(selectedQueuePatient)],
                ].map(([label, value]) => (
                  <div key={label} className="bg-white px-3 py-3">
                    <dt className="text-[10px] font-bold uppercase tracking-wide text-slate-400">{label}</dt>
                    <dd className="mt-1 font-bold text-slate-700">{value || '—'}</dd>
                  </div>
                ))}
              </dl>
              <div className="p-3">
                <button type="button" onClick={() => openDocuments(selectedQueuePatient)} className="flex w-full items-center justify-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2.5 text-xs font-black text-blue-800 hover:bg-blue-100">
                  <FolderOpen size={15} /> Open FMOH Folder & Patient Card
                </button>
                {(selectedQueuePatient.status === 'sent_to_examination' || selectedQueuePatient.status === 'in_progress' || selectedQueuePatient.labResultReady) && (
                  <button
                    type="button"
                    onClick={() => {
                      if (selectedQueuePatient.status === 'sent_to_examination') onCallPatient?.(selectedQueuePatient);
                      else onStartSelectedConsultation?.(selectedQueuePatient);
                    }}
                    className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg bg-teal-700 px-3 py-2.5 text-xs font-black text-white hover:bg-teal-800"
                  >
                    <Stethoscope size={15} /> Open Folder & Examine
                  </button>
                )}
              </div>
            </div>
          ) : (
            <p className="p-6 text-center text-sm text-slate-500">Select a patient to view the queue card.</p>
          )}
        </aside>
      </div>

      {documentPatient && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3" role="dialog" aria-modal="true" aria-labelledby="fmoh-document-title">
          <div className="max-h-[92vh] w-full max-w-4xl overflow-hidden rounded-xl bg-white shadow-2xl">
            <header className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <p className="text-xs font-bold text-teal-700">MAU Tulu Awuliya Campus Student Clinic</p>
                <h2 id="fmoh-document-title" className="mt-1 font-black text-[#081b33]">{documentPatient.name}</h2>
              </div>
              <button type="button" onClick={() => setDocumentPatient(null)} aria-label="Close documents" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><X size={20} /></button>
            </header>
            <div className="flex border-b border-slate-200 px-5">
              <button type="button" onClick={() => setDocumentTab('folder')} className={`flex items-center gap-2 border-b-2 px-4 py-3 text-sm font-bold ${documentTab === 'folder' ? 'border-teal-600 text-teal-700' : 'border-transparent text-slate-500'}`}><FolderOpen size={15} /> Individual Folder · FMOH ver 02/02</button>
              <button type="button" onClick={() => setDocumentTab('card')} className={`flex items-center gap-2 border-b-2 px-4 py-3 text-sm font-bold ${documentTab === 'card' ? 'border-teal-600 text-teal-700' : 'border-transparent text-slate-500'}`}><ClipboardList size={15} /> Patient Card · FMOH Ver 02/02</button>
            </div>
            <div className="max-h-[65vh] overflow-y-auto p-5">
              {documentTab === 'folder' ? (
                <section className="rounded-lg border border-slate-200 p-5">
                  <div className="mb-5 flex items-center justify-between border-b border-slate-200 pb-3">
                    <h3 className="font-black text-[#081b33]">Individual Folder</h3>
                    <span className="rounded-full bg-teal-50 px-3 py-1 text-xs font-bold text-teal-700">FMOH ver 02/02</span>
                  </div>
                  <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    {[
                      ['Full Name', documentPatient.name],
                      ['MRN', documentPatient.cardNumber || documentPatient.patientId],
                      ['Student ID', documentPatient.studentId],
                      ['Gender', documentPatient.sex],
                      ['Age', documentPatient.age],
                      ['Department', documentPatient.academicDepartment || documentPatient.department],
                      ['Queue Number', documentPatient.queueNumber],
                      ['Visit Date', formatDate(documentPatient.visitDate || documentPatient.arrivedAt)],
                      ['Arrival Time', formatTime(documentPatient.arrivedAt)],
                    ].map(([label, value]) => (
                      <div key={label}><dt className="text-xs font-bold uppercase text-slate-400">{label}</dt><dd className="mt-1 rounded-md border border-slate-100 bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-700">{value || '—'}</dd></div>
                    ))}
                  </dl>
                </section>
              ) : (
                <section className="rounded-lg border border-slate-200 p-5">
                  <div className="mb-5 flex items-center justify-between border-b border-slate-200 pb-3">
                    <h3 className="font-black text-[#081b33]">Patient Card</h3>
                    <span className="rounded-full bg-teal-50 px-3 py-1 text-xs font-bold text-teal-700">FMOH Ver 02/02</span>
                  </div>
                  <div className="grid gap-4 md:grid-cols-2">
                    <div className="rounded-lg border border-slate-200 p-4">
                      <h4 className="flex items-center gap-2 text-sm font-black text-[#081b33]"><CalendarDays size={15} className="text-teal-600" /> Visit Details</h4>
                      <dl className="mt-3 space-y-2 text-sm">
                        <div className="flex justify-between gap-3"><dt className="text-slate-500">Patient</dt><dd className="font-bold">{documentPatient.name}</dd></div>
                        <div className="flex justify-between gap-3"><dt className="text-slate-500">MRN</dt><dd className="font-bold">{documentPatient.cardNumber || documentPatient.patientId || '—'}</dd></div>
                        <div className="flex justify-between gap-3"><dt className="text-slate-500">Visit Type</dt><dd className="font-bold">{documentPatient.visitType || '—'}</dd></div>
                        <div className="flex justify-between gap-3"><dt className="text-slate-500">Priority</dt><dd className="font-bold">{documentPatient.emergency ? 'Urgent' : documentPatient.priority || 'Normal'}</dd></div>
                      </dl>
                    </div>
                    <div className="rounded-lg border border-slate-200 p-4">
                      <h4 className="flex items-center gap-2 text-sm font-black text-[#081b33]"><AlertTriangle size={15} className="text-rose-600" /> Clinical Status</h4>
                      <p className={`mt-3 inline-flex rounded-full px-3 py-1 text-xs font-black ${statusStyle(statusForPatient(documentPatient))}`}>{statusForPatient(documentPatient)}</p>
                      {documentPatient.labResultReady && <p className="mt-3 flex items-center gap-2 text-sm font-bold text-teal-700"><CheckCircle2 size={15} /> Laboratory result is ready</p>}
                    </div>
                  </div>
                </section>
              )}
            </div>
            <footer className="flex justify-end gap-2 border-t border-slate-200 px-5 py-4">
              <button type="button" onClick={() => setDocumentPatient(null)} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-bold text-slate-700">Close</button>
              {(documentPatient.status === 'sent_to_examination' || documentPatient.status === 'in_progress' || documentPatient.labResultReady) && (
                <button type="button" onClick={() => {
                  const patient = documentPatient;
                  setDocumentPatient(null);
                  if (patient.status === 'sent_to_examination') onCallPatient?.(patient);
                  else onStartSelectedConsultation?.(patient);
                }} className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-sm font-bold text-white hover:bg-teal-800">
                  <Stethoscope size={15} /> Open Folder & Examine
                </button>
              )}
            </footer>
          </div>
        </div>
      )}
    </section>
  );
}

function queuePagePageCount(value) {
  return Math.max(1, Number(value) || 1);
}

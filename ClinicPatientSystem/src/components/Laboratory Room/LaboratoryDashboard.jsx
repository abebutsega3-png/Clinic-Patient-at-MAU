import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  Clock3,
  FlaskConical,
  Microscope,
  RefreshCw,
  Search,
  Siren,
  TestTube2,
} from 'lucide-react';
import { io } from 'socket.io-client';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';

const categoryDefinitions = [
  { name: 'Hematology', matcher: /hematology|cbc|blood count/i },
  { name: 'Parasitology', matcher: /parasitology|parasite|stool|malaria/i },
  { name: 'Urinalysis', matcher: /urinalysis|urine/i },
  { name: 'Serology', matcher: /serology|serum|hiv|hepatitis|widal/i },
];

const clinicDate = (value = new Date()) => {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: 'Africa/Addis_Ababa',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value: part }) => [type, part]));
  return `${values.year}-${values.month}-${values.day}`;
};

const visitId = (visit) => String(visit?._id || visit?.id || '');

const studentName = (visit) => {
  const fullName = String(visit?.patientRecordId?.fullName || visit?.patientName || '').trim();
  return fullName.split(/\s+/).slice(0, 2).join(' ') || 'Student';
};

const requestingRoom = (visit) => (
  visit?.emergency || /emergency/i.test(String(visit?.department || ''))
    ? 'Emergency Room'
    : visit?.department || 'Examination Room'
);

const normalizeVisits = (visits) => visits.flatMap((visit) => {
  const examination = visit?.examination || {};
  const tests = Array.isArray(examination.labRequests) ? examination.labRequests : [];
  if (!tests.length) return [];

  const status = examination.labStatus || tests[0]?.status || 'Pending';
  const urgent = requestingRoom(visit) === 'Emergency Room'
    || Boolean(visit.emergency)
    || String(visit.priority || '').toLowerCase() === 'urgent'
    || tests.some((test) => String(test.priority || '').toLowerCase() === 'urgent');

  return [{
    visitId: visitId(visit),
    patientName: studentName(visit),
    mrn: visit.patientRecordId?.cardNumber || visit.patientId || '—',
    patientId: visit.patientId || '',
    age: visit.patientRecordId?.age ?? null,
    gender: visit.patientRecordId?.sex || '',
    telephone: visit.patientRecordId?.phoneNumber || '',
    poBox: visit.patientRecordId?.poBox || '',
    visitDate: visit.visitDate || '',
    requestingRoom: requestingRoom(visit),
    requestNumber: examination.labRequestNumber || '',
    requestedBy: examination.labRequestedBy || '',
    tests: tests.map((test) => ({
      testCode: test.testCode || test.testName || '',
      testName: test.testName || test.testCode || 'Unspecified test',
      category: test.category || '',
      specimenType: test.specimenType || '',
      result: test.result || '',
      unit: test.unit || '',
      referenceRange: test.referenceRange || '',
      flag: test.flag || '',
    })),
    priority: urgent ? 'STAT' : 'Routine',
    status,
    requestedAt: examination.labRequestedAt || visit.visitDate || '',
    testedBy: examination.labTestedBy || '',
    technicianSignature: examination.labTechnicianSignature || '',
    technicianNotes: examination.labTechnicianNotes || '',
    dateOfReport: examination.labDateOfReport || '',
    resultReadyAt: examination.labResultReadyAt || '',
    approvedAt: examination.labApprovedAt || examination.labReviewedAt || '',
    approvedBy: examination.labApprovedBy || '',
  }];
});

const isCompleted = (request) => ['Reviewed', 'Completed'].includes(request.status);
const isReadyForResult = (request) => (
  ['Sample Collected', 'In Progress', 'Results Ready'].includes(request.status)
);

const displayTime = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '—'
    : new Intl.DateTimeFormat('en', {
      timeZone: 'Africa/Addis_Ababa',
      hour: 'numeric',
      minute: '2-digit',
    }).format(date);
};

const displayDate = () => new Intl.DateTimeFormat('en', {
  timeZone: 'Africa/Addis_Ababa',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
}).format(new Date());

function KpiCard({ label, value, detail, icon: Icon, tone, onClick }) {
  const tones = {
    blue: 'border-blue-100 from-white to-blue-100 text-blue-700',
    rose: 'border-rose-100 from-white to-rose-100 text-rose-700',
    teal: 'border-teal-100 from-white to-teal-100 text-teal-700',
    green: 'border-violet-100 from-white to-violet-100 text-violet-700',
  };
  return (
    <button
      type="button"
      onClick={onClick}
      className={`w-full rounded-xl border bg-gradient-to-br p-3.5 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md ${tones[tone]}`}
    >
      <span className="flex items-center justify-between gap-3">
        <span>
          <span className="block text-[11px] font-bold text-slate-600">{label}</span>
          <span className="mt-1 block text-2xl font-extrabold leading-none text-slate-900">{value}</span>
          <span className="mt-1.5 block text-[9px] font-medium text-slate-500">{detail}</span>
        </span>
        <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white/80 shadow-sm ${tones[tone].split(' ').pop()}`}>
          <Icon size={20} aria-hidden="true" />
        </span>
      </span>
    </button>
  );
}

function StatusBadge({ status }) {
  const className = {
    Pending: 'bg-amber-100 text-amber-800',
    Received: 'bg-blue-100 text-blue-800',
    'Sample Collected': 'bg-blue-100 text-blue-800',
    'In Progress': 'bg-indigo-100 text-indigo-800',
    'Results Ready': 'bg-teal-100 text-teal-800',
    Reviewed: 'bg-emerald-100 text-emerald-800',
    Completed: 'bg-emerald-100 text-emerald-800',
  }[status] || 'bg-slate-100 text-slate-700';
  return <span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-[10px] font-bold ${className}`}>{status}</span>;
}

export default function LaboratoryDashboard({ onNavigate }) {
  const { token, expireSession } = useAuth();
  const navigate = useNavigate();
  const [requests, setRequests] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('All');
  const [loading, setLoading] = useState(true);
  const [busyVisitId, setBusyVisitId] = useState('');
  const [liveConnected, setLiveConnected] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const apiRequest = useCallback(async (path, options = {}) => {
    const response = await fetch(`/api/examination${path}`, {
      ...options,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...options.headers,
      },
    });
    const payload = await response.json().catch(() => null);
    if (response.status === 401) expireSession();
    if (!response.ok || !payload?.success) {
      throw new Error(payload?.message || `Request failed (${response.status}).`);
    }
    return payload.data;
  }, [expireSession, token]);

  const loadRequests = useCallback(async () => {
    if (!token) return;
    try {
      const visits = await apiRequest('/lab-requests');
      setRequests(normalizeVisits(Array.isArray(visits) ? visits : []));
      setError('');
    } catch (loadError) {
      setError(loadError.message || 'Unable to load laboratory requests.');
    } finally {
      setLoading(false);
    }
  }, [apiRequest, token]);

  useEffect(() => {
    let active = true;
    const refresh = () => {
      if (active) void loadRequests();
    };
    queueMicrotask(refresh);
    const socket = token ? io('/', { path: '/socket.io', auth: { token } }) : null;
    const handleConnect = () => setLiveConnected(true);
    const handleDisconnect = () => setLiveConnected(false);
    const updateEvents = [
      'lab:request:created',
      'lab:request:updated',
      'clinic:lab-updated',
      'clinic:lab-request-updated',
      'lab:order-created',
      'lab:result-ready',
    ];
    socket?.on('connect', handleConnect);
    socket?.on('disconnect', handleDisconnect);
    updateEvents.forEach((eventName) => socket?.on(eventName, refresh));
    const timer = window.setInterval(refresh, 30000);

    return () => {
      active = false;
      window.clearInterval(timer);
      socket?.off('connect', handleConnect);
      socket?.off('disconnect', handleDisconnect);
      updateEvents.forEach((eventName) => socket?.off(eventName, refresh));
      socket?.disconnect();
    };
  }, [loadRequests, token]);

  const today = clinicDate();
  const pendingRequests = requests.filter((request) => request.status === 'Pending');
  const urgentRequests = requests.filter((request) => (
    request.priority === 'STAT' && !isCompleted(request)
  ));
  const samplesInProgress = requests.filter((request) => (
    ['Sample Collected', 'In Progress'].includes(request.status)
  ));
  const completedToday = requests.filter((request) => (
    isCompleted(request) && clinicDate(request.approvedAt || request.visitDate) === today
  ));

  const filteredRequests = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return [...requests]
      .filter((request) => priorityFilter === 'All' || request.priority === priorityFilter)
      .filter((request) => !query || [
        request.mrn,
        request.patientName,
        request.requestingRoom,
        ...request.tests.map((test) => test.testName),
      ].some((value) => String(value || '').toLowerCase().includes(query)))
      .sort((left, right) => (
        Number(right.priority === 'STAT') - Number(left.priority === 'STAT')
        || new Date(right.requestedAt || 0) - new Date(left.requestedAt || 0)
      ));
  }, [priorityFilter, requests, searchQuery]);

  const categoryCounts = useMemo(() => categoryDefinitions.map(({ name, matcher }) => ({
    name,
    count: requests.reduce((total, request) => (
      total + request.tests.filter((test) => matcher.test(`${test.category} ${test.testName}`)).length
    ), 0),
  })), [requests]);
  const categoryTotal = categoryCounts.reduce((total, category) => total + category.count, 0);
  const categoryColors = ['#2563eb', '#f59e0b', '#8b5cf6', '#14b8a6'];
  let chartAngle = 0;
  const chartSegments = categoryCounts.map((category, index) => {
    const nextAngle = chartAngle + (categoryTotal ? (category.count / categoryTotal) * 360 : 0);
    const segment = `${categoryColors[index]} ${chartAngle}deg ${nextAngle}deg`;
    chartAngle = nextAngle;
    return segment;
  });
  const categoryChartStyle = {
    background: categoryTotal
      ? `conic-gradient(${chartSegments.join(', ')})`
      : 'conic-gradient(#e2e8f0 0deg 360deg)',
  };
  const recentActivities = useMemo(() => requests.flatMap((request) => {
    const tests = request.tests.map((test) => test.testName).join(', ');
    const activities = [];
    if (request.requestedAt) {
      activities.push({
        id: `${request.visitId}-requested`,
        date: request.requestedAt,
        message: `New lab request received from ${request.requestingRoom} (${tests})`,
      });
    }
    if (request.resultReadyAt) {
      activities.push({
        id: `${request.visitId}-result`,
        date: request.resultReadyAt,
        message: `Results entered for ${request.patientName} (${tests})`,
      });
    }
    if (request.approvedAt) {
      activities.push({
        id: `${request.visitId}-approved`,
        date: request.approvedAt,
        message: `Results verified for ${request.patientName}`,
      });
    }
    return activities;
  }).sort((left, right) => new Date(right.date) - new Date(left.date)).slice(0, 4), [requests]);

  const collectSample = async (request) => {
    setBusyVisitId(request.visitId);
    setError('');
    setNotice('');
    try {
      const result = await apiRequest(`/visits/${encodeURIComponent(request.visitId)}/lab-status`, {
        method: 'PATCH',
        body: JSON.stringify({ action: 'collect-sample' }),
      });
      setNotice(result?.message || 'Sample collected.');
      await loadRequests();
    } catch (actionError) {
      setError(actionError.message || 'Unable to collect this sample.');
    } finally {
      setBusyVisitId('');
    }
  };

  const openResults = (request, readOnly = false) => {
    navigate('/laboratory-room/results', {
      state: { request, readOnly },
    });
  };

  const renderRequestAction = (request) => {
    if (request.status === 'Pending') {
      return (
        <button
          type="button"
          disabled={busyVisitId === request.visitId}
          onClick={() => void collectSample(request)}
          title="Collect sample"
          className="inline-flex items-center justify-center gap-1 rounded-md bg-teal-700 px-2 py-1.5 text-[9px] font-bold text-white hover:bg-teal-800 disabled:opacity-60"
        >
          <TestTube2 size={11} aria-hidden="true" />
          {busyVisitId === request.visitId ? 'Collecting…' : 'Collect'}
        </button>
      );
    }
    if (isCompleted(request)) {
      return (
        <button
          type="button"
          onClick={() => openResults(request, true)}
          className="inline-flex items-center justify-center gap-1 rounded-md border border-teal-700 px-2 py-1.5 text-[9px] font-bold text-teal-800 hover:bg-teal-50"
        >
          View Result <ArrowUpRight size={11} aria-hidden="true" />
        </button>
      );
    }
    return (
      <button
        type="button"
        onClick={() => openResults(request)}
        className="inline-flex items-center justify-center gap-1 rounded-md border border-blue-700 px-2 py-1.5 text-[9px] font-bold text-blue-800 hover:bg-blue-50"
      >
        Enter Result <ArrowUpRight size={11} aria-hidden="true" />
      </button>
    );
  };

  const handleRefresh = () => {
    setLoading(true);
    void loadRequests();
  };

  const matches = (status) => onNavigate?.(
    status === 'Pending' ? 'Lab Requests' : status === 'Reviewed' ? 'Completed Results' : 'In Progress',
  );

  return (
    <section className="space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-blue-100 bg-gradient-to-r from-blue-50 via-white to-cyan-50 px-4 py-3 shadow-sm sm:px-5">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-blue-100 text-blue-700">
            <FlaskConical size={24} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h1 className="text-lg font-extrabold leading-tight text-slate-900 sm:text-xl">Laboratory Room Dashboard</h1>
            <p className="mt-1 text-[11px] text-slate-600">Monitor lab requests, manage samples and enter results efficiently.</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white/80 px-2.5 py-2 text-[10px] font-semibold text-slate-600">
            <CalendarDays size={13} aria-hidden="true" /> {displayDate()}
          </span>
          <span className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-[10px] font-bold ${liveConnected ? 'bg-emerald-100 text-emerald-800' : 'bg-teal-50 text-teal-800'}`}>
            <Activity size={13} aria-hidden="true" />
            {liveConnected ? 'Live Updates (Connected)' : 'Live Updates (Auto)'}
          </span>
          <button type="button" onClick={handleRefresh} aria-label="Refresh dashboard" className="grid h-9 w-9 place-items-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50">
            <RefreshCw size={14} aria-hidden="true" />
          </button>
        </div>
      </header>

      {error && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
      {notice && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label="Pending Lab Requests" value={loading ? '…' : pendingRequests.length} detail="Awaiting sample collection" icon={FlaskConical} tone="blue" onClick={() => matches('Pending')} />
        <KpiCard label="Urgent / STAT Requests" value={loading ? '…' : urgentRequests.length} detail="Priority orders in queue" icon={Siren} tone="rose" onClick={() => onNavigate?.('Lab Requests')} />
        <KpiCard label="Samples In Progress" value={loading ? '…' : samplesInProgress.length} detail="Currently being processed" icon={Microscope} tone="teal" onClick={() => matches('In Progress')} />
        <KpiCard label="Completed Today" value={loading ? '…' : completedToday.length} detail="Verified laboratory results" icon={CheckCircle2} tone="green" onClick={() => matches('Reviewed')} />
      </div>

      <div className="grid items-start gap-3">
        <section className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <header className="flex flex-wrap items-center justify-between gap-2 bg-gradient-to-r from-teal-700 to-cyan-700 px-4 py-3 text-white">
            <div className="flex items-center gap-2">
              <FlaskConical size={16} aria-hidden="true" />
              <h2 className="text-xs font-extrabold sm:text-sm">Priority Incoming Lab Requests</h2>
              {urgentRequests.length > 0 && <span className="rounded-full bg-rose-500 px-2 py-0.5 text-[9px] font-bold">{urgentRequests.length} Urgent</span>}
            </div>
            <button type="button" onClick={() => onNavigate?.('Lab Requests')} className="inline-flex items-center gap-1 text-[10px] font-bold text-white/90 hover:text-white">
              View All <ChevronRight size={13} aria-hidden="true" />
            </button>
          </header>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-3 py-2">
            <p className="text-[10px] text-slate-500">Emergency Room STAT orders are highlighted and sorted first.</p>
            <div className="flex flex-wrap gap-2">
              <label className="relative">
                <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                  placeholder="Search MRN, student, room, test"
                  className="w-52 max-w-full rounded-md border border-slate-200 py-1.5 pl-8 pr-2 text-[10px] focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-100"
                />
              </label>
              <select
                aria-label="Filter by priority"
                value={priorityFilter}
                onChange={(event) => setPriorityFilter(event.target.value)}
                className="rounded-md border border-slate-200 bg-white px-2 py-1.5 text-[10px] font-semibold text-slate-700 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-100"
              >
                {['All', 'STAT', 'Routine'].map((priority) => <option key={priority} value={priority}>{priority}</option>)}
              </select>
            </div>
          </div>

          <div className="hidden lg:block">
            <table className="w-full table-fixed border-collapse text-left text-[10px]">
              <colgroup>
                <col style={{ width: '4%' }} />
                <col style={{ width: '14%' }} />
                <col style={{ width: '12%' }} />
                <col style={{ width: '14%' }} />
                <col style={{ width: '15%' }} />
                <col style={{ width: '8%' }} />
                <col style={{ width: '7%' }} />
                <col style={{ width: '12%' }} />
                <col style={{ width: '14%' }} />
              </colgroup>
              <thead className="bg-slate-50 text-[9px] uppercase tracking-wide text-slate-500">
                <tr>
                  <th scope="col" className="py-2.5 pl-3 pr-2">#</th>
                  <th scope="col" className="py-2.5 pl-2 pr-4">MRN</th>
                  <th scope="col" className="py-2.5 pl-4 pr-2">Student Name</th>
                  <th scope="col" className="px-2 py-2.5">Requesting Room</th>
                  <th scope="col" className="px-2 py-2.5">Ordered Tests</th>
                  <th scope="col" className="px-2 py-2.5">Priority</th>
                  <th scope="col" className="px-2 py-2.5">Time</th>
                  <th scope="col" className="px-2 py-2.5">Status</th>
                  <th scope="col" className="px-3 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr><td colSpan="9" className="px-2 py-8 text-center text-xs text-slate-500">Loading laboratory requests…</td></tr>
                ) : filteredRequests.length ? filteredRequests.map((request, index) => (
                  <tr key={request.visitId} className={request.priority === 'STAT' && !isCompleted(request) ? 'bg-rose-50/50' : 'hover:bg-slate-50'}>
                    <td className="py-2 pl-2 pr-1 text-slate-400">{index + 1}</td>
                    <td className="break-words px-1 py-2 font-semibold text-slate-800">{request.mrn}</td>
                    <td className="break-words px-1 py-2 font-semibold text-slate-800" title={request.patientName}>{request.patientName}</td>
                    <td className="break-words px-1 py-2 text-slate-600">{request.requestingRoom}</td>
                    <td className="px-1 py-2">
                      <div className="flex max-w-full flex-wrap gap-1">
                        {request.tests.map((test) => (
                          <span key={test.testCode || test.testName} title={test.testName} className="max-w-full break-words rounded-full border border-blue-100 bg-blue-50 px-1.5 py-0.5 text-[9px] font-medium text-blue-800">
                            {test.testName}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="px-1 py-2">
                      <span className={`inline-flex items-center gap-1 rounded-full px-1.5 py-1 text-[9px] font-bold ${request.priority === 'STAT' ? 'bg-rose-100 text-rose-800' : 'bg-blue-50 text-blue-700'}`}>
                        {request.priority === 'STAT' && <AlertTriangle size={10} aria-hidden="true" />}
                        {request.priority}
                      </span>
                    </td>
                    <td className="break-words px-1 py-2 text-slate-500">{displayTime(request.requestedAt)}</td>
                    <td className="px-1 py-2"><StatusBadge status={request.status} /></td>
                    <td className="px-1 py-2 text-right">{renderRequestAction(request)}</td>
                  </tr>
                )) : (
                  <tr>
                    <td colSpan="9" className="px-4 py-8 text-center">
                      <FlaskConical className="mx-auto mb-2 text-slate-300" size={24} aria-hidden="true" />
                      <p className="font-semibold text-slate-600">No laboratory requests found</p>
                      <p className="mt-1 text-[10px] text-slate-500">Try another search or priority filter.</p>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="divide-y divide-slate-100 lg:hidden">
            {loading ? (
              <p className="px-4 py-8 text-center text-xs text-slate-500">Loading laboratory requests…</p>
            ) : filteredRequests.length ? filteredRequests.map((request, index) => (
              <article
                key={request.visitId}
                className={`space-y-2 p-3 ${request.priority === 'STAT' && !isCompleted(request) ? 'bg-rose-50/60' : ''}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[9px] font-bold text-slate-400">#{index + 1} · MRN</p>
                    <p className="break-all text-xs font-bold text-slate-900">{request.mrn}</p>
                  </div>
                  <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-1 text-[9px] font-bold ${request.priority === 'STAT' ? 'bg-rose-100 text-rose-800' : 'bg-blue-50 text-blue-700'}`}>
                    {request.priority === 'STAT' && <AlertTriangle size={10} aria-hidden="true" />}
                    {request.priority}
                  </span>
                </div>
                <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-[10px]">
                  <div className="min-w-0">
                    <dt className="font-bold uppercase tracking-wide text-slate-400">Student Name</dt>
                    <dd className="break-words font-semibold text-slate-800">{request.patientName}</dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="font-bold uppercase tracking-wide text-slate-400">Requesting Room</dt>
                    <dd className="break-words text-slate-700">{request.requestingRoom}</dd>
                  </div>
                  <div className="col-span-2 min-w-0">
                    <dt className="font-bold uppercase tracking-wide text-slate-400">Ordered Tests</dt>
                    <dd className="mt-1 flex flex-wrap gap-1">
                      {request.tests.map((test) => (
                        <span key={test.testCode || test.testName} className="break-words rounded-full border border-blue-100 bg-blue-50 px-2 py-0.5 text-[9px] font-medium text-blue-800">
                          {test.testName}
                        </span>
                      ))}
                    </dd>
                  </div>
                  <div>
                    <dt className="font-bold uppercase tracking-wide text-slate-400">Time</dt>
                    <dd className="text-slate-600">{displayTime(request.requestedAt)}</dd>
                  </div>
                  <div>
                    <dt className="font-bold uppercase tracking-wide text-slate-400">Status</dt>
                    <dd className="mt-0.5"><StatusBadge status={request.status} /></dd>
                  </div>
                </dl>
                <div className="flex justify-end border-t border-slate-200 pt-2">
                  {renderRequestAction(request)}
                </div>
              </article>
            )) : (
              <div className="px-4 py-8 text-center">
                <FlaskConical className="mx-auto mb-2 text-slate-300" size={24} aria-hidden="true" />
                <p className="font-semibold text-slate-600">No laboratory requests found</p>
                <p className="mt-1 text-[10px] text-slate-500">Try another search or priority filter.</p>
              </div>
            )}
          </div>
        </section>

        <div className="grid gap-3">
          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            <header className="flex items-center justify-between bg-gradient-to-r from-teal-700 to-cyan-700 px-3 py-2.5 text-white">
              <div className="flex items-center gap-2">
                <Microscope size={15} aria-hidden="true" />
                <h2 className="text-xs font-extrabold">Today&apos;s Test Breakdown</h2>
              </div>
              <span className="rounded-full bg-white/20 px-2 py-0.5 text-[9px] font-bold">{categoryTotal} Total</span>
            </header>
            <div className="flex items-center gap-3 p-3">
              <div
                role="img"
                aria-label={`${categoryTotal} ordered tests across ${categoryCounts.length} laboratory categories`}
                className="grid h-24 w-24 shrink-0 place-items-center rounded-full"
                style={categoryChartStyle}
              >
                <div className="grid h-[62px] w-[62px] place-items-center rounded-full bg-white text-center shadow-inner">
                  <span><strong className="block text-lg leading-none text-slate-900">{loading ? '…' : categoryTotal}</strong><small className="text-[8px] text-slate-500">Total</small></span>
                </div>
              </div>
              <ul className="min-w-0 flex-1 space-y-2">
                {categoryCounts.map((category, index) => (
                  <li key={category.name} className="flex items-center justify-between gap-2 text-[10px]">
                    <span className="flex min-w-0 items-center gap-1.5 text-slate-600">
                      <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: categoryColors[index] }} />
                      <span className="truncate">{category.name}</span>
                    </span>
                    <strong className="shrink-0 text-slate-800">
                      {loading ? '…' : category.count}
                      <span className="ml-1 font-normal text-slate-400">
                        ({categoryTotal ? Math.round((category.count / categoryTotal) * 100) : 0}%)
                      </span>
                    </strong>
                  </li>
                ))}
              </ul>
            </div>
          </section>

        </div>
      </div>

      <div className="grid gap-3 lg:grid-cols-[minmax(210px,0.8fr)_minmax(300px,1.5fr)_minmax(210px,0.85fr)]">
        <section className="overflow-hidden rounded-xl border border-teal-100 bg-gradient-to-br from-teal-50 to-white shadow-sm">
          <header className="flex items-center gap-2 border-b border-teal-100 px-3 py-2.5">
            <TestTube2 size={15} className="text-teal-700" aria-hidden="true" />
            <h2 className="text-xs font-extrabold text-slate-800">Samples Ready for Result Entry</h2>
          </header>
          <div className="p-3">
            <div className="flex items-center gap-3">
              <span className="grid h-12 w-12 place-items-center rounded-xl bg-teal-100 text-teal-700"><FlaskConical size={25} aria-hidden="true" /></span>
              <div>
                <p className="text-2xl font-extrabold leading-none text-slate-900">{loading ? '…' : requests.filter(isReadyForResult).length}</p>
                <p className="mt-1 text-[10px] text-slate-500">Samples ready</p>
              </div>
            </div>
            <div className="mt-3 space-y-1.5">
              {requests.filter(isReadyForResult).slice(0, 2).map((request) => (
                <button key={request.visitId} type="button" onClick={() => openResults(request)} className="flex w-full items-center justify-between gap-2 rounded-md bg-white/80 px-2 py-1.5 text-left text-[9px] hover:bg-white">
                  <span className="truncate font-semibold text-slate-700">{request.patientName} · {request.mrn}</span>
                  <ArrowUpRight size={12} className="shrink-0 text-teal-700" aria-hidden="true" />
                </button>
              ))}
            </div>
            <button type="button" onClick={() => onNavigate?.('In Progress')} className="mt-3 w-full rounded-md bg-teal-700 px-3 py-2 text-[10px] font-bold text-white hover:bg-teal-800">
              View Samples <ChevronRight size={12} className="ml-1 inline" aria-hidden="true" />
            </button>
          </div>
        </section>

        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <header className="flex items-center justify-between border-b border-slate-100 px-3 py-2.5">
            <div className="flex items-center gap-2">
              <Clock3 size={15} className="text-teal-700" aria-hidden="true" />
              <h2 className="text-xs font-extrabold text-slate-800">Recent Laboratory Activities</h2>
            </div>
            <button type="button" onClick={() => onNavigate?.('Lab Requests')} className="inline-flex items-center gap-1 text-[9px] font-bold text-teal-700 hover:text-teal-800">
              View All <ChevronRight size={12} aria-hidden="true" />
            </button>
          </header>
          {recentActivities.length ? (
            <ol className="divide-y divide-slate-100">
              {recentActivities.map((activity) => (
                <li key={activity.id} className="flex items-start gap-2.5 px-3 py-2">
                  <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-teal-500 ring-2 ring-teal-100" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[10px] font-medium text-slate-700">{activity.message}</span>
                    <time className="mt-0.5 block text-[9px] text-slate-400">{displayTime(activity.date)}</time>
                  </span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="p-4 text-center text-[10px] text-slate-500">No laboratory activity has been recorded yet.</p>
          )}
        </section>

        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <header className="flex items-center gap-2 border-b border-slate-100 px-3 py-2.5">
            <ArrowUpRight size={15} className="text-amber-600" aria-hidden="true" />
            <h2 className="text-xs font-extrabold text-slate-800">Quick Actions</h2>
          </header>
          <div className="grid grid-cols-3 gap-2 p-3">
            <button type="button" onClick={() => onNavigate?.('Lab Requests')} className="flex flex-col items-center gap-1.5 rounded-lg bg-blue-50 px-2 py-3 text-[9px] font-bold text-blue-800 hover:bg-blue-100">
              <TestTube2 size={18} aria-hidden="true" /> Collect Sample
            </button>
            <button type="button" onClick={() => onNavigate?.('In Progress')} className="flex flex-col items-center gap-1.5 rounded-lg bg-teal-50 px-2 py-3 text-[9px] font-bold text-teal-800 hover:bg-teal-100">
              <CheckCircle2 size={18} aria-hidden="true" /> Enter Result
            </button>
            <button type="button" onClick={() => onNavigate?.('Lab Report')} className="flex flex-col items-center gap-1.5 rounded-lg bg-amber-50 px-2 py-3 text-[9px] font-bold text-amber-800 hover:bg-amber-100">
              <ArrowUpRight size={18} aria-hidden="true" /> Reports
            </button>
          </div>
        </section>
      </div>
    </section>
  );
}

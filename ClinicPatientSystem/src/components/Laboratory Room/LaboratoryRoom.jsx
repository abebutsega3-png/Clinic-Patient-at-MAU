import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Eye,
  FlaskConical,
  Printer,
  RefreshCw,
  Search,
} from 'lucide-react';
import { io } from 'socket.io-client';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import LabRequestForm from '../Examination Room/LabRequestForm.jsx';
import LaboratoryDashboard from './LaboratoryDashboard.jsx';
import LaboratoryNavbar from './laboratorynavbar.jsx';
import LaboratorySidebar from './laboratorysidbar.jsx';

const pageTitles = {
  Dashboard: ['Laboratory Dashboard', 'Live overview of laboratory requests and sample processing.'],
  'Lab Requests': ['Lab Requests (Queue)', 'Incoming test orders from Examination and Emergency Rooms.'],
  'In Progress': ['In Progress / Sample Processing', 'Track collected samples and enter test results.'],
  'Completed Results': ['Completed Results / Lab Logbook', 'Search submitted results and print the laboratory record.'],
  'Lab Report': ['Lab Report', 'Summarize laboratory test volume by date and test type.'],
};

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

const defaultHistoryRange = () => {
  const today = new Date();
  const from = new Date(today);
  from.setDate(from.getDate() - 29);
  return { from: clinicDate(from), to: clinicDate(today) };
};

const visitStatus = (visit) => {
  const examination = visit?.examination || {};
  return examination.labStatus
    || examination.labRequests?.[0]?.status
    || 'Pending';
};

const visitKey = (visit) => String(visit?._id || visit?.id || '');

const isUrgent = (visit, request) => (
  String(request?.priority || '').toLowerCase() === 'urgent'
  || String(visit?.priority || '').toLowerCase() === 'urgent'
  || Boolean(visit?.emergency)
);

const getRequestingRoom = (visit) => (
  visit?.emergency || /emergency/i.test(String(visit?.department || ''))
    ? 'Emergency Room'
    : visit?.department || 'Examination Room'
);

const getStudentName = (visit, patient) => {
  const fullName = String(patient?.fullName || visit?.patientName || '').trim();
  return fullName.split(/\s+/).slice(0, 2).join(' ') || 'Student';
};

const flattenLabRequests = (visits = []) => visits.flatMap((visit) => {
  const examination = visit?.examination || {};
  const requestItems = Array.isArray(examination.labRequests) ? examination.labRequests : [];
  const patient = visit?.patientRecordId || {};
  const id = visitKey(visit);

  return requestItems.map((request) => ({
    ...request,
    visitId: id,
    patientName: getStudentName(visit, patient),
    patientId: visit.patientId || '',
    mrn: patient.cardNumber || visit.patientId || '—',
    age: patient.age ?? null,
    gender: patient.sex || '',
    telephone: patient.phoneNumber || '',
    poBox: patient.poBox || '',
    visitDate: visit.visitDate || '',
    department: visit.department || '',
    requestingRoom: getRequestingRoom(visit),
    labRequestNumber: examination.labRequestNumber || '',
    labStatus: examination.labStatus || request.status || 'Pending',
    labRequestedBy: examination.labRequestedBy || '',
    labRequestedAt: examination.labRequestedAt || null,
    labTestedBy: examination.labTestedBy || '',
    labTechnicianSignature: examination.labTechnicianSignature || '',
    labEnteredAt: examination.labEnteredAt || null,
    labTechnicianNotes: examination.labTechnicianNotes || '',
    labDateOfReport: examination.labDateOfReport || null,
    labResultReadyAt: examination.labResultReadyAt || null,
    labApprovedBy: examination.labApprovedBy || '',
    labReviewedAt: examination.labReviewedAt || null,
    labApprovedAt: examination.labApprovedAt || null,
    priority: isUrgent(visit, request) ? 'urgent' : 'routine',
  }));
});

const requestMatches = (request, search) => {
  const query = search.trim().toLowerCase();
  if (!query) return true;
  return [
    request.patientName,
    request.mrn,
    request.patientId,
    request.labRequestNumber,
    request.requestingRoom,
    request.testName,
    request.category,
    request.labRequestedBy,
  ].some((value) => String(value || '').toLowerCase().includes(query));
};

const displayDate = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
};

const displayTime = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
};

const labQueueTabs = [
  { value: 'all', label: 'All Requests' },
  { value: 'Pending', label: 'Pending Receipt' },
  { value: 'Received', label: 'Received' },
  { value: 'Sample Collected', label: 'Sample Collected' },
  { value: 'In Progress', label: 'Testing' },
  { value: 'Results Ready', label: 'Results Ready' },
  { value: 'Reviewed', label: 'Completed' },
];

const labStatusStyles = {
  Pending: 'bg-amber-100 text-amber-800',
  Received: 'bg-blue-100 text-blue-800',
  'Sample Collected': 'bg-cyan-100 text-cyan-800',
  'In Progress': 'bg-blue-100 text-blue-800',
  'Results Ready': 'bg-violet-100 text-violet-800',
  Reviewed: 'bg-emerald-100 text-emerald-800',
};

const labStatusLabels = {
  Pending: 'Pending',
  Received: 'Received',
  'Sample Collected': 'Sample Collected',
  'In Progress': 'Testing',
  'Results Ready': 'Awaiting Verification',
  Reviewed: 'Completed',
};

const displayFlag = (test) => {
  const savedFlag = String(test.flag || '').toUpperCase();
  if (savedFlag && savedFlag !== '—') return savedFlag;
  const result = Number(test.result);
  const range = String(test.referenceRange || '').match(/^\s*(-?\d+(?:\.\d+)?)\s*[-–]\s*(-?\d+(?:\.\d+)?)\s*$/);
  if (!String(test.result || '').trim() || !Number.isFinite(result) || !range) return '—';
  if (result < Number(range[1])) return 'LOW';
  if (result > Number(range[2])) return 'HIGH';
  return 'NORMAL';
};

function EmptyState({ children }) {
  return (
    <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
      <FlaskConical className="mx-auto mb-3 text-slate-300" size={30} aria-hidden="true" />
      {children}
    </div>
  );
}

function HistoryRange({ from, to, onFromChange, onToChange }) {
  return (
    <div className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-3">
      <label className="text-xs font-semibold text-slate-600">
        From
        <input
          type="date"
          value={from}
          onChange={(event) => onFromChange(event.target.value)}
          className="mt-1 block rounded-md border border-slate-300 px-2.5 py-2 text-sm text-slate-800"
        />
      </label>
      <label className="text-xs font-semibold text-slate-600">
        To
        <input
          type="date"
          value={to}
          onChange={(event) => onToChange(event.target.value)}
          className="mt-1 block rounded-md border border-slate-300 px-2.5 py-2 text-sm text-slate-800"
        />
      </label>
    </div>
  );
}

export default function LaboratoryRoom({ initialPage = 'Dashboard' }) {
  const { token, expireSession, user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [activePage, setActivePage] = useState(initialPage);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [queueFormRequest, setQueueFormRequest] = useState(null);
  const [visits, setVisits] = useState([]);
  const [historyVisits, setHistoryVisits] = useState([]);
  const [loading, setLoading] = useState(true);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [liveConnected, setLiveConnected] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [historyError, setHistoryError] = useState('');
  const [notice, setNotice] = useState('');
  const [search, setSearch] = useState('');
  const [queueStatusFilter, setQueueStatusFilter] = useState('all');
  const [queueDateFilter, setQueueDateFilter] = useState('');
  const [queuePage, setQueuePage] = useState(1);
  const [historySearch, setHistorySearch] = useState('');
  const [selectedHistoryId, setSelectedHistoryId] = useState('');
  const [dateRange, setDateRange] = useState(defaultHistoryRange);

  const apiRequest = useCallback(async (path, options = {}) => {
    const response = await fetch(`/api/examination${path}`, {
      ...options,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...options.headers,
      },
    });
    const result = await response.json().catch(() => null);
    if (response.status === 401) expireSession();
    if (!response.ok || !result?.success) {
      throw new Error(result?.message || `Request failed (${response.status}).`);
    }
    return result.data;
  }, [expireSession, token]);

  const loadRequests = useCallback(async () => {
    if (!token) {
      return;
    }
    try {
      const result = await apiRequest('/lab-requests');
      setVisits(Array.isArray(result) ? result : []);
      setError('');
    } catch (loadError) {
      setError(loadError.message || 'Unable to load laboratory requests.');
    } finally {
      setLoading(false);
    }
  }, [apiRequest, token]);

  useEffect(() => {
    if (activePage === 'Dashboard') return undefined;
    let active = true;
    const refresh = () => {
      if (active) void loadRequests();
    };
    queueMicrotask(refresh);
    const timer = window.setInterval(refresh, 30000);
    const socket = token ? io('/', { path: '/socket.io', auth: { token } }) : null;
    const handleConnect = () => setLiveConnected(true);
    const handleDisconnect = () => setLiveConnected(false);
    socket?.on('connect', handleConnect);
    socket?.on('disconnect', handleDisconnect);
    socket?.on('clinic:lab-updated', refresh);
    socket?.on('clinic:lab-request-updated', refresh);
    socket?.on('clinic:queue-updated', refresh);
    socket?.on('lab:result-ready', refresh);
    socket?.on('lab:order-created', refresh);

    return () => {
      active = false;
      window.clearInterval(timer);
      socket?.off('connect', handleConnect);
      socket?.off('disconnect', handleDisconnect);
      socket?.off('clinic:lab-updated', refresh);
      socket?.off('clinic:lab-request-updated', refresh);
      socket?.off('clinic:queue-updated', refresh);
      socket?.off('lab:result-ready', refresh);
      socket?.off('lab:order-created', refresh);
      socket?.disconnect();
    };
  }, [activePage, loadRequests, token]);

  useEffect(() => {
    if (!['Completed Results', 'Lab Report'].includes(activePage)) return undefined;
    let active = true;
    const loadHistory = async () => {
      setHistoryLoading(true);
      setHistoryError('');
      const query = new URLSearchParams({
        history: 'true',
        from: dateRange.from,
        to: dateRange.to,
      });
      try {
        const result = await apiRequest(`/lab-requests?${query.toString()}`);
        if (active) setHistoryVisits(Array.isArray(result) ? result : []);
      } catch (loadError) {
        if (active) {
          setHistoryError(loadError.message || 'Unable to load laboratory history.');
          setHistoryVisits([]);
        }
      } finally {
        if (active) setHistoryLoading(false);
      }
    };
    void loadHistory();
    return () => { active = false; };
  }, [activePage, apiRequest, dateRange.from, dateRange.to]);

  const pendingVisits = useMemo(
    () => visits.filter((visit) => visitStatus(visit) === 'Pending'),
    [visits],
  );
  const processingVisits = useMemo(
    () => visits.filter((visit) => ['Received', 'Sample Collected', 'In Progress', 'Results Ready'].includes(visitStatus(visit))),
    [visits],
  );
  const pendingCount = pendingVisits.length;

  const updateDateRange = (field, value) => {
    setDateRange((current) => ({ ...current, [field]: value }));
  };

  const navigateTo = (page) => {
    const nextPage = pageTitles[page] ? page : 'Dashboard';
    const pagePaths = {
      Dashboard: '/laboratory-room',
      'Lab Requests': '/laboratory-room/requests',
      'In Progress': '/laboratory-room/results',
      'Completed Results': '/laboratory-room/logbook',
      'Lab Report': '/laboratory-room/report',
    };
    setActivePage(nextPage);
    setSidebarOpen(false);
    setNotice('');
    setError('');
    setHistoryError('');
    navigate(pagePaths[nextPage]);
  };

  const openLabRequest = (visit, requests) => {
    const firstRequest = requests[0] || {};
    const examination = visit?.examination || {};
    setQueueFormRequest({
      visitId: visitKey(visit),
      tests: requests,
      patientName: firstRequest.patientName || '',
      patientId: firstRequest.patientId || '',
      mrn: firstRequest.mrn || '',
      age: firstRequest.age ?? null,
      gender: firstRequest.gender || '',
      telephone: firstRequest.telephone || '',
      poBox: firstRequest.poBox || '',
      visitDate: visit?.visitDate || '',
      requestingRoom: getRequestingRoom(visit),
      requestedBy: examination.labRequestedBy || '',
      requestNumber: examination.labRequestNumber || '',
      requestedAt: examination.labRequestedAt || visit?.visitDate || '',
      status: visitStatus(visit),
      testedBy: examination.labTestedBy || '',
      technicianSignature: examination.labTechnicianSignature || '',
      technicianNotes: examination.labTechnicianNotes || '',
      dateOfReport: examination.labDateOfReport || '',
      resultReadyAt: examination.labResultReadyAt || '',
      approvedBy: examination.labApprovedBy || '',
      approvedAt: examination.labApprovedAt || '',
    });
    setError('');
    setNotice('');
  };

  const updateProcessingStatus = async ({ visitId, action }) => {
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const result = await apiRequest(`/visits/${encodeURIComponent(visitId)}/lab-status`, {
        method: 'PATCH',
        body: JSON.stringify({ action }),
      });
      setNotice(result?.message || 'Laboratory status updated.');
      await loadRequests();
      clearRoutedRequest();
      setQueueFormRequest((current) => {
        if (!current || current.visitId !== visitId) return current;
        const status = {
          'receive-request': 'Received',
          'collect-sample': 'Sample Collected',
          'start-processing': 'In Progress',
        }[action] || current.status;
        return {
          ...current,
          status,
          tests: current.tests.map((test) => ({ ...test, status, labStatus: status })),
        };
      });
    } catch (actionError) {
      setError(actionError.message || 'Unable to update laboratory status.');
    } finally {
      setSaving(false);
    }
  };

  const saveResults = async (payload) => {
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const result = await apiRequest(`/visits/${encodeURIComponent(payload.visitId)}/lab-results`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      setNotice(result?.message || 'Laboratory results saved.');
      await loadRequests();
      clearRoutedRequest();
      setQueueFormRequest(null);
    } catch (saveError) {
      setError(saveError.message || 'Unable to save laboratory results.');
    } finally {
      setSaving(false);
    }
  };

  const approveResults = async (visitId) => {
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const result = await apiRequest(`/visits/${encodeURIComponent(visitId)}/lab-results/approve`, {
        method: 'POST',
      });
      setNotice(result?.message || 'Laboratory results approved.');
      await loadRequests();
      clearRoutedRequest();
      setQueueFormRequest(null);
    } catch (approveError) {
      setError(approveError.message || 'Unable to approve laboratory results.');
    } finally {
      setSaving(false);
    }
  };

  const queueVisits = useMemo(() => visits
    .filter((visit) => flattenLabRequests([visit]).length > 0)
    .sort((left, right) => new Date(right.examination?.labRequestedAt || right.visitDate || 0)
      - new Date(left.examination?.labRequestedAt || left.visitDate || 0)), [visits]);
  const queueCounts = useMemo(() => queueVisits.reduce((counts, visit) => {
    const status = visitStatus(visit);
    counts.all += 1;
    counts[status] = (counts[status] || 0) + 1;
    return counts;
  }, { all: 0 }), [queueVisits]);
  const filteredQueueVisits = queueVisits.filter((visit) => {
    if (queueStatusFilter !== 'all' && visitStatus(visit) !== queueStatusFilter) return false;
    const requestedAt = visit.examination?.labRequestedAt || visit.visitDate;
    if (queueDateFilter && (!requestedAt || clinicDate(requestedAt) !== queueDateFilter)) return false;
    return flattenLabRequests([visit]).some((request) => requestMatches(request, search));
  });
  const queuePageCount = Math.max(1, Math.ceil(filteredQueueVisits.length / 10));
  const currentQueuePage = Math.min(queuePage, queuePageCount);
  const paginatedQueueVisits = filteredQueueVisits.slice((currentQueuePage - 1) * 10, currentQueuePage * 10);
  const historyRequests = useMemo(() => flattenLabRequests(historyVisits), [historyVisits]);
  const completedVisits = historyVisits.filter((visit) => ['Results Ready', 'Reviewed'].includes(visitStatus(visit)));
  const filteredCompletedVisits = completedVisits.filter((visit) => (
    flattenLabRequests([visit]).some((request) => requestMatches(request, historySearch))
  ));
  const selectedCompletedVisit = filteredCompletedVisits.find((visit) => visitKey(visit) === selectedHistoryId)
    || filteredCompletedVisits[0]
    || null;
  const selectedCompletedRequests = selectedCompletedVisit
    ? flattenLabRequests([selectedCompletedVisit])
    : [];

  const reportRows = useMemo(() => {
    const grouped = new Map();
    historyRequests.forEach((request) => {
      const date = clinicDate(new Date(request.visitDate));
      if (!date) return;
      const testName = request.testName || request.testCode || 'Unspecified test';
      const key = `${date}\u0000${testName}`;
      const row = grouped.get(key) || {
        date,
        testName,
        total: 0,
        reviewed: 0,
        urgent: 0,
      };
      row.total += 1;
      if (request.labStatus === 'Reviewed') row.reviewed += 1;
      if (request.priority === 'urgent') row.urgent += 1;
      grouped.set(key, row);
    });
    return [...grouped.values()].sort((left, right) => (
      right.date.localeCompare(left.date) || left.testName.localeCompare(right.testName)
    ));
  }, [historyRequests]);

  const routedRequest = location.state?.request;
  const routedFormRequests = Array.isArray(routedRequest?.tests)
    ? routedRequest.tests.map((test) => ({
        ...test,
        visitId: routedRequest.visitId,
        patientName: routedRequest.patientName || routedRequest.studentName || 'Student',
        patientId: routedRequest.patientId || '',
        mrn: routedRequest.mrn || routedRequest.patientId || '—',
        age: routedRequest.age ?? null,
        gender: routedRequest.gender || '',
        telephone: routedRequest.telephone || '',
        poBox: routedRequest.poBox || '',
        visitDate: routedRequest.visitDate || '',
        department: routedRequest.requestingRoom || '',
        labRequestNumber: routedRequest.requestNumber || '',
        labStatus: routedRequest.status || routedRequest.labStatus || test.status || 'Pending',
        labRequestedBy: routedRequest.requestedBy || routedRequest.labRequestedBy || '',
        labRequestedAt: routedRequest.requestedAt || null,
        labTestedBy: routedRequest.testedBy || '',
        labTechnicianSignature: routedRequest.technicianSignature || '',
        labTechnicianNotes: routedRequest.technicianNotes || '',
        labDateOfReport: routedRequest.dateOfReport || null,
        labResultReadyAt: routedRequest.resultReadyAt || null,
        labApprovedBy: routedRequest.approvedBy || '',
        labApprovedAt: routedRequest.approvedAt || null,
      }))
    : [];
  const readOnlyRoutedRequest = Boolean(location.state?.readOnly);
  const clearRoutedRequest = () => {
    if (location.state?.request) {
      navigate(location.pathname, { replace: true, state: null });
    }
  };
  const pageTitle = pageTitles[activePage] || pageTitles.Dashboard;

  return (
    <div className="min-h-screen bg-slate-50">
      {sidebarOpen && (
        <button
          type="button"
          aria-label="Close Laboratory Room navigation"
          className="fixed inset-0 z-30 bg-slate-950/50 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}
      <LaboratorySidebar
        activePage={activePage}
        isOpen={sidebarOpen}
        onNavigate={navigateTo}
        pendingCount={pendingCount}
      />
      <div className="min-h-screen lg:pl-64">
        <LaboratoryNavbar
          onToggleSidebar={() => setSidebarOpen((open) => !open)}
          onNavigate={navigateTo}
        />
        <main className="mx-auto max-w-[1600px] space-y-5 p-4 sm:p-6 lg:p-8">
          {activePage !== 'Dashboard' && (
            <>
              <header className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h1 className={`flex items-center gap-2 font-extrabold text-slate-900 ${activePage === 'Lab Requests' ? 'text-xl' : 'text-2xl'}`}>
                    {activePage === 'Lab Requests' && <FlaskConical size={26} className="text-blue-700" aria-hidden="true" />}
                    {pageTitle[0]}
                  </h1>
                  <p className="mt-1 text-sm text-slate-500">{pageTitle[1]}</p>
                  <p className="mt-1 text-xs text-slate-500">
                    {user?.name || user?.username || 'Laboratory staff'} · MAU Student Clinic
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold ${liveConnected ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>
                    <Activity size={14} aria-hidden="true" />
                    {liveConnected ? 'Live updates connected' : 'Auto-refresh enabled'}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setLoading(true);
                      void loadRequests();
                    }}
                    className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <RefreshCw size={14} aria-hidden="true" />
                    Refresh
                  </button>
                </div>
              </header>

              {(error || historyError) && (
                <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
                  {error || historyError}
                </p>
              )}
              {notice && (
                <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
                  {notice}
                </p>
              )}
            </>
          )}

          {activePage === 'Dashboard' && <LaboratoryDashboard onNavigate={navigateTo} />}

          {activePage === 'Lab Requests' && (
            queueFormRequest ? (
              <section className="space-y-4">
                <button
                  type="button"
                  onClick={() => setQueueFormRequest(null)}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <ArrowLeft size={16} aria-hidden="true" />
                  Back to Lab Queue
                </button>
                <div className="mx-auto w-full max-w-4xl rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
                  <LabRequestForm
                    key={`queue-form-${queueFormRequest.visitId}`}
                    requestBy={queueFormRequest.requestedBy || queueFormRequest.requestingRoom || ''}
                    patient={{
                      name: queueFormRequest.patientName,
                      patientId: queueFormRequest.patientId,
                      cardNumber: queueFormRequest.mrn,
                      age: queueFormRequest.age,
                      sex: queueFormRequest.gender,
                      telephone: queueFormRequest.telephone,
                      poBox: queueFormRequest.poBox,
                      visitDate: queueFormRequest.requestedAt || queueFormRequest.visitDate,
                    }}
                    technicianName={user?.name || user?.username || ''}
                    requests={queueFormRequest.tests}
                    initialTab="request-preview"
                    collectSampleLabel="Accept / Collect Sample"
                    onUpdateProcessing={updateProcessingStatus}
                    onSaveResults={saveResults}
                    onApproveResults={approveResults}
                    canProcessResults
                    submitting={saving}
                    error={error}
                    notice={notice}
                  />
                </div>
              </section>
            ) : (
              <section className="space-y-3">
                <div role="tablist" aria-label="Filter laboratory requests" className="flex gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-white p-1 shadow-sm">
                  {labQueueTabs.map((tab) => {
                    const selected = queueStatusFilter === tab.value;
                    return (
                      <button
                        key={tab.value}
                        type="button"
                        role="tab"
                        aria-selected={selected}
                        onClick={() => {
                          setQueueStatusFilter(tab.value);
                          setQueuePage(1);
                        }}
                        className={`inline-flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition ${selected ? 'bg-blue-700 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100'}`}
                      >
                        {tab.label}
                        <span className={`rounded-full px-1.5 py-0.5 text-[10px] ${selected ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'}`}>
                          {queueCounts[tab.value] || 0}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-col gap-2 sm:flex-row">
                  <label className="relative min-w-0 flex-1">
                    <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                    <input
                      value={search}
                      onChange={(event) => {
                        setSearch(event.target.value);
                        setQueuePage(1);
                      }}
                      placeholder="Search MRN, student ID, name, or request ID..."
                      className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pl-9 pr-3 text-sm focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-100"
                    />
                  </label>
                  <label className="flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2">
                    <CalendarDays size={15} className="shrink-0 text-blue-700" aria-hidden="true" />
                    <span className="whitespace-nowrap text-xs font-semibold text-slate-600">Select Date</span>
                    <input
                      type="date"
                      aria-label="Filter laboratory requests by date"
                      value={queueDateFilter}
                      onChange={(event) => {
                        setQueueDateFilter(event.target.value);
                        setQueuePage(1);
                      }}
                      className="min-w-0 border-0 bg-transparent text-xs text-slate-700 outline-none"
                    />
                  </label>
                </div>

                <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
                  <header className="flex items-center justify-between gap-3 bg-[#0b4e9a] px-4 py-3 text-white">
                    <h2 className="flex items-center gap-2 text-sm font-bold">
                      <FlaskConical size={17} aria-hidden="true" />
                      Incoming Laboratory Requests
                    </h2>
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/20 px-2.5 py-1 text-[10px] font-bold text-emerald-100">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-300" />
                      {liveConnected ? 'Live' : 'Auto-refresh'}
                    </span>
                  </header>

                  {loading ? (
                    <p className="p-8 text-center text-sm text-slate-500">Loading requests…</p>
                  ) : filteredQueueVisits.length ? (
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[900px] table-fixed text-left text-xs">
                        <thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500">
                          <tr>
                            <th className="w-10 px-3 py-3">#</th>
                            <th className="w-36 px-3 py-3">Request No.</th>
                            <th className="w-44 px-3 py-3">Patient Name</th>
                            <th className="px-3 py-3">Tests</th>
                            <th className="w-24 px-3 py-3">Priority</th>
                            <th className="w-36 px-3 py-3">Status</th>
                            <th className="w-24 px-3 py-3">Time</th>
                            <th className="w-20 px-3 py-3 text-right">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {paginatedQueueVisits.map((visit, index) => {
                            const visitRequests = flattenLabRequests([visit]);
                            const first = visitRequests[0];
                            const urgent = visitRequests.some((request) => request.priority === 'urgent');
                            const status = visitStatus(visit);
                            const statusClass = labStatusStyles[status] || 'bg-slate-100 text-slate-700';
                            const tests = visitRequests
                              .map((request) => request.testName || request.testCode)
                              .filter(Boolean)
                              .join(', ');
                            const requestedAt = visit.examination?.labRequestedAt || visit.visitDate;

                            return (
                              <tr key={visitKey(visit)} className="text-slate-700 transition hover:bg-blue-50/60">
                                <td className="px-3 py-3 font-semibold text-slate-500">{(currentQueuePage - 1) * 10 + index + 1}</td>
                                <td className="px-3 py-3 font-bold text-slate-800">{first?.labRequestNumber || '—'}</td>
                                <td className="px-3 py-3">
                                  <p className="truncate font-semibold text-slate-800">{first?.patientName || 'Student'}</p>
                                  <p className="mt-0.5 truncate text-[10px] text-slate-500">MRN: {first?.mrn || '—'}</p>
                                </td>
                                <td className="px-3 py-3">
                                  <p className="truncate" title={tests}>{tests || 'No test names recorded'}</p>
                                </td>
                                <td className="px-3 py-3">
                                  <span className={`rounded-full px-2 py-1 text-[10px] font-bold ${urgent ? 'bg-rose-100 text-rose-800' : 'bg-slate-100 text-slate-700'}`}>
                                    {urgent ? 'STAT' : 'Normal'}
                                  </span>
                                </td>
                                <td className="px-3 py-3">
                                  <span className={`rounded-full px-2 py-1 text-[10px] font-bold ${statusClass}`}>{labStatusLabels[status] || status}</span>
                                </td>
                                <td className="px-3 py-3 text-slate-600">{displayTime(requestedAt)}</td>
                                <td className="px-3 py-3 text-right">
                                  <button
                                    type="button"
                                    onClick={() => openLabRequest(visit, visitRequests)}
                                    className="inline-flex items-center gap-1 rounded-md bg-blue-700 px-2.5 py-1.5 text-[10px] font-bold text-white transition hover:bg-blue-800"
                                  >
                                    <Eye size={12} aria-hidden="true" />
                                    View
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <p className="p-8 text-center text-sm text-slate-500">No laboratory requests match these filters.</p>
                  )}

                  <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-4 py-3 text-[10px] text-slate-500">
                    <span>
                      Showing {filteredQueueVisits.length ? (currentQueuePage - 1) * 10 + 1 : 0}–
                      {Math.min(currentQueuePage * 10, filteredQueueVisits.length)} of {filteredQueueVisits.length} requests
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        aria-label="Previous page"
                        disabled={currentQueuePage <= 1}
                        onClick={() => setQueuePage((page) => Math.max(1, page - 1))}
                        className="rounded border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <ChevronLeft size={14} aria-hidden="true" />
                      </button>
                      <span className="min-w-7 rounded bg-blue-700 px-2 py-1.5 text-center font-bold text-white">{currentQueuePage}</span>
                      <button
                        type="button"
                        aria-label="Next page"
                        disabled={currentQueuePage >= queuePageCount}
                        onClick={() => setQueuePage((page) => Math.min(queuePageCount, page + 1))}
                        className="rounded border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <ChevronRight size={14} aria-hidden="true" />
                      </button>
                    </div>
                  </footer>
                </section>
              </section>
            )
          )}

          {activePage === 'In Progress' && (
            <section className="space-y-4">
              <div className="rounded-lg border border-blue-100 bg-blue-50 p-3 text-xs text-blue-900">
                <strong>Lab-only workflow:</strong> this screen records sample status and laboratory results only. Individual Folder and Patient Card clinical notes remain untouched.
              </div>
              {loading && !routedFormRequests.length ? (
                <p className="rounded-lg bg-white p-8 text-center text-sm text-slate-500">Loading samples…</p>
              ) : routedFormRequests.length || processingVisits.length ? (
                <LabRequestForm
                  key={routedRequest?.visitId || 'laboratory-processing'}
                  requests={routedFormRequests.length ? routedFormRequests : flattenLabRequests(processingVisits)}
                  requestBy={user?.name || user?.username || ''}
                  technicianName={user?.name || user?.username || ''}
                  initialTab="results"
                  officialResultForm
                  onUpdateProcessing={readOnlyRoutedRequest ? undefined : updateProcessingStatus}
                  onSaveResults={readOnlyRoutedRequest ? undefined : saveResults}
                  onApproveResults={readOnlyRoutedRequest ? undefined : approveResults}
                  canProcessResults={!readOnlyRoutedRequest}
                  submitting={saving}
                />
              ) : (
                <EmptyState>No samples are currently being processed.</EmptyState>
              )}
            </section>
          )}

          {activePage === 'Completed Results' && (
            <section className="space-y-4">
              <HistoryRange
                from={dateRange.from}
                to={dateRange.to}
                onFromChange={(value) => updateDateRange('from', value)}
                onToChange={(value) => updateDateRange('to', value)}
              />
              <label className="relative block max-w-xl">
                <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                <input
                  value={historySearch}
                  onChange={(event) => setHistorySearch(event.target.value)}
                  placeholder="Search submitted results by MRN, student, test, or request number"
                  className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pl-9 pr-3 text-sm focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-100"
                />
              </label>
              {historyLoading ? (
                <p className="rounded-lg bg-white p-8 text-center text-sm text-slate-500">Loading submitted results…</p>
              ) : filteredCompletedVisits.length ? (
                <div className="grid gap-4 xl:grid-cols-[minmax(280px,0.8fr)_minmax(0,1.5fr)]">
                  <div className="max-h-[70vh] divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 bg-white">
                    {filteredCompletedVisits.map((visit) => {
                      const visitRequests = flattenLabRequests([visit]);
                      const first = visitRequests[0];
                      const abnormalCount = visitRequests.filter((request) => ['HIGH', 'LOW', 'ABNORMAL'].includes(displayFlag(request))).length;
                      const key = visitKey(visit);
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setSelectedHistoryId(key)}
                          aria-pressed={selectedCompletedVisit ? visitKey(selectedCompletedVisit) === key : false}
                          className={`w-full px-4 py-3 text-left transition hover:bg-teal-50 ${selectedCompletedVisit && visitKey(selectedCompletedVisit) === key ? 'bg-teal-50' : ''}`}
                        >
                          <span className="flex items-start justify-between gap-2">
                            <span className="font-bold text-slate-800">{first?.patientName || 'Student'}</span>
                            {abnormalCount > 0 && <span className="rounded bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-800">{abnormalCount} abnormal</span>}
                          </span>
                          <span className="mt-1 block text-xs text-slate-500">MRN {first?.mrn || '—'} · {displayDate(visit.examination?.labApprovedAt || visit.examination?.labResultReadyAt || visit.visitDate)}</span>
                          <span className={`mt-1 inline-block rounded-full px-2 py-0.5 text-[10px] font-bold ${visitStatus(visit) === 'Reviewed' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-900'}`}>
                            {visitStatus(visit) === 'Reviewed' ? 'Verified' : 'Pending approval'}
                          </span>
                          <span className="mt-1 block truncate text-xs text-slate-600">{visitRequests.map((request) => request.testName).filter(Boolean).join(', ')}</span>
                        </button>
                      );
                    })}
                  </div>
                  <section className="min-w-0">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs text-slate-500">Submitted results are read-only here. Pending reports still require approval in In Progress.</p>
                      <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-2 rounded-lg border border-teal-700 bg-white px-3 py-2 text-xs font-bold text-teal-800 hover:bg-teal-50">
                        <Printer size={15} aria-hidden="true" /> Print result
                      </button>
                    </div>
                    <LabRequestForm
                      key={selectedCompletedVisit ? visitKey(selectedCompletedVisit) : 'no-completed-result'}
                      requests={selectedCompletedRequests}
                      initialTab="results"
                      canProcessResults={false}
                    />
                  </section>
                </div>
              ) : (
                <EmptyState>No submitted results were found for this date range and search.</EmptyState>
              )}
              <p className="text-xs text-slate-500">Logbook entries: {filteredCompletedVisits.length} submitted report(s).</p>
            </section>
          )}

          {activePage === 'Lab Report' && (
            <section className="space-y-4">
              <HistoryRange
                from={dateRange.from}
                to={dateRange.to}
                onFromChange={(value) => updateDateRange('from', value)}
                onToChange={(value) => updateDateRange('to', value)}
              />
              {historyLoading ? (
                <p className="rounded-lg bg-white p-8 text-center text-sm text-slate-500">Preparing laboratory report…</p>
              ) : reportRows.length ? (
                <section className="lab-report-print overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
                  <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-4">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wide text-teal-700">Mekdela Amba University · Student Clinic</p>
                      <h2 className="mt-1 text-lg font-extrabold text-slate-900">Laboratory Test Volume Report</h2>
                      <p className="mt-1 text-xs text-slate-500">{dateRange.from} to {dateRange.to} · Prepared for Clinic Head</p>
                    </div>
                    <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-3 py-2 text-xs font-bold text-white hover:bg-teal-800">
                      <Printer size={15} aria-hidden="true" /> Print report
                    </button>
                  </header>
                  <div className="grid gap-3 border-b border-slate-100 p-4 sm:grid-cols-3">
                    <div className="rounded-lg bg-slate-50 p-3"><p className="text-xs text-slate-500">Tests ordered</p><p className="mt-1 text-xl font-extrabold text-slate-900">{reportRows.reduce((sum, row) => sum + row.total, 0)}</p></div>
                    <div className="rounded-lg bg-emerald-50 p-3"><p className="text-xs text-emerald-700">Verified tests</p><p className="mt-1 text-xl font-extrabold text-emerald-900">{reportRows.reduce((sum, row) => sum + row.reviewed, 0)}</p></div>
                    <div className="rounded-lg bg-rose-50 p-3"><p className="text-xs text-rose-700">Urgent / STAT tests</p><p className="mt-1 text-xl font-extrabold text-rose-900">{reportRows.reduce((sum, row) => sum + row.urgent, 0)}</p></div>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[560px] text-left text-sm">
                      <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                        <tr>
                          <th className="px-4 py-3">Date</th>
                          <th className="px-4 py-3">Test type</th>
                          <th className="px-4 py-3 text-right">Volume</th>
                          <th className="px-4 py-3 text-right">Verified</th>
                          <th className="px-4 py-3 text-right">Urgent</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {reportRows.map((row) => (
                          <tr key={`${row.date}-${row.testName}`} className="text-slate-700">
                            <td className="px-4 py-3">{row.date}</td>
                            <td className="px-4 py-3 font-semibold">{row.testName}</td>
                            <td className="px-4 py-3 text-right">{row.total}</td>
                            <td className="px-4 py-3 text-right">{row.reviewed}</td>
                            <td className="px-4 py-3 text-right">{row.urgent}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p className="border-t border-slate-100 px-4 py-3 text-[11px] text-slate-500">
                    Operational test-volume summary only; no Individual Folder or Patient Card entries are changed.
                  </p>
                </section>
              ) : (
                <EmptyState>No laboratory activity was found for this date range.</EmptyState>
              )}
            </section>
          )}
        </main>
      </div>
      <style>{`
        @media print {
          body * { visibility: hidden !important; }
          .lab-report-print, .lab-report-print *, .lab-result-print, .lab-result-print * { visibility: visible !important; }
          .lab-report-print, .lab-result-print { position: fixed !important; inset: 0 auto auto 0 !important; width: 100% !important; border: 0 !important; box-shadow: none !important; }
          .lab-report-print button, .lab-result-screen-only { display: none !important; }
          @page { margin: 12mm; }
        }
      `}</style>
    </div>
  );
}

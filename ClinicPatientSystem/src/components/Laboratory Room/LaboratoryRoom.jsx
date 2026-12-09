import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  FlaskConical,
  Printer,
  RefreshCw,
  Search,
  TestTube2,
  X,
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
  'Completed Results': ['Completed Results / Lab Logbook', 'Search verified results and print the laboratory record.'],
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
  const [historySearch, setHistorySearch] = useState('');
  const [selectedHistoryId, setSelectedHistoryId] = useState('');
  const [dateRange, setDateRange] = useState(defaultHistoryRange);

  useEffect(() => {
    if (!queueFormRequest) return undefined;
    const previousOverflow = document.body.style.overflow;
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') setQueueFormRequest(null);
    };
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', closeOnEscape);
    };
  }, [queueFormRequest]);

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
    () => visits.filter((visit) => ['Sample Collected', 'In Progress', 'Results Ready'].includes(visitStatus(visit))),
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
        const status = action === 'collect-sample' ? 'Sample Collected' : 'In Progress';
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

  const filteredPendingVisits = pendingVisits.filter((visit) => (
    flattenLabRequests([visit]).some((request) => requestMatches(request, search))
  ));
  const historyRequests = useMemo(() => flattenLabRequests(historyVisits), [historyVisits]);
  const completedVisits = historyVisits.filter((visit) => visitStatus(visit) === 'Reviewed');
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
                  <h1 className="text-2xl font-extrabold text-slate-900">{pageTitle[0]}</h1>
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
            <section className="space-y-4">
              <label className="relative block max-w-xl">
                <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                <input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search MRN, student, room, test, or request number"
                  className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pl-9 pr-3 text-sm focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-100"
                />
              </label>
              {loading ? (
                <p className="rounded-lg bg-white p-8 text-center text-sm text-slate-500">Loading requests…</p>
              ) : filteredPendingVisits.length ? (
                <div className="grid gap-4 xl:grid-cols-2">
                  {filteredPendingVisits.map((visit) => {
                    const visitRequests = flattenLabRequests([visit]);
                    const first = visitRequests[0];
                    const urgent = visitRequests.some((request) => request.priority === 'urgent');
                    return (
                      <article key={visitKey(visit)} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <h2 className="font-bold text-slate-900">{first?.patientName || 'Student'}</h2>
                            <p className="mt-1 text-xs text-slate-500">MRN: {first?.mrn || '—'}</p>
                          </div>
                          <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${urgent ? 'bg-rose-100 text-rose-800' : 'bg-blue-50 text-blue-800'}`}>
                            {urgent ? 'Urgent / STAT' : 'Routine'}
                          </span>
                        </div>
                        <dl className="mt-4 grid gap-3 text-xs sm:grid-cols-2">
                          <div><dt className="font-semibold text-slate-500">Requesting room</dt><dd className="mt-1 font-semibold text-slate-800">{getRequestingRoom(visit)}</dd></div>
                          <div><dt className="font-semibold text-slate-500">Requested</dt><dd className="mt-1 text-slate-800">{displayDate(visit.examination?.labRequestedAt || visit.visitDate)}</dd></div>
                          <div className="sm:col-span-2"><dt className="font-semibold text-slate-500">Ordered tests</dt><dd className="mt-1 text-slate-800">{visitRequests.map((request) => request.testName).filter(Boolean).join(', ') || 'No test names recorded'}</dd></div>
                          <div><dt className="font-semibold text-slate-500">Request number</dt><dd className="mt-1 text-slate-800">{first?.labRequestNumber || '—'}</dd></div>
                          <div><dt className="font-semibold text-slate-500">Requested by</dt><dd className="mt-1 text-slate-800">{first?.labRequestedBy || 'Examination Room'}</dd></div>
                        </dl>
                        <div className="mt-4 flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-3">
                          <button
                            type="button"
                            onClick={() => openLabRequest(visit, visitRequests)}
                            className="inline-flex items-center gap-2 rounded-lg border border-teal-700 bg-white px-3 py-2 text-xs font-bold text-teal-800 transition hover:bg-teal-50"
                          >
                            <FlaskConical size={14} aria-hidden="true" />
                            Open Official Form
                          </button>
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => void updateProcessingStatus({ visitId: visitKey(visit), action: 'collect-sample' })}
                            className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-xs font-bold text-white transition hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-60"
                          >
                            <TestTube2 size={15} aria-hidden="true" />
                            {saving ? 'Updating…' : 'Accept / Collect Sample'}
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              ) : (
                <EmptyState>No pending requests match this search.</EmptyState>
              )}
            </section>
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
                  placeholder="Search verified results by MRN, student, test, or request number"
                  className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pl-9 pr-3 text-sm focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-100"
                />
              </label>
              {historyLoading ? (
                <p className="rounded-lg bg-white p-8 text-center text-sm text-slate-500">Loading verified results…</p>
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
                          <span className="mt-1 block text-xs text-slate-500">MRN {first?.mrn || '—'} · {displayDate(visit.examination?.labApprovedAt || visit.visitDate)}</span>
                          <span className="mt-1 block truncate text-xs text-slate-600">{visitRequests.map((request) => request.testName).filter(Boolean).join(', ')}</span>
                        </button>
                      );
                    })}
                  </div>
                  <section className="min-w-0">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs text-slate-500">Verified laboratory results are read-only in the logbook.</p>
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
                <EmptyState>No verified results were found for this date range and search.</EmptyState>
              )}
              <p className="text-xs text-slate-500">Logbook entries: {filteredCompletedVisits.length} verified visit(s).</p>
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
      {queueFormRequest && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-2 sm:p-4">
          <button
            type="button"
            aria-label="Close official laboratory request form"
            onClick={() => setQueueFormRequest(null)}
            className="absolute inset-0 bg-slate-950/60 backdrop-blur-[2px]"
          />
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="queue-official-form-title"
            className="relative z-10 flex max-h-[96vh] w-full max-w-[1500px] flex-col overflow-hidden rounded-xl border border-slate-200 bg-slate-50 shadow-2xl"
          >
            <header className="flex items-center justify-between gap-3 border-b border-slate-200 bg-[#081b33] px-4 py-3 text-white">
              <div>
                <h2 id="queue-official-form-title" className="text-sm font-bold">Official MAU Laboratory Request Form</h2>
                <p className="mt-0.5 text-[10px] text-slate-300">Review the ordered tests, collect the sample, and enter laboratory results.</p>
              </div>
              <button type="button" onClick={() => setQueueFormRequest(null)} aria-label="Close form" className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-slate-200 hover:bg-white/10 hover:text-white">
                <X size={18} aria-hidden="true" />
              </button>
            </header>
            <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-5">
              <LabRequestForm
                key={`queue-form-${queueFormRequest.visitId}`}
                requestBy={queueFormRequest.requestedBy || queueFormRequest.requestingRoom || ''}
                technicianName={user?.name || user?.username || ''}
                requests={queueFormRequest.tests}
                initialTab="results"
                hideResultsTabs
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
        </div>
      )}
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

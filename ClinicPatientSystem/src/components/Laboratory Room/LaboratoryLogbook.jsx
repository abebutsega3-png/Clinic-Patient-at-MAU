import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Eye,
  FlaskConical,
  Printer,
  RefreshCw,
  Search,
  Send,
  X,
} from 'lucide-react';
import { io } from 'socket.io-client';
import { useLocation, useNavigate } from 'react-router-dom';
import { labTestCategories } from '../Examination Room/LabTestCatalog.js';
import { useAuth } from '../context/AuthContext.jsx';
import LaboratoryNavbar from './laboratorynavbar.jsx';
import LaboratorySidebar from './laboratorysidbar.jsx';
import { loadLaboratorySettings } from './laboratorySettingsApi.js';
import { readLaboratorySettings } from './laboratorySettingsStorage.js';

const categoryColumns = [[0, 1], [2, 3], [4, 5]];
const completedStatuses = ['Results Ready', 'Reviewed'];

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

const historyDateRange = () => {
  const today = new Date();
  const from = new Date(today);
  from.setDate(from.getDate() - 29);
  return { from: clinicDate(from), to: clinicDate(today) };
};

const completedAt = (visit) => (
  visit?.examination?.labResultReadyAt
  || visit?.examination?.labEnteredAt
  || visit?.examination?.labApprovedAt
  || visit?.visitDate
);

const requestingRoom = (visit) => (
  visit?.emergency || /emergency/i.test(String(visit?.department || ''))
    ? 'Emergency Room'
    : 'Examination Room'
);

const visitStatus = (visit) => (
  visit?.examination?.labStatus
  || visit?.examination?.labRequests?.[0]?.status
  || 'Pending'
);

const visitId = (visit) => String(visit?._id || visit?.id || '');

const normalizeIdentifier = (value) => String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');

const matchesTest = (test, code, name) => {
  const identifiers = [test?.testCode, test?.testName].map(normalizeIdentifier);
  return identifiers.includes(normalizeIdentifier(code))
    || identifiers.includes(normalizeIdentifier(name));
};

const displayDate = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString();
};

const displayDateTime = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
};

const isAbnormal = (test) => ['ABNORMAL', 'HIGH', 'LOW'].includes(
  String(test?.flag || '').trim().toUpperCase(),
);

const logbookRecords = (visits) => visits
  .filter((visit) => completedStatuses.includes(visitStatus(visit)))
  .map((visit) => {
    const examination = visit?.examination || {};
    const patient = visit?.patientRecordId || visit?.patient || {};
    return {
      id: visitId(visit),
      patientName: patient.fullName || visit?.patientName || 'Student',
      mrn: patient.cardNumber || visit?.patientId || '—',
      age: patient.age ?? '—',
      gender: patient.sex || '—',
      telephone: patient.phoneNumber || '',
      poBox: patient.poBox || '',
      visitDate: visit?.visitDate || '',
      room: requestingRoom(visit),
      requestNo: examination.labRequestNumber || '',
      requestedBy: examination.labRequestedBy || '',
      requestedAt: examination.labRequestedAt || null,
      completedAt: completedAt(visit),
      status: visitStatus(visit),
      testedBy: examination.labTestedBy || '',
      signature: examination.labTechnicianSignature || '',
      dateOfReport: examination.labDateOfReport || '',
      approvedBy: examination.labApprovedBy || examination.labApprovedByDraft || '',
      tests: Array.isArray(examination.labRequests) ? examination.labRequests : [],
    };
  });

function SummaryCard({ label, value, tone }) {
  return (
    <article className={`rounded-xl border p-4 shadow-sm ${tone}`}>
      <p className="text-xs font-semibold">{label}</p>
      <p className="mt-1 text-2xl font-extrabold">{value}</p>
    </article>
  );
}

function ResultLine({ test }) {
  const result = [test.result, test.unit].filter(Boolean).join(' ');
  const flag = String(test.flag || '').trim();
  return (
    <span className={`block text-xs ${isAbnormal(test) ? 'font-bold text-rose-700' : 'text-slate-700'}`}>
      {test.testName || test.testCode || 'Laboratory test'}: {result || '—'}
      {flag && <span className="ml-1 uppercase">({flag})</span>}
    </span>
  );
}

function ReadOnlyTest({ code, name, tests }) {
  const matchingTest = tests.find((test) => matchesTest(test, code, name));
  const ordered = matchingTest?.orderedByClinician !== false;
  return (
    <div className={`grid min-w-0 grid-cols-[minmax(75px,0.42fr)_minmax(0,1fr)] items-start gap-1 rounded px-1 py-0.5 ${ordered && matchingTest ? 'bg-amber-900/10 font-semibold' : ''}`}>
      <span className="flex min-w-0 items-start gap-1.5 text-[10px] leading-4">
        <span aria-hidden="true" className={`mt-0.5 inline-block h-3 w-3 shrink-0 rounded-[2px] border ${ordered && matchingTest ? 'border-amber-900 bg-amber-900' : 'border-amber-900/50'}`}>
          {ordered && matchingTest && <CheckCircle2 size={11} className="text-white" aria-hidden="true" />}
        </span>
        <span>{name}</span>
      </span>
      {matchingTest ? (
        <span className={`min-w-0 border-b border-amber-900/40 px-1 py-0.5 text-[10px] leading-4 whitespace-pre-wrap break-words ${isAbnormal(matchingTest) ? 'font-bold text-rose-800' : ''}`}>
          {[matchingTest.result, matchingTest.unit].filter(Boolean).join(' ') || '—'}
          {matchingTest.flag && <span className="ml-1 uppercase">({matchingTest.flag})</span>}
        </span>
      ) : (
        <span aria-hidden="true" className="min-w-0 border-b border-amber-900/30" />
      )}
    </div>
  );
}

function ReadOnlyForm({ record }) {
  const catalogTests = labTestCategories.flatMap((category) => category.items);
  const otherTests = record.tests.filter((test) => !catalogTests.some(([code, name]) => matchesTest(test, code, name)));

  return (
    <article className="lab-logbook-print mx-auto w-full max-w-4xl overflow-hidden rounded-xl border border-amber-800/50 bg-[#e8c94e] shadow-lg">
      <div className="bg-[#e8c94e] p-4 font-serif text-[#332b1b] sm:p-5">
        <header className="mb-2 grid grid-cols-1 items-end gap-1 border-b border-amber-900/40 pb-2 leading-tight sm:grid-cols-[minmax(0,1fr)_2fr_minmax(0,1fr)]">
          <div className="text-[9px] leading-3">
            <p><strong>Tel.</strong> {record.telephone || '—'}</p>
            <p><strong>P.O. Box</strong> {record.poBox || '—'}</p>
          </div>
          <div className="text-center">
            <p className="text-sm font-bold tracking-wide sm:text-base">MEKDELA AMBA UNIVERSITY</p>
            <h2 className="mt-0.5 text-sm font-bold uppercase underline underline-offset-2 sm:text-base">Laboratory Request Form</h2>
          </div>
          <p className="text-right text-[10px]"><strong>Date:</strong> {displayDate(record.requestedAt || record.visitDate)}</p>
        </header>

        <div className="mb-2 grid gap-x-3 gap-y-0.5 border-b border-amber-900/50 pb-2 text-[10px] leading-4 sm:grid-cols-4">
          <p><strong>Name:</strong> {record.patientName}</p>
          <p><strong>Age:</strong> {record.age}</p>
          <p><strong>Sex:</strong> {record.gender}</p>
          <p><strong>Record No.:</strong> {record.mrn}</p>
          <p><strong>Requesting Room:</strong> {record.room}</p>
          <p><strong>Request By:</strong> {record.requestedBy || '—'}</p>
          <p><strong>Request No.:</strong> {record.requestNo || '—'}</p>
        </div>

        <div className="grid min-w-0 grid-cols-1 gap-x-3 gap-y-2 sm:grid-cols-3">
          {categoryColumns.map((indexes, columnIndex) => (
            <div key={columnIndex} className="min-w-0 space-y-2">
              {indexes.map((index) => {
                const category = labTestCategories[index];
                return (
                  <fieldset key={category.name} className="min-w-0 border-t border-amber-900/35 pt-1">
                    <legend className="mb-1 text-[10px] font-bold uppercase underline underline-offset-2">{category.name}</legend>
                    <div className="space-y-0.5">
                      {category.items.map(([code, name]) => (
                        <ReadOnlyTest key={code} code={code} name={name} tests={record.tests} />
                      ))}
                    </div>
                  </fieldset>
                );
              })}
            </div>
          ))}
        </div>

        {otherTests.length > 0 && (
          <fieldset className="mt-2 border-t border-amber-900/35 pt-1">
            <legend className="mb-1 text-[10px] font-bold uppercase underline underline-offset-2">Other tests</legend>
            <div className="grid gap-x-3 sm:grid-cols-2">
              {otherTests.map((test, index) => (
                <ResultLine key={`${test.testCode || test.testName}-${index}`} test={test} />
              ))}
            </div>
          </fieldset>
        )}

        <footer className="mt-3 grid gap-2 border-t border-amber-900/35 pt-2 text-xs leading-5 sm:grid-cols-2">
          <div>
            <p><strong>Tested:</strong> <span className="inline-block min-w-24 border-b border-amber-900/60 px-1">{record.testedBy || '—'}</span></p>
            <div className="mt-1">
              <strong>Signature of Lab. Tech.</strong>
              {record.signature.startsWith('data:image/png;base64,') ? (
                <img src={record.signature} alt="Laboratory technician signature" className="mt-1 block h-10 max-w-full border-b border-amber-900/60 object-contain object-left" />
              ) : (
                <span className="mt-1 block min-h-8 border-b border-amber-900/60 px-1 font-serif text-sm">{record.signature || '—'}</span>
              )}
            </div>
          </div>
          <div className="space-y-1">
            <p><strong>Date of Report:</strong> <span className="inline-block min-w-24 border-b border-amber-900/60 px-1">{displayDate(record.dateOfReport)}</span></p>
            <p><strong>Approved By:</strong> <span className="inline-block min-w-24 border-b border-amber-900/60 px-1">{record.approvedBy || '—'}</span></p>
          </div>
        </footer>
      </div>
    </article>
  );
}

export default function LaboratoryLogbook() {
  const { token, expireSession } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [labSettings, setLabSettings] = useState(readLaboratorySettings);
  const [settingsWarning, setSettingsWarning] = useState('');
  const [visits, setVisits] = useState([]);
  const [loading, setLoading] = useState(true);
  const [liveConnected, setLiveConnected] = useState(false);
  const [error, setError] = useState('');
  const [resendNotice, setResendNotice] = useState('');
  const [resendingRecordId, setResendingRecordId] = useState('');
  const [search, setSearch] = useState('');
  const [roomFilter, setRoomFilter] = useState('All');
  const [dateFilter, setDateFilter] = useState('');
  const [selectedRecordId, setSelectedRecordId] = useState('');
  const [arrivalNoticeVisible, setArrivalNoticeVisible] = useState(Boolean(location.state?.submittedSuccess));
  const previewRef = useRef(null);
  const printAfterSelectionRef = useRef(false);
  const defaultRange = useMemo(() => historyDateRange(), []);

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

  useEffect(() => {
    let active = true;
    void loadLaboratorySettings(token).then((result) => {
      if (!active) return;
      setLabSettings(result.settings);
      setSettingsWarning(result.warning);
    });
    return () => {
      active = false;
    };
  }, [token]);

  const loadLogbook = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const query = new URLSearchParams({
        history: 'true',
        from: defaultRange.from,
        to: defaultRange.to,
      });
      const data = await apiRequest(`/lab-requests?${query.toString()}`);
      const nextVisits = Array.isArray(data) ? data : [];
      const completedRecordIds = new Set(logbookRecords(nextVisits).map((record) => record.id));
      setSelectedRecordId((currentId) => (
        currentId && !completedRecordIds.has(currentId) ? '' : currentId
      ));
      setVisits(nextVisits);
      setError('');
    } catch (loadError) {
      setError(loadError.message || 'Unable to load the laboratory logbook.');
    } finally {
      setLoading(false);
    }
  }, [apiRequest, defaultRange, token]);

  useEffect(() => {
    const refresh = () => { void loadLogbook(); };
    queueMicrotask(refresh);
    if (!token) return undefined;

    const socket = io('/', { path: '/socket.io', auth: { token } });
    const handleConnect = () => setLiveConnected(true);
    const handleDisconnect = () => setLiveConnected(false);
    const refreshTimer = window.setInterval(refresh, 30000);

    socket.on('connect', handleConnect);
    socket.on('disconnect', handleDisconnect);
    socket.on('lab:request:updated', refresh);
    socket.on('lab:result:submitted', refresh);
    socket.on('lab:result-ready', refresh);

    return () => {
      window.clearInterval(refreshTimer);
      socket.off('connect', handleConnect);
      socket.off('disconnect', handleDisconnect);
      socket.off('lab:request:updated', refresh);
      socket.off('lab:result:submitted', refresh);
      socket.off('lab:result-ready', refresh);
      socket.disconnect();
    };
  }, [loadLogbook, token]);

  const resendCompletedRecord = async (record) => {
    if (!labSettings.allowResendingCompletedResults) return;
    if (
      labSettings.requireConfirmationBeforeSending
      && !window.confirm(`Resend the existing completed result to ${record.room}? The saved result will not be edited.`)
    ) return;

    setResendingRecordId(record.id);
    setResendNotice('');
    setError('');
    try {
      const result = await apiRequest(
        `/visits/${encodeURIComponent(record.id)}/lab-results/resend`,
        { method: 'POST' },
      );
      setResendNotice(`Previously submitted results resent to ${result?.requestingRoom || record.room}.`);
    } catch (resendError) {
      setError(resendError.message || 'Unable to resend completed results.');
    } finally {
      setResendingRecordId('');
    }
  };

  const records = useMemo(() => logbookRecords(visits), [visits]);
  const filteredRecords = useMemo(() => {
    const query = search.trim().toLowerCase();
    return records.filter((record) => {
      if (roomFilter !== 'All' && record.room !== roomFilter) return false;
      if (dateFilter && clinicDate(record.completedAt) !== dateFilter) return false;
      if (!query) return true;
      return [record.patientName, record.mrn, record.requestNo]
        .some((value) => String(value || '').toLowerCase().includes(query));
    });
  }, [dateFilter, records, roomFilter, search]);

  const today = clinicDate();
  const metrics = useMemo(() => ({
    completedToday: records.filter((record) => clinicDate(record.completedAt) === today).length,
    examination: records.filter((record) => record.room === 'Examination Room').length,
    emergency: records.filter((record) => record.room === 'Emergency Room').length,
    abnormal: records.reduce((count, record) => (
      count + record.tests.filter(isAbnormal).length
    ), 0),
  }), [records, today]);

  const selectedRecord = filteredRecords.find((record) => record.id === selectedRecordId) || null;
  const selectedRecordIndex = filteredRecords.findIndex((record) => record.id === selectedRecordId);

  useEffect(() => {
    if (!selectedRecordId || !selectedRecord) return undefined;
    if (printAfterSelectionRef.current) {
      printAfterSelectionRef.current = false;
      const printTimer = window.setTimeout(() => window.print(), 100);
      return () => window.clearTimeout(printTimer);
    }
    previewRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    return undefined;
  }, [selectedRecord, selectedRecordId]);

  const navigateTo = (page) => {
    setSidebarOpen(false);
    const paths = {
      Dashboard: '/laboratory-room',
      'Lab Requests': '/laboratory-room/requests',
      'In Progress': '/laboratory-room/in-progress',
      'Completed Results': '/laboratory-room/logbook',
      'Lab Report': '/laboratory-room/report',
      Settings: '/laboratory-room/settings',
    };
    navigate(paths[page] || paths.Dashboard);
  };

  const viewForm = (record) => {
    printAfterSelectionRef.current = false;
    setSelectedRecordId(record.id);
  };

  const closeForm = () => {
    printAfterSelectionRef.current = false;
    setSelectedRecordId('');
  };

  const selectAdjacentRecord = (offset) => {
    const adjacentRecord = filteredRecords[selectedRecordIndex + offset];
    if (!adjacentRecord) return;
    printAfterSelectionRef.current = false;
    setSelectedRecordId(adjacentRecord.id);
  };

  const printForm = (record) => {
    if (selectedRecordId === record.id) {
      window.print();
      return;
    }
    printAfterSelectionRef.current = true;
    setSelectedRecordId(record.id);
  };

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
        activePage="Completed Results"
        isOpen={sidebarOpen}
        onNavigate={navigateTo}
      />
      <div className="min-h-screen lg:pl-64">
        <LaboratoryNavbar
          onToggleSidebar={() => setSidebarOpen((open) => !open)}
          onNavigate={navigateTo}
        />
        <main className="mx-auto max-w-[1600px] space-y-5 p-4 sm:p-6 lg:p-8">
          <header className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="text-2xl font-extrabold text-slate-900">Completed Results / Lab Logbook</h1>
              <p className="mt-1 text-sm text-slate-500">Read-only record of laboratory results sent to the requesting rooms.</p>
            </div>
            <div className="flex items-center gap-2">
              <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold ${liveConnected ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>
                <span className={`h-2 w-2 rounded-full ${liveConnected ? 'bg-emerald-500' : 'bg-slate-400'}`} />
                {liveConnected ? 'Live updates connected' : 'Auto-refresh enabled'}
              </span>
              <button
                type="button"
                onClick={() => void loadLogbook()}
                disabled={loading}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                <RefreshCw size={14} aria-hidden="true" /> Refresh
              </button>
            </div>
          </header>

          {arrivalNoticeVisible && location.state?.submittedSuccess && (
            <div role="status" className="flex items-start justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
              <p>
                <strong>Result submitted successfully.</strong>
                {' '}Request No.: {location.state.submittedRequestNo || '—'}
                {' '}· Sent to {location.state.requestingRoom || 'requesting room'}.
              </p>
              <button
                type="button"
                aria-label="Dismiss submission confirmation"
                onClick={() => setArrivalNoticeVisible(false)}
                className="rounded p-1 text-emerald-800 hover:bg-emerald-100"
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>
          )}

          {error && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
          {settingsWarning && <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">{settingsWarning}</p>}
          {resendNotice && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{resendNotice}</p>}

          <section aria-label="Laboratory logbook summary" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <SummaryCard label="Completed Today" value={metrics.completedToday} tone="border-teal-200 bg-teal-50 text-teal-900" />
            <SummaryCard label="Sent to Examination Room" value={metrics.examination} tone="border-blue-200 bg-blue-50 text-blue-900" />
            <SummaryCard label="Sent to Emergency Room" value={metrics.emergency} tone="border-violet-200 bg-violet-50 text-violet-900" />
            <SummaryCard label="Abnormal Flagged" value={metrics.abnormal} tone="border-rose-200 bg-rose-50 text-rose-900" />
          </section>

          <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="grid gap-3 lg:grid-cols-[minmax(240px,1fr)_220px_180px]">
              <label className="relative block">
                <span className="sr-only">Search by patient name, record number, or request number</span>
                <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                <input
                  value={search}
                  onChange={(event) => {
                    closeForm();
                    setSearch(event.target.value);
                  }}
                  placeholder="Search patient, record no., or request no."
                  className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pl-9 pr-3 text-sm focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-100"
                />
              </label>
              <label className="text-xs font-semibold text-slate-600">
                Requesting Room
                <select
                  value={roomFilter}
                  onChange={(event) => {
                    closeForm();
                    setRoomFilter(event.target.value);
                  }}
                  className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm font-normal text-slate-800 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-100"
                >
                  <option>All</option>
                  <option>Examination Room</option>
                  <option>Emergency Room</option>
                </select>
              </label>
              <label className="text-xs font-semibold text-slate-600">
                Date
                <input
                  type="date"
                  value={dateFilter}
                  onChange={(event) => {
                    closeForm();
                    setDateFilter(event.target.value);
                  }}
                  className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal text-slate-800 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-100"
                />
              </label>
            </div>

            {loading ? (
              <p className="rounded-lg bg-slate-50 p-8 text-center text-sm text-slate-500">Loading completed results…</p>
            ) : filteredRecords.length ? (
              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="min-w-[1100px] w-full border-collapse text-left text-xs">
                  <thead className="bg-slate-100 text-[11px] uppercase tracking-wide text-slate-600">
                    <tr>
                      <th className="px-3 py-3">Request No.</th>
                      <th className="px-3 py-3">Student / Record No.</th>
                      <th className="px-3 py-3">Requesting Room</th>
                      <th className="px-3 py-3">Completed Tests &amp; Results</th>
                      <th className="px-3 py-3">Tested By &amp; Date</th>
                      <th className="px-3 py-3">Status</th>
                      <th className="px-3 py-3">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredRecords.map((record) => (
                      <tr key={record.id} className="align-top hover:bg-slate-50">
                        <td className="whitespace-nowrap px-3 py-3 font-semibold text-slate-800">{record.requestNo || '—'}</td>
                        <td className="px-3 py-3">
                          <strong className="block text-slate-800">{record.patientName}</strong>
                          <span className="mt-0.5 block text-slate-500">{record.mrn}</span>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-slate-700">{record.room}</td>
                        <td className="min-w-64 px-3 py-3">
                          {record.tests.length ? (
                            <div className="space-y-1">{record.tests.map((test, index) => (
                              <ResultLine key={`${test.testCode || test.testName}-${index}`} test={test} />
                            ))}</div>
                          ) : '—'}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3">
                          <span className="block font-medium text-slate-800">{record.testedBy || '—'}</span>
                          <span className="mt-0.5 block text-slate-500">{displayDateTime(record.completedAt)}</span>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3">
                          <span className="rounded-full bg-emerald-100 px-2 py-1 text-[10px] font-bold text-emerald-800">Sent to {record.room}</span>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3">
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => viewForm(record)}
                              className="inline-flex items-center gap-1 rounded-md border border-teal-700 px-2 py-1.5 font-semibold text-teal-800 hover:bg-teal-50"
                            >
                              <Eye size={13} aria-hidden="true" /> View Form
                            </button>
                            <button
                              type="button"
                              onClick={() => printForm(record)}
                              aria-label={`Print report ${record.requestNo || ''}`}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2 py-1.5 font-semibold text-slate-700 hover:bg-slate-100"
                            >
                              <Printer size={13} aria-hidden="true" /> Print
                            </button>
                            {labSettings.allowResendingCompletedResults && (
                              <button
                                type="button"
                                onClick={() => void resendCompletedRecord(record)}
                                disabled={resendingRecordId === record.id}
                                aria-label={`Resend completed results to ${record.room}`}
                                className="inline-flex items-center gap-1 rounded-md border border-blue-300 px-2 py-1.5 font-semibold text-blue-800 hover:bg-blue-50 disabled:cursor-wait disabled:opacity-50"
                              >
                                <Send size={13} aria-hidden="true" />
                                {resendingRecordId === record.id ? 'Sending…' : 'Resend'}
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
                <FlaskConical className="mx-auto mb-3 text-slate-300" size={30} aria-hidden="true" />
                No completed laboratory reports match these filters.
              </div>
            )}
            <p className="text-xs text-slate-500">Showing {filteredRecords.length} completed report(s) from the recent 30-day history.</p>
          </section>

          {selectedRecord && (
            <section ref={previewRef} className="mx-auto w-full max-w-4xl space-y-3">
              <div className="lab-logbook-screen-only flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">Read-only Form Preview</h2>
                  <p className="text-xs text-slate-500">{selectedRecord.requestNo || 'Lab Request'} · Sent to {selectedRecord.room}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={closeForm}
                    className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <ArrowLeft size={14} aria-hidden="true" /> Back to Logbook
                  </button>
                  <button
                    type="button"
                    onClick={() => selectAdjacentRecord(-1)}
                    disabled={selectedRecordIndex <= 0}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <ChevronLeft size={14} aria-hidden="true" /> Previous
                  </button>
                  <button
                    type="button"
                    onClick={() => selectAdjacentRecord(1)}
                    disabled={selectedRecordIndex < 0 || selectedRecordIndex >= filteredRecords.length - 1}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Next <ChevronRight size={14} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-xs font-bold text-white hover:bg-teal-800"
                  >
                    <Printer size={14} aria-hidden="true" /> Print Form
                  </button>
                </div>
              </div>
              <ReadOnlyForm record={selectedRecord} />
              <div className="lab-logbook-screen-only flex justify-end gap-2">
                <button
                  type="button"
                  onClick={closeForm}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <ArrowLeft size={14} aria-hidden="true" /> Back to Logbook
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-xs font-bold text-white hover:bg-teal-800"
                >
                  <Printer size={14} aria-hidden="true" /> Print Form
                </button>
              </div>
            </section>
          )}
        </main>
      </div>
      <style>{`
        @media print {
          body * { visibility: hidden !important; }
          .lab-logbook-print, .lab-logbook-print * { visibility: visible !important; }
          .lab-logbook-print { position: fixed !important; inset: 0 auto auto 0 !important; width: 100% !important; max-width: none !important; margin: 0 !important; box-shadow: none !important; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
          .lab-logbook-screen-only { display: none !important; }
          @page { size: landscape; margin: 8mm; }
        }
      `}</style>
    </div>
  );
}

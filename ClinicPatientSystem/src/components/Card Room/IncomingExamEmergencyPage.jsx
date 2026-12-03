import { useCallback, useEffect, useMemo, useState } from 'react';
import { io } from 'socket.io-client';
import {
  AlertTriangle,
  CheckCircle2,
  Clock3,
  FileCheck2,
  FolderOpen,
  RefreshCw,
  Search,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useAuth } from '../../components/context/AuthContext.jsx';
import IncomingExamEmergencyIssueModal from '../../components/Card Room/IncomingExamEmergencyIssueModal.jsx';
import IncomingExamEmergencyFolderCardModal from '../../components/Card Room/IncomingExamEmergencyFolderCardModal.jsx';
import {
  confirmIncomingExamEmergencyRecord,
  fetchIncomingExamEmergencyFolderHistory,
  fetchIncomingExamEmergencyRecords,
  flagIncomingExamEmergencyRecord,
} from '../../services/incomingExamEmergencyApi.js';

const roomFilters = [
  { value: 'all', label: 'All Rooms' },
  { value: 'Examination Room', label: 'Examination Room' },
  { value: 'Emergency Room', label: 'Emergency Room' },
];
const statusFilters = [
  { value: 'Pending Card Room Receipt', label: 'Pending Receipt' },
  { value: 'Received & Archived', label: 'Received & Archived' },
  { value: 'Discrepancy Reported', label: 'Issues Flagged' },
  { value: 'all', label: 'All' },
];

const formatDate = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '—'
    : new Intl.DateTimeFormat('en', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: 'Africa/Addis_Ababa',
      }).format(date);
};

const statusTone = (status) => {
  if (status === 'Received & Archived') return 'bg-emerald-50 text-emerald-800';
  if (status === 'Discrepancy Reported') return 'bg-rose-50 text-rose-800';
  return 'bg-amber-50 text-amber-800';
};

function FilterPills({ label, options, value, onChange }) {
  return (
    <div>
      <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-500">{label}</p>
      <div className="flex flex-wrap gap-1.5">
        {options.map((option) => (
          <button
            type="button"
            key={option.value}
            onClick={() => onChange(option.value)}
            aria-pressed={value === option.value}
            className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
              value === option.value
                ? 'bg-teal-700 text-white'
                : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export default function IncomingExamEmergencyPage() {
  const { token } = useAuth();
  const [records, setRecords] = useState([]);
  const [summary, setSummary] = useState({
    pendingTotal: 0,
    fromExamination: 0,
    fromEmergency: 0,
    receivedToday: 0,
    discrepancyCount: 0,
  });
  const [room, setRoom] = useState('all');
  const [status, setStatus] = useState('Pending Card Room Receipt');
  const [search, setSearch] = useState('');
  const [date, setDate] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [socketConnected, setSocketConnected] = useState(false);
  const [selectedRecord, setSelectedRecord] = useState(null);
  const [folderHistory, setFolderHistory] = useState(null);
  const [folderHistoryLoading, setFolderHistoryLoading] = useState(false);
  const [folderHistoryError, setFolderHistoryError] = useState('');
  const [modalActionError, setModalActionError] = useState('');
  const [issueRecord, setIssueRecord] = useState(null);
  const [savingVisitId, setSavingVisitId] = useState('');

  const filters = useMemo(
    () => ({ room, status, ...(search.trim() ? { search: search.trim() } : {}), ...(date ? { date } : {}) }),
    [date, room, search, status]
  );

  const refresh = useCallback(() => {
    setLoading(true);
    setError('');
    setRefreshKey((key) => key + 1);
  }, []);

  const updateFilter = (setter) => (value) => {
    setLoading(true);
    setError('');
    setter(value);
  };

  useEffect(() => {
    const socket = io('/', { path: '/socket.io', auth: { token } });
    const handleConnected = () => setSocketConnected(true);
    const handleDisconnected = () => setSocketConnected(false);
    const handleIncomingChanged = () => refresh();
    socket.on('connect', handleConnected);
    socket.on('disconnect', handleDisconnected);
    socket.on('incoming:updated', handleIncomingChanged);
    socket.on('incoming:issue_flagged', handleIncomingChanged);
    return () => {
      socket.off('connect', handleConnected);
      socket.off('disconnect', handleDisconnected);
      socket.off('incoming:updated', handleIncomingChanged);
      socket.off('incoming:issue_flagged', handleIncomingChanged);
      socket.disconnect();
    };
  }, [refresh, token]);

  useEffect(() => {
    let active = true;
    fetchIncomingExamEmergencyRecords(token, filters)
      .then((result) => {
        if (!active) return;
        setRecords(Array.isArray(result?.records) ? result.records : []);
        setSummary((current) => ({ ...current, ...(result?.summary || {}) }));
        setError('');
      })
      .catch((loadError) => {
        if (active) setError(loadError.message || 'Unable to load incoming documents.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [filters, refreshKey, token]);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(() => setToast(''), 3500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    if (!selectedRecord?.patientRecordId) {
      return undefined;
    }
    const controller = new AbortController();
    fetchIncomingExamEmergencyFolderHistory(token, selectedRecord.patientRecordId, controller.signal)
      .then(setFolderHistory)
      .catch((historyError) => {
        if (!controller.signal.aborted) {
          setFolderHistoryError(historyError.message || 'Unable to load the permanent folder history.');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setFolderHistoryLoading(false);
      });
    return () => controller.abort();
  }, [selectedRecord, token]);

  const openFolderCard = (record) => {
    setFolderHistory(null);
    setFolderHistoryError('');
    setModalActionError('');
    setFolderHistoryLoading(Boolean(record.patientRecordId));
    setSelectedRecord(record);
  };

  const confirmRecord = async (record) => {
    setSavingVisitId(record.visitId);
    setError('');
    setModalActionError('');
    try {
      await confirmIncomingExamEmergencyRecord(token, record.visitId);
      setSelectedRecord(null);
      setToast(`Folder received for ${record.studentName}.`);
      refresh();
    } catch (confirmError) {
      setError(confirmError.message || 'Unable to confirm folder receipt.');
      setModalActionError(confirmError.message || 'Unable to confirm folder receipt.');
    } finally {
      setSavingVisitId('');
    }
  };

  const flagRecord = async (record, note) => {
    setSavingVisitId(record.visitId);
    setError('');
    try {
      await flagIncomingExamEmergencyRecord(token, record.visitId, note);
      setIssueRecord(null);
      setToast(`Issue flagged for ${record.studentName}.`);
      refresh();
    } catch (flagError) {
      setError(flagError.message || 'Unable to report the handover issue.');
      throw flagError;
    } finally {
      setSavingVisitId('');
    }
  };

  const kpis = [
    { label: 'Pending Receipt', value: summary.pendingTotal, icon: Clock3, tone: 'text-amber-700 bg-amber-50' },
    { label: 'From Examination Room', value: summary.fromExamination, icon: FileCheck2, tone: 'text-blue-700 bg-blue-50' },
    { label: 'From Emergency Room', value: summary.fromEmergency, icon: AlertTriangle, tone: 'text-rose-700 bg-rose-50' },
    { label: 'Received & Archived Today', value: summary.receivedToday, icon: CheckCircle2, tone: 'text-emerald-700 bg-emerald-50' },
  ];

  return (
    <div className="mx-auto max-w-[1500px] space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-teal-700">MAU Clinic · Card Room</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">Incoming (Exam &amp; Emergency)</h1>
          <p className="mt-1 text-sm text-slate-500">Verify completed encounters and return folders to the Card Room archive.</p>
        </div>
        <div className="flex items-center gap-2">
          <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${socketConnected ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-500'}`}>
            {socketConnected ? <Wifi size={14} aria-hidden="true" /> : <WifiOff size={14} aria-hidden="true" />}
            {socketConnected ? 'Live updates' : 'Reconnecting'}
          </span>
          <button type="button" onClick={refresh} disabled={loading} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} aria-hidden="true" /> Refresh
          </button>
        </div>
      </header>

      <section aria-label="Incoming handover summary" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map(({ label, value, icon: Icon, tone }) => (
          <article key={label} className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${tone}`}><Icon size={19} aria-hidden="true" /></span>
            <div className="min-w-0">
              <p className="text-xs font-medium text-slate-500">{label}</p>
              <p className="mt-0.5 text-2xl font-bold leading-none text-slate-900">{value}</p>
            </div>
          </article>
        ))}
      </section>

      <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <FilterPills label="Originating room" options={roomFilters} value={room} onChange={updateFilter(setRoom)} />
          <FilterPills label="Handover status" options={statusFilters} value={status} onChange={updateFilter(setStatus)} />
        </div>
        <div className="grid gap-3 sm:grid-cols-[minmax(15rem,1fr)_auto]">
          <label className="relative block">
            <span className="sr-only">Search incoming records</span>
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
            <input type="search" value={search} onChange={(event) => updateFilter(setSearch)(event.target.value)} placeholder="Student name, ID.no., MRN, queue or visit ID" className="w-full rounded-lg border border-slate-300 py-2.5 pl-9 pr-3 text-sm outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100" />
          </label>
          <label className="text-xs font-semibold text-slate-600">
            Clinical completion date
            <input type="date" value={date} onChange={(event) => updateFilter(setDate)(event.target.value)} className="mt-1 block rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal text-slate-700" />
          </label>
        </div>
      </section>

      {error && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
      {toast && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{toast}</p>}

      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        {loading ? (
          <div className="animate-pulse space-y-3 p-5" aria-label="Loading incoming records">
            <div className="h-4 w-1/3 rounded bg-slate-200" />
            {[0, 1, 2, 3].map((item) => <div key={item} className="h-12 rounded-lg bg-slate-100" />)}
          </div>
        ) : records.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1050px] text-left text-sm">
              <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
                <tr>
                  <th scope="col" className="px-4 py-3">Queue / Visit ID</th>
                  <th scope="col" className="px-4 py-3">Student</th>
                  <th scope="col" className="px-4 py-3">Originating Room</th>
                  <th scope="col" className="px-4 py-3">Clinical / Dx Readiness</th>
                  <th scope="col" className="px-4 py-3">Handover Status</th>
                  <th scope="col" className="px-4 py-3">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {records.map((record) => (
                  <tr key={record.id} className="align-top hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-800">{record.queueNumber || record.visitReference || '—'}</p>
                      <p className="mt-1 text-xs text-slate-500">{record.visitReference}</p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-900">{record.studentName || 'Name unavailable'}</p>
                      <p className="mt-1 text-xs text-slate-500">ID.no. {record.studentIdNo || '—'} · MRN {record.mrn || '—'}</p>
                    </td>
                    <td className="px-4 py-3">
                      <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">{record.originatingRoom}</span>
                      <p className="mt-1 text-xs text-slate-500">{formatDate(record.clinicalCompletedAt)}</p>
                    </td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${record.clinicalReady ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-800'}`}>
                        {record.clinicalReady ? <CheckCircle2 size={13} aria-hidden="true" /> : <AlertTriangle size={13} aria-hidden="true" />}
                        {record.clinicalReady ? 'Notes & Dx complete' : 'Review notes / Dx'}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${statusTone(record.handoverStatus)}`}>{record.handoverStatus}</span>
                      {record.handoverIssueNote && <p className="mt-1 max-w-48 text-xs text-rose-700">{record.handoverIssueNote}</p>}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1.5">
                        <button type="button" onClick={() => openFolderCard(record)} className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"><FolderOpen size={13} aria-hidden="true" /> Verify Card</button>
                        {record.handoverStatus !== 'Received & Archived' && (
                          <button type="button" onClick={() => void confirmRecord(record)} disabled={savingVisitId === record.visitId} className="rounded-md bg-teal-700 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50">{savingVisitId === record.visitId ? 'Saving…' : 'Confirm Received'}</button>
                        )}
                        <button type="button" onClick={() => setIssueRecord(record)} className="rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100">Flag Issue</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="px-6 py-14 text-center">
            <FolderOpen size={30} className="mx-auto text-slate-300" aria-hidden="true" />
            <h2 className="mt-3 text-sm font-bold text-slate-800">No incoming records found</h2>
            <p className="mt-1 text-sm text-slate-500">Completed folders from Examination and Emergency Room will appear here.</p>
          </div>
        )}
      </section>

      {selectedRecord && (
        <IncomingExamEmergencyFolderCardModal
          record={selectedRecord}
          history={folderHistory}
          historyLoading={folderHistoryLoading}
          historyError={folderHistoryError}
          actionError={modalActionError}
          onClose={() => setSelectedRecord(null)}
          onConfirm={confirmRecord}
          confirming={savingVisitId === selectedRecord.visitId}
        />
      )}
      {issueRecord && (
        <IncomingExamEmergencyIssueModal
          record={issueRecord}
          onClose={() => setIssueRecord(null)}
          onSubmit={flagRecord}
          saving={savingVisitId === issueRecord.visitId}
        />
      )}
    </div>
  );
}

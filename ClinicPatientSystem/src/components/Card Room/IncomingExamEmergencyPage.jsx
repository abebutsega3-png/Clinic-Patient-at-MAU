import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import {
  AlertTriangle,
  ArrowLeftRight,
  Ambulance,
  CheckCircle2,
  Clock3,
  Eye,
  FolderOpen,
  Search,
  Stethoscope,
} from 'lucide-react';
import { useAuth } from '../../components/context/AuthContext.jsx';
import IncomingExamEmergencyIssueModal from '../../components/Card Room/IncomingExamEmergencyIssueModal.jsx';
import IncomingExamEmergencyFolderCardModal from '../../components/Card Room/IncomingExamEmergencyFolderCardModal.jsx';
import { fetchCardRoomSettings } from '../../services/cardRoomSettingsApi.js';
import {
  confirmIncomingExamEmergencyRecord,
  fetchIncomingExamEmergencyFolderHistory,
  fetchIncomingExamEmergencyRecords,
  flagIncomingExamEmergencyRecord,
} from '../../services/incomingExamEmergencyApi.js';

const roomFilters = [
  { value: 'all', label: 'All' },
  { value: 'Examination Room', label: 'Examination Room' },
  { value: 'Emergency Room', label: 'Emergency Room' },
];
const statusFilters = [
  { value: 'all', label: 'All' },
  { value: 'Pending Card Room Receipt', label: 'Pending' },
  { value: 'Received & Archived', label: 'Confirmed' },
  { value: 'Discrepancy Reported', label: 'Issue Flagged' },
];

const formatDateTime = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '—'
    : new Intl.DateTimeFormat('en', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
        timeZone: 'Africa/Addis_Ababa',
      }).format(date);
};

const statusTone = (status) => {
  if (status === 'Received & Archived') return 'bg-emerald-50 text-emerald-700';
  if (status === 'Discrepancy Reported') return 'bg-rose-50 text-rose-700';
  return 'bg-amber-50 text-amber-700';
};

const statusLabel = (status) => {
  if (status === 'Received & Archived') return 'Confirmed';
  if (status === 'Discrepancy Reported') return 'Issue Flagged';
  return 'Pending';
};

const getStudentDisplayName = (record) => {
  const firstName = String(record?.firstName || record?.folder?.firstName || '').trim();
  const fatherName = String(record?.fatherName || record?.folder?.fatherName || '').trim();
  if (firstName || fatherName) {
    return [firstName, fatherName].filter(Boolean).join(' ') || 'Name unavailable';
  }

  const nameParts = String(record?.studentName || '').trim().split(/\s+/).filter(Boolean);
  return nameParts.slice(0, 2).join(' ') || 'Name unavailable';
};

function FilterPills({ label, options, value, onChange }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="sr-only">{label}</span>
      <div className="flex flex-wrap items-center gap-2">
        {options.map((option) => (
          <button
            type="button"
            key={option.value}
            onClick={() => onChange(option.value)}
            aria-pressed={value === option.value}
            className={`rounded-lg px-3 py-2 text-sm font-bold transition ${
              value === option.value
                ? 'bg-teal-700 text-white shadow-sm'
                : 'border border-slate-200 bg-white text-slate-700 shadow-sm hover:bg-slate-50'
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
  const [room, setRoom] = useState('all');
  const [status, setStatus] = useState('all');
  const [search, setSearch] = useState('');
  const [date, setDate] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [selectedRecord, setSelectedRecord] = useState(null);
  const [folderHistory, setFolderHistory] = useState(null);
  const [folderHistoryLoading, setFolderHistoryLoading] = useState(false);
  const [folderHistoryError, setFolderHistoryError] = useState('');
  const [modalActionError, setModalActionError] = useState('');
  const [issueRecord, setIssueRecord] = useState(null);
  const [savingVisitId, setSavingVisitId] = useState('');
  const [settingsError, setSettingsError] = useState('');
  const roomFilterTouchedRef = useRef(false);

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
    if (setter === setRoom) roomFilterTouchedRef.current = true;
    setter(value);
  };

  useEffect(() => {
    let active = true;
    fetchCardRoomSettings(token)
      .then((settings) => {
        if (active && !roomFilterTouchedRef.current) {
          setRoom(settings.incomingFolderReceiptMode === 'exam-only' ? 'Examination Room' : 'all');
        }
      })
      .catch((settingsLoadError) => {
        if (active) setSettingsError(settingsLoadError.message || 'Unable to load incoming-folder preferences.');
      });
    return () => { active = false; };
  }, [token]);

  useEffect(() => {
    const socket = io('/', { path: '/socket.io', auth: { token } });
    const handleIncomingChanged = () => refresh();
    socket.on('incoming:updated', handleIncomingChanged);
    socket.on('incoming:issue_flagged', handleIncomingChanged);
    return () => {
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

  return (
    <div className="mx-auto min-w-0 max-w-[1500px] space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
        <div className="flex items-center gap-3">
          <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
            <ArrowLeftRight size={44} strokeWidth={3} aria-hidden="true" />
          </span>
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
              Incoming (Examination &amp; Emergency)
            </h1>
            <p className="mt-1 text-sm font-medium text-slate-600">
              Receive and verify returned folders and patient cards from Examination Room or Emergency Room
            </p>
          </div>
        </div>
      </header>
      <section className="flex flex-wrap items-center gap-2">
        <label className="relative block w-full max-w-sm">
          <span className="sr-only">Search incoming records</span>
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
          <input type="search" value={search} onChange={(event) => updateFilter(setSearch)(event.target.value)} placeholder="Search by MRN or Student Name..." className="w-full rounded-lg border border-slate-300 py-2.5 pl-9 pr-3 text-sm outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100" />
        </label>
        <FilterPills label="Originating room" options={roomFilters} value={room} onChange={updateFilter(setRoom)} />
        <div className="ml-auto">
          <FilterPills label="Handover status" options={statusFilters} value={status} onChange={updateFilter(setStatus)} />
        </div>
      </section>

      {error && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
      {settingsError && <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{settingsError} Showing incoming folders from both rooms.</p>}
      {toast && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{toast}</p>}

      <section className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        {loading ? (
          <div className="animate-pulse space-y-3 p-5" aria-label="Loading incoming records">
            <div className="h-4 w-1/3 rounded bg-slate-200" />
            {[0, 1, 2, 3].map((item) => <div key={item} className="h-12 rounded-lg bg-slate-100" />)}
          </div>
        ) : records.length ? (
          <div className="w-full overflow-x-auto">
            <table className="w-full min-w-[1008px] table-fixed text-left text-sm">
              <thead className="border-b border-slate-200 bg-white text-sm font-bold text-slate-700">
                <tr>
                  <th scope="col" className="w-[40px] px-2 py-4 text-center align-middle text-slate-700">#</th>
                  <th scope="col" className="w-[155px] px-3 py-4 pr-4 align-middle text-slate-700">MRN</th>
                  <th scope="col" className="w-[140px] px-3 py-4 pl-3 align-middle text-slate-700">Student Name</th>
                  <th scope="col" className="w-[130px] px-3 py-4 align-middle text-slate-700">Origin Room</th>
                  <th scope="col" className="w-[130px] px-3 py-4 align-middle text-slate-700">Returned Date &amp;<br />Time</th>
                  <th scope="col" className="w-[140px] px-3 py-4 align-middle text-slate-700">Receipt Status</th>
                  <th scope="col" className="w-[250px] px-2 py-4 align-middle text-slate-700">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {records.map((record, index) => (
                  <tr key={record.id} className="h-[72px] align-middle hover:bg-slate-50/70">
                    <td className="px-3 py-3 text-center font-semibold text-slate-700">{index + 1}</td>
                    <td className="px-3 py-3 pr-4">
                      <p className="whitespace-nowrap min-w-[155px] font-extrabold text-slate-800">{record.mrn || '—'}</p>
                    </td>
                    <td className="px-3 py-3 pl-3">
                      <p className="break-words font-bold leading-5 text-slate-900">{getStudentDisplayName(record)}</p>
                    </td>
                    <td className="px-3 py-3">
                      {record.originatingRoom === 'Emergency Room' ? (
                        <span className="inline-flex items-start gap-1.5 text-sm font-extrabold leading-5 text-rose-600">
                          <Ambulance size={20} fill="currentColor" className="shrink-0 text-rose-600" aria-hidden="true" />
                          <span>Emergency Room</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-start gap-1.5 text-sm font-extrabold leading-5 text-blue-600">
                          <Stethoscope size={20} strokeWidth={2.5} className="shrink-0" aria-hidden="true" />
                          <span>Examination Room</span>
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3 text-slate-800">
                      {(() => {
                        const formatted = formatDateTime(record.returnedAt || record.clinicalCompletedAt);
                        if (formatted === '—') return formatted;
                        const parts = formatted.split(', ');
                        return (
                          <span className="block whitespace-pre-line font-bold leading-5">
                            {parts[0]}{'\n'}{parts.slice(1).join(', ')}
                          </span>
                        );
                      })()}
                    </td>
                    <td className="px-3 py-3">
                      <span className={`inline-flex whitespace-nowrap items-center gap-1.5 rounded-lg px-2 py-2 text-xs font-extrabold ${statusTone(record.handoverStatus)}`}>
                        {record.handoverStatus === 'Received & Archived' && <CheckCircle2 size={18} fill="currentColor" className="text-emerald-600" aria-hidden="true" />}
                        {record.handoverStatus === 'Discrepancy Reported' && <AlertTriangle size={18} fill="currentColor" className="text-rose-600" aria-hidden="true" />}
                        {record.handoverStatus !== 'Received & Archived' && record.handoverStatus !== 'Discrepancy Reported' && <Clock3 size={18} aria-hidden="true" />}
                        {statusLabel(record.handoverStatus)}
                      </span>
                      {record.handoverIssueNote && <p className="mt-1 max-w-48 text-xs text-rose-700">{record.handoverIssueNote}</p>}
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex flex-nowrap items-center gap-1 whitespace-nowrap">
                        <button type="button" onClick={() => openFolderCard(record)} className="inline-flex shrink-0 whitespace-nowrap items-center gap-1 rounded-md border border-blue-200 bg-blue-100 px-1.5 py-1.5 text-[11px] font-bold text-blue-700 hover:bg-blue-200"><Eye size={14} fill="currentColor" aria-hidden="true" /> View</button>
                        {record.handoverStatus !== 'Received & Archived' && (
                          <button type="button" onClick={() => void confirmRecord(record)} disabled={savingVisitId === record.visitId} className="inline-flex shrink-0 whitespace-nowrap items-center gap-1 rounded-md bg-emerald-600 px-1.5 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-700 disabled:opacity-50"><CheckCircle2 size={14} fill="currentColor" aria-hidden="true" /> {savingVisitId === record.visitId ? 'Saving…' : 'Confirm Folder Received'}</button>
                        )}
                        {record.handoverStatus !== 'Received & Archived' && (
                          <button type="button" onClick={() => setIssueRecord(record)} className="inline-flex shrink-0 whitespace-nowrap items-center gap-1 rounded-md bg-rose-500 px-1.5 py-1.5 text-[11px] font-bold text-white hover:bg-rose-600"><AlertTriangle size={14} fill="currentColor" aria-hidden="true" /> Flag</button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="border-t border-slate-200 px-4 py-3 text-sm font-medium text-slate-700">
              Showing {records.length ? `1 – ${records.length}` : '0'} of {records.length} returned folders
            </p>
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

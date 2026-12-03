import { useCallback, useEffect, useMemo, useState } from 'react';
import { io } from 'socket.io-client';
import {
  AlertCircle,
  CheckCircle2,
  Clock3,
  MessageSquareText,
  Plus,
  RefreshCw,
  Search,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useAuth } from '../../components/context/AuthContext.jsx';
import CardRoomFeedbackCreateModal from './CardRoomFeedbackCreateModal.jsx';
import CardRoomFeedbackReplyModal from './CardRoomFeedbackReplyModal.jsx';
import {
  createCardRoomFeedbackItem,
  fetchCardRoomFeedbacks,
  updateCardRoomFeedbackItem,
} from '../../services/cardRoomFeedbackApi.js';

const pageSize = 50;
const statusFilters = [
  { value: 'all', label: 'All' },
  { value: 'Open', label: 'Open' },
  { value: 'In Review', label: 'In Review' },
  { value: 'Resolved', label: 'Resolved' },
];
const units = [
  'Examination Room',
  'Emergency Room',
  'Card Room',
  'Clinic Head',
  'Laboratory',
  'Dispensary',
  'Other',
];
const categories = [
  'Missing / Delayed Folder',
  'Patient Card / Diagnosis',
  'Queue / Routing',
  'General / Operational',
];

const errorMessage = (error) =>
  error.response?.data?.message || error.message || 'Unable to load Card Room feedback.';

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

const statusStyle = (status) => {
  if (status === 'Resolved') return 'bg-emerald-50 text-emerald-800';
  if (status === 'In Review') return 'bg-blue-50 text-blue-800';
  return 'bg-amber-50 text-amber-800';
};

function FeedbackSkeleton() {
  return (
    <div role="status" aria-label="Loading feedback" className="animate-pulse divide-y divide-slate-100">
      {[0, 1, 2, 3].map((row) => (
        <div key={row} className="space-y-3 px-4 py-5">
          <div className="h-4 w-1/3 rounded bg-slate-100" />
          <div className="h-4 w-4/5 rounded bg-slate-100" />
          <div className="h-3 w-1/2 rounded bg-slate-100" />
        </div>
      ))}
    </div>
  );
}

function StatusPills({ value, onChange }) {
  return (
    <div className="flex flex-wrap gap-1.5" aria-label="Filter feedback by status">
      {statusFilters.map((filter) => (
        <button
          type="button"
          key={filter.value}
          aria-pressed={value === filter.value}
          onClick={() => onChange(filter.value)}
          className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
            value === filter.value
              ? 'bg-teal-700 text-white'
              : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
          }`}
        >
          {filter.label}
        </button>
      ))}
    </div>
  );
}

function SummaryCard({ label, value, icon: Icon, tone }) {
  return (
    <article className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs font-semibold text-slate-500">{label}</p>
        <span className={`rounded-lg p-2 ${tone}`}><Icon size={16} aria-hidden="true" /></span>
      </div>
      <p className="mt-2 text-2xl font-bold tracking-tight text-slate-900">{value}</p>
    </article>
  );
}

export default function CardRoomFeedbackPage() {
  const { token } = useAuth();
  const [records, setRecords] = useState([]);
  const [summary, setSummary] = useState({ openCount: 0, inReviewCount: 0, resolvedCount: 0, urgentOpenCount: 0 });
  const [pagination, setPagination] = useState({ page: 1, pages: 0, total: 0 });
  const [status, setStatus] = useState('all');
  const [unit, setUnit] = useState('all');
  const [category, setCategory] = useState('all');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [refreshKey, setRefreshKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [socketConnected, setSocketConnected] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [replyRecord, setReplyRecord] = useState(null);
  const [saving, setSaving] = useState(false);

  const filters = useMemo(() => ({
    status,
    unit,
    category,
    search,
    page,
    limit: pageSize,
  }), [category, page, search, status, unit]);

  const refresh = useCallback(() => {
    setLoading(true);
    setError('');
    setRefreshKey((current) => current + 1);
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const nextSearch = searchInput.trim();
      if (nextSearch !== search) {
        setSearch(nextSearch);
        setPage(1);
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [search, searchInput]);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    fetchCardRoomFeedbacks(token, filters, controller.signal)
      .then((result) => {
        if (!active) return;
        setRecords(Array.isArray(result?.records) ? result.records : []);
        setSummary(result?.summary || { openCount: 0, inReviewCount: 0, resolvedCount: 0, urgentOpenCount: 0 });
        setPagination(result?.pagination || { page: 1, pages: 0, total: 0 });
        setError('');
      })
      .catch((loadError) => {
        if (active && !controller.signal.aborted) setError(errorMessage(loadError));
      })
      .finally(() => {
        if (active && !controller.signal.aborted) setLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [filters, refreshKey, token]);

  useEffect(() => {
    if (!token) return undefined;
    const socket = io('/', { path: '/socket.io', auth: { token } });
    const handleConnected = () => setSocketConnected(true);
    const handleDisconnected = () => setSocketConnected(false);
    const handleChanged = () => refresh();
    socket.on('connect', handleConnected);
    socket.on('disconnect', handleDisconnected);
    socket.on('feedback:created', handleChanged);
    socket.on('feedback:updated', handleChanged);
    socket.on('incoming:issue_flagged', handleChanged);
    return () => {
      socket.off('connect', handleConnected);
      socket.off('disconnect', handleDisconnected);
      socket.off('feedback:created', handleChanged);
      socket.off('feedback:updated', handleChanged);
      socket.off('incoming:issue_flagged', handleChanged);
      socket.disconnect();
    };
  }, [refresh, token]);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(() => setToast(''), 3500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const handleCreate = async (feedback) => {
    setSaving(true);
    try {
      await createCardRoomFeedbackItem(token, feedback);
      setCreateOpen(false);
      setToast('Feedback submitted.');
      refresh();
    } catch (submitError) {
      throw new Error(errorMessage(submitError));
    } finally {
      setSaving(false);
    }
  };

  const handleReply = async (record, updates) => {
    setSaving(true);
    try {
      await updateCardRoomFeedbackItem(token, record.id, updates);
      setReplyRecord(null);
      setToast(updates.status === 'Resolved' ? 'Feedback resolved.' : 'Response saved.');
      refresh();
    } catch (submitError) {
      throw new Error(errorMessage(submitError));
    } finally {
      setSaving(false);
    }
  };

  const updateFilter = (setter) => (value) => {
    setter(value);
    setPage(1);
  };

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-teal-700">MAU Clinic · Card Room</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">Card Room Feedback</h1>
          <p className="mt-1 text-sm text-slate-500">Track folder, patient-card, routing, and operational follow-up between clinic units.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${socketConnected ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>
            {socketConnected ? <Wifi size={14} /> : <WifiOff size={14} />}
            {socketConnected ? 'Live' : 'Offline'}
          </span>
          <button type="button" onClick={refresh} disabled={loading} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60">
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} aria-hidden="true" />
            Refresh
          </button>
          <button type="button" onClick={() => setCreateOpen(true)} className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-3.5 py-2 text-sm font-semibold text-white hover:bg-teal-800">
            <Plus size={16} aria-hidden="true" />
            New Feedback
          </button>
        </div>
      </header>

      <section aria-label="Feedback summary" className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <SummaryCard label="Open Issues" value={summary.openCount} icon={AlertCircle} tone="bg-amber-50 text-amber-700" />
        <SummaryCard label="In Review" value={summary.inReviewCount} icon={Clock3} tone="bg-blue-50 text-blue-700" />
        <SummaryCard label="Resolved" value={summary.resolvedCount} icon={CheckCircle2} tone="bg-emerald-50 text-emerald-700" />
        <SummaryCard label="Urgent Open" value={summary.urgentOpenCount} icon={MessageSquareText} tone="bg-rose-50 text-rose-700" />
      </section>

      <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <StatusPills value={status} onChange={updateFilter(setStatus)} />
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-[minmax(15rem,1fr)_13rem_17rem]">
          <label className="relative block">
            <span className="sr-only">Search feedback</span>
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
            <input value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder="Search message, response, student ref…" className="w-full rounded-lg border border-slate-300 py-2.5 pl-9 pr-3 text-sm outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100" />
          </label>
          <label>
            <span className="sr-only">Filter by unit</span>
            <select value={unit} onChange={(event) => updateFilter(setUnit)(event.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-700 outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100">
              <option value="all">All units</option>
              {units.map((option) => <option key={option}>{option}</option>)}
            </select>
          </label>
          <label>
            <span className="sr-only">Filter by category</span>
            <select value={category} onChange={(event) => updateFilter(setCategory)(event.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-700 outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100">
              <option value="all">All categories</option>
              {categories.map((option) => <option key={option}>{option}</option>)}
            </select>
          </label>
        </div>
      </section>

      {error && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
          <span>{error}</span>
          <button type="button" onClick={refresh} className="font-semibold underline">Try again</button>
        </div>
      )}

      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-900">Feedback register</h2>
          <span className="text-xs text-slate-500">{pagination.total} item{pagination.total === 1 ? '' : 's'}</span>
        </div>
        {loading ? <FeedbackSkeleton /> : error ? (
          <div className="px-5 py-12 text-center text-sm text-slate-500">The feedback list could not be loaded.</div>
        ) : records.length === 0 ? (
          <div className="px-5 py-14 text-center">
            <MessageSquareText size={28} className="mx-auto text-slate-300" aria-hidden="true" />
            <h3 className="mt-3 text-sm font-semibold text-slate-800">No feedback found</h3>
            <p className="mt-1 text-sm text-slate-500">Try another filter or record a new clinic issue.</p>
            <button type="button" onClick={() => setCreateOpen(true)} className="mt-4 rounded-lg bg-teal-700 px-3 py-2 text-sm font-semibold text-white hover:bg-teal-800">New Feedback</button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Unit flow</th>
                  <th className="px-4 py-3">Category / Priority</th>
                  <th className="px-4 py-3">Student / Queue ref</th>
                  <th className="px-4 py-3">Message / Response</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Created</th>
                  <th className="px-4 py-3"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {records.map((record) => (
                  <tr key={record.id} className="align-top hover:bg-slate-50/70">
                    <td className="px-4 py-4">
                      <p className="font-semibold text-slate-800">{record.sender_unit} <span className="text-slate-400">→</span></p>
                      <p className="text-slate-600">{record.target_unit}</p>
                    </td>
                    <td className="px-4 py-4">
                      <p className="max-w-48 text-slate-700">{record.category}</p>
                      <span className={`mt-1.5 inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${record.priority === 'Urgent' ? 'bg-rose-50 text-rose-800' : 'bg-slate-100 text-slate-600'}`}>{record.priority}</span>
                    </td>
                    <td className="px-4 py-4 text-slate-600">{record.student_ref || '—'}</td>
                    <td className="max-w-md px-4 py-4">
                      <p className="whitespace-pre-wrap break-words text-slate-800">{record.message}</p>
                      {record.response_note && (
                        <div className="mt-2 rounded-lg border-l-2 border-teal-500 bg-teal-50/70 px-3 py-2 text-xs text-teal-950">
                          <span className="font-semibold">Response{record.resolved_by ? ` · ${record.resolved_by}` : ''}: </span>
                          {record.response_note}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-4">
                      <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${statusStyle(record.status)}`}>{record.status}</span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-4 text-xs text-slate-500">{formatDate(record.created_at)}</td>
                    <td className="px-4 py-4">
                      {record.status !== 'Resolved' && (
                        <button type="button" onClick={() => setReplyRecord(record)} className="whitespace-nowrap rounded-lg border border-teal-200 bg-white px-3 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-50">Respond / Resolve</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {!loading && pagination.pages > 1 && (
          <footer className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-xs text-slate-600">
            <span>Page {pagination.page} of {pagination.pages}</span>
            <div className="flex gap-2">
              <button type="button" onClick={() => setPage((current) => Math.max(1, current - 1))} disabled={page <= 1} className="rounded-md border border-slate-300 px-3 py-1.5 font-semibold disabled:opacity-40">Previous</button>
              <button type="button" onClick={() => setPage((current) => Math.min(pagination.pages, current + 1))} disabled={page >= pagination.pages} className="rounded-md border border-slate-300 px-3 py-1.5 font-semibold disabled:opacity-40">Next</button>
            </div>
          </footer>
        )}
      </section>

      {toast && <div role="status" className="fixed bottom-5 right-5 z-40 rounded-xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white shadow-xl">{toast}</div>}
      {createOpen && (
        <CardRoomFeedbackCreateModal onClose={() => setCreateOpen(false)} onSubmit={handleCreate} saving={saving} />
      )}
      {replyRecord && (
        <CardRoomFeedbackReplyModal record={replyRecord} onClose={() => setReplyRecord(null)} onSubmit={handleReply} saving={saving} />
      )}
    </div>
  );
}

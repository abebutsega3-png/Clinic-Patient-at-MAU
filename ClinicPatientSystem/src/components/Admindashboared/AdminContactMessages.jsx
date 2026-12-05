import { useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Eye,
  Mail,
  MessageSquareText,
  Phone,
  RefreshCw,
  Search,
  UserRound,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';

const statuses = ['NEW', 'READ', 'IN_PROGRESS', 'RESOLVED'];
const initialPagination = { page: 1, limit: 20, total: 0, totalPages: 0 };
const statusStyles = {
  NEW: 'bg-blue-50 text-blue-700',
  READ: 'bg-slate-100 text-slate-700',
  IN_PROGRESS: 'bg-amber-50 text-amber-800',
  RESOLVED: 'bg-emerald-50 text-emerald-700',
};

const userIsAdmin = (user) => [
  user?.activeRole,
  user?.role,
  ...(Array.isArray(user?.roles) ? user.roles : []),
].some((role) => typeof role === 'string' && role.toLowerCase() === 'admin');

const formatDate = (value) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
};

function StatusBadge({ status }) {
  return (
    <span className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-bold ${statusStyles[status] || 'bg-slate-100 text-slate-700'}`}>
      {String(status || '').replaceAll('_', ' ')}
    </span>
  );
}

export default function AdminContactMessages() {
  const { token, user } = useAuth();
  const isAdmin = userIsAdmin(user);
  const [messages, setMessages] = useState([]);
  const [pagination, setPagination] = useState(initialPagination);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [selectedMessage, setSelectedMessage] = useState(null);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [statusSaving, setStatusSaving] = useState(false);
  const [error, setError] = useState('');
  const [detailError, setDetailError] = useState('');
  const [statusError, setStatusError] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 250);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    setPagination((current) => ({ ...current, page: 1 }));
  }, [debouncedSearch, statusFilter]);

  useEffect(() => {
    if (!isAdmin || !token) return undefined;
    const controller = new AbortController();

    const loadMessages = async () => {
      setLoading(true);
      setError('');
      const params = new URLSearchParams({
        page: String(pagination.page),
        limit: String(pagination.limit),
      });
      if (statusFilter) params.set('status', statusFilter);
      if (debouncedSearch) params.set('search', debouncedSearch);

      try {
        const response = await fetch(`/api/contact?${params.toString()}`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });
        const result = await response.json().catch(() => null);
        if (!response.ok || !result?.success || !result?.data) {
          throw new Error(result?.message || `Unable to load messages (HTTP ${response.status}).`);
        }
        setMessages(Array.isArray(result.data.messages) ? result.data.messages : []);
        setPagination((current) => ({
          ...current,
          ...(result.data.pagination || {}),
        }));
      } catch (loadError) {
        if (loadError.name !== 'AbortError') {
          setError(loadError.message || 'Unable to load contact messages.');
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };

    void loadMessages();
    return () => controller.abort();
  }, [debouncedSearch, isAdmin, pagination.limit, pagination.page, refreshKey, statusFilter, token]);

  useEffect(() => {
    if (!selectedId || !token || !isAdmin) {
      setSelectedMessage(null);
      setDetailError('');
      return undefined;
    }

    const controller = new AbortController();
    const loadMessageDetails = async () => {
      setDetailLoading(true);
      setDetailError('');
      try {
        const response = await fetch(`/api/contact/${encodeURIComponent(selectedId)}`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });
        const result = await response.json().catch(() => null);
        if (!response.ok || !result?.success || !result?.data?.message) {
          throw new Error(result?.message || `Unable to load message details (HTTP ${response.status}).`);
        }
        setSelectedMessage(result.data.message);
      } catch (loadError) {
        if (loadError.name !== 'AbortError') {
          setDetailError(loadError.message || 'Unable to load message details.');
        }
      } finally {
        if (!controller.signal.aborted) setDetailLoading(false);
      }
    };

    void loadMessageDetails();
    return () => controller.abort();
  }, [isAdmin, selectedId, token]);

  const updateStatus = async (event) => {
    const status = event.target.value;
    if (!selectedId || !statuses.includes(status)) return;

    setStatusSaving(true);
    setStatusError('');
    try {
      const response = await fetch(`/api/contact/${encodeURIComponent(selectedId)}/status`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ status }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.success || !result?.data?.message) {
        throw new Error(result?.message || `Unable to update status (HTTP ${response.status}).`);
      }
      setSelectedMessage(result.data.message);
      setMessages((current) => current.map((message) => (
        message.id === result.data.message.id
          ? { ...message, status: result.data.message.status, updatedAt: result.data.message.updatedAt }
          : message
      )));
    } catch (updateError) {
      setStatusError(updateError.message || 'Unable to update the message status.');
    } finally {
      setStatusSaving(false);
    }
  };

  if (!token || !isAdmin) return <Navigate to="/login" replace />;

  const pageCount = Math.max(1, pagination.totalPages || 0);

  return (
    <div className="min-h-screen bg-slate-50 p-4 sm:p-6 lg:p-8">
      <div className="mx-auto max-w-[1500px] space-y-5">
        <header className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-slate-200 bg-white px-4 py-4 shadow-sm sm:px-5">
          <div className="flex items-start gap-3">
            <span className="rounded-lg bg-teal-50 p-2 text-teal-700">
              <MessageSquareText size={20} aria-hidden="true" />
            </span>
            <div>
              <h1 className="text-lg font-bold text-slate-900 sm:text-xl">Contact Messages</h1>
              <p className="mt-1 text-sm text-slate-500">Review enquiries submitted through the public clinic website.</p>
            </div>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={() => setRefreshKey((current) => current + 1)}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} aria-hidden="true" />
            Refresh
          </button>
        </header>

        {error && (
          <div role="alert" className="flex items-start gap-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
            <AlertTriangle size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        <section aria-label="Contact message filters" className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-white p-4 sm:flex-row sm:items-end">
          <label className="min-w-0 flex-1 text-sm font-medium text-slate-700">
            Search name, email, or subject
            <span className="mt-1.5 flex items-center gap-2 rounded-md border border-slate-300 px-3">
              <Search size={16} className="shrink-0 text-slate-400" aria-hidden="true" />
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                maxLength={120}
                className="w-full border-0 py-2.5 text-sm outline-none"
                placeholder="Search messages"
              />
            </span>
          </label>
          <label className="text-sm font-medium text-slate-700">
            Status
            <select
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value)}
              className="mt-1.5 block min-w-44 rounded-md border border-slate-300 bg-white px-3 py-2.5 text-sm"
            >
              <option value="">All statuses</option>
              {statuses.map((status) => <option key={status} value={status}>{status.replaceAll('_', ' ')}</option>)}
            </select>
          </label>
        </section>

        <section aria-label="Contact message list" className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th scope="col" className="px-4 py-3 font-semibold">Sender</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Subject</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Status</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Received</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr><td colSpan="5" className="px-4 py-10 text-center text-slate-500">Loading contact messages…</td></tr>
                ) : messages.length ? messages.map((message) => (
                  <tr key={message.id} className={selectedId === message.id ? 'bg-blue-50/60' : 'hover:bg-slate-50'}>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-800">{message.fullName}</p>
                      <p className="mt-0.5 text-xs text-slate-500">{message.email}</p>
                    </td>
                    <td className="max-w-xs truncate px-4 py-3 text-slate-700">{message.subject}</td>
                    <td className="px-4 py-3"><StatusBadge status={message.status} /></td>
                    <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-500">{formatDate(message.createdAt)}</td>
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => setSelectedId(message.id)}
                        aria-label={`View message from ${message.fullName}: ${message.subject}`}
                        className="inline-flex items-center gap-1.5 font-semibold text-teal-700 hover:text-teal-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-700"
                      >
                        <Eye size={15} aria-hidden="true" />
                        View
                      </button>
                    </td>
                  </tr>
                )) : (
                  <tr>
                    <td colSpan="5" className="px-4 py-10 text-center text-sm text-slate-500">
                      {error ? 'Messages could not be loaded.' : 'No contact messages match these filters.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-4 py-3 text-sm text-slate-600">
            <p>{pagination.total} message{pagination.total === 1 ? '' : 's'} · Page {pagination.page} of {pageCount}</p>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={loading || pagination.page <= 1}
                onClick={() => setPagination((current) => ({ ...current, page: current.page - 1 }))}
                className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-3 py-2 text-xs font-semibold hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ChevronLeft size={14} aria-hidden="true" /> Previous
              </button>
              <button
                type="button"
                disabled={loading || pagination.page >= pageCount}
                onClick={() => setPagination((current) => ({ ...current, page: current.page + 1 }))}
                className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-3 py-2 text-xs font-semibold hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Next <ChevronRight size={14} aria-hidden="true" />
              </button>
            </div>
          </div>
        </section>

        {selectedId && (
          <section aria-labelledby="selected-message-title" className="rounded-lg border border-slate-200 bg-white shadow-sm">
            <header className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 px-4 py-4 sm:px-5">
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-teal-700">Message details</p>
                <h2 id="selected-message-title" className="mt-1 text-lg font-bold text-slate-900">
                  {detailLoading ? 'Loading message…' : selectedMessage?.subject || 'Contact message'}
                </h2>
              </div>
              {selectedMessage && <StatusBadge status={selectedMessage.status} />}
            </header>
            <div className="grid gap-6 p-4 sm:p-5 lg:grid-cols-[minmax(0,1fr)_220px]">
              {detailError ? (
                <p role="alert" className="text-sm text-rose-700">{detailError}</p>
              ) : detailLoading ? (
                <p role="status" className="text-sm text-slate-500">Loading message details…</p>
              ) : selectedMessage ? (
                <>
                  <div>
                    <dl className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
                      <div>
                        <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Full Name</dt>
                        <dd className="mt-1 flex items-center gap-2 text-sm text-slate-800">
                          <UserRound size={15} className="text-slate-400" aria-hidden="true" />
                          {selectedMessage.fullName}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Email</dt>
                        <dd className="mt-1 flex items-center gap-2 text-sm text-slate-800">
                          <Mail size={15} className="text-slate-400" aria-hidden="true" />
                          <a href={`mailto:${selectedMessage.email}`} className="break-all text-teal-700 hover:underline">{selectedMessage.email}</a>
                        </dd>
                      </div>
                      {selectedMessage.studentId && (
                        <div>
                          <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Student ID</dt>
                          <dd className="mt-1 text-sm text-slate-800">{selectedMessage.studentId}</dd>
                        </div>
                      )}
                      {selectedMessage.phone && (
                        <div>
                          <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Phone</dt>
                          <dd className="mt-1 flex items-center gap-2 text-sm text-slate-800">
                            <Phone size={15} className="text-slate-400" aria-hidden="true" />
                            <a href={`tel:${selectedMessage.phone.replace(/[^\d+]/g, '')}`} className="text-teal-700 hover:underline">{selectedMessage.phone}</a>
                          </dd>
                        </div>
                      )}
                      <div>
                        <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Received</dt>
                        <dd className="mt-1 text-sm text-slate-800">{formatDate(selectedMessage.createdAt)}</dd>
                      </div>
                    </dl>
                    <div className="mt-6 border-t border-slate-100 pt-5">
                      <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Message</h3>
                      <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-7 text-slate-700">{selectedMessage.message}</p>
                    </div>
                  </div>
                  <div className="border-t border-slate-100 pt-5 lg:border-l lg:border-t-0 lg:pl-5 lg:pt-0">
                    <label className="block text-sm font-semibold text-slate-700">
                      Update status
                      <select
                        value={selectedMessage.status}
                        onChange={updateStatus}
                        disabled={statusSaving}
                        className="mt-2 block w-full rounded-md border border-slate-300 bg-white px-3 py-2.5 text-sm disabled:opacity-60"
                      >
                        {statuses.map((status) => <option key={status} value={status}>{status.replaceAll('_', ' ')}</option>)}
                      </select>
                    </label>
                    {statusSaving && <p role="status" className="mt-2 text-xs text-slate-500">Saving status…</p>}
                    {statusError && <p role="alert" className="mt-2 text-xs text-rose-700">{statusError}</p>}
                  </div>
                </>
              ) : null}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}

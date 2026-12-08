import { useCallback, useEffect, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { io } from 'socket.io-client';
import {
  ArrowLeft,
  CheckCircle2,
  ClipboardList,
  Clock3,
  LoaderCircle,
  PhoneCall,
  RefreshCw,
  Syringe,
} from 'lucide-react';
import { useAuth } from '../components/context/AuthContext.jsx';

const formatDateTime = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
};

const statusStyles = {
  waiting: 'bg-amber-50 text-amber-800 ring-amber-200',
  called: 'bg-sky-50 text-sky-800 ring-sky-200',
  in_progress: 'bg-teal-50 text-teal-800 ring-teal-200',
  completed: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
};

export default function InjectionDressingRoom() {
  const { user, token, loading: authLoading, expireSession } = useAuth();
  const navigate = useNavigate();
  const [queue, setQueue] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');
  const [completionNotes, setCompletionNotes] = useState({});

  const request = useCallback(async (path, options = {}) => {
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

  const loadQueue = useCallback(async () => {
    try {
      const entries = await request('/injection-dressing/queue');
      setQueue(Array.isArray(entries) ? entries : []);
      setError('');
    } catch (loadError) {
      setError(loadError.message || 'Unable to load the Injection & Dressing queue.');
    } finally {
      setLoading(false);
    }
  }, [request]);

  useEffect(() => {
    if (!token) return undefined;
    void Promise.resolve().then(loadQueue);
    const socket = io({ auth: { token } });
    socket.on('clinic:queue-updated', loadQueue);
    socket.on('treatment:order-created', loadQueue);
    socket.on('treatment:order-updated', loadQueue);
    return () => {
      socket.off('clinic:queue-updated', loadQueue);
      socket.off('treatment:order-created', loadQueue);
      socket.off('treatment:order-updated', loadQueue);
      socket.disconnect();
    };
  }, [loadQueue, token]);

  const updateQueue = async (entry, action) => {
    setBusyId(entry.id);
    setError('');
    try {
      await request(`/injection-dressing/queue/${encodeURIComponent(entry.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          action,
          completionNotes: completionNotes[entry.id] || '',
        }),
      });
      await loadQueue();
    } catch (updateError) {
      setError(updateError.message || 'Unable to update this queue entry.');
    } finally {
      setBusyId('');
    }
  };

  if (authLoading) {
    return (
      <div className="grid min-h-screen place-items-center bg-slate-50">
        <LoaderCircle className="animate-spin text-teal-700" size={30} aria-label="Loading" />
      </div>
    );
  }
  if (!user || !token) {
    return <Navigate to="/login" replace />;
  }
  if (user.mustChangePassword) {
    return <Navigate to="/change-password" replace />;
  }

  return (
    <div className="min-h-screen bg-slate-100">
      <header className="bg-[#081b33] text-white shadow-lg">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="grid h-11 w-11 place-items-center rounded-xl bg-teal-600">
              <Syringe size={22} aria-hidden="true" />
            </div>
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-teal-300">MAU Student Clinic</p>
              <h1 className="text-lg font-black sm:text-xl">Injection &amp; Dressing Room</h1>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => navigate('/examination-room')}
              className="inline-flex items-center gap-2 rounded-lg border border-white/20 px-3 py-2 text-xs font-bold text-white hover:bg-white/10"
            >
              <ArrowLeft size={15} aria-hidden="true" />
              <span className="hidden sm:inline">Examination Room</span>
            </button>
            <button
              type="button"
              onClick={() => void loadQueue()}
              disabled={loading}
              aria-label="Refresh queue"
              className="rounded-lg border border-white/20 p-2 text-white hover:bg-white/10 disabled:opacity-50"
            >
              <RefreshCw size={16} className={loading ? 'animate-spin' : ''} aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-5 px-4 py-6 sm:px-6">
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div>
            <h2 className="text-sm font-black text-slate-900">Today&apos;s service queue</h2>
            <p className="mt-1 text-xs text-slate-500">Orders sent from Examination Room appear here automatically.</p>
          </div>
          <span className="inline-flex items-center gap-2 rounded-full bg-teal-50 px-3 py-1.5 text-xs font-extrabold text-teal-800">
            <ClipboardList size={14} aria-hidden="true" />
            {queue.filter((entry) => entry.status !== 'completed').length} active
          </span>
        </section>

        {error && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
            <span>{error}</span>
            <button type="button" onClick={() => void loadQueue()} className="font-bold underline">Try again</button>
          </div>
        )}

        {loading && !queue.length ? (
          <div className="rounded-xl border border-slate-200 bg-white py-16 text-center text-sm font-semibold text-slate-500">
            Loading Injection &amp; Dressing queue…
          </div>
        ) : error && !queue.length ? (
          <div className="rounded-xl border border-slate-200 bg-white py-10 text-center text-sm font-semibold text-slate-600">
            The queue could not be loaded, so no queue status is being shown.
          </div>
        ) : !queue.length ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white py-16 text-center">
            <Syringe className="mx-auto text-slate-300" size={36} aria-hidden="true" />
            <p className="mt-3 text-sm font-bold text-slate-700">No Injection &amp; Dressing orders today</p>
            <p className="mt-1 text-xs text-slate-500">Newly routed orders will show in this queue.</p>
          </div>
        ) : (
          <div className="space-y-4">
            {queue.map((entry) => {
              const busy = busyId === entry.id;
              const nextAction = entry.status === 'waiting'
                ? { value: 'call', label: 'Call Patient', Icon: PhoneCall }
                : entry.status === 'called'
                  ? { value: 'start', label: 'Start Service', Icon: Syringe }
                  : entry.status === 'in_progress'
                    ? { value: 'complete', label: 'Complete Service', Icon: CheckCircle2 }
                    : null;
              return (
                <article key={entry.id} className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
                  <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-slate-50 px-4 py-3 sm:px-5">
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="rounded-lg bg-[#081b33] px-3 py-1.5 text-sm font-black tracking-wide text-white">{entry.queueNumber || '—'}</span>
                      <div>
                        <h3 className="text-sm font-black text-slate-900">{entry.patient?.fullName || 'Patient'}</h3>
                        <p className="text-[11px] text-slate-500">
                          MRN {entry.patient?.medicalRecordNumber || '—'}
                          {entry.patient?.studentId ? ` · ID ${entry.patient.studentId}` : ''}
                        </p>
                      </div>
                    </div>
                    <span className={`rounded-full px-3 py-1 text-[10px] font-black uppercase ring-1 ${statusStyles[entry.status] || 'bg-slate-100 text-slate-700 ring-slate-200'}`}>
                      {String(entry.status || 'waiting').replace('_', ' ')}
                    </span>
                  </header>

                  <div className="space-y-4 p-4 sm:p-5">
                    <div className="flex items-center gap-2 text-[11px] font-semibold text-slate-500">
                      <Clock3 size={14} aria-hidden="true" />
                      Arrived {formatDateTime(entry.arrivedAt)}
                    </div>
                    <div className="space-y-2">
                      {entry.orders?.map((order) => (
                        <div key={order.id} className="rounded-lg border border-slate-200 p-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-xs font-black text-slate-900">{order.type}: {order.description}</p>
                            <span className="text-[10px] font-bold uppercase text-teal-700">{order.status || 'Pending'}</span>
                          </div>
                          {(order.dose || order.site) && (
                            <p className="mt-1 text-xs text-slate-600">
                              {[order.dose && `Dose: ${order.dose}`, order.site && `Site: ${order.site}`].filter(Boolean).join(' · ')}
                            </p>
                          )}
                          {order.instructions && <p className="mt-1 whitespace-pre-wrap text-xs text-slate-600">{order.instructions}</p>}
                          {order.completionNotes && <p className="mt-2 border-t border-slate-100 pt-2 text-xs text-slate-600">Completed: {order.completionNotes}</p>}
                        </div>
                      ))}
                    </div>

                    {entry.status === 'in_progress' && (
                      <label className="block text-xs font-bold text-slate-700">
                        Completion notes
                        <textarea
                          rows={2}
                          value={completionNotes[entry.id] || ''}
                          onChange={(event) => setCompletionNotes((current) => ({ ...current, [entry.id]: event.target.value }))}
                          maxLength={1000}
                          className="mt-1 w-full resize-y rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
                          placeholder="Record the service performed or any relevant outcome"
                        />
                      </label>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
                      <span className="text-[10px] font-semibold text-slate-500">Priority: {entry.priority || 'Normal'}</span>
                      {nextAction ? (
                        <button
                          type="button"
                          onClick={() => void updateQueue(entry, nextAction.value)}
                          disabled={busy}
                          className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-xs font-black text-white transition hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          {busy ? <LoaderCircle size={15} className="animate-spin" /> : <nextAction.Icon size={15} />}
                          {busy ? 'Saving…' : nextAction.label}
                        </button>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700">
                          <CheckCircle2 size={15} aria-hidden="true" /> Service completed
                        </span>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}

import { useEffect, useState } from 'react';
import { Activity, CalendarDays, Clock3, RefreshCw, Wifi, WifiOff } from 'lucide-react';
import { io } from 'socket.io-client';
import { useAuth } from '../../components/context/AuthContext.jsx';
import { CardRoomAttendanceActions } from './CardRoomAttendanceModal.jsx';
import { fetchMyCardRoomAttendance } from '../../services/cardRoomAttendanceApi.js';

const formatTime = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '—'
    : new Intl.DateTimeFormat('en', {
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'Africa/Addis_Ababa',
      }).format(date);
};

const statusClass = (status) => {
  if (status === 'Present') return 'bg-emerald-50 text-emerald-700';
  if (status === 'Absent') return 'bg-rose-50 text-rose-700';
  return 'bg-slate-100 text-slate-600';
};

export default function CardRoomAttendancePage() {
  const { token } = useAuth();
  const [today, setToday] = useState(null);
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [socketConnected, setSocketConnected] = useState(false);
  const [socketError, setSocketError] = useState('');

  useEffect(() => {
    if (!token) return undefined;
    let active = true;
    let controller;
    let requestId = 0;

    const loadAttendance = async (showLoader = false) => {
      requestId += 1;
      const currentRequestId = requestId;
      controller?.abort();
      const requestController = new AbortController();
      controller = requestController;
      if (showLoader && active) setLoading(true);
      try {
        const result = await fetchMyCardRoomAttendance(token, requestController.signal);
        if (active && currentRequestId === requestId) {
          setToday(result.today);
          setHistory(result.history);
          setError('');
        }
      } catch (loadError) {
        if (active && currentRequestId === requestId && !requestController.signal.aborted) {
          setError(loadError.response?.data?.message || loadError.message || 'Unable to load attendance.');
        }
      } finally {
        if (active && currentRequestId === requestId) setLoading(false);
      }
    };

    const socket = io('/', { path: '/socket.io' });
    socket.on('connect', () => {
      if (active) {
        setSocketConnected(true);
        setSocketError('');
      }
    });
    socket.on('disconnect', () => {
      if (active) setSocketConnected(false);
    });
    socket.on('connect_error', (connectError) => {
      if (active) {
        setSocketConnected(false);
        setSocketError(connectError.message || 'Live updates are unavailable.');
      }
    });
    socket.on('cardRoomAttendance:updated', () => void loadAttendance());
    void loadAttendance(true);

    return () => {
      active = false;
      controller?.abort();
      socket.disconnect();
    };
  }, [token]);

  const handleAttendanceUpdated = (record) => {
    setToday(record);
    setHistory((current) => [
      record,
      ...current.filter((item) => item.attendance_date !== record.attendance_date),
    ].sort((a, b) => b.attendance_date.localeCompare(a.attendance_date)));
    setError('');
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-indigo-600">Card Room Staff</p>
          <h1 className="mt-1 text-2xl font-bold text-slate-900 sm:text-3xl">My Attendance</h1>
          <p className="mt-1 text-sm text-slate-500">Record your daily attendance and review your recent history.</p>
        </div>
        <div className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-semibold ${socketConnected ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
          {socketConnected
            ? <Wifi size={14} aria-hidden="true" />
            : <WifiOff size={14} aria-hidden="true" />}
          {socketConnected ? 'Live updates connected' : 'Live updates disconnected'}
        </div>
      </header>

      {socketError && (
        <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          Attendance is still available, but live updates could not connect: {socketError}
        </p>
      )}
      {error && (
        <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
          {error}
        </p>
      )}

      <section className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(18rem,0.8fr)]">
        <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-3">
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700">
                <CalendarDays size={21} aria-hidden="true" />
              </span>
              <div>
                <h2 className="font-bold text-slate-900">Today</h2>
                <p className="text-xs text-slate-500">One attendance record per day</p>
              </div>
            </div>
            <span className={`rounded-full px-3 py-1 text-xs font-bold ${statusClass(today?.status)}`}>
              {loading ? 'Loading…' : today?.status || 'Not Marked Today'}
            </span>
          </div>

          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl bg-slate-50 p-4">
              <p className="flex items-center gap-2 text-xs font-semibold text-slate-500">
                <Activity size={14} aria-hidden="true" /> Check-In
              </p>
              <p className="mt-2 text-lg font-bold text-slate-900">{formatTime(today?.check_in_at)}</p>
            </div>
            <div className="rounded-xl bg-slate-50 p-4">
              <p className="flex items-center gap-2 text-xs font-semibold text-slate-500">
                <Clock3 size={14} aria-hidden="true" /> Check-Out
              </p>
              <p className="mt-2 text-lg font-bold text-slate-900">{formatTime(today?.check_out_at)}</p>
            </div>
          </div>
          {today?.absence_reason && (
            <p className="mt-3 rounded-xl border border-rose-100 bg-rose-50 p-3 text-sm text-rose-700">
              Absence reason: {today.absence_reason}
            </p>
          )}
        </article>

        <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <h2 className="mb-4 font-bold text-slate-900">Quick Actions</h2>
          <CardRoomAttendanceActions
            token={token}
            attendance={today}
            loading={loading || Boolean(error)}
            onAttendanceUpdated={handleAttendanceUpdated}
          />
        </article>
      </section>

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div>
            <h2 className="font-bold text-slate-900">Attendance History</h2>
            <p className="mt-1 text-xs text-slate-500">Your records from the last 30 days.</p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700">
            <RefreshCw size={13} aria-hidden="true" />
            Updates automatically
          </span>
        </header>
        <div className="overflow-x-auto">
          <table className="min-w-[760px] w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th scope="col" className="px-4 py-3 font-semibold">Date</th>
                <th scope="col" className="px-4 py-3 font-semibold">Unit</th>
                <th scope="col" className="px-4 py-3 font-semibold">Status</th>
                <th scope="col" className="px-4 py-3 font-semibold">Check-In</th>
                <th scope="col" className="px-4 py-3 font-semibold">Check-Out</th>
                <th scope="col" className="px-4 py-3 font-semibold">Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr><td colSpan="6" className="px-4 py-10 text-center text-slate-500">Loading attendance history…</td></tr>
              ) : history.length ? history.map((record) => (
                <tr key={record.id} className="text-slate-700">
                  <td className="whitespace-nowrap px-4 py-3 font-medium">{record.attendance_date}</td>
                  <td className="px-4 py-3">{record.unit_name}</td>
                  <td className="px-4 py-3">
                    <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${statusClass(record.status)}`}>
                      {record.status}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3">{formatTime(record.check_in_at)}</td>
                  <td className="whitespace-nowrap px-4 py-3">{formatTime(record.check_out_at)}</td>
                  <td className="max-w-xs px-4 py-3 text-slate-500">{record.absence_reason || '—'}</td>
                </tr>
              )) : (
                <tr>
                  <td colSpan="6" className="px-4 py-10 text-center text-slate-500">
                    {error ? 'Attendance history is unavailable until the request succeeds.' : 'No attendance records in the last 30 days.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

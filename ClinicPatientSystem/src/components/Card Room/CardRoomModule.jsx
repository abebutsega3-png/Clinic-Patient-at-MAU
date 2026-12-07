import { useEffect, useState } from 'react';
import { Link, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  ArrowUpRight,
  BellRing,
  CheckCircle2,
  Clock3,
  FileText,
  HeartPulse,
  Plus,
  RefreshCw,
  Search,
  Siren,
  Users,
  UserRoundCheck,
} from 'lucide-react';
import { io } from 'socket.io-client';
import CardRoomNavbar from './cardroomnavbar.jsx';
import CardRoomSidebar from './cardroomsidbar.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { fetchIncomingExamEmergencyRecords } from '../../services/incomingExamEmergencyApi.js';
import { fetchCardRoomFeedbacks } from '../../services/cardRoomFeedbackApi.js';

const readErrorMessage = async (response) => {
  const result = await response.json().catch(() => ({}));
  return result.message || `Request failed (${response.status}).`;
};

const formatDashboardTime = (value) => {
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

const statusLabel = (status) => String(status || 'Registered').replaceAll('_', ' ');

function CardRoomLayout() {
  const { user, token, logout } = useAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [incomingCount, setIncomingCount] = useState(0);
  const [feedbackCount, setFeedbackCount] = useState(0);
  const location = useLocation();
  const navigate = useNavigate();
  const activeRole = String(user?.activeRole || user?.role || '')
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ');
  const userRoles = [
    activeRole,
    user?.role,
    ...(Array.isArray(user?.roles) ? user.roles : []),
    user?.position,
    user?.department,
  ]
    .filter(Boolean)
    .map((role) => String(role).trim().toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' '));
  const hasCardRoomAccess = activeRole === 'card chief';
  const hasExaminationRoomAccess = userRoles.some((role) => (
    role.includes('examination') || role.includes('exam room') || role.includes('doctor')
  ));

  useEffect(() => {
    if (!token || !hasCardRoomAccess) return undefined;
    let active = true;
    const loadIncomingCount = async () => {
      try {
        const result = await fetchIncomingExamEmergencyRecords(token, { status: 'all' });
        if (active) setIncomingCount(Number(result?.summary?.pendingTotal) || 0);
      } catch (error) {
        if (active) console.error('Unable to load incoming Card Room badge count:', error);
      }
    };
    const loadFeedbackCount = async () => {
      try {
        const result = await fetchCardRoomFeedbacks(token, { status: 'all', page: 1, limit: 1 });
        if (active) {
          setFeedbackCount(
            (Number(result?.summary?.openCount) || 0) +
            (Number(result?.summary?.inReviewCount) || 0)
          );
        }
      } catch (error) {
        if (active) console.error('Unable to load Card Room feedback badge count:', error);
      }
    };
    void loadIncomingCount();
    void loadFeedbackCount();

    const socket = io('/', { path: '/socket.io', auth: { token } });
    const handleIncomingUpdated = (payload) => {
      if (Number.isFinite(payload?.pendingTotal)) {
        setIncomingCount(Math.max(0, payload.pendingTotal));
      } else {
        void loadIncomingCount();
      }
    };
    const handleFeedbackChanged = () => void loadFeedbackCount();
    socket.on('incoming:updated', handleIncomingUpdated);
    socket.on('feedback:created', handleFeedbackChanged);
    socket.on('feedback:updated', handleFeedbackChanged);
    return () => {
      active = false;
      socket.off('incoming:updated', handleIncomingUpdated);
      socket.off('feedback:created', handleFeedbackChanged);
      socket.off('feedback:updated', handleFeedbackChanged);
      socket.disconnect();
    };
  }, [token, hasCardRoomAccess]);

  if (!user || !token) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  if (!hasCardRoomAccess && hasExaminationRoomAccess) {
    return <Navigate to="/examination-room" replace />;
  }

  if (!hasCardRoomAccess) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <section className="max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <h1 className="text-xl font-bold text-slate-900">Card Room access required</h1>
          <p className="mt-2 text-sm text-slate-600">This area is available only to authorized Card Room staff.</p>
          <Link to="/" className="mt-5 inline-flex rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800">
            Return to home
          </Link>
        </section>
      </main>
    );
  }

  if (user.mustChangePassword) {
    return <Navigate to="/change-password" replace />;
  }

  const handleLogout = () => {
    logout();
    navigate('/login', { replace: true });
  };

  return (
    <div className="min-h-screen bg-slate-50">
      {sidebarOpen && (
        <button
          type="button"
          aria-label="Close navigation menu"
          className="fixed inset-0 z-20 bg-slate-950/40 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}
      <CardRoomSidebar
        isOpen={sidebarOpen}
        onNavigate={() => setSidebarOpen(false)}
        onLogout={handleLogout}
        badges={{ incomingCount, feedbackCount }}
      />
      <div className="min-h-screen lg:pl-64">
        <CardRoomNavbar onToggleSidebar={() => setSidebarOpen((open) => !open)} />
        <main className="min-w-0 max-w-full p-4 sm:p-6 lg:p-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

function CardRoomDashboard() {
  const { token, user } = useAuth();
  const navigate = useNavigate();
  const [dashboard, setDashboard] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const [checkInMode, setCheckInMode] = useState('');
  const [notifications, setNotifications] = useState([]);
  const [notificationsLoading, setNotificationsLoading] = useState(true);
  const [notificationError, setNotificationError] = useState('');
  const [apiStatus, setApiStatus] = useState('checking');
  const [databaseStatus, setDatabaseStatus] = useState('checking');
  const [clock, setClock] = useState(() => Date.now());

  useEffect(() => {
    const refreshTimer = setInterval(() => setRefreshKey((key) => key + 1), 60000);
    const clockTimer = setInterval(() => setClock(Date.now()), 10000);
    return () => {
      clearInterval(refreshTimer);
      clearInterval(clockTimer);
    };
  }, []);

  useEffect(() => {
    const socket = io('/', { path: '/socket.io' });
    const handleQueueChanged = () => setRefreshKey((key) => key + 1);
    socket.on('clinic:queue-updated', handleQueueChanged);
    return () => {
      socket.off('clinic:queue-updated', handleQueueChanged);
      socket.disconnect();
    };
  }, []);

  useEffect(() => {
    let active = true;
    const loadDashboard = async () => {
      try {
        const response = await fetch('/api/card-room/dashboard', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (active) setApiStatus('connected');
        const result = await response.json().catch(() => ({}));
        if (active && result.connection?.database) {
          setDatabaseStatus(result.connection.database);
        }
        if (!response.ok) {
          throw new Error(result.message || `Request failed (${response.status}).`);
        }
        if (!result.success || !result.data) {
          throw new Error(result.message || 'The dashboard response was incomplete.');
        }
        if (active) {
          setDashboard(result.data);
          setDatabaseStatus(result.data.connection?.database || 'connected');
          setError('');
        }
      } catch (loadError) {
        if (active) {
          if (loadError instanceof TypeError) {
            setApiStatus('unavailable');
            setDatabaseStatus('unknown');
          }
          setError(loadError.message || 'Unable to load the Card Room dashboard.');
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };

    const loadNotifications = async () => {
      try {
        const response = await fetch('/api/card-room/notifications', {
          headers: { Authorization: `Bearer ${token}` },
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok || !result.success || !Array.isArray(result.data)) {
          throw new Error(result.message || `Unable to load notifications (${response.status}).`);
        }
        if (active) {
          setNotifications(result.data.slice(0, 5));
          setNotificationError('');
        }
      } catch (notificationLoadError) {
        if (active) {
          setNotificationError(notificationLoadError.message || 'Unable to load notifications.');
        }
      } finally {
        if (active) setNotificationsLoading(false);
      }
    };

    void loadDashboard();
    void loadNotifications();
    return () => {
      active = false;
    };
  }, [token, refreshKey]);

  const summary = dashboard?.summary;
  const routingSummary = dashboard?.routingSummary || {};
  const routingItems = [
    { label: 'To Examination', value: routingSummary.toExamination || 0, color: '#22c55e', tone: 'bg-emerald-500' },
    { label: 'To Emergency', value: routingSummary.toEmergency || 0, color: '#ef4444', tone: 'bg-rose-500' },
    { label: 'Waiting', value: routingSummary.waiting || 0, color: '#f59e0b', tone: 'bg-amber-500' },
  ];
  const routingTotal = routingSummary.total || 0;
  let routingOffset = 0;
  const routingSegments = routingItems.map((item) => {
    const percent = routingTotal ? (item.value / routingTotal) * 100 : 0;
    const segment = { ...item, percent, offset: routingOffset };
    routingOffset += percent;
    return segment;
  });
  const isSystemOnline = apiStatus === 'connected' && databaseStatus === 'connected';
  const metrics = [
    { label: 'Total Registered Today', value: summary?.visitsToday, icon: Users, tone: 'text-sky-700 bg-sky-50' },
    { label: 'Waiting Patients', value: summary?.waitingInQueue, icon: Clock3, tone: 'text-amber-700 bg-amber-50' },
    { label: 'New Patients', value: summary?.newPatients ?? summary?.registrationsToday, icon: Plus, tone: 'text-teal-700 bg-teal-50' },
    { label: 'Returning Patients', value: summary?.returningPatients, icon: UserRoundCheck, tone: 'text-indigo-700 bg-indigo-50' },
    { label: 'Sent to Examination', value: summary?.sentToExamination, icon: Activity, tone: 'text-violet-700 bg-violet-50' },
    { label: 'Sent to Emergency', value: summary?.emergencyVisits, icon: Siren, tone: 'text-rose-700 bg-rose-50' },
  ];

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <section className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
            <HeartPulse size={22} aria-hidden="true" />
          </span>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">Card Room Dashboard</h1>
            <p className="mt-0.5 text-xs text-slate-500">
              Welcome back, {user?.name || 'Card Room User'} · Live clinic overview for {dashboard?.clinicDate || 'today'}.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-semibold ${
            isSystemOnline ? 'bg-emerald-100 text-emerald-800' : apiStatus === 'checking' ? 'bg-amber-100 text-amber-800' : 'bg-rose-100 text-rose-800'
          }`}>
            <span className={`h-2 w-2 rounded-full ${isSystemOnline ? 'bg-emerald-500' : apiStatus === 'checking' ? 'bg-amber-500' : 'bg-rose-500'}`} />
            {isSystemOnline ? 'Online' : apiStatus === 'checking' ? 'Connecting' : 'Connection issue'}
          </span>
          <button
            type="button"
            aria-label="Refresh dashboard"
            onClick={() => {
              setLoading(true);
              setRefreshKey((key) => key + 1);
            }}
            disabled={loading}
            className="rounded-lg border border-slate-200 bg-white p-2 text-slate-600 shadow-sm hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} aria-hidden="true" />
          </button>
        </div>
      </section>

      {error && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              setRefreshKey((key) => key + 1);
            }}
            className="font-semibold underline"
          >
            Try again
          </button>
        </div>
      )}

      <section aria-label="Today's Card Room statistics" className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {metrics.map(({ label, value, icon: Icon, tone }) => (
          <article key={label} className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm sm:p-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="min-h-8 text-[11px] font-medium leading-4 text-slate-500 sm:text-xs">{label}</p>
                <p className="mt-1 text-2xl font-bold text-slate-900 sm:text-3xl">
                  {loading ? <span className="inline-block h-8 w-10 animate-pulse rounded bg-slate-100" /> : (value ?? 0)}
                </p>
              </div>
              <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${tone}`}>
                <Icon size={17} aria-hidden="true" />
              </span>
            </div>
          </article>
        ))}
      </section>

      <section className="grid gap-3 xl:grid-cols-[1fr_1.15fr_0.85fr]">
        <article className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
          <div className="mb-2 flex items-center gap-2">
            <Plus size={16} className="text-amber-500" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-slate-900">Quick Actions</h2>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Link to="/card-room/register" className="flex min-h-14 flex-col items-center justify-center gap-1 rounded-lg bg-blue-50 px-2 py-2 text-center text-[11px] font-semibold text-blue-800 hover:bg-blue-100">
              <Plus size={16} aria-hidden="true" /> Register Patient
            </Link>
            <Link to="/card-room/patients" className="flex min-h-14 flex-col items-center justify-center gap-1 rounded-lg bg-emerald-50 px-2 py-2 text-center text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100">
              <Search size={16} aria-hidden="true" /> Search Patient
            </Link>
            <button type="button" onClick={() => setCheckInMode('normal')} className="flex min-h-14 flex-col items-center justify-center gap-1 rounded-lg bg-violet-50 px-2 py-2 text-center text-[11px] font-semibold text-violet-800 hover:bg-violet-100">
              <Activity size={16} aria-hidden="true" /> Create New Visit
            </button>
            <Link to="/card-room/queue" className="flex min-h-14 flex-col items-center justify-center gap-1 rounded-lg bg-cyan-50 px-2 py-2 text-center text-[11px] font-semibold text-cyan-800 hover:bg-cyan-100">
              <Users size={16} aria-hidden="true" /> View Patient Queue
            </Link>
            <Link to="/card-room/queue" className="flex min-h-14 flex-col items-center justify-center gap-1 rounded-lg bg-rose-50 px-2 py-2 text-center text-[11px] font-semibold text-rose-800 hover:bg-rose-100">
              <Siren size={16} aria-hidden="true" /> Emergency Transfer
            </Link>
            <Link to="/card-room/records" className="flex min-h-14 flex-col items-center justify-center gap-1 rounded-lg bg-orange-50 px-2 py-2 text-center text-[11px] font-semibold text-orange-800 hover:bg-orange-100">
              <FileText size={16} aria-hidden="true" /> View Records
            </Link>
          </div>
        </article>

        <article className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900">Patient Routing Overview</h2>
            <Link to="/card-room/queue" className="text-[11px] font-semibold text-blue-700 hover:underline">View details →</Link>
          </div>
          <div className="flex flex-col items-center justify-center gap-3 sm:flex-row">
            <div className="relative h-32 w-32 shrink-0" role="img" aria-label={`Routing totals: ${routingSummary.toExamination || 0} to Examination, ${routingSummary.toEmergency || 0} to Emergency, ${routingSummary.waiting || 0} waiting`}>
              <svg viewBox="0 0 42 42" className="h-full w-full -rotate-90" aria-hidden="true">
                <circle cx="21" cy="21" r="15.9" fill="none" stroke="#e2e8f0" strokeWidth="6" />
                {routingSegments.map((segment) => segment.percent > 0 && (
                  <circle
                    key={segment.label}
                    cx="21"
                    cy="21"
                    r="15.9"
                    fill="none"
                    stroke={segment.color}
                    strokeWidth="6"
                    pathLength="100"
                    strokeDasharray={`${segment.percent} ${100 - segment.percent}`}
                    strokeDashoffset={-segment.offset}
                  />
                ))}
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="text-lg font-bold text-slate-900">{loading ? '—' : routingTotal}</span>
                <span className="text-[10px] text-slate-500">Routed Today</span>
              </div>
            </div>
            <ul className="w-full space-y-2 sm:max-w-40">
              {routingSegments.map((segment) => (
                <li key={segment.label} className="flex items-center justify-between gap-2 text-xs">
                  <span className="flex items-center gap-1.5 text-slate-600">
                    <span className="h-2 w-2 rounded-full" style={{ backgroundColor: segment.color }} />
                    {segment.label}
                  </span>
                  <span className="font-semibold text-slate-800">
                    {loading ? '—' : `${segment.value} (${Math.round(segment.percent)}%)`}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </article>

        <article className="rounded-xl border border-rose-200 bg-rose-50 p-3 shadow-sm">
          <div className="flex items-center gap-2">
            <Siren size={16} className="text-rose-600" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-rose-900">Emergency Alert</h2>
          </div>
          {loading ? (
            <p className="mt-2 text-xs text-rose-800">Checking the Emergency Room queue…</p>
          ) : dashboard?.emergencyAlert ? (
            <>
              <p className="mt-2 text-xs font-semibold text-rose-900">
                {dashboard.emergencyAlert.patientName} is awaiting Emergency Room assessment.
              </p>
              <p className="mt-1 text-[11px] text-rose-800">
                {dashboard.emergencyAlert.queueNumber} · {statusLabel(dashboard.emergencyAlert.status)}
              </p>
              <Link
                to="/card-room/queue"
                state={{ registeredQueueNumber: dashboard.emergencyAlert.queueNumber }}
                className="mt-2 inline-flex items-center gap-1 text-[11px] font-bold text-rose-800 underline"
              >
                View queue <ArrowUpRight size={12} aria-hidden="true" />
              </Link>
            </>
          ) : (
            <p className="mt-2 text-xs text-rose-800">No emergency queue is currently waiting for handoff.</p>
          )}
        </article>
      </section>

      <section className="grid gap-3 xl:grid-cols-[1.8fr_0.9fr]">
        <article className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
            <h2 className="text-sm font-semibold text-slate-900">Today's Patient Queue</h2>
            <Link to="/card-room/queue" className="text-[11px] font-semibold text-blue-700 hover:underline">View All →</Link>
          </div>
          {loading ? (
            <p className="p-4 text-xs text-slate-500">Loading today's queue…</p>
          ) : dashboard?.todayQueue?.length ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-xs">
                <thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500">
                  <tr>
                    <th scope="col" className="px-3 py-2">Queue No.</th>
                    <th scope="col" className="px-3 py-2">Patient Name</th>
                    <th scope="col" className="px-3 py-2">Student ID</th>
                    <th scope="col" className="px-3 py-2">Priority</th>
                    <th scope="col" className="px-3 py-2">Destination</th>
                    <th scope="col" className="px-3 py-2">Status</th>
                    <th scope="col" className="px-3 py-2">Waiting Time</th>
                    <th scope="col" className="px-3 py-2">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {dashboard.todayQueue.slice(0, 5).map((queue) => {
                    const elapsed = Math.max(0, Math.floor((clock - new Date(queue.arrivedAt).getTime()) / 60000));
                    const priorityTone = queue.priority === 'Emergency'
                      ? 'bg-rose-100 text-rose-800'
                      : queue.priority === 'Urgent'
                        ? 'bg-amber-100 text-amber-800'
                        : 'bg-emerald-50 text-emerald-800';
                    return (
                      <tr key={queue.id} className="hover:bg-slate-50">
                        <td className="whitespace-nowrap px-3 py-2 font-semibold text-slate-700">{queue.queueNumber || '—'}</td>
                        <td className="whitespace-nowrap px-3 py-2 font-medium text-slate-800">{queue.patientName || 'Patient unavailable'}</td>
                        <td className="whitespace-nowrap px-3 py-2 text-slate-600">{queue.studentId || '—'}</td>
                        <td className="px-3 py-2"><span className={`rounded-full px-2 py-1 text-[10px] font-semibold ${priorityTone}`}>{queue.priority || 'Normal'}</span></td>
                        <td className="whitespace-nowrap px-3 py-2 text-slate-600">{queue.department || 'Unassigned'}</td>
                        <td className="px-3 py-2"><span className="rounded-full bg-slate-100 px-2 py-1 text-[10px] font-medium capitalize text-slate-700">{statusLabel(queue.status)}</span></td>
                        <td className="whitespace-nowrap px-3 py-2 text-slate-600">{Number.isFinite(elapsed) ? `${elapsed} min` : '—'}</td>
                        <td className="px-3 py-2">
                          <Link to="/card-room/queue" state={{ registeredQueueNumber: queue.queueNumber }} className="rounded bg-blue-600 px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-blue-700">View</Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="p-4 text-xs text-slate-500">{error ? 'Queue data is unavailable.' : 'There are no queue entries for today.'}</p>
          )}
        </article>

        <article className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
            <h2 className="text-sm font-semibold text-slate-900">Recent Activities</h2>
            <Link to="/card-room/visits" className="text-[11px] font-semibold text-blue-700 hover:underline">View All →</Link>
          </div>
          {loading ? (
            <p className="p-4 text-xs text-slate-500">Loading recent activity…</p>
          ) : dashboard?.recentActivities?.length ? (
            <ul className="divide-y divide-slate-100">
              {dashboard.recentActivities.slice(0, 5).map((activity, index) => (
                <li key={activity.id} className="flex items-start gap-2.5 px-3 py-2.5">
                  <span className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${
                    activity.activity.toLowerCase().includes('emergency') ? 'bg-rose-100 text-rose-700' : index % 2 ? 'bg-emerald-100 text-emerald-700' : 'bg-blue-100 text-blue-700'
                  }`}>
                    {activity.activity.toLowerCase().includes('emergency') ? <Siren size={12} aria-hidden="true" /> : <CheckCircle2 size={12} aria-hidden="true" />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-semibold leading-4 text-slate-800">{activity.activity}</p>
                    <p className="mt-0.5 truncate text-[10px] text-slate-500">{activity.patientName} ({activity.patientId})</p>
                  </div>
                  <time className="shrink-0 text-[10px] text-slate-500" dateTime={activity.createdAt}>{formatDashboardTime(activity.createdAt)}</time>
                </li>
              ))}
            </ul>
          ) : (
            <p className="p-4 text-xs text-slate-500">No patient activity has been recorded today.</p>
          )}
          <div className="border-t border-slate-100 px-3 py-2">
            {notificationsLoading ? (
              <p className="text-[10px] text-slate-500">Loading notifications…</p>
            ) : notificationError ? (
              <p role="alert" className="text-[10px] text-rose-700">{notificationError}</p>
            ) : notifications.length ? (
              <p className="truncate text-[10px] text-slate-600">
                <BellRing size={11} className="mr-1 inline text-amber-600" aria-hidden="true" />
                {notifications[0].title}: {notifications[0].message}
              </p>
            ) : (
              <p className="text-[10px] text-slate-500">No active notifications.</p>
            )}
          </div>
        </article>
      </section>

      <section className="grid gap-3 xl:grid-cols-[1.8fr_0.9fr]">
        <article className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="mb-2 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Patient Registration Trend (Last 7 Days)</h2>
              <p className="mt-0.5 text-[10px] text-slate-500">Database-backed visit registrations by clinic day.</p>
            </div>
            <Activity size={16} className="text-blue-600" aria-hidden="true" />
          </div>
          {loading ? (
            <p className="py-8 text-center text-xs text-slate-500">Loading registration history…</p>
          ) : dashboard?.registrationTrend?.length ? (
            <figure>
              {(() => {
                const trend = dashboard.registrationTrend;
                const peak = Math.max(1, ...trend.map((day) => day.registrations));
                const points = trend.map((day, index) => {
                  const x = trend.length > 1 ? 12 + (index * 276) / (trend.length - 1) : 150;
                  const y = 90 - (day.registrations / peak) * 66;
                  return `${x},${y}`;
                }).join(' ');
                return (
                  <>
                    <svg viewBox="0 0 300 108" className="h-28 w-full" role="img" aria-label="Line chart of daily patient visit registrations">
                      <line x1="10" y1="91" x2="290" y2="91" stroke="#cbd5e1" strokeWidth="1" />
                      <line x1="10" y1="55" x2="290" y2="55" stroke="#e2e8f0" strokeWidth="1" strokeDasharray="3 4" />
                      <polyline points={points} fill="none" stroke="#3b82f6" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
                      {trend.map((day, index) => {
                        const x = trend.length > 1 ? 12 + (index * 276) / (trend.length - 1) : 150;
                        const y = 90 - (day.registrations / peak) * 66;
                        return <circle key={day.date} cx={x} cy={y} r="3" fill="#fff" stroke="#3b82f6" strokeWidth="2"><title>{`${day.date}: ${day.registrations} registrations`}</title></circle>;
                      })}
                    </svg>
                    <figcaption className="grid grid-cols-7 text-center text-[10px] text-slate-500">
                      {trend.map((day) => (
                        <span key={day.date}>
                          {new Intl.DateTimeFormat('en', { weekday: 'short', timeZone: 'Africa/Addis_Ababa' }).format(new Date(`${day.date}T12:00:00+03:00`))}
                        </span>
                      ))}
                    </figcaption>
                    {trend.every((day) => day.registrations === 0) && (
                      <p className="mt-1 text-center text-[10px] text-slate-500">No visits were registered during this period.</p>
                    )}
                  </>
                );
              })()}
            </figure>
          ) : (
            <p className="py-8 text-center text-xs text-slate-500">Registration trend data is unavailable.</p>
          )}
        </article>

        <article className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <h2 className="text-sm font-semibold text-slate-900">Department Routing Summary</h2>
          <p className="mt-0.5 text-[10px] text-slate-500">Current route destinations today.</p>
          <dl className="mt-4 space-y-4">
            {routingSegments.map((segment) => (
              <div key={segment.label}>
                <div className="flex items-center justify-between gap-2 text-xs">
                  <dt className="flex items-center gap-2 text-slate-600">
                    <span className={`h-2.5 w-2.5 rounded-full ${segment.tone}`} />
                    {segment.label}
                  </dt>
                  <dd className="font-semibold text-slate-800">
                    {loading ? '—' : `${segment.value} (${Math.round(segment.percent)}%)`}
                  </dd>
                </div>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100">
                  <div className={`h-full rounded-full ${segment.tone}`} style={{ width: `${segment.percent}%` }} />
                </div>
              </div>
            ))}
          </dl>
          <p className="mt-4 text-[10px] leading-4 text-slate-500">
            Emergency cases are routed directly; urgency and triage remain decisions for qualified clinical staff.
          </p>
        </article>
      </section>
      {checkInMode && (
        <QuickCheckInDialog
          mode={checkInMode}
          token={token}
          onClose={() => setCheckInMode('')}
          onSelect={(patient, emergencyVisit) => navigate('/card-room/visits/new', {
            state: { patient, emergencyVisit },
          })}
        />
      )}
    </div>
  );
}

function QuickCheckInDialog({ mode, token, onClose, onSelect }) {
  const [search, setSearch] = useState('');
  const [patients, setPatients] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const emergencyVisit = mode === 'emergency';

  useEffect(() => {
    const query = search.trim();
    if (query.length < 2) return undefined;

    let active = true;
    const timer = setTimeout(async () => {
      setLoading(true);
      setError('');
      try {
        const params = new URLSearchParams({ search: query, page: '1', limit: '8' });
        const response = await fetch(`/api/card-room/patients?${params}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!response.ok) throw new Error(await readErrorMessage(response));
        const result = await response.json();
        if (!result.success || !Array.isArray(result.data)) throw new Error(result.message || 'Patient search response was incomplete.');
        if (active) setPatients(result.data);
      } catch (searchError) {
        if (active) setError(searchError.message || 'Unable to search patient records.');
      } finally {
        if (active) setLoading(false);
      }
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [search, token]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section role="dialog" aria-modal="true" aria-labelledby="quick-checkin-title" className="max-h-[85vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl sm:p-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className={`text-sm font-semibold ${emergencyVisit ? 'text-rose-700' : 'text-teal-700'}`}>{emergencyVisit ? 'Emergency check-in' : 'Returning patient'}</p>
            <h2 id="quick-checkin-title" className="mt-1 text-xl font-bold text-slate-900">Find patient</h2>
            <p className="mt-1 text-sm text-slate-500">Search by name, MRN, card number, or phone. Select the matching patient to continue.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close patient search" className="rounded-lg px-2 py-1 text-slate-500 hover:bg-slate-100">×</button>
        </div>
        <label htmlFor="quick-checkin-search" className="sr-only">Search patient records</label>
        <div className="relative mt-5">
          <Search size={17} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
          <input
            id="quick-checkin-search"
            autoFocus
            value={search}
            onChange={(event) => {
              const value = event.target.value;
              setSearch(value);
              if (value.trim().length < 2) {
                setPatients([]);
                setError('');
                setLoading(false);
              }
            }}
            placeholder="Type at least 2 characters"
            className="w-full rounded-lg border border-slate-300 py-3 pl-10 pr-3 text-sm outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
          />
        </div>
        {emergencyVisit && <p className="mt-3 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">Emergency priority and Emergency Room routing will be selected in the next step.</p>}
        {error && <p role="alert" className="mt-3 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
        <div className="mt-4 divide-y divide-slate-100">
          {loading && <p className="py-4 text-sm text-slate-500">Searching patient records…</p>}
          {!loading && search.trim().length >= 2 && !error && patients.length === 0 && <p className="py-4 text-sm text-slate-500">No matching patients found.</p>}
          {patients.map((patient) => (
            <button key={patient.id} type="button" onClick={() => onSelect(patient, emergencyVisit)} className="flex w-full items-center justify-between gap-3 py-3 text-left hover:bg-slate-50">
              <span>
                <span className="block font-semibold text-slate-800">{patient.fullName}</span>
                <span className="mt-0.5 block text-xs text-slate-500">{patient.patientId} · {patient.cardNumber || 'Card number unavailable'} · {patient.phoneNumber || 'Phone unavailable'}</span>
              </span>
              <span className="shrink-0 text-sm font-semibold text-teal-700">Check in</span>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}

function CardRoomUnavailable() {
  return (
    <section className="mx-auto max-w-2xl rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
      <h1 className="text-xl font-bold text-slate-900">Card Room screen unavailable</h1>
      <p className="mt-2 text-sm text-slate-600">This frontend screen is not currently installed. The navigation shell is active; use the Dashboard link to return.</p>
      <Link to="/card-room" className="mt-5 inline-flex rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800">
        Go to Dashboard
      </Link>
    </section>
  );
}

export { CardRoomDashboard, CardRoomLayout, CardRoomUnavailable };

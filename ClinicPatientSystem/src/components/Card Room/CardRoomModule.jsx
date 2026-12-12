import { useEffect, useState } from 'react';
import { Link, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  ArrowLeft,
  ArrowUpRight,
  CheckCircle2,
  FolderCheck,
  FolderClock,
  FolderOpen,
  HeartPulse,
  Plus,
  RefreshCw,
  Search,
  Siren,
  Users,
  UserPlus,
  UserRoundCheck,
} from 'lucide-react';
import { io } from 'socket.io-client';
import CardRoomNavbar from './cardroomnavbar.jsx';
import CardRoomSidebar from './cardroomsidbar.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import {
  confirmIncomingExamEmergencyRecord,
  fetchIncomingExamEmergencyRecords,
} from '../../services/incomingExamEmergencyApi.js';
import { fetchIndividualFolderAndCardDetail } from '../../services/individualFolderAndCardApi.js';
import IndividualFolderAndCardDetailModal from './IndividualFolderAndCardDetailModal.jsx';
import { fetchCardRoomFeedbacks } from '../../services/cardRoomFeedbackApi.js';
import { fetchCardRoomSettings } from '../../services/cardRoomSettingsApi.js';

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
const visitTypeLabel = (visitType) => {
  if (/follow|return/i.test(String(visitType || ''))) return 'Returning';
  if (/new/i.test(String(visitType || ''))) return 'New';
  return '—';
};
const queueStatusTone = (status) => {
  const normalized = String(status || '').toLowerCase().replaceAll('_', ' ');
  if (normalized.includes('progress') || normalized === 'routed' || normalized === 'sent to examination') {
    return 'bg-sky-100 text-sky-800';
  }
  if (normalized === 'waiting' || normalized === 'called') return 'bg-amber-100 text-amber-800';
  if (normalized === 'completed') return 'bg-emerald-100 text-emerald-800';
  return 'bg-slate-100 text-slate-700';
};

function CardRoomLayout() {
  const { user, token, logout } = useAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [incomingCount, setIncomingCount] = useState(0);
  const [feedbackCount, setFeedbackCount] = useState(0);
  const [incomingNotificationSettings, setIncomingNotificationSettings] = useState({
    enableIncomingFolderNotifications: true,
    notifyExamIncomingFolders: true,
    notifyEmergencyIncomingFolders: true,
  });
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
    fetchCardRoomSettings(token)
      .then((settings) => {
        if (active) {
          setIncomingNotificationSettings({
            enableIncomingFolderNotifications: settings.enableIncomingFolderNotifications !== false,
            notifyExamIncomingFolders: settings.notifyExamIncomingFolders !== false,
            notifyEmergencyIncomingFolders: settings.notifyEmergencyIncomingFolders !== false,
          });
        }
      })
      .catch((settingsError) => {
        if (active) console.error('Unable to load incoming-folder notification preferences:', settingsError);
      });
    return () => { active = false; };
  }, [hasCardRoomAccess, token]);

  useEffect(() => {
    if (!token || !hasCardRoomAccess) return undefined;
    let active = true;
    const loadIncomingCount = async () => {
      const selectedRooms = incomingNotificationSettings.enableIncomingFolderNotifications
        ? [
            ...(incomingNotificationSettings.notifyExamIncomingFolders ? ['Examination Room'] : []),
            ...(incomingNotificationSettings.notifyEmergencyIncomingFolders ? ['Emergency Room'] : []),
          ]
        : [];
      if (!selectedRooms.length) {
        if (active) setIncomingCount(0);
        return;
      }
      try {
        const results = await Promise.all(selectedRooms.map((room) => (
          fetchIncomingExamEmergencyRecords(token, { status: 'all', room })
        )));
        const pendingTotal = results.reduce(
          (total, result) => total + (Number(result?.summary?.pendingTotal) || 0),
          0
        );
        if (active) setIncomingCount(pendingTotal);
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
    const handleIncomingUpdated = () => void loadIncomingCount();
    const handleFeedbackChanged = () => void loadFeedbackCount();
    if (incomingNotificationSettings.enableIncomingFolderNotifications) {
      socket.on('incoming:updated', handleIncomingUpdated);
    }
    socket.on('feedback:created', handleFeedbackChanged);
    socket.on('feedback:updated', handleFeedbackChanged);
    return () => {
      active = false;
      if (incomingNotificationSettings.enableIncomingFolderNotifications) {
        socket.off('incoming:updated', handleIncomingUpdated);
      }
      socket.off('feedback:created', handleFeedbackChanged);
      socket.off('feedback:updated', handleFeedbackChanged);
      socket.disconnect();
    };
  }, [incomingNotificationSettings, token, hasCardRoomAccess]);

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
  const [incomingRecords, setIncomingRecords] = useState([]);
  const [incomingSummary, setIncomingSummary] = useState(null);
  const [incomingSummaryError, setIncomingSummaryError] = useState('');
  const [incomingLoading, setIncomingLoading] = useState(true);
  const [receivingVisitId, setReceivingVisitId] = useState('');
  const [incomingActionMessage, setIncomingActionMessage] = useState('');
  const [folderDetail, setFolderDetail] = useState(null);
  const [folderDetailLoading, setFolderDetailLoading] = useState(false);
  const [folderDetailError, setFolderDetailError] = useState('');
  const [apiStatus, setApiStatus] = useState('checking');
  const [databaseStatus, setDatabaseStatus] = useState('checking');

  useEffect(() => {
    const refreshTimer = setInterval(() => setRefreshKey((key) => key + 1), 60000);
    return () => {
      clearInterval(refreshTimer);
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

    void loadDashboard();
    return () => {
      active = false;
    };
  }, [token, refreshKey]);

  useEffect(() => {
    if (!token) return undefined;
    let active = true;
    const loadIncomingFolderSummary = async () => {
      setIncomingLoading(true);
      try {
        const result = await fetchIncomingExamEmergencyRecords(token, {
          status: 'Pending Card Room Receipt',
          room: 'all',
        });
        if (active) {
          setIncomingRecords(Array.isArray(result.records) ? result.records : []);
          setIncomingSummary(result.summary || null);
          setIncomingSummaryError('');
        }
      } catch (loadError) {
        if (active) {
          setIncomingRecords([]);
          setIncomingSummary(null);
          setIncomingSummaryError(loadError.message || 'Unable to load incoming folder totals.');
        }
      } finally {
        if (active) setIncomingLoading(false);
      }
    };
    void loadIncomingFolderSummary();
    return () => {
      active = false;
    };
  }, [token, refreshKey]);

  const summary = dashboard?.summary;
  const routingSummary = dashboard?.routingSummary || {};
  const hasSummary = Boolean(summary);
  const hasRoutingSummary = Boolean(dashboard?.routingSummary);
  const newRegistrations = hasSummary
    ? Number(summary?.newRegistrations ?? summary?.newPatients ?? 0)
    : null;
  const returningVisits = hasSummary
    ? Number(summary?.returningVisits ?? summary?.returningPatients ?? 0)
    : null;
  const totalVisitsToday = newRegistrations === null || returningVisits === null
    ? null
    : newRegistrations + returningVisits;
  const routedToExamination = hasRoutingSummary ? Number(routingSummary.toExamination || 0) : null;
  const routedToEmergency = hasRoutingSummary ? Number(routingSummary.toEmergency || 0) : null;
  const routingTotal = routedToExamination === null || routedToEmergency === null
    ? null
    : routedToExamination + routedToEmergency;
  const incomingPending = incomingSummary ? Number(incomingSummary.pendingTotal || 0) : null;
  const filedFolders = incomingSummary ? Number(incomingSummary.receivedToday || 0) : null;
  const routingItems = [
    { label: 'Examination Room', value: routedToExamination, color: '#2878e8' },
    { label: 'Emergency Room', value: routedToEmergency, color: '#ff9f1c' },
  ];
  let routingOffset = 0;
  const routingSegments = routingItems.map((item) => {
    const percent = routingTotal && item.value !== null ? (item.value / routingTotal) * 100 : 0;
    const segment = { ...item, percent, offset: routingOffset };
    routingOffset += percent;
    return segment;
  });
  const isSystemOnline = apiStatus === 'connected' && databaseStatus === 'connected';
  const metrics = [
    { label: 'Total Visits Today', value: totalVisitsToday, icon: Users, cardTone: 'border-blue-100 bg-blue-50', valueTone: 'text-blue-700', iconTone: 'text-blue-600', iconSurfaceTone: 'bg-blue-100' },
    { label: 'New Registrations', value: newRegistrations, icon: UserPlus, cardTone: 'border-blue-100 bg-blue-50', valueTone: 'text-blue-700', iconTone: 'text-blue-600', iconSurfaceTone: 'bg-blue-100' },
    { label: 'Returning Visits', value: returningVisits, icon: UserRoundCheck, cardTone: 'border-emerald-100 bg-emerald-50', valueTone: 'text-emerald-700', iconTone: 'text-emerald-600', iconSurfaceTone: 'bg-emerald-100' },
    { label: 'Filed Folders', value: filedFolders, icon: FolderCheck, cardTone: 'border-sky-100 bg-sky-50', valueTone: 'text-sky-700', iconTone: 'text-sky-600', iconSurfaceTone: 'bg-sky-100' },
    { label: 'Routed Folders', value: routingTotal, icon: Activity, cardTone: 'border-violet-100 bg-violet-50', valueTone: 'text-violet-700', iconTone: 'text-violet-600', iconSurfaceTone: 'bg-violet-100' },
    { label: 'Incoming Folders', value: incomingPending, icon: FolderClock, cardTone: 'border-amber-100 bg-amber-50', valueTone: 'text-amber-700', iconTone: 'text-amber-600', iconSurfaceTone: 'bg-amber-100' },
  ];

  const openFolder = async (patientRecordId) => {
    if (!patientRecordId || folderDetailLoading) {
      if (!patientRecordId) setFolderDetailError('The patient folder is not available for this queue entry.');
      return;
    }
    setFolderDetailError('');
    setFolderDetail(null);
    setFolderDetailLoading(true);
    try {
      setFolderDetail(await fetchIndividualFolderAndCardDetail(token, patientRecordId));
    } catch (loadError) {
      setFolderDetailError(loadError.message || 'Unable to open Individual Folder & Patient Card.');
    } finally {
      setFolderDetailLoading(false);
    }
  };

  const receiveFolder = async (record) => {
    if (!record.visitId) {
      setIncomingSummaryError('This folder does not have a visit reference, so it cannot be received.');
      return;
    }
    if (receivingVisitId) return;
    setIncomingActionMessage('');
    setIncomingSummaryError('');
    setReceivingVisitId(record.visitId);
    try {
      await confirmIncomingExamEmergencyRecord(token, record.visitId);
      setIncomingActionMessage(`${record.studentName || 'Folder'} received and filed.`);
      setRefreshKey((key) => key + 1);
    } catch (receiveError) {
      setIncomingSummaryError(receiveError.message || 'Unable to receive this folder.');
    } finally {
      setReceivingVisitId('');
    }
  };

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

      <section aria-label="Today's Card Room statistics" className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-6">
        {metrics.map(({ label, value, icon: Icon, cardTone, valueTone, iconTone, iconSurfaceTone }) => (
          <article key={label} className={`min-h-[150px] rounded-2xl border p-4 shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md ${cardTone}`}>
            <span className={`flex h-10 w-10 items-center justify-center rounded-xl ${iconSurfaceTone}`}>
              <Icon size={20} className={iconTone} aria-hidden="true" />
            </span>
            <p className="mt-4 whitespace-nowrap text-sm font-semibold tracking-tight text-slate-700">{label}</p>
            <p className={`mt-1 text-3xl font-bold tracking-tight ${valueTone}`}>{value === null ? '—' : value}</p>
          </article>
        ))}
      </section>

      <section className="grid gap-3 xl:grid-cols-[1fr_1.15fr_0.85fr]">
        <article className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm sm:p-4">
          <div className="mb-3 flex items-center gap-2">
            <Plus size={17} className="text-amber-500" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-slate-900">Quick Actions</h2>
          </div>
          <div className="space-y-2.5">
            <Link to="/card-room/register" className="flex min-h-[72px] items-center gap-4 rounded-lg border border-blue-200 bg-white px-4 py-3 text-blue-900 transition hover:bg-blue-50">
              <Plus size={30} className="text-blue-600" aria-hidden="true" />
              <span className="text-left">
                <span className="block text-sm font-bold">Register New Student</span>
                <span className="mt-0.5 block text-xs text-slate-500">Open new registration page</span>
              </span>
            </Link>
            <button type="button" onClick={() => setCheckInMode('normal')} className="flex min-h-[72px] w-full items-center gap-4 rounded-lg border border-emerald-200 bg-white px-4 py-3 text-emerald-900 transition hover:bg-emerald-50">
              <Search size={30} className="text-emerald-600" aria-hidden="true" />
              <span className="text-left">
                <span className="block text-sm font-bold">Find Returning Student</span>
                <span className="mt-0.5 block text-xs text-slate-500">Search by MRN or Student ID</span>
              </span>
            </button>
            <Link to="/card-room/incoming-documents" className="flex min-h-[72px] items-center gap-4 rounded-lg border border-violet-200 bg-white px-4 py-3 text-violet-900 transition hover:bg-violet-50">
              <FolderOpen size={30} className="text-violet-600" aria-hidden="true" />
              <span className="text-left">
                <span className="block text-sm font-bold">Receive Incoming Folders</span>
                <span className="mt-0.5 block text-xs text-slate-500">From Exam &amp; ER</span>
              </span>
            </Link>
          </div>
        </article>

        <article className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="flex items-center justify-between gap-2 bg-[#081b33] px-4 py-2.5 text-white">
            <div className="flex items-center gap-2">
              <Users size={16} aria-hidden="true" />
              <h2 className="text-sm font-semibold">Department Flow Overview</h2>
            </div>
            <Link to="/card-room/queue" className="text-[11px] font-semibold text-blue-100 hover:text-white">View details →</Link>
          </div>
          <div className="flex flex-col items-center justify-center gap-3 p-3 sm:flex-row sm:p-4">
            <div
              className="relative h-32 w-32 shrink-0"
              role="img"
              aria-label={`Department flow totals: ${routedToExamination ?? 'unavailable'} to Examination Room, ${routedToEmergency ?? 'unavailable'} to Emergency Room`}
            >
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
                <span className="text-lg font-bold text-slate-900">{routingTotal === null ? '—' : routingTotal}</span>
                <span className="text-[10px] text-slate-500">Total Today</span>
              </div>
            </div>
            <ul className="w-full space-y-2 sm:max-w-40">
              {routingSegments.map((segment) => (
                <li key={segment.label} className="flex items-center justify-between gap-2 text-xs">
                  <span className="flex items-center gap-1.5 text-slate-700">
                    <span className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: segment.color }} />
                    {segment.label}
                  </span>
                  <span className="shrink-0 font-semibold text-slate-800">
                    {segment.value === null ? '—' : `${segment.value} (${Math.round(segment.percent)}%)`}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </article>

        <article className="rounded-xl border border-rose-200 bg-rose-50 p-3 shadow-sm sm:p-4">
          <div className="flex items-center gap-2">
            <Siren size={16} className="text-rose-600" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-rose-900">Emergency Alert</h2>
          </div>
          {loading ? (
            <p className="mt-2 text-xs text-rose-800">Checking the Emergency Room queue…</p>
          ) : error ? (
            <p className="mt-2 text-xs text-rose-800">Emergency queue data is unavailable.</p>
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

      <section className="grid gap-3">
        <article className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="flex items-center justify-between gap-2 bg-[#081b33] px-4 py-2.5 text-white">
            <div className="flex items-center gap-2">
              <Users size={15} aria-hidden="true" />
              <h2 className="text-sm font-semibold">Recent Patient Routing &amp; Queue</h2>
            </div>
            <Link to="/card-room/queue" className="text-[11px] font-semibold text-blue-100 hover:text-white">View All →</Link>
          </div>
          {loading ? (
            <p className="p-4 text-xs text-slate-500">Loading today's queue…</p>
          ) : dashboard?.todayQueue?.length ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-xs">
                <thead className="bg-blue-50 text-[10px] font-semibold uppercase tracking-wide text-slate-600">
                  <tr>
                    <th scope="col" className="px-2 py-2">No.</th>
                    <th scope="col" className="px-2 py-2">MRN</th>
                    <th scope="col" className="px-2 py-2">Student ID</th>
                    <th scope="col" className="px-2 py-2">Full Name</th>
                    <th scope="col" className="px-2 py-2">Visit Type</th>
                    <th scope="col" className="px-2 py-2">Routed Room</th>
                    <th scope="col" className="px-3 py-2">Status</th>
                    <th scope="col" className="px-3 py-2">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {dashboard.todayQueue.slice(0, 6).map((queue, index) => (
                    <tr key={queue.id} className="hover:bg-slate-50">
                      <td className="whitespace-nowrap px-2 py-2 text-slate-600">{index + 1}</td>
                      <td className="whitespace-nowrap px-2 py-2 font-medium text-slate-700">{queue.patientId || '—'}</td>
                      <td className="whitespace-nowrap px-2 py-2 text-slate-600">{queue.studentId || '—'}</td>
                      <td className="whitespace-nowrap px-2 py-2 font-medium text-slate-800">{queue.patientName || 'Patient unavailable'}</td>
                      <td className="whitespace-nowrap px-2 py-2 text-slate-600">{visitTypeLabel(queue.visitType)}</td>
                      <td className="whitespace-nowrap px-2 py-2 text-slate-600">{queue.department || 'Unassigned'}</td>
                      <td className="px-2 py-2">
                        <span className={`whitespace-nowrap rounded px-2 py-1 text-[10px] font-semibold capitalize ${queueStatusTone(queue.status)}`}>{statusLabel(queue.status)}</span>
                      </td>
                      <td className="px-2 py-2">
                        <button type="button" onClick={() => openFolder(queue.patientRecordId)} className="whitespace-nowrap rounded bg-blue-600 px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-blue-700">Open</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="p-4 text-xs text-slate-500">{error ? 'Queue data is unavailable.' : 'There are no queue entries for today.'}</p>
          )}
        </article>

      </section>

      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-white px-4 py-2.5 text-slate-900">
          <div className="flex items-center gap-2">
            <ArrowLeft size={17} className="text-emerald-700" aria-hidden="true" />
            <h2 className="text-sm font-semibold">Incoming Folders Waiting Receipt</h2>
          </div>
          <Link to="/card-room/incoming-documents" className="text-[11px] font-semibold text-blue-700 hover:text-blue-900">View All →</Link>
        </div>
        {incomingActionMessage && (
          <p role="status" className="flex items-center gap-1.5 border-b border-emerald-100 bg-emerald-50 px-4 py-2 text-xs text-emerald-800">
            <CheckCircle2 size={14} aria-hidden="true" />
            {incomingActionMessage}
          </p>
        )}
        {incomingSummaryError && (
          <p role="alert" className="border-b border-rose-100 bg-rose-50 px-4 py-2 text-xs text-rose-800">
            {incomingSummaryError}
          </p>
        )}
        {incomingLoading ? (
          <p className="p-4 text-xs text-slate-500">Loading incoming folders…</p>
        ) : incomingRecords.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-xs">
              <thead className="bg-blue-50 text-[10px] font-semibold uppercase tracking-wide text-slate-600">
                <tr>
                  <th scope="col" className="px-3 py-2">No.</th>
                  <th scope="col" className="px-3 py-2">MRN</th>
                  <th scope="col" className="px-3 py-2">Student ID</th>
                  <th scope="col" className="px-3 py-2">From Room</th>
                  <th scope="col" className="px-3 py-2">Received At</th>
                  <th scope="col" className="px-3 py-2">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {incomingRecords.slice(0, 6).map((record, index) => (
                  <tr key={`${record.visitId}-${record.originatingRoom}`} className="hover:bg-slate-50">
                    <td className="whitespace-nowrap px-3 py-2 text-slate-600">{index + 1}</td>
                    <td className="whitespace-nowrap px-3 py-2 font-medium text-slate-700">{record.mrn || '—'}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-slate-600">{record.studentIdNo || '—'}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-slate-600">{record.originatingRoom || 'Clinical room'}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-slate-600">{formatDashboardTime(record.returnedAt || record.clinicalCompletedAt)}</td>
                    <td className="px-3 py-2">
                      <button
                        type="button"
                        onClick={() => receiveFolder(record)}
                        disabled={Boolean(receivingVisitId)}
                        className="whitespace-nowrap rounded bg-emerald-700 px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {receivingVisitId === record.visitId ? 'Receiving…' : 'Receive'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="p-4 text-xs text-slate-500">
            {incomingSummaryError ? 'Incoming folder data is unavailable.' : 'No folders are waiting to be received.'}
          </p>
        )}
      </section>
      {folderDetailLoading && (
        <div role="status" className="fixed inset-x-0 bottom-0 top-[72px] z-20 flex items-center justify-center bg-slate-950/30 p-4 lg:left-64 lg:z-50">
          <p className="rounded-lg bg-white px-4 py-3 text-sm font-semibold text-slate-700 shadow-lg">
            Loading Individual Folder &amp; Patient Card…
          </p>
        </div>
      )}
      {folderDetailError && (
        <div role="alert" className="fixed bottom-5 right-5 z-40 max-w-md rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800 shadow-xl">
          {folderDetailError}
          <button type="button" onClick={() => setFolderDetailError('')} className="ml-3 underline">Dismiss</button>
        </div>
      )}
      {folderDetail?.folder && (
        <IndividualFolderAndCardDetailModal
          folder={folderDetail.folder}
          encounters={folderDetail.encounters}
          clinicalRecordsRestricted={folderDetail.clinical_records_restricted}
          onClose={() => setFolderDetail(null)}
        />
      )}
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

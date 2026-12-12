import { useEffect, useRef, useState } from 'react';
import {
  Bell,
  CheckCircle2,
  ChevronDown,
  Globe,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  Settings,
  Stethoscope,
  User,
  UserCheck,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { io } from 'socket.io-client';
import { useAuth } from '../context/AuthContext.jsx';
import CardRoomAttendanceModal from './CardRoomAttendanceModal.jsx';
import { fetchMyCardRoomAttendance } from '../../services/cardRoomAttendanceApi.js';
import { fetchIndividualFolderAndCards } from '../../services/individualFolderAndCardApi.js';

const Navbar = ({ onToggleSidebar }) => {
  const { user, token, logout } = useAuth();
  const navigate = useNavigate();
  const [profileOpen, setProfileOpen] = useState(false);
  const [languageOpen, setLanguageOpen] = useState(false);
  const [language, setLanguage] = useState(() => (
    localStorage.getItem('card-room-language') === 'am' ? 'am' : 'en'
  ));
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [storedNotifications, setStoredNotifications] = useState([]);
  const [liveNotifications, setLiveNotifications] = useState([]);
  const [notificationsLoading, setNotificationsLoading] = useState(true);
  const [notificationError, setNotificationError] = useState('');
  const [attendanceToday, setAttendanceToday] = useState(null);
  const [attendanceStatusError, setAttendanceStatusError] = useState('');
  const [attendanceModalOpen, setAttendanceModalOpen] = useState(false);
  const profileRef = useRef(null);
  const languageRef = useRef(null);
  const notificationRef = useRef(null);
  const seenNotificationKeys = useRef(new Set());
  const lastOverdueCount = useRef(null);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (profileRef.current && !profileRef.current.contains(event.target)) {
        setProfileOpen(false);
      }
      if (languageRef.current && !languageRef.current.contains(event.target)) {
        setLanguageOpen(false);
      }
      if (notificationRef.current && !notificationRef.current.contains(event.target)) {
        setNotificationsOpen(false);
      }
    };
    const handleEscape = (event) => {
      if (event.key === 'Escape') {
        setProfileOpen(false);
        setLanguageOpen(false);
        setNotificationsOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, []);

  useEffect(() => {
    localStorage.setItem('card-room-language', language);
  }, [language]);

  useEffect(() => {
    if (!token) return undefined;

    let active = true;
    let pendingAlertRequest = false;
    let pendingAlertErrorLogged = false;
    const addLiveNotification = (key, title, message) => {
      if (seenNotificationKeys.current.has(key)) return;
      seenNotificationKeys.current.add(key);
      if (seenNotificationKeys.current.size > 300) {
        const [oldestKey] = seenNotificationKeys.current;
        seenNotificationKeys.current.delete(oldestKey);
      }
      const notification = {
        id: `card-room-live-${key}`,
        notificationType: 'card_room_workflow',
        targetPath: '/card-room',
        title,
        message,
        createdAt: new Date().toISOString(),
        readAt: null,
      };
      setLiveNotifications((current) => [notification, ...current].slice(0, 20));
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
          const cardRoomNotifications = result.data.filter((notification) => (
            String(notification.notificationType || '').toLowerCase().startsWith('card_room_')
            || String(notification.targetPath || '') === '/card-room'
            || String(notification.targetPath || '').startsWith('/card-room/')
          ));
          setStoredNotifications(cardRoomNotifications.slice(0, 20));
          setNotificationError('');
        }
      } catch (error) {
        if (active) setNotificationError(error.message || 'Unable to load notifications.');
      } finally {
        if (active) setNotificationsLoading(false);
      }
    };

    const loadPendingReturnAlert = async () => {
      if (pendingAlertRequest) return;
      pendingAlertRequest = true;
      try {
        const result = await fetchIndividualFolderAndCards(token, { page: 1, limit: 1 });
        if (!active) return;
        pendingAlertErrorLogged = false;
        const alert = result?.pendingFolderReturnAlert;
        const overdueCount = alert?.enabled ? Math.max(0, Number(alert.overdueCount) || 0) : 0;
        const previousCount = lastOverdueCount.current;
        lastOverdueCount.current = overdueCount;
        if (overdueCount > 0 && (previousCount === null || overdueCount > previousCount)) {
          const folderLabel = overdueCount === 1 ? 'folder remains' : 'folders remain';
          addLiveNotification(
            `pending-return-${Date.now()}`,
            'Pending folder return',
            `${overdueCount} ${folderLabel} unreturned from Examination Room or Emergency Room for more than ${alert.thresholdHours} hours.`
          );
        }
      } catch (error) {
        if (active && !pendingAlertErrorLogged) {
          console.error('Unable to check Card Room pending-return alerts:', error);
          pendingAlertErrorLogged = true;
        }
      } finally {
        pendingAlertRequest = false;
      }
    };

    void loadNotifications();
    void loadPendingReturnAlert();
    const refreshTimer = window.setInterval(() => {
      void loadNotifications();
      void loadPendingReturnAlert();
    }, 60000);
    const socket = io('/', { path: '/socket.io', auth: { token } });
    const handleReturnedFolder = (payload = {}) => {
      const visitId = String(payload.visitId || payload.id || payload.transferId || Date.now());
      const room = String(payload.returnedFromRoom || payload.sourceRoom || 'Examination Room or Emergency Room');
      addLiveNotification(
        `folder-pending-${visitId}`,
        'Folder returned to Incoming (Exam & ER)',
        `A folder from ${room} is awaiting Card Room receipt.`
      );
      void loadPendingReturnAlert();
    };
    const handleIncomingUpdated = (payload = {}) => {
      const isHandoverIssue = Object.prototype.hasOwnProperty.call(payload, 'handoverIssueNote');
      if (payload.visitId && !isHandoverIssue) {
        const visitId = String(payload.visitId);
        if (typeof payload.pendingTotal === 'number') {
          addLiveNotification(
            `folder-received-${visitId}`,
            'Incoming folder received',
            'A returned folder from Examination Room or Emergency Room was received by Card Room.'
          );
        } else {
          addLiveNotification(
            `folder-pending-${visitId}`,
            'Folder returned to Incoming (Exam & ER)',
            'A folder from Examination Room or Emergency Room is awaiting Card Room receipt.'
          );
        }
      }
      void loadPendingReturnAlert();
    };
    const handlePatientRouted = (payload = {}) => {
      const department = String(payload.department || '').trim();
      const room = ['Examination Room', 'Emergency Room'].find(
        (name) => name.toLowerCase() === department.toLowerCase()
      );
      if (!room) return;
      const visitType = String(payload.visitType || '').toLowerCase();
      const visitLabel = /follow|return/.test(visitType)
        ? 'Returning Visit'
        : /new/.test(visitType)
          ? 'New Registration'
          : 'Patient visit';
      const queueNumber = String(payload.queueNumber || '').trim();
      addLiveNotification(
        `folder-routed-${payload.visitId || payload.queueId || Date.now()}`,
        `${visitLabel} routed`,
        `${queueNumber ? `${queueNumber} was` : 'A folder was'} routed to ${room}.`
      );
      void loadPendingReturnAlert();
    };
    const handleQueueUpdated = (payload = {}) => {
      const department = String(payload.department || '').trim().toLowerCase();
      if (department !== 'examination room' && department !== 'emergency room') return;
      void loadPendingReturnAlert();
    };
    const handleSettingsUpdated = (payload = {}) => {
      addLiveNotification(
        `settings-updated-${payload.updatedAt || Date.now()}`,
        'Card Room settings saved',
        'Card Room settings were updated successfully.'
      );
    };
    const handleFeedbackCreated = (payload = {}) => {
      addLiveNotification(
        `feedback-created-${payload.id || Date.now()}`,
        'Card Room feedback submitted',
        'New feedback was submitted to Card Room.'
      );
    };
    const handleFolderReadyForReturn = (payload = {}) => {
      const department = String(payload.department || payload.sourceRoom || '').trim().toLowerCase();
      if (department && department !== 'examination room' && department !== 'emergency room') return;
      void loadPendingReturnAlert();
    };
    socket.on('folder:returned-to-card-room', handleReturnedFolder);
    socket.on('incoming:updated', handleIncomingUpdated);
    socket.on('patient:routed', handlePatientRouted);
    socket.on('queue:updated', handleQueueUpdated);
    socket.on('folder:ready-for-return', handleFolderReadyForReturn);
    socket.on('folder:return-ready', handleFolderReadyForReturn);
    socket.on('settings:updated', handleSettingsUpdated);
    socket.on('feedback:created', handleFeedbackCreated);
    return () => {
      active = false;
      window.clearInterval(refreshTimer);
      socket.off('folder:returned-to-card-room', handleReturnedFolder);
      socket.off('incoming:updated', handleIncomingUpdated);
      socket.off('patient:routed', handlePatientRouted);
      socket.off('queue:updated', handleQueueUpdated);
      socket.off('folder:ready-for-return', handleFolderReadyForReturn);
      socket.off('folder:return-ready', handleFolderReadyForReturn);
      socket.off('settings:updated', handleSettingsUpdated);
      socket.off('feedback:created', handleFeedbackCreated);
      socket.disconnect();
    };
  }, [token]);

  useEffect(() => {
    if (!token) return undefined;

    let active = true;
    const loadAttendanceStatus = async () => {
      try {
        const result = await fetchMyCardRoomAttendance(token);
        if (active) {
          setAttendanceToday(result.today);
          setAttendanceStatusError('');
        }
      } catch (error) {
        if (active) {
          setAttendanceStatusError(error.response?.data?.message || error.message || 'Attendance status is unavailable.');
        }
      }
    };

    const socket = io('/', { path: '/socket.io' });
    socket.on('cardRoomAttendance:updated', () => void loadAttendanceStatus());
    void loadAttendanceStatus();
    const refreshTimer = window.setInterval(() => void loadAttendanceStatus(), 60000);

    return () => {
      active = false;
      window.clearInterval(refreshTimer);
      socket.disconnect();
    };
  }, [token]);

  const handleLogout = () => {
    setProfileOpen(false);
    logout();
    navigate('/login', { replace: true });
  };

  const displayName = user?.name || user?.username || 'Card Room User';
  const displayRole = String(user?.activeRole || user?.role || 'Card Room Staff')
    .replace(/[_-]+/g, ' ');
  const canAccessExaminationRoom = [
    user?.activeRole,
    user?.role,
    ...(Array.isArray(user?.roles) ? user.roles : []),
    user?.position,
    user?.department,
  ]
    .filter(Boolean)
    .some((role) => {
      const normalizedRole = String(role).trim().toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
      return normalizedRole.includes('examination')
        || normalizedRole.includes('exam room')
        || normalizedRole.includes('doctor');
    });
  const isAmharic = language === 'am';
  const notifications = [...liveNotifications, ...storedNotifications].slice(0, 20);
  const unreadCount = notifications.filter((notification) => !notification.readAt).length;
  const attendanceBadge = attendanceStatusError
    ? 'Unavailable'
    : attendanceToday?.status || 'Check In';
  const attendanceBadgeClass = !attendanceStatusError && attendanceToday?.status === 'Present'
    ? 'bg-emerald-100 text-emerald-800'
    : !attendanceStatusError && attendanceToday?.status === 'Absent'
      ? 'bg-rose-100 text-rose-800'
      : 'bg-slate-100 text-slate-600';

  return (
    <header className="sticky top-0 z-10 flex min-h-[72px] items-center justify-between gap-4 bg-[#58A5F5] px-4 text-white shadow-sm sm:px-6">
      <button
        type="button"
        onClick={onToggleSidebar}
        aria-label="Toggle navigation menu"
        className="rounded-lg p-2 transition hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white lg:hidden"
      >
        <Menu size={21} aria-hidden="true" />
      </button>

      <div className="ml-auto flex items-center gap-2">
        <div className="relative" ref={languageRef}>
          <button
            type="button"
            onClick={() => setLanguageOpen((open) => !open)}
            aria-label={isAmharic ? 'ቋንቋ ይቀይሩ' : 'Change language'}
            aria-expanded={languageOpen}
            className="flex items-center gap-1.5 rounded-full border border-white/30 px-2.5 py-2 text-xs font-semibold transition hover:bg-white/10"
          >
            <Globe size={15} aria-hidden="true" />
            <span>{isAmharic ? 'አማ' : 'EN'}</span>
            <ChevronDown size={13} aria-hidden="true" />
          </button>
          {languageOpen && (
            <div className="absolute right-0 mt-2 w-36 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 text-slate-700 shadow-xl">
              <button
                type="button"
                onClick={() => { setLanguage('en'); setLanguageOpen(false); }}
                className={`flex w-full items-center justify-between px-4 py-2 text-xs transition ${language === 'en' ? 'bg-indigo-50 font-bold text-indigo-700' : 'hover:bg-slate-50'}`}
              >
                <span>English</span>
                {language === 'en' && <CheckCircle2 size={14} aria-hidden="true" />}
              </button>
              <button
                type="button"
                onClick={() => { setLanguage('am'); setLanguageOpen(false); }}
                className={`flex w-full items-center justify-between px-4 py-2 text-xs transition ${language === 'am' ? 'bg-indigo-50 font-bold text-indigo-700' : 'hover:bg-slate-50'}`}
              >
                <span>አማርኛ</span>
                {language === 'am' && <CheckCircle2 size={14} aria-hidden="true" />}
              </button>
            </div>
          )}
        </div>

        <div className="relative" ref={notificationRef}>
          <button
            type="button"
            onClick={() => {
              const opening = !notificationsOpen;
              setNotificationsOpen(opening);
              if (opening) {
                const readAt = new Date().toISOString();
                setLiveNotifications((current) => current.map((notification) => (
                  notification.readAt ? notification : { ...notification, readAt }
                )));
              }
            }}
            aria-label={isAmharic ? 'ማሳወቂያዎች' : 'Notifications'}
            aria-expanded={notificationsOpen}
            className="relative rounded-full border border-white/30 p-2 text-white transition hover:bg-white/10"
          >
            <Bell size={18} aria-hidden="true" />
            {unreadCount > 0 && (
              <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] font-bold text-white ring-2 ring-emerald-700">
                {unreadCount}
              </span>
            )}
          </button>
          {notificationsOpen && (
            <div className="absolute right-0 mt-2 w-80 max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-800 shadow-2xl">
              <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-4 py-3">
                <h3 className="text-xs font-bold text-slate-800">
                  {isAmharic ? 'የክሊኒክ ማሳወቂያዎች' : 'Clinic Notifications'}
                </h3>
                <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-bold text-indigo-800">
                  {unreadCount} {isAmharic ? 'ያልተነበቡ' : 'unread'}
                </span>
              </div>
              <div className="max-h-72 divide-y divide-slate-100 overflow-y-auto">
                {notificationError && <p role="alert" className="p-3 text-xs text-rose-600">{notificationError}</p>}
                {notificationsLoading ? (
                  <p className="p-5 text-center text-xs text-slate-500">
                    {isAmharic ? 'በመጫን ላይ…' : 'Loading notifications…'}
                  </p>
                ) : notifications.length ? notifications.map((notification) => (
                  <article
                    key={notification.id || notification._id}
                    className={`p-3 text-xs ${!notification.readAt ? 'bg-indigo-50/40' : ''}`}
                  >
                    <div className="flex items-start justify-between gap-2 font-semibold text-slate-800">
                      <span>{notification.title}</span>
                      <time className="shrink-0 text-[10px] font-normal text-slate-400">
                        {notification.createdAt
                          ? new Date(notification.createdAt).toLocaleString(isAmharic ? 'am-ET' : 'en-US')
                          : ''}
                      </time>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500">{notification.message}</p>
                  </article>
                )) : !notificationError ? (
                  <p className="p-5 text-center text-xs text-slate-500">
                    {isAmharic ? 'ማሳወቂያ የለም።' : 'No notifications yet.'}
                  </p>
                ) : null}
              </div>
            </div>
          )}
        </div>

        <div className="relative" ref={profileRef}>
          <button
            type="button"
            onClick={() => setProfileOpen((open) => !open)}
            aria-label={isAmharic ? 'የመገለጫ ምናሌ' : 'Profile menu'}
            aria-expanded={profileOpen}
            className="flex max-w-[18rem] items-center gap-2 rounded-xl border border-white/30 p-1.5 transition hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-white/15 text-sm font-bold">
              {user?.profileImage
                ? <img src={user.profileImage} alt="" className="h-full w-full object-cover" />
                : <User size={17} aria-hidden="true" />}
            </span>
            <span className="hidden min-w-0 text-left sm:block">
              <span className="block max-w-36 truncate text-xs font-bold leading-tight">{displayName}</span>
              <span className="block max-w-36 truncate text-[10px] capitalize leading-tight text-indigo-100">
                {user?.email || displayRole}
              </span>
            </span>
            <ChevronDown
              size={14}
              aria-hidden="true"
              className={`hidden shrink-0 transition-transform sm:block ${profileOpen ? 'rotate-180' : ''}`}
            />
          </button>

          {profileOpen && (
            <div className="absolute right-0 mt-2 w-72 max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl border border-slate-200 bg-white py-1 text-slate-700 shadow-2xl">
              <div className="border-b border-slate-100 bg-slate-50 px-4 py-3">
                <p className="truncate text-sm font-bold text-slate-800">{displayName}</p>
                {user?.email && <p className="truncate text-xs text-slate-500">{user.email}</p>}
                <span className="mt-2 inline-block rounded-full bg-indigo-50 px-2.5 py-0.5 text-[10px] font-bold capitalize text-indigo-800">
                  {displayRole}
                </span>
              </div>
              <div className="py-1">
                <Link
                  to="/card-room"
                  onClick={() => setProfileOpen(false)}
                  className="flex items-center gap-3 px-4 py-2.5 text-sm font-medium transition hover:bg-slate-50"
                >
                  <LayoutDashboard size={16} className="text-slate-400" aria-hidden="true" />
                  {isAmharic ? 'ዳሽቦርዴ' : 'My Dashboard'}
                </Link>
                {canAccessExaminationRoom && (
                  <Link
                    to="/examination-room"
                    onClick={() => setProfileOpen(false)}
                    className="flex items-center gap-3 px-4 py-2.5 text-sm font-medium transition hover:bg-slate-50"
                  >
                    <Stethoscope size={16} className="text-slate-400" aria-hidden="true" />
                    Examination Room
                  </Link>
                )}
                <Link
                  to="/card-room/profile"
                  onClick={() => setProfileOpen(false)}
                  className="flex items-center gap-3 px-4 py-2.5 text-sm font-medium transition hover:bg-slate-50"
                >
                  <User size={16} className="text-slate-400" aria-hidden="true" />
                  {isAmharic ? 'መገለጫ ይመልከቱ' : 'View Profile'}
                </Link>
                <button
                  type="button"
                  onClick={() => {
                    setProfileOpen(false);
                    setAttendanceModalOpen(true);
                  }}
                  className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left text-sm font-medium transition hover:bg-slate-50"
                >
                  <span className="flex items-center gap-3">
                    <UserCheck size={16} className="text-slate-400" aria-hidden="true" />
                    {isAmharic ? 'የመገኘት መዝገብ' : 'My Attendance'}
                  </span>
                  <span
                    title={attendanceStatusError || undefined}
                    className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${attendanceBadgeClass}`}
                  >
                    {attendanceBadge}
                  </span>
                </button>
                <Link
                  to="/change-password"
                  onClick={() => setProfileOpen(false)}
                  className="flex items-center gap-3 px-4 py-2.5 text-sm font-medium transition hover:bg-slate-50"
                >
                  <Lock size={16} className="text-slate-400" aria-hidden="true" />
                  {isAmharic ? 'የይለፍ ቃል ቀይር' : 'Change Password'}
                </Link>
                <Link
                  to="/card-room/settings"
                  onClick={() => setProfileOpen(false)}
                  className="flex items-center gap-3 px-4 py-2.5 text-sm font-medium transition hover:bg-slate-50"
                >
                  <Settings size={16} className="text-slate-400" aria-hidden="true" />
                  {isAmharic ? 'የዳሽቦርድ ቅንብሮች' : 'Dashboard Settings'}
                </Link>
              </div>
              <div className="border-t border-slate-100 py-1">
                <button
                  type="button"
                  onClick={handleLogout}
                  className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm font-semibold text-rose-600 transition hover:bg-rose-50"
                >
                  <LogOut size={16} aria-hidden="true" />
                  {isAmharic ? 'ውጣ' : 'Sign Out'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
      {attendanceModalOpen && (
        <CardRoomAttendanceModal
          isOpen={attendanceModalOpen}
          onClose={() => setAttendanceModalOpen(false)}
          onAttendanceUpdated={(record) => {
            setAttendanceToday(record);
            setAttendanceStatusError('');
          }}
        />
      )}
    </header>
  );
};

export default Navbar;

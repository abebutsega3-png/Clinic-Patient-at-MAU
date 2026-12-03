import { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock3,
  LogIn,
  LogOut,
  UserCheck,
  UserX,
  X,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import {
  checkInCardRoomAttendance,
  checkOutCardRoomAttendance,
  fetchMyCardRoomAttendance,
  reportCardRoomAbsence,
} from '../../services/cardRoomAttendanceApi.js';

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

const getErrorMessage = (error) => (
  error.response?.data?.message || error.message || 'Unable to update attendance.'
);

export function CardRoomAttendanceActions({
  token,
  attendance,
  loading = false,
  onAttendanceUpdated,
}) {
  const [absenceReason, setAbsenceReason] = useState('');
  const [savingAction, setSavingAction] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const hasCheckedIn = attendance?.status === 'Present' && Boolean(attendance.check_in_at);
  const hasCheckedOut = Boolean(attendance?.check_out_at);
  const canMarkAbsent = attendance?.status === 'Absent'
    || (!attendance?.check_in_at && !attendance?.check_out_at);

  const submitAction = async (action) => {
    setError('');
    setNotice('');
    if (action === 'absent' && !absenceReason.trim()) {
      setError('Enter a reason for your absence.');
      return;
    }

    setSavingAction(action);
    try {
      let updated;
      if (action === 'check-in') updated = await checkInCardRoomAttendance(token);
      else if (action === 'check-out') updated = await checkOutCardRoomAttendance(token);
      else updated = await reportCardRoomAbsence(token, absenceReason.trim());

      onAttendanceUpdated?.(updated);
      if (action === 'absent') setAbsenceReason('');
      setNotice(action === 'check-in'
        ? 'You are marked Present.'
        : action === 'check-out'
          ? 'Your Check-Out has been recorded.'
          : 'Your absence has been recorded.');
    } catch (actionError) {
      setError(getErrorMessage(actionError));
    } finally {
      setSavingAction('');
    }
  };

  return (
    <div className="space-y-4">
      {error && (
        <p role="alert" className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
          <AlertCircle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">
          <CheckCircle2 size={16} aria-hidden="true" />
          {notice}
        </p>
      )}

      <button
        type="button"
        onClick={() => void submitAction('check-in')}
        disabled={loading || Boolean(savingAction) || hasCheckedIn || hasCheckedOut}
        className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-bold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
      >
        <UserCheck size={17} aria-hidden="true" />
        {savingAction === 'check-in' ? 'Checking In…' : 'Mark Present (Check-In)'}
      </button>

      <button
        type="button"
        onClick={() => void submitAction('check-out')}
        disabled={loading || Boolean(savingAction) || !hasCheckedIn || hasCheckedOut}
        className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm font-bold text-indigo-800 transition hover:bg-indigo-100 disabled:cursor-not-allowed disabled:opacity-50"
      >
        <LogOut size={17} aria-hidden="true" />
        {savingAction === 'check-out' ? 'Checking Out…' : 'Check-Out'}
      </button>

      <div className="space-y-2 border-t border-slate-100 pt-4">
        <label htmlFor="card-room-absence-reason" className="block text-xs font-semibold text-slate-600">
          Reason for absence
        </label>
        <textarea
          id="card-room-absence-reason"
          value={absenceReason}
          onChange={(event) => setAbsenceReason(event.target.value)}
          maxLength={1000}
          rows={3}
          placeholder="Enter a brief reason"
          disabled={!canMarkAbsent || loading || Boolean(savingAction)}
          className="w-full resize-y rounded-xl border border-slate-200 px-3 py-2.5 text-sm text-slate-700 outline-none transition focus:border-rose-400 focus:ring-2 focus:ring-rose-100 disabled:bg-slate-100 disabled:text-slate-500"
        />
        {!canMarkAbsent && (
          <p className="text-xs text-slate-500">Absence can only be recorded before checking in.</p>
        )}
        <button
          type="button"
          onClick={() => void submitAction('absent')}
          disabled={!canMarkAbsent || loading || Boolean(savingAction) || !absenceReason.trim()}
          className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-bold text-rose-700 transition hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <UserX size={17} aria-hidden="true" />
          {savingAction === 'absent' ? 'Saving Absence…' : 'Mark Absent'}
        </button>
      </div>
    </div>
  );
}

export default function CardRoomAttendanceModal({ isOpen, onClose, onAttendanceUpdated }) {
  const { token } = useAuth();
  const [attendance, setAttendance] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen || !token) return undefined;
    const controller = new AbortController();

    fetchMyCardRoomAttendance(token, controller.signal)
      .then((result) => setAttendance(result.today))
      .catch((loadError) => {
        if (!controller.signal.aborted) setError(getErrorMessage(loadError));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [isOpen, token]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const handleEscape = (event) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleEscape);
    return () => document.removeEventListener('keydown', handleEscape);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const status = attendance?.status || 'Not Marked Today';
  const statusClass = status === 'Present'
    ? 'bg-emerald-50 text-emerald-700'
    : status === 'Absent'
      ? 'bg-rose-50 text-rose-700'
      : 'bg-slate-100 text-slate-600';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="card-room-attendance-title"
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl sm:p-6"
      >
        <header className="mb-5 flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-indigo-600">Card Room Staff</p>
            <h2 id="card-room-attendance-title" className="mt-1 text-xl font-bold text-slate-900">
              My Attendance
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close attendance dialog"
            className="rounded-lg p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
          >
            <X size={19} aria-hidden="true" />
          </button>
        </header>

        {error && (
          <p role="alert" className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
            {error}
          </p>
        )}

        <div className="mb-5 rounded-xl border border-slate-200 bg-slate-50 p-4">
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm font-semibold text-slate-700">Today’s status</span>
            <span className={`rounded-full px-3 py-1 text-xs font-bold ${statusClass}`}>
              {loading ? 'Loading…' : status}
            </span>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-3 text-xs">
            <p className="flex items-center gap-2 text-slate-600">
              <LogIn size={14} aria-hidden="true" />
              Check-In: <strong>{formatTime(attendance?.check_in_at)}</strong>
            </p>
            <p className="flex items-center gap-2 text-slate-600">
              <Clock3 size={14} aria-hidden="true" />
              Check-Out: <strong>{formatTime(attendance?.check_out_at)}</strong>
            </p>
          </div>
          {attendance?.absence_reason && (
            <p className="mt-3 text-xs text-slate-600">
              Reason: <span className="font-medium">{attendance.absence_reason}</span>
            </p>
          )}
        </div>

        <CardRoomAttendanceActions
          token={token}
          attendance={attendance}
          loading={loading || Boolean(error)}
          onAttendanceUpdated={(record) => {
            setAttendance(record);
            onAttendanceUpdated?.(record);
          }}
        />

        <Link
          to="/card-room/attendance"
          onClick={onClose}
          className="mt-4 block text-center text-sm font-semibold text-indigo-700 hover:text-indigo-900"
        >
          View attendance history
        </Link>
      </section>
    </div>
  );
}

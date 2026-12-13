import { useCallback, useEffect, useMemo, useState } from 'react';
import { io } from 'socket.io-client';
import { AlertTriangle, ArrowRightLeft, CheckCircle2, Clock3, Plus, RefreshCw, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';
import {
  getShiftRequestOptions,
  listMyShiftRequests,
  submitShiftRequest,
} from './shiftRequestApi.js';

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const inputClass = 'w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100';
const buttonClass = 'inline-flex items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50';
const secondaryButtonClass = 'inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50';

const today = () => new Date().toISOString().slice(0, 10);
const formatShift = (shift) => {
  if (!shift) return '—';
  return `${shift.name || 'Shift unavailable'} · ${shift.startTime || '—'}–${shift.endTime || '—'}`;
};
const statusClass = (status) => status === 'Approved'
  ? 'bg-emerald-100 text-emerald-800'
  : status === 'Rejected'
    ? 'bg-rose-100 text-rose-800'
    : 'bg-amber-100 text-amber-800';

const initialForm = {
  requestType: 'Shift Change',
  currentAssignmentId: '',
  requestedShiftId: '',
  swapPartnerAssignmentId: '',
  effectiveDate: '',
  endDate: '',
  workingDays: [],
  reason: '',
};

export default function MyShiftRequests() {
  const { token, expireSession } = useAuth();
  const [options, setOptions] = useState({ staff: null, assignments: [], shifts: [], swapAssignments: [] });
  const [requests, setRequests] = useState([]);
  const [form, setForm] = useState(initialForm);
  const [showForm, setShowForm] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);

  const loadData = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError('');
    try {
      const [optionsResult, requestResult] = await Promise.all([
        getShiftRequestOptions(token),
        listMyShiftRequests(token),
      ]);
      setOptions(optionsResult.data || { staff: null, assignments: [], shifts: [], swapAssignments: [] });
      setRequests(requestResult.data || []);
    } catch (loadError) {
      console.error('Unable to load personal shift requests:', loadError);
      if (loadError.status === 401) {
        expireSession();
        return;
      }
      setError(loadError.message || 'Unable to load your shift requests.');
    } finally {
      setLoading(false);
    }
  }, [expireSession, token]);

  useEffect(() => {
    void Promise.resolve().then(loadData);
  }, [loadData, refreshKey]);

  useEffect(() => {
    if (!token) return undefined;
    const socket = io('/', { path: '/socket.io', auth: { token } });
    const refreshRequests = () => setRefreshKey((value) => value + 1);
    socket.on('clinic:shift-request-updated', refreshRequests);
    return () => {
      socket.off('clinic:shift-request-updated', refreshRequests);
      socket.disconnect();
    };
  }, [token]);

  const currentAssignment = useMemo(
    () => options.assignments.find((assignment) => assignment.id === form.currentAssignmentId) || null,
    [form.currentAssignmentId, options.assignments],
  );
  const swapAssignment = useMemo(
    () => options.swapAssignments.find((assignment) => assignment.id === form.swapPartnerAssignmentId) || null,
    [form.swapPartnerAssignmentId, options.swapAssignments],
  );
  const requestedShift = useMemo(
    () => options.shifts.find((shift) => shift.id === form.requestedShiftId) || null,
    [form.requestedShiftId, options.shifts],
  );
  const swapTargetShift = swapAssignment?.shift || null;

  const updateForm = (key, value) => {
    setForm((current) => ({ ...current, [key]: value }));
  };

  const beginRequest = () => {
    setError('');
    setNotice('');
    setForm({
      ...initialForm,
      effectiveDate: today(),
      workingDays: currentAssignment?.workingDays || [],
    });
    setShowForm(true);
  };

  const toggleWorkingDay = (day) => {
    setForm((current) => ({
      ...current,
      workingDays: current.workingDays.includes(day)
        ? current.workingDays.filter((item) => item !== day)
        : [...current.workingDays, day],
    }));
  };

  const closeForm = () => {
    if (saving) return;
    setShowForm(false);
    setError('');
  };

  const submit = async (event) => {
    event.preventDefault();
    if (!currentAssignment) {
      setError('Select one of your active shift assignments.');
      return;
    }
    if (!form.workingDays.length) {
      setError('Select at least one working day.');
      return;
    }
    if (form.endDate && form.endDate < form.effectiveDate) {
      setError('End date must be on or after the start date.');
      return;
    }
    if (form.requestType === 'Shift Change' && !form.requestedShiftId) {
      setError('Select the requested shift.');
      return;
    }
    if (form.requestType === 'Shift Swap' && !form.swapPartnerAssignmentId) {
      setError('Select a staff member and shift to swap with.');
      return;
    }
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const result = await submitShiftRequest(token, {
        requestType: form.requestType,
        currentAssignmentId: form.currentAssignmentId,
        requestedShiftId: form.requestType === 'Shift Change'
          ? form.requestedShiftId
          : swapTargetShift?.id,
        ...(form.requestType === 'Shift Swap'
          ? { swapPartnerAssignmentId: form.swapPartnerAssignmentId }
          : {}),
        effectiveDate: form.effectiveDate,
        endDate: form.endDate || null,
        workingDays: form.workingDays,
        reason: form.reason,
      });
      setNotice(result.message || 'Shift request submitted.');
      setShowForm(false);
      setForm(initialForm);
      setRefreshKey((value) => value + 1);
    } catch (submitError) {
      console.error('Unable to submit shift request:', submitError);
      if (submitError.status === 401) {
        expireSession();
        return;
      }
      setError(submitError.message || 'Unable to submit the shift request.');
    } finally {
      setSaving(false);
    }
  };

  const activeRequests = requests.filter((request) => request.status === 'Pending').length;
  return (
    <section className="mx-auto max-w-6xl space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-wide text-blue-700">Staff account</p>
          <h1 className="mt-1 text-2xl font-bold text-slate-900">My Shift Requests</h1>
          <p className="mt-1 text-sm text-slate-500">Request a shift change or swap. Your schedule changes only after Clinic Head approval.</p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => setRefreshKey((value) => value + 1)} disabled={loading} className={secondaryButtonClass}>
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />Refresh
          </button>
          <button type="button" onClick={beginRequest} disabled={!options.assignments.length} className={buttonClass}>
            <Plus size={16} />New Shift Request
          </button>
        </div>
      </header>

      {error && !showForm && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
      {notice && <p role="status" className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800"><CheckCircle2 size={17} />{notice}</p>}

      <div className="grid gap-3 sm:grid-cols-3">
        {[
          ['Active assignments', options.assignments.length],
          ['Pending requests', activeRequests],
          ['Total requests', requests.length],
        ].map(([label, value]) => (
          <article key={label} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <p className="text-xs font-semibold text-slate-500">{label}</p>
            <p className="mt-1 text-2xl font-bold text-slate-900">{value ?? 0}</p>
          </article>
        ))}
      </div>

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <header className="border-b border-slate-100 p-4 sm:px-6">
          <h2 className="font-bold text-slate-900">Request history</h2>
          <p className="mt-1 text-xs text-slate-500">Includes current and past requests submitted from this staff account.</p>
        </header>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr><th className="p-3 sm:px-5">Request</th><th className="p-3 sm:px-5">Current shift</th><th className="p-3 sm:px-5">Requested shift</th><th className="p-3 sm:px-5">Period</th><th className="p-3 sm:px-5">Submitted</th><th className="p-3 sm:px-5">Status</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr><td colSpan="6" className="p-8 text-center text-sm text-slate-500">Loading shift requests…</td></tr>
              ) : requests.length ? requests.map((request) => (
                <tr key={request.id}>
                  <td className="p-3 sm:px-5"><p className="font-semibold text-slate-800">{request.requestNumber}</p><p className="text-xs text-slate-500">{request.requestType}</p></td>
                  <td className="p-3 sm:px-5">{formatShift(request.currentShift)}</td>
                  <td className="p-3 sm:px-5">{formatShift(request.requestedShift)}</td>
                  <td className="p-3 sm:px-5">{request.effectiveDate} – {request.endDate || 'Ongoing'}<p className="mt-1 text-xs text-slate-500">{request.workingDays.join(', ') || '—'}</p></td>
                  <td className="p-3 sm:px-5">{request.createdAt ? new Date(request.createdAt).toLocaleDateString() : '—'}</td>
                  <td className="p-3 sm:px-5"><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${statusClass(request.status)}`}>{request.status}</span>{request.decisionNote && <p className="mt-1 max-w-48 text-xs text-slate-500">{request.decisionNote}</p>}</td>
                </tr>
              )) : (
                <tr><td colSpan="6" className="p-8 text-center text-sm text-slate-500">No shift requests have been submitted.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {showForm && (
        <div className="fixed bottom-0 left-0 right-0 top-16 z-40 flex items-center justify-center bg-slate-950/50 p-3 sm:p-6" role="dialog" aria-modal="true" aria-label="New shift request">
          <section className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white p-4 shadow-2xl sm:p-6">
            <header className="mb-5 flex items-start justify-between gap-3">
              <div><h2 className="text-lg font-bold text-slate-900">New Shift Request</h2><p className="mt-1 text-sm text-slate-500">Choose a current assignment and explain the schedule change needed.</p></div>
              <button type="button" onClick={closeForm} aria-label="Close shift request form" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><X size={20} /></button>
            </header>
            {error && <p role="alert" className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
            <form onSubmit={submit}>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="text-xs font-semibold text-slate-600">Request Type
                  <select className={`${inputClass} mt-1`} value={form.requestType} onChange={(event) => setForm((current) => ({ ...current, requestType: event.target.value, requestedShiftId: '', swapPartnerAssignmentId: '' }))}>
                    <option>Shift Change</option><option>Shift Swap</option>
                  </select>
                </label>
                <label className="text-xs font-semibold text-slate-600">Current Assignment
                  <select className={`${inputClass} mt-1`} value={form.currentAssignmentId} onChange={(event) => {
                    const selected = options.assignments.find((assignment) => assignment.id === event.target.value);
                    const startDate = selected?.startDate && selected.startDate > today()
                      ? selected.startDate
                      : today();
                    setForm((current) => ({
                      ...current,
                      currentAssignmentId: event.target.value,
                      effectiveDate: startDate,
                      endDate: '',
                      workingDays: selected?.workingDays || [],
                    }));
                  }} required>
                    <option value="">Choose your active assignment</option>
                    {options.assignments.map((assignment) => <option key={assignment.id} value={assignment.id}>{formatShift(assignment.shift)} · {assignment.startDate} – {assignment.endDate || 'Ongoing'}</option>)}
                  </select>
                </label>
                {currentAssignment && (
                  <div className="sm:col-span-2 grid gap-2 rounded-xl border border-blue-100 bg-blue-50/60 p-3 text-xs text-slate-700 sm:grid-cols-3">
                    <p><strong>Staff:</strong> {options.staff?.name || '—'}</p><p><strong>Role:</strong> {options.staff?.role || '—'}</p><p><strong>Assigned room:</strong> {options.staff?.assignedRoom || 'Room not assigned'}</p>
                    <p><strong>Current shift:</strong> {formatShift(currentAssignment.shift)}</p><p><strong>Current days:</strong> {currentAssignment.workingDays.join(', ') || '—'}</p><p><strong>Assignment period:</strong> {currentAssignment.startDate} – {currentAssignment.endDate || 'Ongoing'}</p>
                  </div>
                )}
                {form.requestType === 'Shift Change' ? (
                  <label className="text-xs font-semibold text-slate-600 sm:col-span-2">Requested Shift
                    <select className={`${inputClass} mt-1`} value={form.requestedShiftId} onChange={(event) => updateForm('requestedShiftId', event.target.value)} required>
                      <option value="">Choose an active shift</option>
                      {options.shifts.filter((shift) => shift.id !== currentAssignment?.shiftId).map((shift) => <option key={shift.id} value={shift.id}>{formatShift(shift)} · {(shift.workingDays || []).join(', ') || 'Days not set'}</option>)}
                    </select>
                  </label>
                ) : (
                  <label className="text-xs font-semibold text-slate-600 sm:col-span-2">Swap With
                    <select className={`${inputClass} mt-1`} value={form.swapPartnerAssignmentId} onChange={(event) => updateForm('swapPartnerAssignmentId', event.target.value)} required>
                      <option value="">Choose another staff member’s assignment</option>
                      {options.swapAssignments.map((assignment) => <option key={assignment.id} value={assignment.id}>{assignment.staffName} · {assignment.role} · {assignment.assignedRoom || 'Room not assigned'} · {formatShift(assignment.shift)}</option>)}
                    </select>
                  </label>
                )}
                {(requestedShift || swapTargetShift) && (
                  <div className="sm:col-span-2 flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
                    {form.requestType === 'Shift Swap' ? <ArrowRightLeft size={15} /> : <Clock3 size={15} />}
                    <span><strong>Requested schedule:</strong> {formatShift(requestedShift || swapTargetShift)} · {(requestedShift || swapTargetShift).workingDays?.join(', ') || 'Days not set'}</span>
                  </div>
                )}
                <label className="text-xs font-semibold text-slate-600">Start Date
                  <input type="date" className={`${inputClass} mt-1`} min={currentAssignment?.startDate && currentAssignment.startDate > today() ? currentAssignment.startDate : today()} max={currentAssignment?.endDate || undefined} value={form.effectiveDate} onChange={(event) => updateForm('effectiveDate', event.target.value)} required />
                </label>
                <label className="text-xs font-semibold text-slate-600">End Date (optional)
                  <input type="date" className={`${inputClass} mt-1`} min={form.effectiveDate || today()} max={currentAssignment?.endDate || undefined} value={form.endDate} onChange={(event) => updateForm('endDate', event.target.value)} />
                </label>
                <fieldset className="sm:col-span-2">
                  <legend className="mb-2 text-xs font-semibold text-slate-600">Working Days</legend>
                  {currentAssignment ? (
                    <div className="flex flex-wrap gap-x-4 gap-y-2">
                      {WEEKDAYS.filter((day) => currentAssignment.workingDays.includes(day)).map((day) => (
                        <label key={day} className="flex items-center gap-1.5 text-xs text-slate-700">
                          <input type="checkbox" checked={form.workingDays.includes(day)} onChange={() => toggleWorkingDay(day)} />{day}
                        </label>
                      ))}
                    </div>
                  ) : <p className="text-xs text-slate-500">Select a current assignment to choose its working days.</p>}
                </fieldset>
                <label className="text-xs font-semibold text-slate-600 sm:col-span-2">Reason
                  <textarea rows="3" maxLength="1000" className={`${inputClass} mt-1`} value={form.reason} onChange={(event) => updateForm('reason', event.target.value)} required />
                </label>
              </div>
              {form.requestType === 'Shift Swap' && swapAssignment && currentAssignment && (
                <p className="mt-4 flex gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900"><AlertTriangle size={15} className="shrink-0" />The swap will be checked against both staff members’ assignments and room coverage before approval.</p>
              )}
              <div className="mt-5 flex justify-end gap-2">
                <button type="button" className={secondaryButtonClass} onClick={closeForm} disabled={saving}>Cancel</button>
                <button type="submit" className={buttonClass} disabled={saving || !options.assignments.length}>{saving ? 'Submitting…' : 'Submit Request'}</button>
              </div>
            </form>
          </section>
        </div>
      )}
    </section>
  );
}

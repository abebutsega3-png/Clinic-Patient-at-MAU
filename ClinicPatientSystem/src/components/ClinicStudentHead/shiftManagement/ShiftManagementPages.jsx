import { useCallback, useEffect, useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { io } from 'socket.io-client';
import {
  Activity, AlertTriangle, CalendarDays, CheckCircle2, Clock3,
  Filter, Plus, RefreshCw, Search, Users, X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';
import {
  WEEKDAYS, shiftTimesOverlap,
} from './shiftManagementData.js';
import { createShift, getShift, listAllShifts, listShifts, updateShift as saveShift, updateShiftStatus } from './shiftApi.js';
import {
  cancelShiftAssignment,
  createShiftAssignment,
  getActiveDepartments,
  getAvailableStaff,
  getShiftAssignment,
  listShiftManagementHistory,
  listShiftAssignments,
  updateShiftAssignment,
} from './shiftAssignmentApi.js';
import {
  createClinicHeadShiftRequest,
  decideShiftRequest,
  getClinicHeadShiftRequestOptions,
  listShiftRequests,
} from './shiftRequestApi.js';

const basePath = '/clinic-head/shift-management';
const buttonClass = 'inline-flex items-center justify-center gap-2 rounded-lg bg-blue-700 px-3.5 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50';
const secondaryButtonClass = 'inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50';
const inputClass = 'w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100';
const panelClass = 'rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5';
const newHeadRequestForm = () => ({
  requestType: 'Shift Change',
  requesterUserId: '',
  currentAssignmentId: '',
  requestedShiftId: '',
  swapPartnerAssignmentId: '',
  effectiveDate: '',
  endDate: '',
  workingDays: [],
  reason: '',
});
const localDateKey = () => {
  const date = new Date();
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};
const hasSharedScheduledDate = (firstStart, firstEnd, firstDays, secondStart, secondEnd, secondDays) => {
  const toUtcDate = (value) => {
    if (!value) return null;
    const date = new Date(`${value}T00:00:00.000Z`);
    return Number.isFinite(date.getTime()) ? date : null;
  };
  const starts = [toUtcDate(firstStart), toUtcDate(secondStart)];
  if (starts.some((date) => !date)) return false;
  const start = new Date(Math.max(starts[0].getTime(), starts[1].getTime()));
  const ends = [firstEnd, secondEnd].filter(Boolean).map(toUtcDate);
  if (ends.some((date) => !date)) return false;
  const end = ends.length ? new Date(Math.min(...ends.map((date) => date.getTime()))) : null;
  if (end && end < start) return false;
  const sharedDays = new Set((Array.isArray(firstDays) ? firstDays : []).filter((day) => WEEKDAYS.includes(day)));
  if (!(Array.isArray(secondDays) ? secondDays : []).some((day) => sharedDays.has(day))) return false;

  for (let offset = 0; offset < 7; offset += 1) {
    const date = new Date(start);
    date.setUTCDate(date.getUTCDate() + offset);
    if (end && date > end) return false;
    const weekday = WEEKDAYS[(date.getUTCDay() + 6) % 7];
    if (sharedDays.has(weekday)) return true;
  }
  return Boolean(end && end.getTime() - start.getTime() >= 6 * 24 * 60 * 60 * 1000);
};
const formatShiftHours = (shift) => {
  const start = shift?.startTime || '';
  const end = shift?.endTime || '';
  return start || end ? `${start || '—'}–${end || '—'} Ethiopian clock` : '—';
};
const calculateDuration = (startTime, endTime) => {
  const parse = (value) => {
    const match = /^(\d{1,2}):([0-5]\d)$/.exec(value);
    if (!match || Number(match[1]) > 12 || Number(match[1]) < 1) return null;
    return (Number(match[1]) % 12) * 60 + Number(match[2]);
  };
  const start = parse(startTime);
  const end = parse(endTime);
  if (start === null || end === null || start === end) return '';
  const minutes = (end - start + 12 * 60) % (12 * 60);
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  return `${hours ? `${hours} hour${hours === 1 ? '' : 's'}` : ''}${hours && remainingMinutes ? ' ' : ''}${remainingMinutes ? `${remainingMinutes} minutes` : ''}`;
};
const statusClass = (status) => status === 'Active' || status === 'Approved' || status === 'Fully Covered'
  ? 'bg-emerald-50 text-emerald-700'
  : status === 'Pending' || status === 'Understaffed'
    ? 'bg-amber-50 text-amber-700'
    : status === 'Overstaffed' ? 'bg-indigo-50 text-indigo-700' : 'bg-slate-100 text-slate-600';
const StatusBadge = ({ status }) => <span className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-semibold ${statusClass(status)}`}>{status}</span>;
const PageHeading = ({ title, description, action }) => (
  <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
    <div><h1 className="text-xl font-bold text-slate-900 sm:text-2xl">{title}</h1><p className="mt-1 text-sm text-slate-500">{description}</p></div>
    {action}
  </div>
);
const TableEmpty = ({ message, colSpan = 12 }) => <tr><td colSpan={colSpan} className="px-4 py-10 text-center text-sm text-slate-500">{message}</td></tr>;
const TableWrapper = ({ children }) => <div className={`${panelClass} overflow-hidden p-0`}><div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left text-sm">{children}</table></div></div>;
const TableHead = ({ children }) => <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500"><tr>{children}</tr></thead>;
const Th = ({ children }) => <th className="whitespace-nowrap px-4 py-3 font-semibold">{children}</th>;
const Td = ({ children, className = '' }) => <td className={`border-t border-slate-100 px-4 py-3 text-slate-700 ${className}`}>{children}</td>;

function ShiftManagementTabs() {
  const tabs = [
    ['Shift Dashboard', 'dashboard'],
    ['Shift List', 'list'],
    ['Assign Staff to Shift', 'assign'],
    ['Shift Change / Swap Requests', 'requests'],
    ['Shift History', 'history'],
  ];
  return (
    <nav aria-label="Staff shift management pages" className="mb-5 flex items-center gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-white px-2 py-1 shadow-sm">
      {tabs.map(([label, path]) => (
        <NavLink
          key={path}
          to={`${basePath}/${path}`}
          className={({ isActive }) => `inline-flex shrink-0 items-center whitespace-nowrap border-b-2 px-4 py-3 text-xs font-semibold transition sm:text-sm ${
            isActive ? 'border-blue-700 text-blue-700' : 'border-transparent text-slate-600 hover:border-slate-300 hover:text-slate-900'
          }`}
        >
          {label}
        </NavLink>
      ))}
    </nav>
  );
}

function ShiftDashboard() {
  const { token, expireSession } = useAuth();
  const [shifts, setShifts] = useState([]);
  const [assignments, setAssignments] = useState([]);
  const [pendingRequests, setPendingRequests] = useState(0);
  const [today, setToday] = useState(() => new Date());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    const timer = window.setInterval(() => setToday(new Date()), 60 * 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!token) return undefined;
    let active = true;
    const loadAssignments = async () => {
      const firstPage = await listShiftAssignments(token, { page: 1, limit: 100, status: 'Active' });
      const rows = [...(firstPage.data || [])];
      for (let page = 2; page <= (firstPage.pagination?.totalPages || 1); page += 1) {
        const result = await listShiftAssignments(token, { page, limit: 100, status: 'Active' });
        rows.push(...(result.data || []));
      }
      return rows;
    };
    Promise.all([
      listAllShifts(token),
      loadAssignments(),
      listShiftRequests(token, { status: 'Pending', requestType: 'All' }),
    ])
      .then(([shiftRows, assignmentRows, requestResult]) => {
        if (!active) return;
        setShifts(shiftRows.map((shift) => ({ ...shift, name: shift.name || shift.shiftName })));
        setAssignments(assignmentRows);
        setPendingRequests(requestResult.summary?.pending ?? 0);
      })
      .catch((loadError) => {
        if (!active) return;
        console.error('Unable to load shift dashboard:', loadError);
        if (loadError.status === 401) {
          expireSession();
          return;
        }
        setError(loadError.message || 'Unable to load the shift dashboard.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [expireSession, refreshKey, token]);

  useEffect(() => {
    if (!token) return undefined;
    const socket = io('/', { path: '/socket.io', auth: { token } });
    const refreshDashboard = () => {
      setLoading(true);
      setError('');
      setRefreshKey((value) => value + 1);
    };
    socket.on('clinic:shift-updated', refreshDashboard);
    socket.on('clinic:shift-assignment-updated', refreshDashboard);
    socket.on('clinic:shift-request-updated', refreshDashboard);
    return () => {
      socket.off('clinic:shift-updated', refreshDashboard);
      socket.off('clinic:shift-assignment-updated', refreshDashboard);
      socket.off('clinic:shift-request-updated', refreshDashboard);
      socket.disconnect();
    };
  }, [token]);

  const todayName = WEEKDAYS[(today.getDay() + 6) % 7];
  const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const activeAssignments = assignments.filter((assignment) => {
    if (assignment.status !== 'Active' || !assignment.workingDays?.includes(todayName)) return false;
    if (assignment.startDate && assignment.startDate > todayKey) return false;
    if (assignment.endDate && assignment.endDate < todayKey) return false;
    return true;
  });
  const activeShifts = shifts.filter((shift) => shift.status === 'Active');
  const shiftsToday = activeShifts.filter((shift) => shift.workingDays?.includes(todayName));
  const assignedStaffCount = new Set(activeAssignments.map((item) => item.staffId)).size;
  const coveredShiftCount = shiftsToday.filter((shift) =>
    activeAssignments.some((assignment) => assignment.shiftId === shift.id)
  ).length;
  const roomNames = [
    'Card Room',
    'Examination Room',
    'Emergency Room',
    'Laboratory Room',
    'Dispensary',
    'Drug Store',
    'Injection & Dressing Room',
  ];
  const normalizeRoom = (value) => String(value || '')
    .trim()
    .toLowerCase()
    .replace(/\band\b/g, '&')
    .replace(/\s+room$/, '')
    .replace(/\s+/g, ' ');
  const roomCoverage = roomNames.map((name) => {
    const key = normalizeRoom(name);
    const members = activeAssignments.filter((assignment) => normalizeRoom(assignment.department) === key);
    return { name, count: new Set(members.map((item) => item.staffId)).size, members };
  });
  const coveredRoomCount = roomCoverage.filter((room) => room.count > 0).length;
  const cards = [
    ['Configured Shifts', shifts.length, CalendarDays, 'bg-blue-50 text-blue-700', `${activeShifts.length} active`],
    ['Assigned Staff Today', assignedStaffCount, Users, 'bg-emerald-50 text-emerald-700', 'Unique staff with active schedules'],
    ['Pending Swap / Change Requests', pendingRequests, Clock3, 'bg-amber-50 text-amber-700', 'Awaiting Clinic Head review'],
    ['Shift Coverage Today', `${coveredRoomCount}/${roomNames.length}`, Activity, 'bg-indigo-50 text-indigo-700', `${coveredShiftCount}/${shiftsToday.length} scheduled shifts staffed`],
  ];
  const getShiftStaff = (shiftId) => activeAssignments.filter((assignment) => assignment.shiftId === shiftId);
  return (
    <div>
      <PageHeading
        title="Shift Dashboard"
        description="Live shift schedules, staff assignments, pending requests, and clinic-room coverage."
        action={<div className="flex flex-wrap gap-2"><button type="button" className={secondaryButtonClass} disabled={loading} onClick={() => { setLoading(true); setError(''); setRefreshKey((value) => value + 1); }}><RefreshCw size={15} className={loading ? 'animate-spin' : ''} />Refresh</button><Link className={buttonClass} to={`${basePath}/assign`}><Plus size={16} />Assign Staff</Link></div>}
      />
      <ShiftManagementTabs />
      {error && <p role="alert" className="mb-4 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map(([label, value, Icon, colors, detail]) => <article key={label} className={`${panelClass} flex min-w-0 items-center gap-3`}><div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${colors}`}><Icon size={20} /></div><div className="min-w-0"><p className="text-xs font-medium text-slate-500">{label}</p><p className="mt-1 text-2xl font-bold text-slate-900">{loading || error ? '—' : value ?? '—'}</p><p className="mt-0.5 truncate text-xs text-slate-500">{loading || error ? '—' : detail}</p></div></article>)}
      </div>
      <div className="mb-4 flex flex-wrap gap-2">
        <Link className={secondaryButtonClass} to={`${basePath}/list`}>Shift List</Link>
        <Link className={secondaryButtonClass} to={`${basePath}/assign`}>Assign Staff to Shift</Link>
        <Link className={secondaryButtonClass} to={`${basePath}/requests`}>Shift Change / Swap Requests{!loading && !error && pendingRequests > 0 ? ` (${pendingRequests})` : ''}</Link>
        <Link className={secondaryButtonClass} to={`${basePath}/history`}>Shift History</Link>
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <section className={panelClass}>
          <div className="mb-3 flex flex-wrap items-start justify-between gap-2"><div><h2 className="font-bold text-slate-800">Active / Today’s Shifts</h2><p className="mt-1 text-xs text-slate-500">{todayName} · {todayKey}</p></div><Link className="text-xs font-semibold text-blue-700 hover:underline" to={`${basePath}/list`}>Manage shifts</Link></div>
          {loading ? <p className="py-6 text-center text-sm text-slate-500">Loading live shift records…</p> : error ? <p className="py-6 text-center text-sm text-slate-500">Shift records are unavailable.</p> : activeShifts.length ? (
            <div className="space-y-2">
              {activeShifts.map((shift) => {
                const scheduledToday = shift.workingDays?.includes(todayName);
                const shiftAssignments = getShiftStaff(shift.id);
                const staffCount = new Set(shiftAssignments.map((item) => item.staffId)).size;
                return <article key={shift.id} className="rounded-lg border border-slate-100 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div><p className="text-sm font-semibold text-slate-800">{shift.name || 'Unnamed shift'}</p><p className="mt-0.5 text-xs text-slate-500">{shift.startTime || '—'}–{shift.endTime || '—'} Ethiopian clock</p></div>
                    <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${scheduledToday ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>{scheduledToday ? 'Today' : 'Not scheduled today'}</span>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500"><span>Working days: {shift.workingDays?.join(', ') || '—'}</span><span className="font-semibold text-slate-700">{scheduledToday ? staffCount : 0} assigned today</span></div>
                </article>;
              })}
            </div>
          ) : <p className="py-6 text-center text-sm text-slate-500">No active shifts are configured.</p>}
        </section>
        <section className={panelClass}>
          <div className="mb-3 flex items-start justify-between gap-2"><div><h2 className="font-bold text-slate-800">Clinic Room Coverage</h2><p className="mt-1 text-xs text-slate-500">Active staff with a scheduled assignment today.</p></div><Link className="text-xs font-semibold text-blue-700 hover:underline" to="/clinic-head/staff">Manage room assignments</Link></div>
          <div className="space-y-3">
            {roomCoverage.map((room) => <div key={room.name} className="rounded-lg border border-slate-100 p-3">
              <div className="flex items-center justify-between gap-2"><p className="text-sm font-semibold text-slate-800">{room.name}</p><span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${error ? 'bg-slate-100 text-slate-600' : room.count ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>{loading || error ? '—' : room.count ? 'Covered' : 'No assigned staff'}</span></div>
              <p className="mt-1 text-xs text-slate-500">{loading || error ? '—' : `${room.count} staff assigned today`}</p>
              {!loading && !error && room.members.length > 0 && <p className="mt-1 truncate text-xs text-slate-600">{[...new Set(room.members.map((member) => member.staffName).filter(Boolean))].join(', ')}</p>}
            </div>)}
          </div>
        </section>
      </div>
      <p className="mt-4 text-xs text-slate-500">{loading ? 'Updating from clinic records…' : error ? 'Live shift summary is unavailable.' : `${shifts.length} configured shifts · ${activeAssignments.length} active assignments scheduled today · ${coveredRoomCount} of ${roomNames.length} rooms covered`}</p>
    </div>
  );
}

function ShiftList() {
  const { token } = useAuth();
  const [shifts, setShifts] = useState([]);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [sortKey, setSortKey] = useState('name');
  const [sortDirection, setSortDirection] = useState('asc');
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ total: 0, filteredCount: 0, totalPages: 1 });
  const [loading, setLoading] = useState(true);
  const [formShift, setFormShift] = useState(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const pageSize = 10;

  useEffect(() => {
    if (!token) return undefined;
    let active = true;
    setLoading(true);
    setError('');
    const timer = window.setTimeout(() => {
      listShifts(token, { page, limit: pageSize, status: statusFilter, search: query, sort: sortKey, direction: sortDirection })
        .then((result) => {
          if (!active) return;
          setShifts(result.data || []);
          setPagination(result.pagination || { total: 0, filteredCount: 0, totalPages: 1 });
        })
        .catch((requestError) => {
          if (active) setError(requestError.message || 'Unable to load shifts.');
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 250);
    return () => { active = false; window.clearTimeout(timer); };
  }, [token, page, pageSize, statusFilter, query, sortKey, sortDirection, refreshKey]);

  useEffect(() => {
    if (!token) return undefined;
    const socket = io('/', { path: '/socket.io', auth: { token } });
    const refreshShifts = () => setRefreshKey((value) => value + 1);
    socket.on('clinic:shift-assignment-updated', refreshShifts);
    return () => {
      socket.off('clinic:shift-assignment-updated', refreshShifts);
      socket.disconnect();
    };
  }, [token]);

  const changeSort = (key) => {
    if (sortKey === key) setSortDirection((value) => value === 'asc' ? 'desc' : 'asc');
    else { setSortKey(key); setSortDirection('asc'); }
  };
  const submit = async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const shiftName = String(form.get('shiftName') || '').trim();
    const startTime = String(form.get('startTime') || '').trim();
    const endTime = String(form.get('endTime') || '').trim();
    const workingDays = form.getAll('workingDays');
    if (!shiftName) { setError('Shift name is required.'); return; }
    if (!/^([1-9]|1[0-2]):[0-5]\d$/.test(startTime) || !/^([1-9]|1[0-2]):[0-5]\d$/.test(endTime)) {
      setError('Enter valid Ethiopian clock times from 1:00 to 12:59.');
      return;
    }
    if (!calculateDuration(startTime, endTime)) { setError('Start time and end time must be different.'); return; }
    if (!workingDays.length) { setError('Select at least one working day.'); return; }
    const payload = {
      shiftName,
      startTime,
      endTime,
      breakDuration: Number(form.get('breakDuration')),
      gracePeriod: Number(form.get('gracePeriod')),
      workingDays,
      description: String(form.get('description') || ''),
      status: String(form.get('status') || 'Active'),
    };
    if (payload.breakDuration < 0 || payload.gracePeriod < 0) { setError('Break duration and grace period cannot be negative.'); return; }
    try {
      setError('');
      if (formShift.id) await saveShift(token, formShift.id, payload);
      else await createShift(token, payload);
      setNotice(formShift.id ? 'Shift updated successfully.' : 'Shift created successfully.');
      setFormShift(null);
      setRefreshKey((value) => value + 1);
    } catch (requestError) {
      setError(requestError.message || 'Unable to save shift.');
    }
  };
  const openDetails = async (shift) => {
    try {
      const result = await getShift(token, shift.id);
      setFormShift({ ...result.data, viewOnly: true });
    } catch (requestError) {
      setError(requestError.message || 'Unable to load shift details.');
    }
  };
  const changeStatus = async (shift) => {
    if (shift.status === 'Active' && !window.confirm(`Deactivate ${shift.shiftName}?`)) return;
    try {
      await updateShiftStatus(token, shift.id, shift.status === 'Active' ? 'Inactive' : 'Active');
      setNotice(`${shift.shiftName} ${shift.status === 'Active' ? 'deactivated' : 'activated'} successfully.`);
      setRefreshKey((value) => value + 1);
    } catch (requestError) {
      setError(requestError.message || 'Unable to update shift status.');
    }
  };
  return (
    <div>
      <PageHeading title="Shift List" description="Create, review, and manage clinic shift definitions." action={<button className={buttonClass} type="button" onClick={() => { setNotice(''); setError(''); setFormShift({}); }}><Plus size={16} /> Create New Shift</button>} />
      <ShiftManagementTabs />
      {notice && <p role="status" className="mb-3 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700">{notice}</p>}
      {error && <p role="alert" className="mb-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
      <div className={`${panelClass} mb-4 flex flex-wrap items-end gap-3`}>
        <label className="relative min-w-48 flex-1"><span className="sr-only">Search shifts</span><Search className="absolute left-3 top-2.5 text-slate-400" size={16} /><input className={`${inputClass} pl-9`} value={query} onChange={(event) => { setQuery(event.target.value); setPage(1); }} placeholder="Search by Shift ID or name" /></label>
        <label className="flex items-center gap-2 text-xs text-slate-500"><Filter size={15} /><select className={inputClass} value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); setPage(1); }} aria-label="Filter by shift status"><option>All</option><option>Active</option><option>Inactive</option></select></label>
        <button type="button" className={secondaryButtonClass} onClick={() => setRefreshKey((value) => value + 1)}><RefreshCw size={15} /> Refresh</button>
      </div>
      <TableWrapper>
        <TableHead><Th>Shift ID</Th><Th><button type="button" onClick={() => changeSort('name')}>Shift Name {sortKey === 'name' ? (sortDirection === 'asc' ? '↑' : '↓') : ''}</button></Th><Th><button type="button" onClick={() => changeSort('startTime')}>Start Time {sortKey === 'startTime' ? (sortDirection === 'asc' ? '↑' : '↓') : ''}</button></Th><Th>End Time</Th><Th>Duration</Th><Th>Break Duration</Th><Th>Grace Period</Th><Th>Working Days</Th><Th>Assigned Staff</Th><Th>Status</Th><Th>Actions</Th></TableHead>
        <tbody>{loading ? <TableEmpty colSpan={11} message="Loading shifts..." /> : shifts.length ? shifts.map((shift) => <tr key={shift.id} className="hover:bg-slate-50/70"><Td>{shift.shiftId}</Td><Td className="font-semibold">{shift.shiftName}</Td><Td>{shift.startTime}</Td><Td>{shift.endTime}</Td><Td>{shift.duration}</Td><Td>{shift.breakDuration} min</Td><Td>{shift.gracePeriod} min</Td><Td>{shift.workingDays.join(', ')}</Td><Td>{shift.assignedStaff}</Td><Td><StatusBadge status={shift.status} /></Td><Td><div className="flex gap-2"><button type="button" className="text-xs font-semibold text-blue-700" onClick={() => openDetails(shift)}>View</button><button type="button" className="text-xs font-semibold text-blue-700" onClick={() => { setError(''); setNotice(''); setFormShift({ ...shift }); }}>Edit</button><button type="button" className={`text-xs font-semibold ${shift.status === 'Active' ? 'text-rose-600' : 'text-emerald-700'}`} onClick={() => changeStatus(shift)}>{shift.status === 'Active' ? 'Deactivate' : 'Activate'}</button></div></Td></tr>) : <TableEmpty colSpan={11} message="No shifts match these filters." />}</tbody>
      </TableWrapper>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-sm text-slate-500"><span>{pagination.filteredCount ? `Showing ${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, pagination.filteredCount)} of ${pagination.filteredCount} filtered (${pagination.total} total)` : 'No results'}</span><div className="flex gap-2"><button type="button" className={secondaryButtonClass} disabled={page === 1} onClick={() => setPage((value) => value - 1)}>Previous</button><button type="button" className={secondaryButtonClass} disabled={page >= pagination.totalPages} onClick={() => setPage((value) => value + 1)}>Next</button></div></div>
      {formShift && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4" role="dialog" aria-modal="true" aria-label={formShift.viewOnly ? 'Shift details' : 'Shift form'}><form onSubmit={submit} className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl"><div className="mb-4 flex items-center justify-between"><h2 className="text-lg font-bold text-slate-900">{formShift.viewOnly ? 'Shift Details' : formShift.id ? 'Edit Shift' : 'Create New Shift'}</h2><button type="button" onClick={() => setFormShift(null)} aria-label="Close"><X size={20} /></button></div>
        <fieldset disabled={formShift.viewOnly} className="grid gap-3 sm:grid-cols-2">
          {formShift.viewOnly && <label className="text-xs font-semibold text-slate-600">Shift ID<input value={formShift.shiftId || ''} readOnly className={`${inputClass} mt-1`} /></label>}
          <label className="text-xs font-semibold text-slate-600">Shift Name<input name="shiftName" required defaultValue={formShift.shiftName || ''} className={`${inputClass} mt-1`} /></label>
          <label className="text-xs font-semibold text-slate-600">Start Time (Ethiopian clock)<input name="startTime" required defaultValue={formShift.startTime || ''} className={`${inputClass} mt-1`} placeholder="2:30" /></label>
          <label className="text-xs font-semibold text-slate-600">End Time (Ethiopian clock)<input name="endTime" required defaultValue={formShift.endTime || ''} className={`${inputClass} mt-1`} placeholder="6:30" /></label>
          {formShift.viewOnly && <label className="text-xs font-semibold text-slate-600">Duration<input value={formShift.duration || ''} readOnly className={`${inputClass} mt-1`} /></label>}
          <label className="text-xs font-semibold text-slate-600">Break Duration (minutes)<input name="breakDuration" type="number" min="0" required defaultValue={formShift.breakDuration ?? 30} className={`${inputClass} mt-1`} /></label>
          <label className="text-xs font-semibold text-slate-600">Grace Period (minutes)<input name="gracePeriod" type="number" min="0" required defaultValue={formShift.gracePeriod ?? 10} className={`${inputClass} mt-1`} /></label>
          <label className="text-xs font-semibold text-slate-600">Status<select name="status" defaultValue={formShift.status || 'Active'} className={`${inputClass} mt-1`}><option>Active</option><option>Inactive</option></select></label>
          {formShift.viewOnly && <label className="text-xs font-semibold text-slate-600">Assigned Staff<input value={formShift.assignedStaff ?? 0} readOnly className={`${inputClass} mt-1`} /></label>}
          <div className="sm:col-span-2"><p className="mb-2 text-xs font-semibold text-slate-600">Working Days</p><div className="flex flex-wrap gap-3">{WEEKDAYS.map((day) => <label key={day} className="flex items-center gap-1 text-xs text-slate-600"><input name="workingDays" type="checkbox" value={day} defaultChecked={(formShift.workingDays || []).includes(day)} />{day.slice(0, 3)}</label>)}</div></div>
          <label className="text-xs font-semibold text-slate-600 sm:col-span-2">Description<textarea name="description" rows="3" defaultValue={formShift.description || ''} className={`${inputClass} mt-1`} /></label>
          {formShift.viewOnly && <div className="sm:col-span-2 grid grid-cols-2 gap-3 text-xs text-slate-600"><p><strong>Created:</strong> {formShift.createdAt ? new Date(formShift.createdAt).toLocaleString() : '—'}</p><p><strong>Last updated:</strong> {formShift.updatedAt ? new Date(formShift.updatedAt).toLocaleString() : '—'}</p></div>}
        </fieldset>
        <div className="mt-5 flex justify-end gap-2"><button type="button" className={secondaryButtonClass} onClick={() => setFormShift(null)}>{formShift.viewOnly ? 'Close' : 'Cancel'}</button>{!formShift.viewOnly && <button className={buttonClass} type="submit">Save Shift</button>}</div>
      </form></div>}
    </div>
  );
}

function AssignStaff() {
  const { token } = useAuth();
  const [eligibleStaff, setEligibleStaff] = useState([]);
  const [departmentOptions, setDepartmentOptions] = useState([]);
  const [shifts, setShifts] = useState([]);
  const [assignments, setAssignments] = useState([]);
  const [staffAssignments, setStaffAssignments] = useState([]);
  const [conflictLookupError, setConflictLookupError] = useState('');
  const [conflictLookupLoading, setConflictLookupLoading] = useState(false);
  const [conflictRefreshKey, setConflictRefreshKey] = useState(0);
  const [optionsLoading, setOptionsLoading] = useState(true);
  const [optionsError, setOptionsError] = useState('');
  const [formAssignment, setFormAssignment] = useState(null);
  const [selectedStaffId, setSelectedStaffId] = useState('');
  const [formValues, setFormValues] = useState({
    shiftId: '',
    startDate: '',
    endDate: '',
    workingDays: [],
    assignmentType: 'Regular',
    notes: '',
  });
  const [details, setDetails] = useState(null);
  const [query, setQuery] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState('All');
  const [shiftFilter, setShiftFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');
  const [sortKey, setSortKey] = useState('startDate');
  const [sortDirection, setSortDirection] = useState('desc');
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ total: 0, filteredCount: 0, totalPages: 1 });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const pageSize = 10;
  const selectedStaff = eligibleStaff.find((item) => item.id === selectedStaffId);
  const selectedShift = shifts.find((item) => item.id === formValues.shiftId);
  const departments = [...new Set([
    ...departmentOptions,
    ...eligibleStaff.map((member) => member.department),
    ...assignments.map((item) => item.department),
  ].filter(Boolean))].sort();

  useEffect(() => {
    if (!token) return undefined;
    const socket = io('/', { path: '/socket.io', auth: { token } });
    const refreshAssignments = () => setRefreshKey((value) => value + 1);
    socket.on('clinic:shift-assignment-updated', refreshAssignments);
    socket.on('clinic:staff-room-assignment-updated', refreshAssignments);
    return () => {
      socket.off('clinic:shift-assignment-updated', refreshAssignments);
      socket.off('clinic:staff-room-assignment-updated', refreshAssignments);
      socket.disconnect();
    };
  }, [token]);

  useEffect(() => {
    if (!token) return undefined;
    let active = true;
    setOptionsLoading(true);
    setOptionsError('');
    Promise.all([getAvailableStaff(token), listAllShifts(token), getActiveDepartments(token)])
      .then(([staffResult, shiftResult, departmentResult]) => {
        if (!active) return;
        setEligibleStaff((staffResult.data || []).map((member) => ({
          ...member,
          id: String(member.id || member._id),
          staffCode: member.staffCode || member.employeeId || member.username || String(member.id || member._id),
          name: member.name || member.username || 'Unnamed staff member',
          role: member.role || member.roleLabel || member.position || 'Clinic staff',
          position: member.position || member.roleLabel || member.role || 'Clinic staff',
          assignedRoom: member.assignedRoom || member.department || '',
        })));
        setShifts(shiftResult.map((shift) => ({
          ...shift,
          id: String(shift.id || shift._id),
          name: shift.shiftName || shift.name,
        })));
        setDepartmentOptions((departmentResult.data || [])
          .map((department) => department.name)
          .filter(Boolean));
      })
      .catch((loadError) => {
        if (active) setOptionsError(loadError.message || 'Unable to load eligible staff and shifts.');
      })
      .finally(() => {
        if (active) setOptionsLoading(false);
      });
    return () => { active = false; };
  }, [token, refreshKey]);

  useEffect(() => {
    if (!token) return undefined;
    let active = true;
    setLoading(true);
    const timer = window.setTimeout(() => {
      listShiftAssignments(token, {
        page, limit: pageSize, search: query, department: departmentFilter,
        shift: shiftFilter, status: statusFilter, sort: sortKey, direction: sortDirection,
      })
        .then((result) => {
          if (!active) return;
          setAssignments(result.data || []);
          setPagination(result.pagination || { total: 0, filteredCount: 0, totalPages: 1 });
        })
        .catch((loadError) => {
          if (active) setError(loadError.message || 'Unable to load assignments.');
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 200);
    return () => { active = false; window.clearTimeout(timer); };
  }, [token, page, pageSize, query, departmentFilter, shiftFilter, statusFilter, sortKey, sortDirection, refreshKey]);

  useEffect(() => {
    if (!token || !selectedStaff) {
      setStaffAssignments([]);
      setConflictLookupError('');
      setConflictLookupLoading(false);
      return undefined;
    }
    let active = true;
    setStaffAssignments([]);
    setConflictLookupError('');
    setConflictLookupLoading(true);
    listShiftAssignments(token, {
      page: 1,
      limit: 100,
      staffId: selectedStaff.id,
      status: 'Active',
    })
      .then((result) => {
        if (active) {
          setStaffAssignments((result.data || []).filter((item) => item.staffId === selectedStaff.id));
        }
      })
      .catch((lookupError) => {
        if (active) setConflictLookupError(lookupError.message || 'Unable to check this staff member’s existing assignments.');
      })
      .finally(() => {
        if (active) setConflictLookupLoading(false);
      });
    return () => { active = false; };
  }, [token, selectedStaff, conflictRefreshKey]);

  const updateFormValue = (key, value) => setFormValues((current) => ({ ...current, [key]: value }));
  const clearForm = () => {
    setFormAssignment(null);
    setSelectedStaffId('');
    setFormValues({ shiftId: '', startDate: '', endDate: '', workingDays: [], assignmentType: 'Regular', notes: '' });
    setError('');
  };
  const beginNew = () => {
    setNotice('');
    setError('');
    setSelectedStaffId('');
    setFormValues({ shiftId: '', startDate: '', endDate: '', workingDays: [], assignmentType: 'Regular', notes: '' });
    setFormAssignment({});
  };
  const beginEdit = (assignment, reassign = false) => {
    setError('');
    setNotice('');
    setFormAssignment({ ...assignment, reassign });
    setSelectedStaffId(assignment.staffId);
    setFormValues({
      shiftId: assignment.shiftId,
      startDate: assignment.startDate,
      endDate: assignment.endDate || '',
      workingDays: assignment.workingDays || [],
      assignmentType: assignment.assignmentType || 'Regular',
      notes: assignment.notes || '',
    });
  };
  const onSubmit = async (event) => {
    event.preventDefault();
    if (!selectedStaff || selectedStaff.status !== 'Active') { setError('Select an active staff member.'); return; }
    if (!selectedShift || selectedShift.status !== 'Active') { setError('Select an active shift.'); return; }
    if (!formValues.startDate) { setError('Start date is required.'); return; }
    if (formValues.endDate && formValues.endDate < formValues.startDate) { setError('End date must be on or after the start date.'); return; }
    if (!formValues.workingDays.length) { setError('Select at least one working day.'); return; }
    if (conflictLookupLoading) { setError('Wait for the conflict check to finish.'); return; }
    if (conflictLookupError) { setError('Resolve the conflict-check error before assigning this shift.'); return; }
    if (conflictingAssignments.length) {
      setError('This assignment overlaps an existing shift. Adjust the schedule or edit/cancel the existing assignment first.');
      return;
    }
    const payload = {
      staffId: selectedStaffId,
      shiftId: formValues.shiftId,
      startDate: formValues.startDate,
      endDate: formValues.endDate || null,
      workingDays: formValues.workingDays,
      assignmentType: formValues.assignmentType,
      notes: formValues.notes,
    };
    try {
      setSaving(true);
      setError('');
      if (formAssignment?.id) await updateShiftAssignment(token, formAssignment.id, payload);
      else await createShiftAssignment(token, payload);
      setNotice(formAssignment?.id ? 'Assignment updated successfully.' : 'Staff assigned successfully.');
      clearForm();
      setPage(1);
      setRefreshKey((current) => current + 1);
    } catch (saveError) {
      setError(saveError.message || 'Unable to save the assignment.');
    } finally {
      setSaving(false);
    }
  };
  const viewAssignment = async (assignment) => {
    try {
      const result = await getShiftAssignment(token, assignment.id);
      setDetails(result.data);
    } catch (detailError) {
      setError(detailError.message || 'Unable to load assignment details.');
    }
  };
  const cancelAssignment = async (assignment) => {
    if (!window.confirm(`Cancel assignment ${assignment.assignmentId} for ${assignment.staffName}?`)) return;
    try {
      await cancelShiftAssignment(token, assignment.id);
      setNotice(`${assignment.assignmentId} cancelled. Assignment history was preserved.`);
      setRefreshKey((current) => current + 1);
    } catch (cancelError) {
      setError(cancelError.message || 'Unable to cancel assignment.');
    }
  };
  const toggleDay = (day) => updateFormValue('workingDays', formValues.workingDays.includes(day)
    ? formValues.workingDays.filter((item) => item !== day)
    : [...formValues.workingDays, day]);
  const conflictingAssignments = staffAssignments.filter((item) => (
    formValues.startDate
    && selectedShift
    && item.id !== formAssignment?.id
    && item.status === 'Active'
    && hasSharedScheduledDate(
      formValues.startDate,
      formValues.endDate || null,
      formValues.workingDays,
      item.startDate,
      item.endDate || null,
      item.workingDays,
    )
    && shiftTimesOverlap(shifts.find((shift) => shift.id === item.shiftId), selectedShift)
  ));
  const setSort = (key) => {
    if (sortKey === key) setSortDirection((value) => value === 'asc' ? 'desc' : 'asc');
    else { setSortKey(key); setSortDirection('asc'); }
  };

  return (
    <div>
      <PageHeading title="Assign Staff to Shift" description="Assign clinic staff to shifts and manage their working schedules." action={!formAssignment && <button className={buttonClass} type="button" onClick={beginNew}><Plus size={16} /> New Assign Shift</button>} />
      <ShiftManagementTabs />
      {notice && <p role="status" className="mb-3 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700">{notice}</p>}
      {error && <p role="alert" className="mb-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
      {optionsError && <div role="alert" className="mb-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{optionsError} <button type="button" className="font-semibold underline" onClick={() => setRefreshKey((value) => value + 1)}>Retry</button></div>}
      <div className={`${panelClass} mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4`}>
        <label className="relative"><span className="sr-only">Search assignments</span><Search className="absolute left-3 top-2.5 text-slate-400" size={16} /><input className={`${inputClass} pl-9`} value={query} onChange={(event) => { setQuery(event.target.value); setPage(1); }} placeholder="Search ID, staff or shift" /></label>
        <label className="text-xs font-semibold text-slate-600">Department<select className={`${inputClass} mt-1`} value={departmentFilter} onChange={(event) => { setDepartmentFilter(event.target.value); setPage(1); }}><option value="All">All departments</option>{departments.map((department) => <option key={department}>{department}</option>)}</select></label>
        <label className="text-xs font-semibold text-slate-600">Shift<select className={`${inputClass} mt-1`} value={shiftFilter} onChange={(event) => { setShiftFilter(event.target.value); setPage(1); }}><option value="All">All shifts</option>{shifts.map((shift) => <option key={shift.id} value={shift.id}>{shift.name} ({shift.status})</option>)}</select></label>
        <label className="text-xs font-semibold text-slate-600">Status<select className={`${inputClass} mt-1`} value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); setPage(1); }}><option value="All">All statuses</option><option>Active</option><option>Cancelled</option></select></label>
      </div>
      <TableWrapper>
        <TableHead>
          <Th><button type="button" onClick={() => setSort('assignmentId')}>Assignment ID {sortKey === 'assignmentId' ? (sortDirection === 'asc' ? '↑' : '↓') : ''}</button></Th><Th>Staff ID</Th><Th><button type="button" onClick={() => setSort('staffName')}>Staff Name {sortKey === 'staffName' ? (sortDirection === 'asc' ? '↑' : '↓') : ''}</button></Th>
          <Th>Role</Th><Th>Assigned Room</Th><Th>Shift Name</Th><Th>Start Time</Th><Th>End Time</Th><Th>Working Days</Th>
          <Th><button type="button" onClick={() => setSort('startDate')}>Start Date {sortKey === 'startDate' ? (sortDirection === 'asc' ? '↑' : '↓') : ''}</button></Th>
          <Th>End Date</Th><Th>Type</Th><Th>Status</Th><Th>Actions</Th>
        </TableHead>
        <tbody>
          {loading ? <TableEmpty colSpan={14} message="Loading assignments..." /> : assignments.length ? assignments.map((item) => (
            <tr key={item.id} className="hover:bg-slate-50/70">
              <Td>{item.assignmentId}</Td><Td>{item.staffCode}</Td><Td className="font-semibold">{item.staffName}</Td><Td>{item.position}</Td><Td>{item.department}</Td>
              <Td>{item.shiftName}</Td><Td>{item.startTime || '—'} Ethiopian clock</Td><Td>{item.endTime || '—'} Ethiopian clock</Td><Td>{(item.workingDays || []).join(', ')}</Td>
              <Td>{item.startDate}</Td><Td>{item.endDate || 'Ongoing'}</Td><Td>{item.assignmentType}</Td><Td><StatusBadge status={item.status} /></Td>
              <Td><div className="flex flex-wrap gap-2">
                <button type="button" className="text-xs font-semibold text-blue-700" onClick={() => viewAssignment(item)}>View</button>
                {item.status === 'Active' && <>
                  <button type="button" className="text-xs font-semibold text-blue-700" onClick={() => beginEdit(item)}>Edit</button>
                  <button type="button" className="text-xs font-semibold text-indigo-700" onClick={() => beginEdit(item, true)}>Reassign Shift</button>
                  <button type="button" className="text-xs font-semibold text-rose-600" onClick={() => cancelAssignment(item)}>Cancel</button>
                </>}
              </div></Td>
            </tr>
          )) : <TableEmpty colSpan={14} message="No assignments match these filters." />}
        </tbody>
      </TableWrapper>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-sm text-slate-500">
        <span>{pagination.filteredCount ? `Showing ${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, pagination.filteredCount)} of ${pagination.filteredCount} filtered (${pagination.total} total)` : 'No assignments found'}</span>
        <div className="flex gap-2"><button type="button" className={secondaryButtonClass} disabled={page === 1} onClick={() => setPage((value) => value - 1)}>Previous</button><button type="button" className={secondaryButtonClass} disabled={page >= pagination.totalPages} onClick={() => setPage((value) => value + 1)}>Next</button><button type="button" className={secondaryButtonClass} onClick={() => setRefreshKey((value) => value + 1)}><RefreshCw size={15} /> Refresh</button></div>
      </div>
      {formAssignment && <div className="fixed bottom-0 left-0 right-0 top-16 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/40 p-3 sm:p-4 lg:left-64" role="dialog" aria-modal="true" aria-label="Shift assignment form">
        <form className="max-h-[calc(100vh-6rem)] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white p-4 shadow-2xl sm:p-5" onSubmit={onSubmit}>
          <div className="mb-4 flex items-center justify-between"><div><h2 className="text-lg font-bold text-slate-900">{formAssignment.id ? (formAssignment.reassign ? 'Reassign Shift' : 'Edit Assignment') : 'New Assign Shift'}</h2><p className="mt-1 text-xs text-slate-500">Staff and shift details are loaded from clinic records.</p></div><button type="button" onClick={clearForm} aria-label="Close"><X size={20} /></button></div>
          {error && <p role="alert" className="mb-4 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <label className="text-xs font-semibold text-slate-600 sm:col-span-2 lg:col-span-1">Select Staff Member<select className={`${inputClass} mt-1`} value={selectedStaffId} disabled={optionsLoading} onChange={(event) => setSelectedStaffId(event.target.value)} required><option value="">{optionsLoading ? 'Loading active staff...' : 'Choose active staff'}</option>{eligibleStaff.map((member) => <option key={member.id} value={member.id}>{member.name} · {member.role} · {member.assignedRoom || 'Room not assigned'}</option>)}</select></label>
            <label className="text-xs font-semibold text-slate-600">Staff ID<input className={`${inputClass} mt-1 bg-slate-50`} value={selectedStaff?.staffCode || ''} readOnly /></label>
            <label className="text-xs font-semibold text-slate-600">Staff Name<input className={`${inputClass} mt-1 bg-slate-50`} value={selectedStaff?.name || ''} readOnly /></label>
            <label className="text-xs font-semibold text-slate-600">Role<input className={`${inputClass} mt-1 bg-slate-50`} value={selectedStaff?.role || ''} readOnly /></label>
            <label className="text-xs font-semibold text-slate-600">Assigned Room<input className={`${inputClass} mt-1 bg-slate-50`} value={selectedStaff?.assignedRoom || 'Room not assigned'} readOnly /></label>
            <label className="text-xs font-semibold text-slate-600">Select Shift<select className={`${inputClass} mt-1`} value={formValues.shiftId} onChange={(event) => updateFormValue('shiftId', event.target.value)} required><option value="">Choose active shift</option>{shifts.filter((shift) => shift.status === 'Active').map((shift) => <option key={shift.id} value={shift.id}>{shift.name} · {formatShiftHours(shift)}</option>)}</select></label>
            <label className="text-xs font-semibold text-slate-600">Start Time<input className={`${inputClass} mt-1 bg-slate-50`} value={selectedShift?.startTime || '—'} readOnly /></label>
            <label className="text-xs font-semibold text-slate-600">End Time<input className={`${inputClass} mt-1 bg-slate-50`} value={selectedShift?.endTime || '—'} readOnly /></label>
            <label className="text-xs font-semibold text-slate-600">Start Date<input type="date" className={`${inputClass} mt-1`} value={formValues.startDate} onChange={(event) => updateFormValue('startDate', event.target.value)} required /></label>
            <label className="text-xs font-semibold text-slate-600">End Date (optional)<input type="date" className={`${inputClass} mt-1`} value={formValues.endDate} min={formValues.startDate || undefined} onChange={(event) => updateFormValue('endDate', event.target.value)} /></label>
            <label className="text-xs font-semibold text-slate-600">Assignment Type<select className={`${inputClass} mt-1`} value={formValues.assignmentType} onChange={(event) => updateFormValue('assignmentType', event.target.value)}><option>Regular</option><option>Temporary</option></select></label>
            <fieldset className="sm:col-span-2 lg:col-span-3"><legend className="mb-2 text-xs font-semibold text-slate-600">Working Days</legend><div className="flex flex-wrap gap-x-4 gap-y-2">{WEEKDAYS.map((day) => <label key={day} className="flex items-center gap-1.5 text-xs text-slate-600"><input type="checkbox" checked={formValues.workingDays.includes(day)} onChange={() => toggleDay(day)} />{day}</label>)}</div></fieldset>
            <label className="text-xs font-semibold text-slate-600 sm:col-span-2 lg:col-span-3">Notes<textarea rows="3" maxLength="1000" className={`${inputClass} mt-1`} value={formValues.notes} onChange={(event) => updateFormValue('notes', event.target.value)} /></label>
          </div>
          {conflictLookupLoading && selectedStaff && <p role="status" className="mt-4 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-800">Checking this staff member’s active assignments…</p>}
          {conflictLookupError && <p role="alert" className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700"><span>{conflictLookupError} Assignment is blocked until conflicts can be checked.</span><button type="button" className="font-semibold underline" onClick={() => setConflictRefreshKey((value) => value + 1)}>Retry check</button></p>}
          {conflictingAssignments.length > 0 && <div role="alert" className="mt-4 rounded-lg border border-amber-300 bg-amber-50 px-3 py-3 text-sm text-amber-900"><p className="font-semibold">Assignment blocked: this schedule overlaps an active shift. Adjust the dates, working days, or shift, or edit/cancel the existing assignment first.</p><ul className="mt-2 list-disc space-y-1 pl-5">{conflictingAssignments.map((item) => <li key={item.id}>{item.shiftName} · {item.startTime || '—'}–{item.endTime || '—'} · {item.startDate} – {item.endDate || 'Ongoing'} · {(item.workingDays || []).join(', ') || 'No working days listed'}</li>)}</ul></div>}
          {selectedStaff && selectedShift && <section className="mt-4 rounded-xl border border-blue-100 bg-blue-50/60 p-4"><h3 className="mb-2 text-sm font-bold text-slate-800">Assignment Preview</h3><div className="grid gap-2 text-xs text-slate-700 sm:grid-cols-2"><p><strong>Staff:</strong> {selectedStaff.name} ({selectedStaff.staffCode})</p><p><strong>Assigned room:</strong> {selectedStaff.assignedRoom || 'Room not assigned'}</p><p><strong>Role:</strong> {selectedStaff.role}</p><p><strong>Shift:</strong> {selectedShift.name}</p><p><strong>Time:</strong> {formatShiftHours(selectedShift)}</p><p><strong>Working days:</strong> {formValues.workingDays.join(', ') || 'Select days'}</p><p className="sm:col-span-2"><strong>Period:</strong> {formValues.startDate || 'Select start date'} – {formValues.endDate || 'Ongoing'}</p></div></section>}
          <div className="mt-5 flex justify-end gap-2"><button type="button" className={secondaryButtonClass} onClick={clearForm}>Cancel</button><button type="submit" className={`${buttonClass} disabled:bg-blue-700 disabled:text-white disabled:opacity-80`} disabled={saving || optionsLoading || conflictLookupLoading || Boolean(conflictLookupError) || conflictingAssignments.length > 0 || !eligibleStaff.length || !shifts.length}>{saving ? 'Saving…' : formAssignment.id ? 'Save' : 'Assign Shift'}</button></div>
        </form>
      </div>}
      {details && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4" role="dialog" aria-modal="true" aria-label="Assignment details">
        <section className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl">
          <div className="mb-4 flex items-center justify-between"><h2 className="text-lg font-bold text-slate-900">Assignment Details</h2><button type="button" onClick={() => setDetails(null)} aria-label="Close"><X size={20} /></button></div>
          <dl className="grid gap-3 text-sm sm:grid-cols-2">{[['Assignment ID', details.assignmentId], ['Staff ID', details.staffCode], ['Staff Name', details.staffName], ['Position', details.position], ['Department', details.department], ['Shift', details.shiftName], ['Time', `${details.startTime}–${details.endTime} Ethiopian clock`], ['Working Days', details.workingDays?.join(', ')], ['Start Date', details.startDate], ['End Date', details.endDate || 'Ongoing'], ['Assignment Type', details.assignmentType], ['Status', details.status], ['Notes', details.notes || '—'], ['Created', details.createdAt ? new Date(details.createdAt).toLocaleString() : '—'], ['Last Updated', details.updatedAt ? new Date(details.updatedAt).toLocaleString() : '—']].map(([label, value]) => <div key={label}><dt className="text-xs font-semibold text-slate-500">{label}</dt><dd className="mt-1 text-slate-800">{value || '—'}</dd></div>)}</dl>
          {details.history?.length > 0 && <div className="mt-5"><h3 className="mb-2 text-sm font-bold text-slate-800">Assignment History</h3><ul className="space-y-2">{details.history.map((entry, index) => <li key={`${entry.action}-${entry.changedAt}-${index}`} className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-700"><span className="font-semibold capitalize">{entry.action}</span><span className="ml-2 text-slate-500">{entry.changedAt ? new Date(entry.changedAt).toLocaleString() : ''}</span></li>)}</ul></div>}
          <div className="mt-5 flex justify-end"><button type="button" className={secondaryButtonClass} onClick={() => setDetails(null)}>Close</button></div>
        </section>
      </div>}
    </div>
  );
}

function ShiftRequests() {
  const { token, expireSession } = useAuth();
  const [requests, setRequests] = useState([]);
  const [summary, setSummary] = useState({ pending: 0, approved: 0, rejected: 0 });
  const [staffOptions, setStaffOptions] = useState([]);
  const [requestOptions, setRequestOptions] = useState({ staff: [], assignments: [], shifts: [] });
  const [requestOptionsLoading, setRequestOptionsLoading] = useState(true);
  const [filters, setFilters] = useState({ search: '', requestType: 'All', status: 'All', staffId: '' });
  const [selected, setSelected] = useState(null);
  const [newRequestOpen, setNewRequestOpen] = useState(false);
  const [newRequestForm, setNewRequestForm] = useState(newHeadRequestForm);
  const [newRequestSaving, setNewRequestSaving] = useState(false);
  const [newRequestError, setNewRequestError] = useState('');
  const [decisionNote, setDecisionNote] = useState('');
  const [confirmCoverageGaps, setConfirmCoverageGaps] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);

  const loadRequests = useCallback(async (isActive) => {
    if (!token) return;
    setLoading(true);
    setError('');
    try {
      const result = await listShiftRequests(token, filters);
      if (!isActive()) return;
      setRequests(result.data || []);
      setSummary(result.summary || { pending: 0, approved: 0, rejected: 0 });
      setStaffOptions(result.staffOptions || []);
    } catch (loadError) {
      if (!isActive()) return;
      console.error('Unable to load persisted shift requests:', loadError);
      if (loadError.status === 401) {
        expireSession();
        return;
      }
      setError(loadError.message || 'Unable to load shift requests.');
    } finally {
      if (isActive()) setLoading(false);
    }
  }, [expireSession, filters, token]);

  const loadRequestOptions = useCallback(async (isActive) => {
    if (!token) return;
    setRequestOptionsLoading(true);
    try {
      const result = await getClinicHeadShiftRequestOptions(token);
      if (isActive()) setRequestOptions(result.data || { staff: [], assignments: [], shifts: [] });
    } catch (optionsError) {
      if (!isActive()) return;
      console.error('Unable to load active staff and shift options:', optionsError);
      if (optionsError.status === 401) {
        expireSession();
        return;
      }
      setError(optionsError.message || 'Unable to load active staff and shift options.');
    } finally {
      if (isActive()) setRequestOptionsLoading(false);
    }
  }, [expireSession, token]);

  useEffect(() => {
    if (!token) return undefined;
    let active = true;
    void Promise.resolve().then(() => loadRequests(() => active));
    return () => { active = false; };
  }, [filters, loadRequests, refreshKey, token]);

  useEffect(() => {
    if (!token) return undefined;
    let active = true;
    void Promise.resolve().then(() => loadRequestOptions(() => active));
    return () => { active = false; };
  }, [loadRequestOptions, refreshKey, token]);

  useEffect(() => {
    if (!token) return undefined;
    const socket = io('/', { path: '/socket.io', auth: { token } });
    const refreshRequests = () => setRefreshKey((value) => value + 1);
    socket.on('clinic:shift-request-updated', refreshRequests);
    socket.on('clinic:shift-assignment-updated', refreshRequests);
    return () => {
      socket.off('clinic:shift-request-updated', refreshRequests);
      socket.off('clinic:shift-assignment-updated', refreshRequests);
      socket.disconnect();
    };
  }, [token]);

  const showDetails = (request) => {
    setSelected(request);
    setDecisionNote('');
    setConfirmCoverageGaps(false);
    setError('');
    setNotice('');
  };

  const act = async (
    request,
    decision,
    note = decisionNote,
    coverageConfirmation = confirmCoverageGaps
  ) => {
    setSaving(`${request.id}:${decision}`);
    setError('');
    setNotice('');
    try {
      const result = await decideShiftRequest(token, request.id, decision, {
        decisionNote: note,
        confirmCoverageGaps: coverageConfirmation,
      });
      setNotice(result.message || `Request ${request.requestNumber} ${decision.toLowerCase()}.`);
      setSelected(null);
      setRefreshKey((value) => value + 1);
    } catch (decisionError) {
      console.error(`Unable to ${decision.toLowerCase()} shift request:`, decisionError);
      if (decisionError.status === 401) {
        expireSession();
        return;
      }
      setError(decisionError.message || 'Unable to update shift request.');
      if (decisionError.checks) {
        setSelected({ ...request, checks: decisionError.checks });
        setConfirmCoverageGaps(false);
      }
    } finally {
      setSaving('');
    }
  };

  const shiftDetails = (shift) => (
    <span>
      {shift?.name || '—'}
      <span className="block text-xs font-normal text-slate-500">
        {shift?.startTime || '—'}–{shift?.endTime || '—'}
      </span>
    </span>
  );
  const statusTone = (status) => status === 'Approved'
    ? 'bg-emerald-100 text-emerald-800'
    : status === 'Rejected'
      ? 'bg-rose-100 text-rose-800'
      : status === 'Pending'
        ? 'bg-amber-100 text-amber-800'
        : 'bg-slate-100 text-slate-600';
  const selectedConflicts = selected?.checks?.conflicts || [];
  const selectedCoverageGaps = selected?.checks?.coverageGaps || [];
  const approveFromList = (request) => {
    if (request.checks?.coverageGaps?.length) {
      showDetails(request);
      return;
    }
    void act(request, 'Approved', '', false);
  };
  const selectedRequestStaff = requestOptions.staff.find((staff) => staff.id === newRequestForm.requesterUserId);
  const staffAssignments = requestOptions.assignments.filter(
    (assignment) => assignment.staffId === newRequestForm.requesterUserId
  );
  const currentAssignment = staffAssignments.find(
    (assignment) => assignment.id === newRequestForm.currentAssignmentId
  );
  const swapAssignment = requestOptions.assignments.find(
    (assignment) => assignment.id === newRequestForm.swapPartnerAssignmentId
  );
  const requestedShift = newRequestForm.requestType === 'Shift Swap'
    ? swapAssignment?.shift
    : requestOptions.shifts.find((shift) => shift.id === newRequestForm.requestedShiftId);

  const updateNewRequestForm = (key, value) => {
    setNewRequestForm((current) => ({ ...current, [key]: value }));
  };
  const openNewRequest = () => {
    setNewRequestError('');
    setNewRequestForm(newHeadRequestForm());
    setNewRequestOpen(true);
  };
  const selectRequestingStaff = (staffId) => {
    const firstAssignment = requestOptions.assignments.find((assignment) => assignment.staffId === staffId);
    const today = localDateKey();
    setNewRequestForm((current) => ({
      ...current,
      requesterUserId: staffId,
      currentAssignmentId: firstAssignment?.id || '',
      requestedShiftId: '',
      swapPartnerAssignmentId: '',
      effectiveDate: firstAssignment?.startDate && firstAssignment.startDate > today
        ? firstAssignment.startDate
        : today,
      endDate: '',
      workingDays: firstAssignment?.workingDays || [],
    }));
  };
  const selectCurrentAssignment = (assignmentId) => {
    const assignment = staffAssignments.find((item) => item.id === assignmentId);
    const today = localDateKey();
    setNewRequestForm((current) => ({
      ...current,
      currentAssignmentId: assignmentId,
      effectiveDate: assignment?.startDate && assignment.startDate > today
        ? assignment.startDate
        : today,
      endDate: '',
      workingDays: assignment?.workingDays || [],
    }));
  };
  const toggleRequestWorkingDay = (day) => {
    setNewRequestForm((current) => ({
      ...current,
      workingDays: current.workingDays.includes(day)
        ? current.workingDays.filter((item) => item !== day)
        : [...current.workingDays, day],
    }));
  };
  const submitNewRequest = async (event) => {
    event.preventDefault();
    if (!selectedRequestStaff || !currentAssignment) {
      setNewRequestError('Select an active staff member with an active shift assignment.');
      return;
    }
    if (!newRequestForm.workingDays.length) {
      setNewRequestError('Select at least one working day.');
      return;
    }
    if (!newRequestForm.effectiveDate) {
      setNewRequestError('Select a start date.');
      return;
    }
    if (newRequestForm.endDate && newRequestForm.endDate < newRequestForm.effectiveDate) {
      setNewRequestError('End date must be on or after the start date.');
      return;
    }
    if (newRequestForm.requestType === 'Shift Change' && !newRequestForm.requestedShiftId) {
      setNewRequestError('Select a requested shift.');
      return;
    }
    if (newRequestForm.requestType === 'Shift Swap' && !swapAssignment) {
      setNewRequestError('Select an active swap partner assignment.');
      return;
    }
    setNewRequestSaving(true);
    setNewRequestError('');
    setError('');
    setNotice('');
    try {
      const result = await createClinicHeadShiftRequest(token, {
        requestType: newRequestForm.requestType,
        requesterUserId: newRequestForm.requesterUserId,
        currentAssignmentId: newRequestForm.currentAssignmentId,
        requestedShiftId: requestedShift?.id || '',
        swapPartnerAssignmentId: newRequestForm.requestType === 'Shift Swap'
          ? newRequestForm.swapPartnerAssignmentId
          : undefined,
        effectiveDate: newRequestForm.effectiveDate,
        endDate: newRequestForm.endDate || null,
        workingDays: newRequestForm.workingDays,
        reason: newRequestForm.reason,
      });
      setNewRequestOpen(false);
      setNotice(result.message || 'New shift request submitted.');
      setSelected(result.data || null);
      setDecisionNote('');
      setConfirmCoverageGaps(false);
      setRefreshKey((value) => value + 1);
    } catch (requestError) {
      console.error('Unable to create Clinic Head shift request:', requestError);
      if (requestError.status === 401) {
        expireSession();
        return;
      }
      setNewRequestError(requestError.message || 'Unable to save the shift request.');
    } finally {
      setNewRequestSaving(false);
    }
  };

  return (
    <div>
      <PageHeading
        title="Shift Change / Swap Requests"
        description="Review persisted staff requests, check schedule conflicts and room coverage, then record a decision."
        action={<div className="flex flex-wrap gap-2"><button type="button" className={buttonClass} disabled={requestOptionsLoading} onClick={openNewRequest}><Plus size={16} />New Request</button><button type="button" className={secondaryButtonClass} disabled={loading} onClick={() => setRefreshKey((value) => value + 1)}><RefreshCw size={15} className={loading ? 'animate-spin' : ''} />Refresh</button></div>}
      />
      <ShiftManagementTabs />
      {notice && <p role="status" className="mb-3 flex items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800"><CheckCircle2 size={16} />{notice}</p>}
      {error && <p role="alert" className="mb-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        {[
          ['Pending', summary.pending ?? 0],
          ['Approved', summary.approved ?? 0],
          ['Rejected', summary.rejected ?? 0],
        ].map(([label, value]) => (
          <article key={label} className={`${panelClass} p-4`}>
            <p className="text-xs font-semibold text-slate-500">{label} requests</p>
            <p className="mt-1 text-2xl font-bold text-slate-900">{value}</p>
          </article>
        ))}
      </div>
      <section className={`${panelClass} mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4`}>
        <label className="relative sm:col-span-2 lg:col-span-1">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input className={`${inputClass} pl-9`} aria-label="Search shift requests" placeholder="Search staff, request, reason" value={filters.search} onChange={(event) => setFilters((current) => ({ ...current, search: event.target.value }))} />
        </label>
        <label className="flex items-center gap-2 text-xs font-semibold text-slate-600"><Filter size={15} />Request type
          <select className={inputClass} value={filters.requestType} onChange={(event) => setFilters((current) => ({ ...current, requestType: event.target.value }))}><option>All</option><option>Shift Change</option><option>Shift Swap</option></select>
        </label>
        <label className="text-xs font-semibold text-slate-600">Status
          <select className={`${inputClass} mt-1`} value={filters.status} onChange={(event) => setFilters((current) => ({ ...current, status: event.target.value }))}><option>All</option><option>Pending</option><option>Approved</option><option>Rejected</option></select>
        </label>
        <label className="text-xs font-semibold text-slate-600">Staff member
          <select className={`${inputClass} mt-1`} value={filters.staffId} onChange={(event) => setFilters((current) => ({ ...current, staffId: event.target.value }))}><option value="">All staff</option>{staffOptions.map((staff) => <option key={staff.id} value={staff.id}>{staff.name}</option>)}</select>
        </label>
      </section>
      <TableWrapper>
        <TableHead><Th>Request</Th><Th>Requesting Staff</Th><Th>Current Shift</Th><Th>Requested Shift</Th><Th>Dates / Working Days</Th><Th>Reason</Th><Th>Status</Th><Th>Checks</Th><Th>Actions</Th></TableHead>
        <tbody>
          {loading ? <TableEmpty colSpan={9} message="Loading shift requests…" /> : requests.length ? requests.map((request) => (
            <tr key={request.id} className="hover:bg-slate-50/70">
              <Td><p className="font-semibold">{request.requestNumber}</p><p className="text-xs text-slate-500">{request.requestType}</p></Td>
              <Td><p className="font-semibold">{request.requester?.name || '—'}</p><p className="text-xs text-slate-500">{request.requester?.role || '—'} · {request.requester?.assignedRoom || 'Room not assigned'}</p>{request.swapPartner && <p className="mt-1 text-xs text-slate-500">Swap: {request.swapPartner.name}</p>}</Td>
              <Td>{shiftDetails(request.currentShift)}</Td>
              <Td>{shiftDetails(request.requestedShift)}</Td>
              <Td>{request.effectiveDate || '—'} – {request.endDate || 'Ongoing'}<p className="mt-1 text-xs text-slate-500">{request.workingDays.join(', ') || '—'}</p></Td>
              <Td className="max-w-48"><span className="line-clamp-2">{request.reason}</span></Td>
              <Td><span className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-semibold ${statusTone(request.status)}`}>{request.status}</span></Td>
              <Td>{request.checks?.conflicts?.length ? <span className="text-xs font-semibold text-rose-700">Conflict</span> : request.checks?.coverageGaps?.length ? <span className="text-xs font-semibold text-amber-700">Coverage warning</span> : <span className="text-xs text-emerald-700">Clear</span>}</Td>
              <Td><div className="flex flex-wrap items-center gap-2"><button type="button" className="text-xs font-semibold text-blue-700 hover:underline" onClick={() => showDetails(request)}>View details</button>{request.status === 'Pending' && <><button type="button" className="text-xs font-semibold text-rose-700 hover:underline disabled:cursor-not-allowed disabled:opacity-50" onClick={() => void act(request, 'Rejected', '', false)} disabled={Boolean(saving)}>Reject</button><button type="button" className="text-xs font-semibold text-emerald-700 hover:underline disabled:cursor-not-allowed disabled:opacity-50" onClick={() => approveFromList(request)} disabled={Boolean(saving) || Boolean(request.checks?.conflicts?.length)}>Approve</button></>}</div></Td>
            </tr>
          )) : <TableEmpty colSpan={9} message="No shift requests match the selected filters." />}
        </tbody>
      </TableWrapper>

      {newRequestOpen && (
        <div className="fixed bottom-0 left-0 right-0 top-16 z-40 flex items-center justify-center bg-slate-950/40 p-3 lg:left-64 sm:p-5" role="dialog" aria-modal="true" aria-labelledby="new-shift-request-title">
          <section className="max-h-full w-full max-w-3xl overflow-y-auto rounded-2xl bg-white p-4 shadow-2xl sm:p-6">
            <header className="mb-5 flex items-start justify-between gap-3">
              <div><h2 id="new-shift-request-title" className="text-lg font-bold text-slate-900">New Swap / Change Request</h2><p className="mt-1 text-sm text-slate-500">Create a request on behalf of an active clinic staff member.</p></div>
              <button type="button" aria-label="Close new request" onClick={() => setNewRequestOpen(false)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><X size={20} /></button>
            </header>
            {newRequestError && <p role="alert" className="mb-4 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{newRequestError}</p>}
            {requestOptionsLoading && <p className="mb-4 text-sm text-slate-500">Loading active staff and shift options…</p>}
            <form onSubmit={submitNewRequest} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="text-xs font-semibold text-slate-600">Request Type
                  <select className={`${inputClass} mt-1`} value={newRequestForm.requestType} onChange={(event) => updateNewRequestForm('requestType', event.target.value)}>
                    <option>Shift Change</option><option>Shift Swap</option>
                  </select>
                </label>
                <label className="text-xs font-semibold text-slate-600">Requesting Staff
                  <select className={`${inputClass} mt-1`} value={newRequestForm.requesterUserId} onChange={(event) => selectRequestingStaff(event.target.value)} required>
                    <option value="">Choose active staff</option>
                    {requestOptions.staff.map((staff) => <option key={staff.id} value={staff.id}>{staff.name} · {staff.role} · {staff.assignedRoom || 'Room not assigned'}</option>)}
                  </select>
                </label>
                <label className="text-xs font-semibold text-slate-600">Staff ID
                  <input className={`${inputClass} mt-1 bg-slate-50`} value={selectedRequestStaff?.id || '—'} readOnly />
                </label>
                <label className="text-xs font-semibold text-slate-600">Staff Name
                  <input className={`${inputClass} mt-1 bg-slate-50`} value={selectedRequestStaff?.name || '—'} readOnly />
                </label>
                <label className="text-xs font-semibold text-slate-600">Role
                  <input className={`${inputClass} mt-1 bg-slate-50`} value={selectedRequestStaff?.role || '—'} readOnly />
                </label>
                <label className="text-xs font-semibold text-slate-600">Assigned Room
                  <input className={`${inputClass} mt-1 bg-slate-50`} value={currentAssignment?.assignedRoom || selectedRequestStaff?.assignedRoom || 'Room not assigned'} readOnly />
                </label>
                <label className="text-xs font-semibold text-slate-600 sm:col-span-2">Current Shift Assignment
                  <select className={`${inputClass} mt-1`} value={newRequestForm.currentAssignmentId} onChange={(event) => selectCurrentAssignment(event.target.value)} required disabled={!staffAssignments.length}>
                    <option value="">Choose current assignment</option>
                    {staffAssignments.map((assignment) => <option key={assignment.id} value={assignment.id}>{assignment.shift?.name || 'Shift'} · {assignment.shift?.startTime || '—'}–{assignment.shift?.endTime || '—'} · {assignment.startDate || '—'} to {assignment.endDate || 'Ongoing'}</option>)}
                  </select>
                </label>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs sm:col-span-2">
                  <p className="font-semibold text-slate-600">Current Shift Details</p>
                  <p className="mt-1 text-sm text-slate-800">{currentAssignment?.shift?.name || '—'} · {currentAssignment?.shift?.startTime || '—'}–{currentAssignment?.shift?.endTime || '—'}</p>
                  <p className="mt-1 text-slate-500">Working days: {currentAssignment?.workingDays?.join(', ') || '—'}</p>
                </div>
                {newRequestForm.requestType === 'Shift Swap' ? (
                  <label className="text-xs font-semibold text-slate-600 sm:col-span-2">Swap Partner
                    <select className={`${inputClass} mt-1`} value={newRequestForm.swapPartnerAssignmentId} onChange={(event) => updateNewRequestForm('swapPartnerAssignmentId', event.target.value)} required>
                      <option value="">Choose staff and current shift</option>
                      {requestOptions.assignments.filter((assignment) => assignment.staffId !== newRequestForm.requesterUserId).map((assignment) => <option key={assignment.id} value={assignment.id}>{assignment.staffName} · {assignment.role} · {assignment.assignedRoom || 'Room not assigned'} · {assignment.shift?.name || 'Shift'} ({assignment.shift?.startTime || '—'}–{assignment.shift?.endTime || '—'})</option>)}
                    </select>
                  </label>
                ) : (
                  <label className="text-xs font-semibold text-slate-600 sm:col-span-2">Requested Shift
                    <select className={`${inputClass} mt-1`} value={newRequestForm.requestedShiftId} onChange={(event) => updateNewRequestForm('requestedShiftId', event.target.value)} required>
                      <option value="">Choose active shift</option>
                      {requestOptions.shifts.map((shift) => <option key={shift.id} value={shift.id}>{shift.name} · {shift.startTime || '—'}–{shift.endTime || '—'} · {shift.workingDays?.join(', ') || 'Days not set'}</option>)}
                    </select>
                  </label>
                )}
                <div className="rounded-lg border border-blue-100 bg-blue-50 p-3 text-xs sm:col-span-2">
                  <p className="font-semibold text-blue-800">Requested Shift Hours</p>
                  <p className="mt-1 text-sm text-blue-900">{requestedShift?.name || '—'} · {requestedShift?.startTime || '—'}–{requestedShift?.endTime || '—'}</p>
                  <p className="mt-1 text-blue-700">Scheduled days: {requestedShift?.workingDays?.join(', ') || '—'}</p>
                </div>
                <label className="text-xs font-semibold text-slate-600">Start Date
                  <input type="date" className={`${inputClass} mt-1`} value={newRequestForm.effectiveDate} onChange={(event) => updateNewRequestForm('effectiveDate', event.target.value)} required />
                </label>
                <label className="text-xs font-semibold text-slate-600">End Date (optional)
                  <input type="date" min={newRequestForm.effectiveDate || undefined} className={`${inputClass} mt-1`} value={newRequestForm.endDate} onChange={(event) => updateNewRequestForm('endDate', event.target.value)} />
                </label>
              </div>
              <fieldset>
                <legend className="mb-2 text-xs font-semibold text-slate-600">Working Days</legend>
                <div className="flex flex-wrap gap-2">
                  {WEEKDAYS.map((day) => <label key={day} className={`inline-flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium ${newRequestForm.workingDays.includes(day) ? 'border-blue-300 bg-blue-50 text-blue-800' : 'border-slate-200 text-slate-600'}`}><input type="checkbox" checked={newRequestForm.workingDays.includes(day)} onChange={() => toggleRequestWorkingDay(day)} />{day}</label>)}
                </div>
              </fieldset>
              <label className="block text-xs font-semibold text-slate-600">Reason
                <textarea className={`${inputClass} mt-1`} rows="3" maxLength="1000" value={newRequestForm.reason} onChange={(event) => updateNewRequestForm('reason', event.target.value)} required />
              </label>
              <footer className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-4">
                <button type="button" className={secondaryButtonClass} onClick={() => setNewRequestOpen(false)} disabled={newRequestSaving}>Cancel</button>
                <button type="submit" className={buttonClass} disabled={newRequestSaving || requestOptionsLoading}>{newRequestSaving ? 'Saving…' : 'Submit Request'}</button>
              </footer>
            </form>
          </section>
        </div>
      )}

      {selected && (
        <div className="fixed bottom-0 left-0 right-0 top-16 z-40 flex items-center justify-center bg-slate-950/40 p-3 lg:left-64 sm:p-5" role="dialog" aria-modal="true" aria-label="Shift request details">
          <section className="max-h-full w-full max-w-3xl overflow-y-auto rounded-2xl bg-white p-4 shadow-2xl sm:p-6">
            <header className="mb-4 flex items-start justify-between gap-3">
              <div><p className="text-xs font-bold uppercase tracking-wide text-blue-700">{selected.requestType}</p><h2 className="mt-1 text-lg font-bold text-slate-900">{selected.requestNumber}</h2></div>
              <button type="button" aria-label="Close details" onClick={() => setSelected(null)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><X size={20} /></button>
            </header>
            <dl className="grid gap-3 text-sm sm:grid-cols-2">
              <div><dt className="text-xs font-semibold text-slate-500">Requesting Staff</dt><dd className="mt-1 font-medium text-slate-800">{selected.requester?.name || '—'} · {selected.requester?.role || '—'}</dd><dd className="text-xs text-slate-500">{selected.requester?.assignedRoom || 'Room not assigned'}</dd></div>
              {selected.swapPartner && <div><dt className="text-xs font-semibold text-slate-500">Swap Partner</dt><dd className="mt-1 font-medium text-slate-800">{selected.swapPartner.name} · {selected.swapPartner.role}</dd><dd className="text-xs text-slate-500">{selected.swapPartner.assignedRoom || 'Room not assigned'}</dd></div>}
              <div><dt className="text-xs font-semibold text-slate-500">Current Shift</dt><dd className="mt-1 font-medium text-slate-800">{selected.currentShift?.name || '—'} · {selected.currentShift?.startTime || '—'}–{selected.currentShift?.endTime || '—'}</dd><dd className="text-xs text-slate-500">{selected.currentShift?.workingDays?.join(', ') || 'Scheduled days not set'}</dd></div>
              <div><dt className="text-xs font-semibold text-slate-500">Requested Shift</dt><dd className="mt-1 font-medium text-slate-800">{selected.requestedShift?.name || '—'} · {selected.requestedShift?.startTime || '—'}–{selected.requestedShift?.endTime || '—'}</dd><dd className="text-xs text-slate-500">{selected.requestedShift?.workingDays?.join(', ') || 'Scheduled days not set'}</dd></div>
              <div><dt className="text-xs font-semibold text-slate-500">Effective Period</dt><dd className="mt-1 text-slate-800">{selected.effectiveDate || '—'} – {selected.endDate || 'Ongoing'}</dd><dd className="text-xs text-slate-500">Working days: {selected.workingDays.join(', ') || '—'}</dd></div>
              <div><dt className="text-xs font-semibold text-slate-500">Status</dt><dd className="mt-1"><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${statusTone(selected.status)}`}>{selected.status}</span></dd></div>
              <div className="sm:col-span-2"><dt className="text-xs font-semibold text-slate-500">Reason</dt><dd className="mt-1 whitespace-pre-wrap text-slate-800">{selected.reason}</dd></div>
              {selected.decisionNote && <div className="sm:col-span-2"><dt className="text-xs font-semibold text-slate-500">Decision Note</dt><dd className="mt-1 text-slate-800">{selected.decisionNote}</dd></div>}
            </dl>
            {selectedConflicts.length > 0 && <div role="alert" className="mt-4 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"><p className="flex items-center gap-2 font-semibold"><AlertTriangle size={16} />Schedule conflicts must be resolved before approval.</p><ul className="mt-2 list-disc space-y-1 pl-5">{selectedConflicts.map((item, index) => <li key={`${index}-${item}`}>{item}</li>)}</ul></div>}
            {selectedCoverageGaps.length > 0 && <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"><p className="flex items-center gap-2 font-semibold"><AlertTriangle size={16} />Potential room coverage gap</p><ul className="mt-2 list-disc space-y-1 pl-5">{selectedCoverageGaps.map((item, index) => <li key={`${index}-${item.message}`}>{item.message}</li>)}</ul>{selected.status === 'Pending' && <label className="mt-3 flex items-start gap-2 text-xs font-medium"><input type="checkbox" className="mt-0.5" checked={confirmCoverageGaps} onChange={(event) => setConfirmCoverageGaps(event.target.checked)} />I reviewed this coverage warning and confirm that the Clinic Head may proceed.</label>}</div>}
            {selected.status === 'Pending' && <label className="mt-4 block text-xs font-semibold text-slate-600">Decision Note (optional)<textarea className={`${inputClass} mt-1`} rows="2" maxLength="1000" value={decisionNote} onChange={(event) => setDecisionNote(event.target.value)} /></label>}
            <footer className="mt-5 flex flex-wrap justify-end gap-2">
              <button type="button" className={secondaryButtonClass} onClick={() => setSelected(null)} disabled={Boolean(saving)}>Close</button>
              {selected.status === 'Pending' && <>
                <button type="button" className="inline-flex items-center justify-center rounded-lg border border-rose-200 bg-white px-4 py-2.5 text-sm font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50" onClick={() => act(selected, 'Rejected')} disabled={Boolean(saving)}>{saving.endsWith(':Rejected') ? 'Rejecting…' : 'Reject'}</button>
                <button type="button" className={buttonClass} onClick={() => act(selected, 'Approved')} disabled={Boolean(saving) || selectedConflicts.length > 0 || (selectedCoverageGaps.length > 0 && !confirmCoverageGaps)}>{saving.endsWith(':Approved') ? 'Approving…' : 'Approve'}</button>
              </>}
            </footer>
          </section>
        </div>
      )}
    </div>
  );
}

function ShiftHistory() {
  const { token } = useAuth();
  const [historyRows, setHistoryRows] = useState([]);
  const [filters, setFilters] = useState({
    search: '',
    staffId: '',
    action: 'All',
    shiftId: '',
    status: 'All',
    date: '',
  });
  const [refreshKey, setRefreshKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [todayKey] = useState(() => {
    const today = new Date();
    return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  });

  useEffect(() => {
    if (!token) return undefined;
    let active = true;
    listShiftManagementHistory(token)
      .then((result) => {
        if (!active) return;
        setHistoryRows(Array.isArray(result.data) ? result.data : []);
      })
      .catch((loadError) => {
        if (active) setError(loadError.message || 'Unable to load shift history.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [token, refreshKey]);

  useEffect(() => {
    if (!token) return undefined;
    const socket = io('/', { path: '/socket.io', auth: { token } });
    const refreshHistory = () => setRefreshKey((value) => value + 1);
    socket.on('clinic:shift-updated', refreshHistory);
    socket.on('clinic:shift-assignment-updated', refreshHistory);
    socket.on('clinic:shift-request-updated', refreshHistory);
    return () => {
      socket.off('clinic:shift-updated', refreshHistory);
      socket.off('clinic:shift-assignment-updated', refreshHistory);
      socket.off('clinic:shift-request-updated', refreshHistory);
      socket.disconnect();
    };
  }, [token]);

  const refreshHistory = () => {
    setLoading(true);
    setError('');
    setRefreshKey((value) => value + 1);
  };
  const localDayKey = (value) => {
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return '';
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  };
  const staffOptionsById = new Map();
  const shiftOptionsById = new Map();
  historyRows.forEach((entry) => {
    [entry.staff, entry.previousStaff, entry.swapPartner].filter(Boolean).forEach((staff) => {
      if (staff.id) staffOptionsById.set(staff.id, staff);
    });
    [entry.shift, entry.currentShift, entry.requestedShift].filter(Boolean).forEach((shift) => {
      if (shift.id) shiftOptionsById.set(shift.id, shift);
    });
  });
  const staffOptions = [...staffOptionsById.values()].sort((first, second) => first.name.localeCompare(second.name));
  const shiftOptions = [...shiftOptionsById.values()].sort((first, second) => first.name.localeCompare(second.name));
  const normalizedQuery = filters.search.trim().toLowerCase();
  const filtered = historyRows.filter((entry) => {
    const staffIds = [entry.staff?.id, entry.previousStaff?.id, entry.swapPartner?.id].filter(Boolean);
    const shiftIds = [entry.shift?.id, entry.currentShift?.id, entry.requestedShift?.id].filter(Boolean);
    const searchValues = [
      entry.action,
      entry.status,
      entry.timestamp,
      entry.staff?.name,
      entry.staff?.role,
      entry.staff?.assignedRoom,
      entry.previousStaff?.name,
      entry.previousStaff?.role,
      entry.swapPartner?.name,
      entry.swapPartner?.role,
      entry.swapPartner?.assignedRoom,
      entry.shift?.name,
      entry.currentShift?.name,
      entry.requestedShift?.name,
      entry.shift?.startTime,
      entry.shift?.endTime,
      entry.startDate,
      entry.endDate,
      ...(entry.workingDays || []),
      entry.actor?.name,
      entry.actor?.role,
      entry.reason,
      entry.note,
      entry.requestNumber,
    ];
    return (!normalizedQuery || searchValues.some((value) => String(value || '').toLowerCase().includes(normalizedQuery)))
      && (!filters.staffId || staffIds.includes(filters.staffId))
      && (filters.action === 'All' || entry.action === filters.action)
      && (!filters.shiftId || shiftIds.includes(filters.shiftId))
      && (filters.status === 'All' || entry.status === filters.status)
      && (!filters.date || localDayKey(entry.timestamp) === filters.date);
  });
  const summary = [
    ['Total logged events', historyRows.length],
    ['Shift assignments / reassignments', historyRows.filter((entry) => ['Shift Assigned', 'Shift Reassigned'].includes(entry.action)).length],
    ['Approved / rejected requests', historyRows.filter((entry) => /^(Swap|Shift Change) (Approved|Rejected)$/.test(entry.action)).length],
    ["Today's updates", historyRows.filter((entry) => localDayKey(entry.timestamp) === todayKey).length],
  ];
  const statusClass = (status) => status === 'Approved'
    ? 'bg-emerald-100 text-emerald-800'
    : status === 'Rejected'
      ? 'bg-rose-100 text-rose-800'
      : 'bg-slate-100 text-slate-700';
  const displayShift = (shift) => shift
    ? `${shift.name || '—'} · ${shift.startTime || '—'}–${shift.endTime || '—'}`
    : '—';
  return (
    <div>
      <PageHeading title="Shift History" description="Chronological, read-only log of shift creation, assignments, reassignments, changes, and request decisions." action={<button type="button" className={secondaryButtonClass} disabled={loading} onClick={refreshHistory}><RefreshCw size={15} className={loading ? 'animate-spin' : ''} />Refresh</button>} />
      <ShiftManagementTabs />
      {error && <p role="alert" className="mb-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {summary.map(([label, value]) => <article key={label} className={`${panelClass} p-4`}><p className="text-xs font-semibold text-slate-500">{label}</p><p className="mt-1 text-2xl font-bold text-slate-900">{value ?? '—'}</p></article>)}
      </div>
      <section className={`${panelClass} mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-6`}>
        <label className="relative sm:col-span-2 xl:col-span-2">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
          <input className={`${inputClass} pl-9`} value={filters.search} onChange={(event) => setFilters((current) => ({ ...current, search: event.target.value }))} placeholder="Search staff, action, shift, reason" aria-label="Search shift history" />
        </label>
        <label className="text-xs font-semibold text-slate-600">Staff member
          <select className={`${inputClass} mt-1`} value={filters.staffId} onChange={(event) => setFilters((current) => ({ ...current, staffId: event.target.value }))}><option value="">All staff</option>{staffOptions.map((staff) => <option key={staff.id} value={staff.id}>{staff.name}</option>)}</select>
        </label>
        <label className="text-xs font-semibold text-slate-600">Action type
          <select className={`${inputClass} mt-1`} value={filters.action} onChange={(event) => setFilters((current) => ({ ...current, action: event.target.value }))}><option>All</option>{[...new Set(historyRows.map((entry) => entry.action))].sort().map((action) => <option key={action}>{action}</option>)}</select>
        </label>
        <label className="text-xs font-semibold text-slate-600">Shift
          <select className={`${inputClass} mt-1`} value={filters.shiftId} onChange={(event) => setFilters((current) => ({ ...current, shiftId: event.target.value }))}><option value="">All shifts</option>{shiftOptions.map((shift) => <option key={shift.id} value={shift.id}>{shift.name}</option>)}</select>
        </label>
        <label className="text-xs font-semibold text-slate-600">Status
          <select className={`${inputClass} mt-1`} value={filters.status} onChange={(event) => setFilters((current) => ({ ...current, status: event.target.value }))}><option>All</option><option>Completed</option><option>Approved</option><option>Rejected</option></select>
        </label>
        <label className="text-xs font-semibold text-slate-600">Date
          <input type="date" className={`${inputClass} mt-1`} value={filters.date} onChange={(event) => setFilters((current) => ({ ...current, date: event.target.value }))} />
        </label>
      </section>
      <TableWrapper>
        <TableHead><Th>Timestamp</Th><Th>Action</Th><Th>Staff / Swap Partner</Th><Th>Shift &amp; Schedule</Th><Th>Actor</Th><Th>Reason / Note</Th><Th>Status</Th></TableHead>
        <tbody>
          {loading ? <TableEmpty colSpan={7} message="Loading shift history…" /> : filtered.length ? filtered.map((entry) => (
            <tr key={entry.id} className="align-top hover:bg-slate-50/70">
              <Td className="whitespace-nowrap">{entry.timestamp ? new Date(entry.timestamp).toLocaleString() : '—'}</Td>
              <Td className="font-semibold">{entry.action || '—'}{entry.requestNumber && <span className="mt-1 block text-xs font-normal text-slate-500">{entry.requestNumber}</span>}</Td>
              <Td><p className="font-semibold">{entry.staff?.name || '—'}</p><p className="text-xs text-slate-500">{entry.staff?.role || '—'} · {entry.staff?.assignedRoom || 'Room not assigned'}</p>{entry.previousStaff && <p className="mt-1 text-xs text-slate-500">Previously: {entry.previousStaff.name} · {entry.previousStaff.role} · {entry.previousStaff.assignedRoom}</p>}{entry.swapPartner && <p className="mt-1 text-xs text-slate-500">Swap partner: {entry.swapPartner.name} · {entry.swapPartner.role} · {entry.swapPartner.assignedRoom}</p>}</Td>
              <Td><p className="font-medium">{entry.currentShift && entry.requestedShift ? `${displayShift(entry.currentShift)} → ${displayShift(entry.requestedShift)}` : displayShift(entry.shift)}</p><p className="mt-1 text-xs text-slate-500">{entry.startDate || entry.endDate ? `${entry.startDate || '—'} – ${entry.endDate || 'Ongoing'}` : '—'}</p><p className="text-xs text-slate-500">{entry.workingDays?.join(', ') || '—'}</p></Td>
              <Td>{entry.actor?.name || '—'}<p className="text-xs text-slate-500">{entry.actor?.role || '—'}</p></Td>
              <Td className="max-w-56 whitespace-pre-wrap">{entry.reason || '—'}{entry.note && entry.note !== '—' && <p className="mt-1 text-xs text-slate-500">Note: {entry.note}</p>}</Td>
              <Td><span className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-semibold ${statusClass(entry.status)}`}>{entry.status || '—'}</span></Td>
            </tr>
          )) : <TableEmpty colSpan={7} message={historyRows.length ? 'No shift history matches the selected filters.' : 'No shift history events have been recorded yet.'} />}
        </tbody>
      </TableWrapper>
    </div>
  );
}

export {
  ShiftDashboard, ShiftList, AssignStaff, ShiftRequests, ShiftHistory, ShiftManagementTabs,
};

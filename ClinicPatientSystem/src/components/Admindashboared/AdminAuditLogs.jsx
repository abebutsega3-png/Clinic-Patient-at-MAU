import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Download,
  Eye,
  FilterX,
  Info,
  Printer,
  RefreshCw,
  Search,
  ShieldAlert,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { Link, Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';

const initialData = {
  summary: {
    totalActivities: 0,
    successfulActivities: 0,
    failedActivities: 0,
    warningActivities: 0,
    securityEvents: 0,
    activeUsers: 0,
  },
  events: [],
  pagination: { page: 1, limit: 20, total: 0, pages: 1 },
  options: { users: [], roles: [], modules: [], actions: [], departments: [] },
};

const dateInputValue = (date) => {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
};
const defaultEnd = dateInputValue(new Date());
const startDateDefault = (() => {
  const date = new Date(`${defaultEnd}T12:00:00`);
  date.setDate(date.getDate() - 29);
  return dateInputValue(date);
})();

const formatTimestamp = (value) => {
  if (!value) return 'Not Available';
  const timestamp = new Date(value);
  return Number.isNaN(timestamp.getTime()) ? 'Not Available' : timestamp.toLocaleString();
};

const formatValue = (value) => {
  if (value === null || value === undefined || value === '') return 'Not Available';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
};

const csvCell = (value) => {
  const text = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
};

const safeSpreadsheetCell = (value) => (
  typeof value === 'string' && /^[=+\-@\t\r]/.test(value) ? `'${value}` : value ?? 'Not Available'
);

const summaryCards = [
  { key: 'totalActivities', label: 'Total Activities', Icon: ClipboardList, color: 'bg-blue-50 text-blue-700' },
  { key: 'successfulActivities', label: 'Successful Activities', Icon: CheckCircle2, color: 'bg-emerald-50 text-emerald-700' },
  { key: 'failedActivities', label: 'Failed Activities', Icon: XCircle, color: 'bg-rose-50 text-rose-700' },
  { key: 'securityEvents', label: 'Security Events', Icon: ShieldAlert, color: 'bg-amber-50 text-amber-700' },
  { key: 'activeUsers', label: 'Active Users', Icon: Users, color: 'bg-violet-50 text-violet-700' },
];

const statusStyles = {
  success: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  failure: 'bg-rose-50 text-rose-700 ring-rose-600/20',
  warning: 'bg-amber-50 text-amber-700 ring-amber-600/20',
};

const statusLabel = (value) => ({
  success: 'Success',
  failure: 'Failed',
  warning: 'Warning',
}[value] || 'Not Available');

async function requestAuditApi(url, token) {
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload?.success) {
    throw new Error(payload?.message || `Audit log request failed (${response.status}).`);
  }
  return payload.data;
}

function getDateRange(preset) {
  const end = new Date(`${dateInputValue(new Date())}T12:00:00`);
  const start = new Date(end);
  if (preset === 'yesterday') {
    start.setDate(start.getDate() - 1);
    return { startDate: dateInputValue(start), endDate: dateInputValue(start) };
  }
  if (preset === 'last_7_days') start.setDate(start.getDate() - 6);
  else if (preset === 'last_30_days') start.setDate(start.getDate() - 29);
  else if (preset === 'this_month') start.setDate(1);
  return { startDate: dateInputValue(start), endDate: dateInputValue(end) };
}

export default function AdminAuditLogs() {
  const { token, user } = useAuth();
  const hasAdminRole = [user?.activeRole, user?.role, ...(Array.isArray(user?.roles) ? user.roles : [])]
    .filter(Boolean)
    .some((value) => String(value).toLowerCase() === 'admin');
  const [data, setData] = useState(initialData);
  const [startDate, setStartDate] = useState(startDateDefault);
  const [endDate, setEndDate] = useState(defaultEnd);
  const [datePreset, setDatePreset] = useState('last_30_days');
  const [searchTerm, setSearchTerm] = useState('');
  const [search, setSearch] = useState('');
  const [userId, setUserId] = useState('');
  const [role, setRole] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [module, setModule] = useState('');
  const [action, setAction] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(20);
  const [sortBy, setSortBy] = useState('createdAt');
  const [sortOrder, setSortOrder] = useState('desc');
  const [refreshKey, setRefreshKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [detail, setDetail] = useState(null);
  const [printedAt] = useState(() => new Date().toLocaleString());

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(searchTerm.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchTerm]);

  useEffect(() => {
    if (!notice) return undefined;
    const timer = window.setTimeout(() => setNotice(''), 4500);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const queryString = useMemo(() => {
    const params = new URLSearchParams();
    const values = {
      startDate,
      endDate,
      search,
      userId,
      role,
      departmentId,
      module,
      action,
      status,
      page: String(page),
      limit: String(limit),
      sortBy,
      sortOrder,
    };
    Object.entries(values).forEach(([key, value]) => {
      if (value !== '') params.set(key, value);
    });
    return params.toString();
  }, [startDate, endDate, search, userId, role, departmentId, module, action, status, page, limit, sortBy, sortOrder]);

  useEffect(() => {
    let active = true;
    const loadEvents = async () => {
      if (!hasAdminRole || !token) {
        setLoading(false);
        return;
      }
      setLoading(true);
      setError('');
      try {
        const responseData = await requestAuditApi(`/api/admin/audit-logs?${queryString}`, token);
        if (active) setData({ ...initialData, ...responseData });
      } catch (loadError) {
        if (active) {
          setData((current) => ({
            ...current,
            events: [],
            pagination: { ...current.pagination, total: 0, pages: 1 },
          }));
          setError(loadError.message || 'Unable to load audit logs.');
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    void loadEvents();
    return () => { active = false; };
  }, [token, hasAdminRole, queryString, refreshKey]);

  const filtersForExport = () => {
    const params = new URLSearchParams(queryString);
    params.delete('page');
    params.delete('limit');
    return params.toString();
  };

  const loadExportRows = async () => {
    const exported = await requestAuditApi(`/api/admin/audit-logs/export?${filtersForExport()}`, token);
    return exported;
  };

  const exportCsv = async () => {
    try {
      const exported = await loadExportRows();
      const { rows } = exported;
      const columns = [
        ['auditId', 'Audit ID'],
        ['actor', 'User Name'],
        ['username', 'Username'],
        ['role', 'User Role'],
        ['department', 'Department'],
        ['action', 'Action'],
        ['module', 'Module'],
        ['description', 'Description'],
        ['recordReference', 'Record ID'],
        ['status', 'Status'],
        ['timestamp', 'Date & Time'],
        ['ipAddress', 'IP Address'],
      ];
      const csv = [
        columns.map(([, label]) => csvCell(label)).join(','),
        ...rows.map((row) => columns.map(([key]) => csvCell(key === 'timestamp' ? formatTimestamp(row[key]) : row[key])).join(',')),
      ].join('\r\n');
      downloadBlob(`\uFEFF${csv}`, `mau-audit-logs-${endDate || 'all-dates'}.csv`, 'text/csv;charset=utf-8');
      setNotice(exported.truncated
        ? `CSV export limited to ${new Intl.NumberFormat().format(exported.maximumRows)} of ${new Intl.NumberFormat().format(exported.total)} matching records.`
        : 'Filtered audit logs exported to CSV.');
    } catch (exportError) {
      setNotice(exportError.message || 'Unable to export audit logs.');
    }
  };

  const exportExcel = async () => {
    try {
      const exported = await loadExportRows();
      const { rows } = exported;
      const XLSX = await import('@e965/xlsx');
      const columns = [
        ['auditId', 'Audit ID'],
        ['actor', 'User Name'],
        ['username', 'Username'],
        ['role', 'User Role'],
        ['department', 'Department'],
        ['action', 'Action'],
        ['module', 'Module'],
        ['description', 'Description'],
        ['recordReference', 'Record ID'],
        ['status', 'Status'],
        ['timestamp', 'Date & Time'],
        ['ipAddress', 'IP Address'],
      ];
      const dataRows = [
        ['MAU Clinic — Audit Logs'],
        ['Date Range', `${startDate || 'Any'} to ${endDate || 'Any'}`],
        ['Exported At', new Date().toLocaleString()],
        [],
        columns.map(([, label]) => label),
        ...rows.map((row) => columns.map(([key]) => safeSpreadsheetCell(
          key === 'timestamp' ? formatTimestamp(row[key]) : row[key],
        ))),
      ];
      const sheet = XLSX.utils.aoa_to_sheet(dataRows);
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, sheet, 'Audit Logs');
      XLSX.writeFile(workbook, `mau-audit-logs-${endDate || 'all-dates'}.xlsx`);
      setNotice(exported.truncated
        ? `Excel export limited to ${new Intl.NumberFormat().format(exported.maximumRows)} of ${new Intl.NumberFormat().format(exported.total)} matching records.`
        : 'Filtered audit logs exported to Excel.');
    } catch (exportError) {
      setNotice(exportError.message || 'Unable to export audit logs.');
    }
  };

  const exportPdf = async () => {
    try {
      const exported = await loadExportRows();
      const { rows } = exported;
      const [{ jsPDF }, { default: autoTable }] = await Promise.all([
        import('jspdf'),
        import('jspdf-autotable'),
      ]);
      const pdf = new jsPDF({ orientation: 'landscape' });
      pdf.setFontSize(16);
      pdf.text('MAU Clinic — Audit Logs', 14, 16);
      pdf.setFontSize(9);
      pdf.text(`Period: ${startDate || 'Any'} to ${endDate || 'Any'} | Generated: ${new Date().toLocaleString()}`, 14, 23);
      autoTable(pdf, {
        startY: 28,
        head: [['Audit ID', 'User', 'Role', 'Department', 'Action', 'Module', 'Description', 'Record ID', 'Status', 'Date & Time', 'IP']],
        body: rows.map((row) => [
          row.auditId,
          row.actor,
          row.role,
          row.department,
          row.action,
          row.module,
          row.description,
          row.recordReference,
          statusLabel(row.status),
          formatTimestamp(row.timestamp),
          row.ipAddress,
        ]),
        styles: { fontSize: 6, cellPadding: 1.5, overflow: 'linebreak' },
        horizontalPageBreak: true,
        horizontalPageBreakRepeat: [0, 1],
      });
      pdf.save(`mau-audit-logs-${endDate || 'all-dates'}.pdf`);
      setNotice(exported.truncated
        ? `PDF export limited to ${new Intl.NumberFormat().format(exported.maximumRows)} of ${new Intl.NumberFormat().format(exported.total)} matching records.`
        : 'Filtered audit logs exported to PDF.');
    } catch (exportError) {
      setNotice(exportError.message || 'Unable to export audit logs.');
    }
  };

  const openDetails = async (id) => {
    setDetail({ loading: true, error: '', record: null });
    try {
      const responseData = await requestAuditApi(`/api/admin/audit-logs/${encodeURIComponent(id)}`, token);
      setDetail({ loading: false, error: '', record: responseData });
    } catch (detailError) {
      setDetail({ loading: false, error: detailError.message || 'Unable to load audit details.', record: null });
    }
  };

  const closeDetails = () => setDetail(null);
  const resetFilters = () => {
    setStartDate(startDateDefault);
    setEndDate(defaultEnd);
    setDatePreset('last_30_days');
    setSearch('');
    setSearchTerm('');
    setUserId('');
    setRole('');
    setDepartmentId('');
    setModule('');
    setAction('');
    setStatus('');
    setPage(1);
  };

  const updateFilter = (setter) => (event) => {
    setter(event.target.value);
    setPage(1);
  };

  const applyDatePreset = (preset) => {
    setDatePreset(preset);
    if (preset === 'custom') return;
    const range = getDateRange(preset);
    setStartDate(range.startDate);
    setEndDate(range.endDate);
    setPage(1);
  };

  const toggleSort = (field) => {
    if (sortBy === field) setSortOrder((current) => current === 'asc' ? 'desc' : 'asc');
    else {
      setSortBy(field);
      setSortOrder(field === 'createdAt' ? 'desc' : 'asc');
    }
    setPage(1);
  };

  const sortIcon = (field) => sortBy !== field
    ? <ArrowUpDown size={13} className="text-slate-400" aria-hidden="true" />
    : sortOrder === 'asc'
      ? <ArrowUp size={13} aria-hidden="true" />
      : <ArrowDown size={13} aria-hidden="true" />;

  const pageCount = Math.max(1, data.pagination.pages || 1);
  const firstRow = data.pagination.total ? ((page - 1) * data.pagination.limit) + 1 : 0;
  const lastRow = Math.min(page * data.pagination.limit, data.pagination.total);

  if (!hasAdminRole || !token) return <Navigate to="/login" replace />;

  return (
    <main className="audit-log-shell min-h-screen bg-slate-50 p-4 sm:p-6 lg:p-8">
      <div className="mx-auto max-w-[1600px] space-y-5">
        <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end print:hidden">
          <div>
            <div className="mb-2 flex items-center gap-2 text-xs text-slate-500">
              <Link to="/admin" className="font-medium hover:text-teal-700">System Admin</Link>
              <ChevronRight size={14} aria-hidden="true" />
              <span className="text-teal-700">Audit Logs</span>
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">Audit Logs</h1>
            <p className="mt-1 text-sm text-slate-500">Track, review, and investigate system activities and security events.</p>
            <p className="mt-1 text-[11px] text-slate-400">Audit records are append-only from this interface. Passwords, tokens, and clinical change values are excluded.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link to="/admin" className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">Back to Dashboard</Link>
            <button type="button" disabled={loading} onClick={() => setRefreshKey((current) => current + 1)} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />Refresh
            </button>
          </div>
        </header>

        {notice && <div role="status" className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-800 print:hidden">{notice}</div>}

        <section aria-label="Audit event summary" className="grid grid-cols-2 gap-3 xl:grid-cols-5 print:hidden">
          {summaryCards.map(({ key, label, Icon, color }) => (
            <article key={key} className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="text-xs font-bold text-slate-600">{label}</span>
                  {loading ? (
                    <div className="mt-3 h-7 w-16 animate-pulse rounded bg-slate-100" aria-label="Loading summary" />
                  ) : (
                    <p className="mt-2 text-2xl font-bold tabular-nums text-slate-900">
                      {error ? '—' : new Intl.NumberFormat().format(data.summary[key] || 0)}
                    </p>
                  )}
                </div>
                <span className={`rounded-lg p-2 ${color}`}><Icon size={18} aria-hidden="true" /></span>
              </div>
            </article>
          ))}
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm print:hidden">
          <div className="mb-3 flex items-center gap-2 text-xs font-semibold text-slate-700">
            <Search size={15} className="text-teal-700" />Search and filter audit events
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-9">
            <label className="text-[11px] font-medium text-slate-500">Date preset
              <select value={datePreset} onChange={(event) => applyDatePreset(event.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-700">
                <option value="today">Today</option>
                <option value="yesterday">Yesterday</option>
                <option value="last_7_days">Last 7 Days</option>
                <option value="last_30_days">Last 30 Days</option>
                <option value="this_month">This Month</option>
                <option value="custom">Custom Date Range</option>
              </select>
            </label>
            <label className="text-[11px] font-medium text-slate-500">From
              <input type="date" value={startDate} max={endDate || undefined} onChange={(event) => { setStartDate(event.target.value); setDatePreset('custom'); setPage(1); }} className="mt-1 block w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs text-slate-700 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-100" />
            </label>
            <label className="text-[11px] font-medium text-slate-500">To
              <input type="date" value={endDate} min={startDate || undefined} onChange={(event) => { setEndDate(event.target.value); setDatePreset('custom'); setPage(1); }} className="mt-1 block w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs text-slate-700 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-100" />
            </label>
            <label className="text-[11px] font-medium text-slate-500">User
              <select value={userId} onChange={updateFilter(setUserId)} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-700">
                <option value="">All users</option>
                {data.options.users.map((item) => <option key={item.id || item.name} value={item.id}>{item.name}</option>)}
              </select>
            </label>
            <label className="text-[11px] font-medium text-slate-500">Role
              <select value={role} onChange={updateFilter(setRole)} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-700">
                <option value="">All roles</option>
                {data.options.roles.map((item) => <option key={item} value={item}>{item}</option>)}
              </select>
            </label>
            <label className="text-[11px] font-medium text-slate-500">Department
              <select value={departmentId} onChange={updateFilter(setDepartmentId)} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-700">
                <option value="">All departments</option>
                {data.options.departments.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </label>
            <label className="text-[11px] font-medium text-slate-500">Module
              <select value={module} onChange={updateFilter(setModule)} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-700">
                <option value="">All modules</option>
                {data.options.modules.map((item) => <option key={item} value={item}>{item.replaceAll('_', ' ')}</option>)}
              </select>
            </label>
            <label className="text-[11px] font-medium text-slate-500">Action
              <select value={action} onChange={updateFilter(setAction)} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-700">
                <option value="">All actions</option>
                {data.options.actions.map((item) => <option key={item} value={item}>{item.replaceAll('_', ' ')}</option>)}
              </select>
            </label>
            <label className="text-[11px] font-medium text-slate-500">Status
              <select value={status} onChange={updateFilter(setStatus)} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-700">
                <option value="">All statuses</option>
                <option value="success">Success</option>
                <option value="failure">Failed</option>
                <option value="warning">Warning</option>
              </select>
            </label>
            <label className="text-[11px] font-medium text-slate-500 sm:col-span-2 lg:col-span-4 xl:col-span-2">Search
              <span className="relative mt-1 block">
                <Search size={13} className="absolute left-2.5 top-2.5 text-slate-400" aria-hidden="true" />
                <input type="search" value={searchTerm} onChange={(event) => setSearchTerm(event.target.value)} placeholder="User, username, audit ID, action, module, description or record ID…" className="w-full rounded-lg border border-slate-300 py-2 pl-8 pr-2 text-xs text-slate-700 focus:border-teal-600 focus:outline-none" />
              </span>
            </label>
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
            <button type="button" onClick={resetFilters} className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-teal-700"><FilterX size={14} />Reset filters</button>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={exportCsv} disabled={loading} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"><Download size={14} />CSV</button>
              <button type="button" onClick={exportExcel} disabled={loading} className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"><Download size={14} />Excel</button>
              <button type="button" onClick={exportPdf} disabled={loading} className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800 hover:bg-rose-100 disabled:opacity-50"><Download size={14} />PDF</button>
              <button type="button" onClick={() => window.print()} disabled={loading || !data.events.length} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"><Printer size={14} />Print</button>
            </div>
          </div>
        </section>

        {error && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 print:hidden">
            <span>{error}</span>
            <button type="button" onClick={() => setRefreshKey((current) => current + 1)} className="font-semibold underline">Retry</button>
          </div>
        )}

        <section className="audit-print-area overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="hidden border-b border-slate-200 px-5 py-4 print-only">
            <h1 className="text-xl font-bold text-slate-900">MAU Clinic — Audit Logs</h1>
            <p className="mt-1 text-xs text-slate-600">Period: {startDate || 'Any'} to {endDate || 'Any'} · Exported: {printedAt}</p>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-4 sm:px-5">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Recorded Events</h2>
              <p className="mt-1 text-xs text-slate-500">{loading ? 'Loading events…' : `${new Intl.NumberFormat().format(data.pagination.total)} matching events`}</p>
            </div>
            <div className="inline-flex items-center gap-2 text-xs text-slate-500 print:hidden"><CalendarDays size={14} />Sorted by {sortBy === 'createdAt' ? 'timestamp' : sortBy} ({sortOrder})</div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1500px] text-left text-xs">
              <thead className="bg-slate-50 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-3 py-3">Audit ID</th>
                  {[
                    ['userName', 'User Name'],
                    ['userRole', 'User Role'],
                    ['department', 'Department'],
                    ['action', 'Action'],
                    ['module', 'Module'],
                    ['createdAt', 'Date & Time'],
                    ['result', 'Status'],
                  ].map(([field, label]) => (
                    <th key={field} className="px-3 py-3">
                      <button type="button" onClick={() => toggleSort(field)} className="inline-flex items-center gap-1 hover:text-teal-700">{label}{sortIcon(field)}</button>
                    </th>
                  ))}
                  <th className="px-3 py-3">Description</th>
                  <th className="px-3 py-3">Record ID</th>
                  <th className="px-3 py-3">IP Address</th>
                  <th className="px-3 py-3 print:hidden">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr><td colSpan="12" className="px-4 py-12 text-center text-slate-500"><span className="inline-flex items-center gap-2"><span className="h-4 w-4 animate-spin rounded-full border-2 border-teal-700 border-t-transparent" />Loading audit events…</span></td></tr>
                ) : data.events.length ? data.events.map((event) => (
                  <tr key={event.id} className="align-top hover:bg-slate-50">
                    <td className="whitespace-nowrap px-3 py-3 font-mono text-[10px] text-slate-500" title={event.auditId}>{event.auditId}</td>
                    <td className="px-3 py-3 font-medium text-slate-800">
                      {event.actor}
                      <span className="mt-1 block text-[10px] font-normal text-slate-400">{event.username}</span>
                    </td>
                    <td className="px-3 py-3 text-slate-600">{event.role}</td>
                    <td className="px-3 py-3 text-slate-600">{event.department}</td>
                    <td className="px-3 py-3"><span className="rounded-md bg-blue-50 px-2 py-1 font-semibold text-blue-800">{String(event.action).replaceAll('_', ' ')}</span></td>
                    <td className="px-3 py-3 capitalize text-slate-600">{String(event.module).replaceAll('_', ' ')}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-slate-600">{formatTimestamp(event.timestamp)}</td>
                    <td className="px-3 py-3">
                      <span className={`rounded-full px-2 py-1 text-[10px] font-semibold ring-1 ring-inset ${statusStyles[event.status] || 'bg-slate-100 text-slate-600 ring-slate-400/20'}`}>
                        {statusLabel(event.status)}
                      </span>
                    </td>
                    <td className="max-w-xs px-3 py-3 text-slate-600">{event.description}</td>
                    <td className="px-3 py-3 font-mono text-[10px] text-slate-500">{event.recordReference}</td>
                    <td className="px-3 py-3 font-mono text-[10px] text-slate-500">{event.ipAddress}</td>
                    <td className="px-3 py-3 print:hidden">
                      <button type="button" onClick={() => openDetails(event.id)} aria-label={`View details for audit ${event.id}`} className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1.5 text-[10px] font-semibold text-slate-700 hover:bg-slate-100">
                        <Eye size={13} aria-hidden="true" />Details
                      </button>
                    </td>
                  </tr>
                )) : (
                  <tr><td colSpan="12" className="px-4 py-12 text-center text-slate-500">{error ? 'Audit events are unavailable until the server request succeeds.' : 'No audit events match the selected filters.'}</td></tr>
                )}
              </tbody>
            </table>
          </div>
          <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-4 py-3 text-xs text-slate-500 sm:px-5 print:hidden">
            <span>{firstRow}–{lastRow} of {new Intl.NumberFormat().format(data.pagination.total)} events</span>
            <div className="flex items-center gap-3">
              <span>Page {Math.min(page, pageCount)} of {pageCount}</span>
              <label className="inline-flex items-center gap-1.5">
                Rows
                <select value={limit} onChange={(event) => { setLimit(Number(event.target.value)); setPage(1); }} aria-label="Rows per page" className="rounded border border-slate-300 bg-white px-1.5 py-1">
                  {[20, 50, 100].map((size) => <option key={size} value={size}>{size}</option>)}
                </select>
              </label>
              <button type="button" aria-label="Previous page" disabled={loading || page <= 1} onClick={() => setPage((current) => current - 1)} className="rounded border border-slate-300 bg-white p-1.5 hover:bg-slate-50 disabled:opacity-40"><ChevronLeft size={15} /></button>
              <button type="button" aria-label="Next page" disabled={loading || page >= pageCount} onClick={() => setPage((current) => current + 1)} className="rounded border border-slate-300 bg-white p-1.5 hover:bg-slate-50 disabled:opacity-40"><ChevronRight size={15} /></button>
            </div>
          </footer>
        </section>
      </div>

      {detail && (
        <div className="fixed inset-0 z-[100] flex justify-end bg-slate-950/40" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeDetails(); }}>
          <aside role="dialog" aria-modal="true" aria-labelledby="audit-detail-title" className="h-full w-full max-w-2xl overflow-y-auto bg-white shadow-2xl">
            <header className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-white px-5 py-4">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-teal-700">Audit record</p>
                <h2 id="audit-detail-title" className="mt-1 text-lg font-bold text-slate-900">Activity details</h2>
              </div>
              <button type="button" onClick={closeDetails} aria-label="Close audit details" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><X size={18} /></button>
            </header>
            {detail.loading ? (
              <div className="space-y-3 p-5" role="status" aria-label="Loading audit details">
                {[1, 2, 3, 4].map((item) => <div key={item} className="h-12 animate-pulse rounded-lg bg-slate-100" />)}
              </div>
            ) : detail.error ? (
              <div role="alert" className="m-5 rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">{detail.error}</div>
            ) : detail.record && (
              <div className="space-y-5 p-5">
                <section>
                  <h3 className="mb-3 text-sm font-bold text-slate-900">General Information</h3>
                  <dl className="grid gap-3 sm:grid-cols-2">
                    {[
                      ['Audit ID', detail.record.auditId],
                      ['User', detail.record.actor],
                      ['Username', detail.record.username],
                      ['Role', detail.record.role],
                      ['Department', detail.record.department],
                      ['Action', String(detail.record.action).replaceAll('_', ' ')],
                      ['Module', String(detail.record.module).replaceAll('_', ' ')],
                      ['Record ID', detail.record.recordReference],
                      ['Status', statusLabel(detail.record.status)],
                      ['Date & Time', formatTimestamp(detail.record.timestamp)],
                      ['IP Address', detail.record.ipAddress],
                      ['User Agent', detail.record.userAgent],
                    ].map(([label, value]) => (
                      <div key={label} className="rounded-lg border border-slate-100 bg-slate-50 p-3">
                        <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">{label}</dt>
                        <dd className="mt-1 break-words text-xs text-slate-800">{formatValue(value)}</dd>
                      </div>
                    ))}
                    <div className="rounded-lg border border-slate-100 bg-slate-50 p-3 sm:col-span-2">
                      <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Description</dt>
                      <dd className="mt-1 break-words text-xs text-slate-800">{detail.record.description}</dd>
                    </div>
                  </dl>
                </section>

                <section>
                  <h3 className="mb-3 flex items-center gap-2 text-sm font-bold text-slate-900"><Info size={15} className="text-blue-700" />Change Details</h3>
                  {detail.record.changes?.length ? (
                    <div className="space-y-2">
                      {detail.record.changes.map((change, index) => (
                        <div key={`${change.field}-${index}`} className="grid gap-2 rounded-lg border border-slate-200 p-3 sm:grid-cols-[minmax(90px,0.6fr)_1fr_1fr]">
                          <p className="text-xs font-semibold text-slate-800">{change.field}</p>
                          <div className="rounded-md bg-rose-50 p-2">
                            <p className="text-[9px] font-bold uppercase text-rose-700">Before</p>
                            <p className="mt-1 break-all text-xs text-slate-700">{formatValue(change.from)}</p>
                          </div>
                          <div className="rounded-md bg-emerald-50 p-2">
                            <p className="text-[9px] font-bold uppercase text-emerald-700">After</p>
                            <p className="mt-1 break-all text-xs text-slate-700">{formatValue(change.to)}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="rounded-lg border border-dashed border-slate-300 p-4 text-xs text-slate-500">No safe field-level changes were recorded for this event.</p>
                  )}
                </section>

                <section>
                  <h3 className="mb-2 text-sm font-bold text-slate-900">Related Information</h3>
                  <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
                    {detail.record.entityType} · {detail.record.recordReference}
                  </p>
                  {detail.record.metadata && (
                    <dl className="mt-2 grid gap-2 sm:grid-cols-2">
                      {Object.entries(detail.record.metadata).map(([key, value]) => (
                        <div key={key} className="rounded-lg border border-slate-100 p-3">
                          <dt className="text-[10px] font-semibold uppercase text-slate-500">{key}</dt>
                          <dd className="mt-1 break-words text-xs text-slate-700">{formatValue(value)}</dd>
                        </div>
                      ))}
                    </dl>
                  )}
                </section>
              </div>
            )}
          </aside>
        </div>
      )}
    </main>
  );
}

function downloadBlob(content, filename, type) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

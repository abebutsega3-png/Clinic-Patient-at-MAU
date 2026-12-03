import { useCallback, useEffect, useMemo, useState } from 'react';
import { io } from 'socket.io-client';
import {
  BarChart3,
  CalendarDays,
  Filter,
  Archive,
  AlertTriangle,
  AlertCircle,
  Download,
  FileText,
  Printer,
  RefreshCw,
  Stethoscope,
  UserRoundCheck,
  Users,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { useAuth } from '../../components/context/AuthContext.jsx';
import CardRoomReportPrintView from './CardRoomReportPrintView.jsx';
import { fetchCardRoomReport } from '../../services/cardRoomReportApi.js';

const reportPresets = [
  { value: 'today', label: 'Today' },
  { value: 'week', label: 'This Week' },
  { value: 'month', label: 'This Month' },
  { value: 'custom', label: 'Custom' },
];
const roomOptions = ['Examination Room', 'Emergency Room'];
const handoverOptions = [
  'Pending Card Room Receipt',
  'Received & Archived',
  'Discrepancy Reported',
];
const initialSummary = {
  totalVisits: 0,
  examinationRoomCount: 0,
  emergencyRoomCount: 0,
  newStudentVisits: 0,
  returningStudentVisits: 0,
  receivedAndArchivedCount: 0,
  pendingHandoverCount: 0,
  discrepancyCount: 0,
};

const clinicDate = (date = new Date()) => {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en', {
      timeZone: 'Africa/Addis_Ababa',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
      .formatToParts(date)
      .map(({ type, value }) => [type, value])
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
};

const shiftDate = (date, offset) => {
  const shifted = new Date(`${date}T12:00:00.000Z`);
  shifted.setUTCDate(shifted.getUTCDate() + offset);
  return shifted.toISOString().slice(0, 10);
};

const getPresetRange = (preset) => {
  const today = clinicDate();
  if (preset === 'today') return [today, today];
  if (preset === 'week') {
    const weekday = new Date(`${today}T12:00:00.000Z`).getUTCDay();
    return [shiftDate(today, -((weekday + 6) % 7)), today];
  }
  if (preset === 'month') return [`${today.slice(0, 7)}-01`, today];
  return ['', ''];
};

const getErrorMessage = (error) =>
  error.response?.data?.message || error.message || 'Unable to load Card Room Report.';

const displayDate = (value, includeTime = false) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '—'
    : new Intl.DateTimeFormat('en', {
        dateStyle: 'medium',
        ...(includeTime ? { timeStyle: 'short' } : {}),
        timeZone: 'Africa/Addis_Ababa',
      }).format(date);
};

const displayShortDate = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '—'
    : new Intl.DateTimeFormat('en-US', {
        month: '2-digit',
        day: '2-digit',
        year: 'numeric',
        timeZone: 'Africa/Addis_Ababa',
      }).format(date);
};

const escapeCsv = (value) => {
  const text = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
};

function MetricCard({ title, value, description, icon: Icon, tone }) {
  return (
    <article className={`min-w-0 rounded-lg border p-2.5 shadow-sm sm:p-3 ${tone.card}`}>
      <div className="flex items-center gap-2.5">
        <span className={`shrink-0 rounded-lg p-2 ${tone.icon}`}><Icon size={19} aria-hidden="true" /></span>
        <div className="min-w-0">
          <p className="truncate text-[10px] font-semibold text-slate-600 sm:text-[11px]">{title}</p>
          <p className="mt-1 truncate text-xl font-bold leading-none tracking-tight text-slate-900 sm:text-2xl">{value ?? '—'}</p>
          <p className="mt-1 truncate text-[9px] text-slate-500 sm:text-[10px]">{description}</p>
        </div>
      </div>
    </article>
  );
}

function DiagnosisPanel({ tab, onTabChange, items, total, loading, restricted }) {
  const maxCount = Math.max(1, ...items.map((item) => Number(item.count || 0)));
  return (
    <article className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
      <header className="flex items-center gap-2 bg-gradient-to-r from-blue-900 to-blue-800 px-3 py-2 text-white">
        <BarChart3 size={15} aria-hidden="true" />
        <h2 className="text-xs font-bold sm:text-sm">HMIS Dx &amp; Main Dx Summary</h2>
      </header>
      <div className="flex gap-1 border-b border-slate-200 bg-slate-50 px-2 pt-1.5">
        {[
          { key: 'hmis', label: 'HMIS Diagnosis' },
          { key: 'main', label: 'Main Diagnosis' },
        ].map((option) => (
          <button
            type="button"
            key={option.key}
            aria-pressed={tab === option.key}
            onClick={() => onTabChange(option.key)}
            className={`rounded-t-md px-2.5 py-1.5 text-[10px] font-semibold ${
              tab === option.key
                ? 'bg-blue-600 text-white'
                : 'text-slate-600 hover:bg-white hover:text-slate-900'
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>
      {loading ? (
        <p className="p-4 text-xs text-slate-500">Loading diagnosis summary…</p>
      ) : restricted ? (
        <p className="p-4 text-xs text-slate-500">Clinical diagnosis access is restricted for your active role.</p>
      ) : items.length ? (
        <div className="space-y-2.5 p-3">
          {items.map((item, index) => {
            const percentage = total ? (Number(item.count || 0) / total) * 100 : 0;
            const barTone = ['bg-blue-600', 'bg-emerald-500', 'bg-violet-500', 'bg-amber-500', 'bg-cyan-500'][index % 5];
            return (
              <div key={item.label} className="min-w-0">
                <div className="mb-1 flex items-start justify-between gap-2 text-[10px] leading-4">
                  <span className="min-w-0 font-semibold uppercase text-slate-700">{item.label}</span>
                  <span className="shrink-0 text-slate-500">{item.count} ({percentage.toFixed(1)}%)</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
                  <div className={`h-full rounded-full ${barTone}`} style={{ width: `${Math.min(100, (Number(item.count || 0) / maxCount) * 100)}%` }} />
                </div>
              </div>
            );
          })}
          <div className="flex justify-between border-t border-slate-100 pt-2 text-[10px] font-bold text-slate-700">
            <span>Total diagnoses</span><span>{total}</span>
          </div>
        </div>
      ) : (
        <p className="p-5 text-center text-xs text-slate-500">No diagnosis recorded for this selection.</p>
      )}
    </article>
  );
}

function statusPresentation(status) {
  if (status === 'Received & Archived') return { label: 'Received', tone: 'bg-emerald-100 text-emerald-800' };
  if (status === 'Discrepancy Reported') return { label: 'Issue', tone: 'bg-rose-100 text-rose-800' };
  if (status === 'Pending Card Room Receipt') return { label: 'Pending', tone: 'bg-amber-100 text-amber-800' };
  if (status === 'With Room' || status === 'Sent to Room') return { label: 'Sent', tone: 'bg-blue-100 text-blue-800' };
  return { label: status || '—', tone: 'bg-slate-100 text-slate-700' };
}

function ReportRecordModal({ record, onClose }) {
  if (!record) return null;
  const fields = [
    ['Visit date', displayDate(record.visit_date, true)],
    ['Medical record number', record.mrn],
    ['Student ID', record.student_id_no],
    ['Patient name', record.full_name],
    ['Sex / age', [record.sex, record.age == null ? '' : `${record.age} years`].filter(Boolean).join(' / ')],
    ['Department', record.department],
    ['Visit type', record.visit_type],
    ['Room', record.room_name],
    ['Main Dx', record.main_dx],
    ['HMIS Dx', record.hmis_dx],
    ['Handover status', record.handover_status],
  ];
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section role="dialog" aria-modal="true" aria-labelledby="report-record-title" className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl bg-white shadow-2xl">
        <header className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wide text-blue-700">Card Room Report · Visit details</p>
            <h2 id="report-record-title" className="mt-1 text-lg font-bold text-slate-900">{record.full_name || 'Patient visit'}</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close visit details" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900">
            <X size={18} />
          </button>
        </header>
        <dl className="grid gap-3 p-5 sm:grid-cols-2">
          {fields.map(([label, value]) => (
            <div key={label} className="min-w-0 rounded-lg border border-slate-100 bg-slate-50 px-3 py-2.5">
              <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">{label}</dt>
              <dd className={`mt-1 break-words text-sm font-medium text-slate-800 ${label.includes('Dx') ? 'uppercase' : ''}`}>{value || '—'}</dd>
            </div>
          ))}
        </dl>
        <footer className="flex justify-end border-t border-slate-200 px-5 py-3">
          <button type="button" onClick={onClose} className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800">Close</button>
        </footer>
      </section>
    </div>
  );
}

function ReportSkeleton() {
  return (
    <div role="status" aria-label="Loading Card Room report" className="animate-pulse space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
        {[0, 1, 2, 3, 4].map((item) => <div key={item} className="h-24 rounded-xl bg-slate-100" />)}
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(270px,0.75fr)_minmax(0,2fr)]">
        <div className="h-72 rounded-xl bg-slate-100" />
        <div className="h-72 rounded-xl bg-slate-100" />
      </div>
    </div>
  );
}

export default function CardRoomReportPage() {
  const { token } = useAuth();
  const [preset, setPreset] = useState('month');
  const [from, setFrom] = useState(() => getPresetRange('month')[0]);
  const [to, setTo] = useState(() => getPresetRange('month')[1]);
  const [room, setRoom] = useState('all');
  const [visitType, setVisitType] = useState('all');
  const [department, setDepartment] = useState('all');
  const [handoverStatus, setHandoverStatus] = useState('all');
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [socketConnected, setSocketConnected] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [diagnosisTab, setDiagnosisTab] = useState('hmis');
  const [selectedRecord, setSelectedRecord] = useState(null);

  const filters = useMemo(() => ({
    preset,
    from,
    to,
    room,
    visit_type: visitType,
    department: department === 'all' ? '' : department,
    handover_status: handoverStatus,
  }), [department, from, handoverStatus, preset, room, to, visitType]);

  const refresh = useCallback(() => {
    setError('');
    setLoading(true);
    setRefreshKey((current) => current + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    fetchCardRoomReport(token, filters, controller.signal)
      .then((result) => {
        if (active) {
          setReport(result);
          setError('');
        }
      })
      .catch((loadError) => {
        if (active && !controller.signal.aborted) setError(getErrorMessage(loadError));
      })
      .finally(() => {
        if (active && !controller.signal.aborted) setLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [filters, refreshKey, token]);

  useEffect(() => {
    if (!token) return undefined;
    const socket = io('/', { path: '/socket.io', auth: { token } });
    const handleConnected = () => setSocketConnected(true);
    const handleDisconnected = () => setSocketConnected(false);
    const handleUpdated = () => refresh();
    socket.on('connect', handleConnected);
    socket.on('disconnect', handleDisconnected);
    socket.on('queue:updated', handleUpdated);
    socket.on('incoming:updated', handleUpdated);
    socket.on('folder:updated', handleUpdated);
    return () => {
      socket.off('connect', handleConnected);
      socket.off('disconnect', handleDisconnected);
      socket.off('queue:updated', handleUpdated);
      socket.off('incoming:updated', handleUpdated);
      socket.off('folder:updated', handleUpdated);
      socket.disconnect();
    };
  }, [refresh, token]);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(() => setToast(''), 3500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const changePreset = (nextPreset) => {
    setPreset(nextPreset);
    if (nextPreset !== 'custom') {
      const [nextFrom, nextTo] = getPresetRange(nextPreset);
      setFrom(nextFrom);
      setTo(nextTo);
    }
  };

  const updateDate = (setter) => (event) => {
    setPreset('custom');
    setter(event.target.value);
  };

  const exportCsv = () => {
    if (!report) return;
    const lines = [
      ['MEKDELA AMBA UNIVERSITY — TULU AWULIYA CAMPUS STUDENT CLINIC — CARD ROOM REPORT'],
      ['Period', `${report.period.from} to ${report.period.to}`],
      ['Total visits', report.summary.totalVisits],
      ['Examination Room', report.summary.examinationRoomCount],
      ['Emergency Room', report.summary.emergencyRoomCount],
      ['New student visits', report.summary.newStudentVisits],
      ['Returning student visits', report.summary.returningStudentVisits],
      ['Received & Archived', report.summary.receivedAndArchivedCount],
      ['Pending Handover', report.summary.pendingHandoverCount],
      ['Discrepancies', report.summary.discrepancyCount],
      [],
      ['Visit Date', 'MRN', 'Student ID No.', 'Student Name', 'Sex', 'Age', 'Department', 'Visit Type', 'Room', 'Main Dx', 'HMIS Dx', 'Handover Status'],
      ...report.records.map((record) => [
        displayDate(record.visit_date, true),
        record.mrn,
        record.student_id_no,
        record.full_name,
        record.sex,
        record.age,
        record.department,
        record.visit_type,
        record.room_name,
        record.main_dx,
        record.hmis_dx,
        record.handover_status,
      ]),
    ];
    const csv = `\uFEFF${lines.map((line) => line.map(escapeCsv).join(',')).join('\r\n')}`;
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `card-room-report-${report.period.from}-${report.period.to}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
    setToast('CSV report exported.');
  };

  const summary = report?.summary || initialSummary;
  const diagnoses = diagnosisTab === 'hmis'
    ? report?.hmisBreakdown || []
    : report?.mainDxBreakdown || [];
  const diagnosisTotal = diagnoses.reduce((total, item) => total + Number(item.count || 0), 0);
  const routedVisits = Number(summary.examinationRoomCount || 0) + Number(summary.emergencyRoomCount || 0);
  const classifiedVisits = Number(summary.newStudentVisits || 0) + Number(summary.returningStudentVisits || 0);
  const periodFrom = report?.period?.from || from;
  const periodTo = report?.period?.to || to;

  return (
    <div className="mx-auto max-w-[1700px] space-y-3">
      <header className="card-room-report-screen-only flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-blue-700 text-white shadow-sm">
            <BarChart3 size={21} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h1 className="text-xl font-bold leading-tight tracking-tight text-slate-900 sm:text-2xl">Card Room Report</h1>
            <p className="mt-0.5 text-[11px] text-slate-500">Overview of patient registration and transfer activities from the Card Room</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-[10px] font-semibold ${socketConnected ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>
            {socketConnected ? <Wifi size={12} /> : <WifiOff size={12} />}
            {socketConnected ? 'Live' : 'Offline'}
          </span>
          <div className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm">
            <CalendarDays size={14} className="text-blue-700" aria-hidden="true" />
            <span>{displayShortDate(periodFrom)} – {displayShortDate(periodTo)}</span>
          </div>
        </div>
      </header>

      <section className="card-room-report-screen-only grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5">
        <MetricCard
          title="Total Patient Visits"
          value={loading ? '…' : summary.totalVisits}
          description="Visits recorded in this period"
          icon={Users}
          tone={{ card: 'border-blue-200 bg-blue-50', icon: 'bg-blue-100 text-blue-700' }}
        />
        <MetricCard
          title="Exam / Emergency"
          value={loading ? '…' : routedVisits}
          description={`${summary.examinationRoomCount || 0} Examination · ${summary.emergencyRoomCount || 0} Emergency`}
          icon={Stethoscope}
          tone={{ card: 'border-emerald-200 bg-emerald-50', icon: 'bg-emerald-100 text-emerald-700' }}
        />
        <MetricCard
          title="New / Returning"
          value={loading ? '…' : classifiedVisits}
          description={`${summary.newStudentVisits || 0} New · ${summary.returningStudentVisits || 0} Returning`}
          icon={UserRoundCheck}
          tone={{ card: 'border-violet-200 bg-violet-50', icon: 'bg-violet-100 text-violet-700' }}
        />
        <MetricCard
          title="Archived / Pending"
          value={loading ? '…' : `${summary.receivedAndArchivedCount || 0} / ${summary.pendingHandoverCount || 0}`}
          description="Received · awaiting return"
          icon={Archive}
          tone={{ card: 'border-amber-200 bg-amber-50', icon: 'bg-amber-100 text-amber-700' }}
        />
        <MetricCard
          title="Discrepancies"
          value={loading ? '…' : summary.discrepancyCount}
          description="Folders or cards flagged"
          icon={AlertTriangle}
          tone={{ card: 'border-rose-200 bg-rose-50', icon: 'bg-rose-100 text-rose-700' }}
        />
      </section>

      <section className="card-room-report-screen-only rounded-lg border border-slate-200 bg-white p-3 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="mr-1 inline-flex items-center gap-1.5 text-xs font-bold text-slate-800">
            <Filter size={14} className="text-blue-700" aria-hidden="true" /> Filter Reports
          </h2>
          <div className="flex flex-wrap items-center gap-1">
            {reportPresets.map((option) => (
              <button
                type="button"
                key={option.value}
                aria-pressed={preset === option.value}
                onClick={() => changePreset(option.value)}
                className={`rounded-full px-2.5 py-1.5 text-[10px] font-semibold transition ${
                  preset === option.value ? 'bg-blue-700 text-white shadow-sm' : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {option.value === 'custom' ? 'Custom Range' : option.label}
              </button>
            ))}
          </div>
          <label className="flex items-center gap-1.5 text-[10px] font-semibold text-slate-600">
            From
            <input id="report-from-date" type="date" value={from} max={to || clinicDate()} onChange={updateDate(setFrom)} className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-[10px] text-slate-800" />
          </label>
          <label className="flex items-center gap-1.5 text-[10px] font-semibold text-slate-600">
            To
            <input type="date" value={to} min={from || undefined} max={clinicDate()} onChange={updateDate(setTo)} className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-[10px] text-slate-800" />
          </label>
          <div className="ml-auto flex flex-wrap items-center gap-1.5">
            <button type="button" onClick={() => { refresh(); setToast('Refreshing Card Room report…'); }} disabled={loading} className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-2.5 py-1.5 text-[10px] font-bold text-white hover:bg-blue-800 disabled:opacity-60">
              <RefreshCw size={12} className={loading ? 'animate-spin' : ''} aria-hidden="true" /> Refresh
            </button>
            <button type="button" onClick={() => window.print()} disabled={!report || loading} className="inline-flex items-center gap-1.5 rounded-md bg-blue-800 px-2.5 py-1.5 text-[10px] font-bold text-white hover:bg-blue-900 disabled:opacity-50">
              <Printer size={12} aria-hidden="true" /> Print Report
            </button>
            <button type="button" onClick={exportCsv} disabled={!report || loading} className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-2.5 py-1.5 text-[10px] font-bold text-white hover:bg-emerald-700 disabled:opacity-50">
              <Download size={12} aria-hidden="true" /> Export CSV
            </button>
          </div>
        </div>
        <div className="mt-2.5 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <label className="flex items-center gap-2 text-[10px] font-bold text-slate-600">
            Room
            <select value={room} onChange={(event) => setRoom(event.target.value)} className="min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-2 py-1.5 text-[10px] font-medium text-slate-800">
              <option value="all">All Rooms</option>
              {roomOptions.map((option) => <option key={option}>{option}</option>)}
            </select>
          </label>
          <label className="flex items-center gap-2 text-[10px] font-bold text-slate-600">
            Patient Type
            <select value={visitType} onChange={(event) => setVisitType(event.target.value)} className="min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-2 py-1.5 text-[10px] font-medium text-slate-800">
              <option value="all">All Types</option>
              <option value="New">New</option>
              <option value="Returning">Returning</option>
            </select>
          </label>
          <label className="flex items-center gap-2 text-[10px] font-bold text-slate-600">
            Department
            <select value={department} onChange={(event) => setDepartment(event.target.value)} className="min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-2 py-1.5 text-[10px] font-medium text-slate-800">
              <option value="all">All Departments</option>
              {(report?.departments || []).map((option) => <option key={option}>{option}</option>)}
            </select>
          </label>
          <label className="flex items-center gap-2 text-[10px] font-bold text-slate-600">
            Handover Status
            <select value={handoverStatus} onChange={(event) => setHandoverStatus(event.target.value)} className="min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-2 py-1.5 text-[10px] font-medium text-slate-800">
              <option value="all">All Statuses</option>
              {handoverOptions.map((option) => <option key={option}>{option}</option>)}
            </select>
          </label>
        </div>
      </section>

      {error && (
        <div role="alert" className="card-room-report-screen-only flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
          <AlertCircle size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}
      {report?.clinicalRecordsRestricted && (
        <p role="status" className="card-room-report-screen-only rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900">
          Clinical diagnoses are omitted because your active role does not have <code>clinical_records:view</code> permission.
        </p>
      )}

      {loading && !report ? <ReportSkeleton /> : report ? (
        <div className="card-room-report-screen-only grid items-start gap-3 xl:grid-cols-[minmax(260px,0.72fr)_minmax(0,2fr)]">
          <DiagnosisPanel
            tab={diagnosisTab}
            onTabChange={setDiagnosisTab}
            items={diagnoses}
            total={diagnosisTotal}
            loading={loading}
            restricted={Boolean(report.clinicalRecordsRestricted)}
          />
          <section className="min-w-0 overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
            <header className="flex items-center justify-between gap-3 bg-gradient-to-r from-blue-900 to-blue-800 px-3 py-2 text-white">
              <div className="flex items-center gap-2">
                <FileText size={15} aria-hidden="true" />
                <h2 className="text-xs font-bold sm:text-sm">Detailed Visit &amp; Folder Log</h2>
              </div>
              <span className="rounded-full bg-white/15 px-2 py-0.5 text-[9px] font-semibold">{report.records?.length || 0} records</span>
            </header>
            {report.records?.length ? (
              <div className="max-h-[70vh] overflow-auto">
                <table className="w-full min-w-[1080px] border-collapse text-left text-[10px]">
                  <thead className="sticky top-0 z-10 bg-slate-100 text-[9px] uppercase tracking-wide text-slate-600">
                    <tr>
                      <th className="w-7 px-1.5 py-2">No.</th>
                      <th className="px-1.5 py-2">Date</th>
                      <th className="px-1.5 py-2">MRN</th>
                      <th className="px-1.5 py-2">Student ID</th>
                      <th className="px-1.5 py-2">Patient Name</th>
                      <th className="px-1.5 py-2">Sex</th>
                      <th className="px-1.5 py-2">Age</th>
                      <th className="px-1.5 py-2">Department</th>
                      <th className="px-1.5 py-2">Visit Type</th>
                      <th className="px-1.5 py-2">Room</th>
                      <th className="px-1.5 py-2">Main Dx</th>
                      <th className="px-1.5 py-2">HMIS Dx</th>
                      <th className="px-1.5 py-2">Status</th>
                      <th className="px-1.5 py-2 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.records.map((record, index) => {
                      const status = statusPresentation(record.handover_status);
                      return (
                        <tr key={`${record.mrn}-${record.visit_date}-${index}`} className="border-t border-slate-100 align-top hover:bg-blue-50/50">
                          <td className="px-1.5 py-2 text-slate-400">{index + 1}</td>
                          <td className="whitespace-nowrap px-1.5 py-2">{displayShortDate(record.visit_date)}</td>
                          <td className="whitespace-nowrap px-1.5 py-2 font-medium">{record.mrn || '—'}</td>
                          <td className="whitespace-nowrap px-1.5 py-2">{record.student_id_no || '—'}</td>
                          <td className="max-w-36 truncate px-1.5 py-2 font-semibold" title={record.full_name || ''}>{record.full_name || '—'}</td>
                          <td className="px-1.5 py-2">{record.sex || '—'}</td>
                          <td className="px-1.5 py-2">{record.age ?? '—'}</td>
                          <td className="max-w-28 truncate px-1.5 py-2" title={record.department || ''}>{record.department || '—'}</td>
                          <td className="whitespace-nowrap px-1.5 py-2">{record.visit_type || '—'}</td>
                          <td className="max-w-28 truncate px-1.5 py-2" title={record.room_name || ''}>{record.room_name || '—'}</td>
                          <td className="max-w-28 truncate px-1.5 py-2 font-medium uppercase" title={record.main_dx || ''}>{record.main_dx || '—'}</td>
                          <td className="max-w-28 truncate px-1.5 py-2 font-medium uppercase" title={record.hmis_dx || ''}>{record.hmis_dx || '—'}</td>
                          <td className="whitespace-nowrap px-1.5 py-2">
                            <span className={`rounded-full px-1.5 py-1 text-[9px] font-bold ${status.tone}`}>{status.label}</span>
                          </td>
                          <td className="whitespace-nowrap px-1.5 py-2 text-right">
                            <button type="button" onClick={() => setSelectedRecord(record)} className="rounded bg-blue-700 px-2 py-1 text-[9px] font-bold text-white hover:bg-blue-800">View</button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="p-8 text-center">
                <FileText className="mx-auto text-slate-300" size={26} aria-hidden="true" />
                <p className="mt-2 text-sm font-semibold text-slate-700">No visits found</p>
                <p className="mt-1 text-xs text-slate-500">No visit or folder records match this period and filter selection.</p>
              </div>
            )}
          </section>
        </div>
      ) : !loading && (
        <div className="card-room-report-screen-only rounded-lg border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
          No report data is available. Adjust the dates or filters and try again.
        </div>
      )}

      {report && <CardRoomReportPrintView report={report} />}
      {selectedRecord && <ReportRecordModal record={selectedRecord} onClose={() => setSelectedRecord(null)} />}
      {toast && <div role="status" className="card-room-report-screen-only fixed bottom-5 right-5 z-40 rounded-lg bg-slate-900 px-4 py-3 text-xs font-semibold text-white shadow-xl">{toast}</div>}
    </div>
  );
}

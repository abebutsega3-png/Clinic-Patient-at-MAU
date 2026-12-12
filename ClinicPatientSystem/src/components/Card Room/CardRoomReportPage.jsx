import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import {
  AlertCircle,
  BarChart3,
  CalendarDays,
  Download,
  FileText,
  FolderOpen,
  Printer,
  RefreshCw,
  Send,
  UserPlus,
  UserRoundCheck,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useAuth } from '../../components/context/AuthContext.jsx';
import CardRoomReportPrintView from './CardRoomReportPrintView.jsx';
import {
  fetchCardRoomReport,
  submitCardRoomReportToClinicHead,
} from '../../services/cardRoomReportApi.js';
import { fetchCardRoomSettings } from '../../services/cardRoomSettingsApi.js';
import { fetchIndividualFolderAndCardDetail } from '../../services/individualFolderAndCardApi.js';
import IndividualFolderAndCardDetailModal from './IndividualFolderAndCardDetailModal.jsx';

const reportPresets = [
  { value: 'today', label: 'Daily' },
  { value: 'week', label: 'Weekly' },
  { value: 'month', label: 'Monthly' },
  { value: 'three-months', label: 'Last 3 Months' },
  { value: 'six-months', label: 'Last 6 Months' },
  { value: 'year', label: 'Last 1 Year' },
  { value: 'custom', label: 'Custom Date' },
];

const initialSummary = {
  newRegistrations: 0,
  returningStudentVisits: 0,
  totalAttendance: 0,
};

const initialReportPreferences = {
  defaultReportPeriod: 'month',
  defaultReportExportFormat: 'csv',
  includeNewRegistrations: true,
  includeReturningVisits: true,
  reportExportPdfEnabled: true,
  reportExportCsvEnabled: true,
  enableRealtimeSync: true,
  compactTableMode: false,
};

const normalizeRole = (role) =>
  String(role || '')
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ');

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
  const monthCount = {
    'three-months': 3,
    'six-months': 6,
    year: 12,
  }[preset];
  if (monthCount) {
    const firstMonth = new Date(`${today}T12:00:00.000Z`);
    firstMonth.setUTCDate(1);
    firstMonth.setUTCMonth(firstMonth.getUTCMonth() - monthCount + 1);
    return [firstMonth.toISOString().slice(0, 10), today];
  }
  return ['', ''];
};

const getErrorMessage = (error) =>
  error.response?.data?.message || error.message || 'Unable to load Card Room Report.';

const displayDate = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '—'
    : new Intl.DateTimeFormat('en', {
        dateStyle: 'medium',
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
    <article className={`min-w-0 rounded-xl border p-4 shadow-sm ${tone.card}`}>
      <div className="flex items-center gap-3">
        <span className={`shrink-0 rounded-xl p-2.5 ${tone.icon}`}>
          <Icon size={20} aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="text-xs font-semibold text-slate-600">{title}</p>
          <p className="mt-1 text-2xl font-bold leading-none tracking-tight text-slate-900">
            {value ?? 0}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">{description}</p>
        </div>
      </div>
    </article>
  );
}

function VisitLogSection({ title, emptyMessage, records, onOpenFolder, folderDetailLoading, compact }) {
  return (
    <section className="card-room-report-screen-only overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-3">
        <div className="flex items-center gap-2">
          <FileText size={16} className="text-blue-700" aria-hidden="true" />
          <h2 className="text-sm font-bold text-slate-900">{title}</h2>
        </div>
        <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-semibold text-slate-600">
          {records.length} records
        </span>
      </header>
      {records.length ? (
        <div className="max-h-[55vh] overflow-auto">
          <table className={`w-full min-w-[1050px] border-collapse text-left ${compact ? 'text-[11px]' : 'text-xs'}`}>
            <thead className="sticky top-0 z-10 bg-slate-50 text-[10px] uppercase tracking-wide text-slate-600">
              <tr>
                <th className="px-3 py-3">Date</th>
                <th className="px-3 py-3">MRN</th>
                <th className="px-3 py-3">Student ID</th>
                <th className="px-3 py-3">Patient Name</th>
                <th className="px-3 py-3">Sex</th>
                <th className="px-3 py-3">Department</th>
                <th className="px-3 py-3">Routed Room</th>
                <th className="px-3 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {records.map((record, index) => (
                <tr
                  key={`${record.patient_record_id || record.mrn}-${record.visit_date}-${record.record_type}-${index}`}
                  className="border-t border-slate-100 align-top hover:bg-blue-50/50"
                >
                  <td className={`whitespace-nowrap px-3 ${compact ? 'py-1.5' : 'py-3'}`}>{displayDate(record.visit_date)}</td>
                  <td className={`whitespace-nowrap px-3 ${compact ? 'py-1.5' : 'py-3'} font-medium`}>{record.mrn || '—'}</td>
                  <td className={`whitespace-nowrap px-3 ${compact ? 'py-1.5' : 'py-3'}`}>{record.student_id_no || '—'}</td>
                  <td className={`max-w-48 truncate px-3 ${compact ? 'py-1.5' : 'py-3'} font-semibold`} title={record.full_name || ''}>
                    {record.full_name || '—'}
                  </td>
                  <td className="whitespace-nowrap px-3 py-3">{record.sex || '—'}</td>
                  <td className={`max-w-40 truncate px-3 ${compact ? 'py-1.5' : 'py-3'}`} title={record.department || ''}>
                    {record.department || '—'}
                  </td>
                  <td className={`px-3 ${compact ? 'py-1.5' : 'py-3'}`}>{record.room_name || '—'}</td>
                  <td className={`whitespace-nowrap px-3 ${compact ? 'py-1.5' : 'py-3'} text-right`}>
                    <button
                      type="button"
                      disabled={!record.patient_record_id || folderDetailLoading}
                      onClick={() => onOpenFolder(record)}
                      className="inline-flex items-center gap-1.5 rounded-md bg-teal-700 px-2.5 py-1.5 text-[10px] font-bold text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <FolderOpen size={12} aria-hidden="true" />
                      Open Folder &amp; Card
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="p-8 text-center">
          <FileText className="mx-auto text-slate-300" size={28} aria-hidden="true" />
          <p className="mt-2 text-sm font-semibold text-slate-700">{emptyMessage}</p>
        </div>
      )}
    </section>
  );
}

function ReportSkeleton() {
  return (
    <div role="status" aria-label="Loading registration and return report" className="animate-pulse space-y-4">
      <div className="grid gap-3 md:grid-cols-3">
        {[0, 1, 2].map((item) => <div key={item} className="h-24 rounded-xl bg-slate-100" />)}
      </div>
    </div>
  );
}

export default function CardRoomReportPage() {
  const { token, user } = useAuth();
  const activeRole = normalizeRole(user?.activeRole || user?.role);
  const isClinicHead = activeRole === 'clinic head' || activeRole === 'clinic student head';
  const [preset, setPreset] = useState('month');
  const [from, setFrom] = useState(() => getPresetRange('month')[0]);
  const [to, setTo] = useState(() => getPresetRange('month')[1]);
  const [preferences, setPreferences] = useState(initialReportPreferences);
  const [preferencesReady, setPreferencesReady] = useState(isClinicHead);
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [sendResult, setSendResult] = useState('');
  const [sendingReport, setSendingReport] = useState(false);
  const [socketConnected, setSocketConnected] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [folderDetail, setFolderDetail] = useState(null);
  const [folderDetailLoading, setFolderDetailLoading] = useState(false);
  const [folderDetailError, setFolderDetailError] = useState('');
  const periodTouchedRef = useRef(false);
  const defaultPeriodAppliedRef = useRef(false);

  const periodParams = useMemo(() => ({ preset, from, to }), [from, preset, to]);

  useEffect(() => {
    if (!token || isClinicHead) return undefined;

    let active = true;
    fetchCardRoomSettings(token)
      .then((settings) => {
        if (!active) return;
        setPreferences((current) => ({ ...current, ...settings }));
        const defaultPreset = reportPresets.some(({ value }) => value === settings.defaultReportPeriod)
          ? settings.defaultReportPeriod
          : initialReportPreferences.defaultReportPeriod;
        if (!periodTouchedRef.current) {
          setPreset(defaultPreset);
          const [defaultFrom, defaultTo] = getPresetRange(defaultPreset);
          setFrom(defaultFrom);
          setTo(defaultTo);
          defaultPeriodAppliedRef.current = true;
        }
      })
      .catch(() => {
        if (active) setPreferences(initialReportPreferences);
      })
      .finally(() => {
        if (active) setPreferencesReady(true);
      });

    return () => { active = false; };
  }, [isClinicHead, token]);

  const refresh = useCallback(() => {
    setError('');
    setLoading(true);
    setRefreshKey((current) => current + 1);
  }, []);

  useEffect(() => {
    if (!preferencesReady) return undefined;
    const controller = new AbortController();
    let active = true;
    fetchCardRoomReport(token, periodParams, controller.signal)
      .then((result) => {
        if (active) {
          setReport(result);
          if (result.preferences) {
            setPreferences((current) => ({ ...current, ...result.preferences }));
            if (!periodTouchedRef.current && !defaultPeriodAppliedRef.current) {
              const defaultPreset = reportPresets.some(({ value }) => value === result.preferences.defaultReportPeriod)
                ? result.preferences.defaultReportPeriod
                : initialReportPreferences.defaultReportPeriod;
              setPreset(defaultPreset);
              const [defaultFrom, defaultTo] = getPresetRange(defaultPreset);
              setFrom(defaultFrom);
              setTo(defaultTo);
              defaultPeriodAppliedRef.current = true;
            }
          }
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
  }, [periodParams, preferencesReady, refreshKey, token]);

  useEffect(() => {
    if (!token || !preferences.enableRealtimeSync) return undefined;
    const socket = io('/', { path: '/socket.io', auth: { token } });
    const handleConnected = () => setSocketConnected(true);
    const handleDisconnected = () => setSocketConnected(false);
    const handleUpdated = () => refresh();
    const events = ['clinic:queue-updated', 'queue:updated', 'incoming:updated', 'folder:updated', 'settings:updated'];
    socket.on('connect', handleConnected);
    socket.on('disconnect', handleDisconnected);
    events.forEach((event) => socket.on(event, handleUpdated));
    return () => {
      socket.off('connect', handleConnected);
      socket.off('disconnect', handleDisconnected);
      events.forEach((event) => socket.off(event, handleUpdated));
      socket.disconnect();
    };
  }, [preferences.enableRealtimeSync, refresh, token]);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(() => setToast(''), 3500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const changePreset = (nextPreset) => {
    periodTouchedRef.current = true;
    setPreset(nextPreset);
    if (nextPreset !== 'custom') {
      const [nextFrom, nextTo] = getPresetRange(nextPreset);
      setFrom(nextFrom);
      setTo(nextTo);
    }
  };

  const updateDate = (setter) => (event) => {
    periodTouchedRef.current = true;
    setPreset('custom');
    setter(event.target.value);
  };

  const openFolder = async (record) => {
    if (!record.patient_record_id || folderDetailLoading) return;
    setFolderDetailError('');
    setFolderDetail(null);
    setFolderDetailLoading(true);
    try {
      const result = await fetchIndividualFolderAndCardDetail(token, record.patient_record_id);
      setFolderDetail(result);
    } catch (loadError) {
      setFolderDetailError(getErrorMessage(loadError));
    } finally {
      setFolderDetailLoading(false);
    }
  };

  const closeFolder = () => {
    setFolderDetail(null);
    setFolderDetailError('');
  };

  const sendReportToClinicStudentHead = async () => {
    if (!report || loading || sendingReport) return;
    setError('');
    setSendResult('');
    setSendingReport(true);
    try {
      const result = await submitCardRoomReportToClinicHead(token, periodParams);
      setSendResult([result.message, result.warning].filter(Boolean).join(' '));
    } catch (sendError) {
      setError(getErrorMessage(sendError));
    } finally {
      setSendingReport(false);
    }
  };

  const summary = report?.summary || initialSummary;
  const patientRows = report?.records || [];
  const registrationRows = patientRows.filter((record) => record.record_type === 'Registration');
  const returningVisitRows = patientRows.filter((record) => record.record_type === 'Returning Visit');

  const exportCsv = () => {
    if (!report) return;
    const lines = [
      [`${preferences.unitDisplayName || 'Mekdela Amba University'} — ${preferences.clinicHeaderTitle || 'MAU Campus Student Clinic'}`],
      ['Registration & Returning Visit Report'],
      ['Period', `${report.period.from} to ${report.period.to}`],
      ['New Registrations', summary.newRegistrations ?? 0],
      ['Returning Visits', summary.returningStudentVisits ?? 0],
      ['Combined Total', summary.totalAttendance ?? 0],
    ];
    if (!isClinicHead) {
      const appendLog = (title, records) => {
        lines.push(
          [],
          [title],
          ['Date', 'MRN', 'Student ID', 'Patient Name', 'Sex', 'Department', 'Routed Room'],
          ...(records.length
            ? records.map((record) => [
                displayDate(record.visit_date),
                record.mrn,
                record.student_id_no,
                record.full_name,
                record.sex,
                record.department,
                record.room_name,
              ])
            : [['No records for this period.', '', '', '', '', '', '']])
        );
      };
      appendLog('New Registration Log', registrationRows);
      appendLog('Returning Visit Log', returningVisitRows);
    }
    const csv = `\uFEFF${lines.map((line) => line.map(escapeCsv).join(',')).join('\r\n')}`;
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `registration-return-report-${report.period.from}-${report.period.to}.csv`;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
    setToast('CSV report exported.');
  };

  const periodFrom = report?.period?.from || from;
  const periodTo = report?.period?.to || to;

  return (
    <div className="mx-auto max-w-[1500px] space-y-4">
      <header className="card-room-report-screen-only flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-blue-700 text-white shadow-sm">
            <BarChart3 size={22} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h1 className="text-xl font-bold leading-tight tracking-tight text-slate-900 sm:text-2xl">
              Registration &amp; Returning Visit Report
            </h1>
            <p className="mt-1 text-xs text-slate-500">Clinic Student Head · Student clinic attendance summary</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-semibold ${socketConnected ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>
            {socketConnected ? <Wifi size={12} /> : <WifiOff size={12} />}
            {socketConnected && preferences.enableRealtimeSync ? 'Live' : preferences.enableRealtimeSync ? 'Offline' : 'Sync paused'}
          </span>
          <span className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm">
            <CalendarDays size={14} className="text-blue-700" aria-hidden="true" />
            {displayShortDate(periodFrom)} – {displayShortDate(periodTo)}
          </span>
        </div>
      </header>

      <section className="card-room-report-screen-only grid gap-3 md:grid-cols-3">
        <MetricCard
          title="New Registrations"
          value={loading ? '…' : summary.newRegistrations}
          description="New MRNs and Individual Folders opened"
          icon={UserPlus}
          tone={{ card: 'border-blue-200 bg-blue-50', icon: 'bg-blue-100 text-blue-700' }}
        />
        <MetricCard
          title="Returning Visits"
          value={loading ? '…' : summary.returningStudentVisits}
          description="Returning student visits in this period"
          icon={UserRoundCheck}
          tone={{ card: 'border-violet-200 bg-violet-50', icon: 'bg-violet-100 text-violet-700' }}
        />
        <MetricCard
          title="Combined Total"
          value={loading ? '…' : summary.totalAttendance}
          description={`${summary.newRegistrations ?? 0} registrations + ${summary.returningStudentVisits ?? 0} returning visits`}
          icon={Users}
          tone={{ card: 'border-emerald-200 bg-emerald-50', icon: 'bg-emerald-100 text-emerald-700' }}
        />
      </section>

      <section className="card-room-report-screen-only rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 text-xs font-bold text-slate-800">
            Report Period
            <select
              value={preset}
              onChange={(event) => changePreset(event.target.value)}
              className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
            >
              {reportPresets.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-1.5 text-[10px] font-semibold text-slate-600">
            From
            <input
              type="date"
              value={from}
              max={to || clinicDate()}
              onChange={updateDate(setFrom)}
              className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-[10px] text-slate-800"
            />
          </label>
          <label className="flex items-center gap-1.5 text-[10px] font-semibold text-slate-600">
            To
            <input
              type="date"
              value={to}
              min={from || undefined}
              max={clinicDate()}
              onChange={updateDate(setTo)}
              className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-[10px] text-slate-800"
            />
          </label>
          <div className="ml-auto flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => { refresh(); setToast('Refreshing report…'); }}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-3 py-2 text-[10px] font-bold text-white hover:bg-blue-800 disabled:opacity-60"
            >
              <RefreshCw size={12} className={loading ? 'animate-spin' : ''} aria-hidden="true" />
              Refresh
            </button>
            {!isClinicHead && (
              <button
                type="button"
                onClick={sendReportToClinicStudentHead}
                disabled={!report || loading || sendingReport}
                className="inline-flex items-center gap-1.5 rounded-md bg-teal-700 px-3 py-2 text-[10px] font-bold text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Send size={12} aria-hidden="true" />
                {sendingReport ? 'Sending…' : 'Send to Clinic Student Head'}
              </button>
            )}
            <button
              type="button"
              onClick={() => window.print()}
              disabled={!report || loading || !preferences.reportExportPdfEnabled}
              title={preferences.defaultReportExportFormat === 'print' ? 'Default export format' : undefined}
              className={`inline-flex items-center gap-1.5 rounded-md bg-blue-800 px-3 py-2 text-[10px] font-bold text-white hover:bg-blue-900 disabled:opacity-50 ${preferences.defaultReportExportFormat === 'print' ? 'ring-2 ring-blue-300 ring-offset-1' : ''}`}
            >
              <Printer size={12} aria-hidden="true" />
              Print Report
            </button>
            <button
              type="button"
              onClick={exportCsv}
              disabled={!report || loading || !preferences.reportExportCsvEnabled}
              title={preferences.defaultReportExportFormat === 'csv' ? 'Default export format' : undefined}
              className={`inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-2 text-[10px] font-bold text-white hover:bg-emerald-700 disabled:opacity-50 ${preferences.defaultReportExportFormat === 'csv' ? 'ring-2 ring-emerald-300 ring-offset-1' : ''}`}
            >
              <Download size={12} aria-hidden="true" />
              Export CSV
            </button>
          </div>
        </div>
      </section>

      {sendResult && (
        <div role="status" className="card-room-report-screen-only rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
          {sendResult}
        </div>
      )}

      {error && (
        <div role="alert" className="card-room-report-screen-only flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
          <AlertCircle size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {loading && !report ? <ReportSkeleton /> : report ? (
        <>
          {!isClinicHead && (
            <div className="card-room-report-screen-only space-y-4">
              <VisitLogSection
                title="New Registration Log"
                emptyMessage="No new registrations were recorded for this period."
                records={registrationRows}
                onOpenFolder={openFolder}
                folderDetailLoading={folderDetailLoading}
                compact={preferences.compactTableMode}
              />
              <VisitLogSection
                title="Returning Visit Log"
                emptyMessage="No returning visits were recorded for this period."
                records={returningVisitRows}
                onOpenFolder={openFolder}
                folderDetailLoading={folderDetailLoading}
                compact={preferences.compactTableMode}
              />
            </div>
          )}
        </>
      ) : !loading && (
        <div className="card-room-report-screen-only rounded-lg border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
          No report data is available. Adjust the date range and try again.
        </div>
      )}

      {report && <CardRoomReportPrintView report={report} includePatientLog={!isClinicHead} />}
      {folderDetailLoading && (
        <div role="status" className="fixed inset-x-0 bottom-0 top-[72px] z-20 flex items-center justify-center bg-slate-950/30 p-4 lg:left-64 lg:z-50">
          <p className="rounded-lg bg-white px-4 py-3 text-sm font-semibold text-slate-700 shadow-lg">
            Loading Individual Folder &amp; Patient Card…
          </p>
        </div>
      )}
      {folderDetailError && (
        <div role="alert" className="card-room-report-screen-only fixed bottom-5 right-5 z-40 max-w-md rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800 shadow-xl">
          {folderDetailError}
          <button type="button" onClick={() => setFolderDetailError('')} className="ml-3 underline">Dismiss</button>
        </div>
      )}
      {folderDetail?.folder && (
        <IndividualFolderAndCardDetailModal
          folder={folderDetail.folder}
          encounters={folderDetail.encounters}
          clinicalRecordsRestricted={folderDetail.clinical_records_restricted}
          onClose={closeFolder}
        />
      )}
      {toast && (
        <div role="status" className="card-room-report-screen-only fixed bottom-5 right-5 z-40 rounded-lg bg-slate-900 px-4 py-3 text-xs font-semibold text-white shadow-xl">
          {toast}
        </div>
      )}
    </div>
  );
}

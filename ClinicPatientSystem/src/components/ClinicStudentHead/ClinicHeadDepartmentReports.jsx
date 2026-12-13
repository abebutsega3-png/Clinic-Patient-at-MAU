import { useCallback, useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { io } from 'socket.io-client';
import {
  ArrowRight,
  BarChart3,
  Ambulance,
  Building2,
  Check,
  ClipboardList,
  FlaskConical,
  Eye,
  FileText,
  Package,
  Pill,
  MessageSquare,
  Printer,
  RotateCcw,
  RefreshCw,
  Search,
  Share2,
  Stethoscope,
  Syringe,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { listAllShifts } from './shiftManagement/shiftApi.js';

const clinicDepartments = [
  { name: 'Card Room', metric: 'Total Visits', icon: ClipboardList, tone: 'blue' },
  { name: 'Examination Room', metric: 'Total Visits', icon: Stethoscope, tone: 'emerald' },
  { name: 'Emergency Room', metric: 'Total Visits', icon: Ambulance, tone: 'rose' },
  { name: 'Laboratory Room', metric: 'Total Tests', icon: FlaskConical, tone: 'violet' },
  { name: 'Dispensary', metric: 'Total Services', icon: Pill, tone: 'green' },
  { name: 'Drug Store', metric: 'Total Services', icon: Package, tone: 'cyan' },
  { name: 'Injection & Dressing Room', metric: 'Total Services', icon: Syringe, tone: 'pink' },
];

const normalizeDepartment = (value) =>
  String(value || '').trim().toLowerCase().replace(/\s+room$/, '').replace(/\s+/g, ' ');

const collectShiftValues = (value, withinShift = false) => {
  if (value == null) return [];
  if (Array.isArray(value)) return value.flatMap((entry) => collectShiftValues(entry, withinShift));
  if (typeof value === 'object') {
    return Object.entries(value).flatMap(([key, entry]) =>
      collectShiftValues(entry, withinShift || /shift/i.test(key))
    );
  }
  return withinShift ? [String(value).trim().toLowerCase()] : [];
};

const getRangeDates = (range) => {
  const endDate = getClinicDate();
  const start = new Date(`${endDate}T00:00:00.000Z`);
  start.setUTCDate(start.getUTCDate() - Math.max(Number(range) - 1, 0));
  return { startDate: start.toISOString().slice(0, 10), endDate };
};

const getClinicDate = (date = new Date()) => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Addis_Ababa',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
};

const getDefaultFilters = () => {
  const { startDate, endDate } = getRangeDates(30);
  return {
    department: 'Card Room',
    dateRange: '30',
    shift: 'All',
    search: '',
    reportType: 'All',
    status: 'All',
    submittedBy: 'All',
    startDate,
    endDate,
  };
};

const formatDate = (value, options = {}) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '—'
    : new Intl.DateTimeFormat(undefined, {
      timeZone: 'Africa/Addis_Ababa',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      ...options,
    }).format(date);
};

const getSubmissionDate = (report) => [report?.submittedAt, report?.createdAt, report?.reportDate]
  .find((value) => value && !Number.isNaN(new Date(value).getTime())) || null;

const statusDetails = {
  draft: { label: 'Draft', classes: 'bg-slate-100 text-slate-700' },
  submitted: { label: 'Submitted', classes: 'bg-sky-100 text-sky-800' },
  under_review: { label: 'Under Review', classes: 'bg-amber-100 text-amber-800' },
  approved: { label: 'Approved', classes: 'bg-emerald-100 text-emerald-800' },
  returned: { label: 'Returned', classes: 'bg-orange-100 text-orange-800' },
  rejected: { label: 'Rejected', classes: 'bg-rose-100 text-rose-800' },
  new: { label: 'Needs Review', classes: 'bg-amber-100 text-amber-800' },
  reviewed: { label: 'Reviewed', classes: 'bg-emerald-100 text-emerald-800' },
};

const getStatusDetails = (status) => statusDetails[status] || {
  label: status || 'Unknown',
  classes: 'bg-slate-100 text-slate-700',
};

const getReportContent = (content) => {
  if (!content) return 'No report details were provided.';
  try {
    return JSON.stringify(JSON.parse(content), null, 2);
  } catch {
    return content;
  }
};

function DepartmentMetricCard({ department, selected, onSelect }) {
  const tones = {
    blue: 'bg-blue-100 text-blue-700 ring-blue-200',
    emerald: 'bg-emerald-100 text-emerald-700 ring-emerald-200',
    rose: 'bg-rose-100 text-rose-700 ring-rose-200',
    violet: 'bg-violet-100 text-violet-700 ring-violet-200',
    green: 'bg-green-100 text-green-700 ring-green-200',
    cyan: 'bg-cyan-100 text-cyan-700 ring-cyan-200',
    pink: 'bg-pink-100 text-pink-700 ring-pink-200',
  };
  const Icon = department.icon;
  return (
    <button
      type="button"
      onClick={onSelect}
      className={`flex min-w-0 items-center gap-3 rounded-xl border px-3 py-3 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md focus:outline-none focus:ring-2 focus:ring-blue-300 ${
        selected ? 'border-blue-300 bg-white ring-2 ring-blue-100' : 'border-slate-200 bg-white'
      }`}
      aria-pressed={selected}
    >
      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ring-1 ${tones[department.tone]}`}>
        <Icon size={19} aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block h-6 overflow-hidden text-[9px] font-bold leading-3 text-slate-700">{department.name}</span>
        <span className="mt-1 block text-xl font-extrabold leading-none text-slate-900">{department.total}</span>
        <span className="mt-1 block truncate text-[9px] font-medium text-slate-500">{department.metric}</span>
      </span>
    </button>
  );
}

export default function ClinicHeadDepartmentReports() {
  const { token } = useAuth();
  const [draftFilters, setDraftFilters] = useState(getDefaultFilters);
  const [appliedFilters, setAppliedFilters] = useState(getDefaultFilters);
  const [reports, setReports] = useState([]);
  const [shifts, setShifts] = useState([]);
  const [shiftOptionsLoading, setShiftOptionsLoading] = useState(true);
  const [shiftOptionsError, setShiftOptionsError] = useState('');
  const [reportTypes, setReportTypes] = useState([]);
  const [submitters, setSubmitters] = useState([]);
  const [summary, setSummary] = useState({
    total: 0,
    needsReview: 0,
    reviewed: 0,
    departmentsReporting: 0,
    reportTypes: 0,
    approved: 0,
    returned: 0,
  });
  const [selectedReport, setSelectedReport] = useState(null);
  const [departmentDetailsOpen, setDepartmentDetailsOpen] = useState(false);
  const [reviewQueueOpen, setReviewQueueOpen] = useState(false);
  const [attendanceTab, setAttendanceTab] = useState('new');
  const [loading, setLoading] = useState(true);
  const [savingReview, setSavingReview] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [reviewComment, setReviewComment] = useState('');
  const [error, setError] = useState('');
  const [reportLoadError, setReportLoadError] = useState('');
  const [actionMessage, setActionMessage] = useState('');
  const [filterError, setFilterError] = useState('');

  const query = useMemo(() => new URLSearchParams({
    startDate: appliedFilters.startDate,
    endDate: appliedFilters.endDate,
    reportType: appliedFilters.reportType,
    status: appliedFilters.status,
    submittedBy: appliedFilters.submittedBy,
  }).toString(), [appliedFilters]);

  const fetchReports = useCallback(async () => {
    if (!token) {
      setLoading(false);
      setError('Please sign in to view department reports.');
      setReportLoadError('Please sign in to view department reports.');
      return;
    }

    setLoading(true);
    setError('');
    setReportLoadError('');
    try {
      const { data } = await axios.get(`/api/reports/department-reports?${query}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const entries = Array.isArray(data.data) ? data.data : [];
      setReports(entries);
      setReportTypes(Array.isArray(data.reportTypes) ? data.reportTypes : []);
      setSubmitters(Array.isArray(data.submitters) ? data.submitters : []);
      setSummary(data.summary || {
        total: entries.length,
        needsReview: entries.filter((report) => report.status === 'new').length,
        reviewed: entries.filter((report) => report.status === 'reviewed').length,
        approved: entries.filter((report) => report.status === 'approved').length,
        returned: entries.filter((report) => report.status === 'returned').length,
        departmentsReporting: new Set(entries.map((report) => report.department)).size,
        reportTypes: new Set(entries.map((report) => report.reportType)).size,
      });
      setSelectedReport((current) => entries.find((report) => report._id === current?._id) || entries[0] || null);
    } catch (loadError) {
      console.error('Failed to load department reports:', loadError);
      const message = loadError.response?.data?.message || 'Unable to load department reports.';
      setError(message);
      setReportLoadError(message);
      setReports([]);
      setSelectedReport(null);
    } finally {
      setLoading(false);
    }
  }, [query, token]);

  const fetchShifts = useCallback(async () => {
    if (!token) return;
    setShiftOptionsLoading(true);
    try {
      setShifts(await listAllShifts(token));
      setShiftOptionsError('');
    } catch (loadError) {
      console.error('Failed to load department report shift filters:', loadError);
      setShifts([]);
      setShiftOptionsError('Shift options are currently unavailable.');
    } finally {
      setShiftOptionsLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void Promise.resolve().then(fetchReports);
  }, [fetchReports]);

  useEffect(() => {
    void Promise.resolve().then(fetchShifts);
  }, [fetchShifts]);

  useEffect(() => {
    if (!token) return undefined;
    const socket = io({ auth: { token } });
    const refreshReports = () => void fetchReports();
    const refreshShifts = () => void fetchShifts();
    socket.on('clinic:department-report-submitted', refreshReports);
    socket.on('clinic:department-report-updated', refreshReports);
    socket.on('clinic:shift-updated', refreshShifts);
    return () => {
      socket.off('clinic:department-report-submitted', refreshReports);
      socket.off('clinic:department-report-updated', refreshReports);
      socket.off('clinic:shift-updated', refreshShifts);
      socket.disconnect();
    };
  }, [fetchReports, fetchShifts, token]);

  const updateDraft = (key, value) => {
    setDraftFilters((current) => ({ ...current, [key]: value }));
  };

  const applyFilters = (event) => {
    event.preventDefault();
    if (!draftFilters.startDate || !draftFilters.endDate || draftFilters.startDate > draftFilters.endDate) {
      setFilterError('Choose a valid date range.');
      return;
    }
    setFilterError('');
    setAppliedFilters({ ...draftFilters });
  };

  const resetFilters = () => {
    const defaults = getDefaultFilters();
    setDraftFilters(defaults);
    setAppliedFilters(defaults);
    setFilterError('');
  };

  const updateDateRange = (value) => {
    if (value === 'custom') {
      updateDraft('dateRange', value);
      return;
    }
    updateDraft('dateRange', value);
    const dates = getRangeDates(value);
    setDraftFilters((current) => ({ ...current, ...dates }));
  };

  const reviewAction = async (action) => {
    if (!selectedReport) return;
    if (['returned', 'rejected'].includes(action) && !reviewComment.trim()) {
      setError('Add a comment explaining why the report is being returned or rejected.');
      return;
    }
    setSavingReview(true);
    setError('');
    setActionMessage('');
    try {
      const { data } = await axios.patch(
        `/api/reports/department-reports/${selectedReport._id}/review`,
        { action, comment: reviewComment },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      setSelectedReport(data.data);
      setReviewComment('');
      setActionMessage(data.warning || (action === 'commented' ? 'Comment added to report.' : `Report ${action.replace('_', ' ')}.`));
      await fetchReports();
    } catch (reviewError) {
      console.error('Failed to review department report:', reviewError);
      setError(reviewError.response?.data?.message || 'Unable to update the report review status.');
    } finally {
      setSavingReview(false);
    }
  };

  const downloadExcelCsv = () => {
    const escapeCell = (value) => {
      const text = String(value ?? '');
      const safeText = /^[=+\-@]/.test(text.trimStart()) ? `'${text}` : text;
      return `"${safeText.replaceAll('"', '""')}"`;
    };
    const columns = [
      ['Department', (report) => report.department],
      ['Report type', (report) => report.reportType],
      ['Title', (report) => report.title],
      ['Report date', (report) => report.reportDate || report.submittedAt],
      ['Submitted by', (report) => report.submittedBy?.name || report.submittedBy?.username],
      ['Status', (report) => statusDetails[report.status]?.label || report.status],
      ['Patients served', (report) => report.patientsServed],
      ['Completed services', (report) => report.completedServices],
      ['Staff present', (report) => report.staffPresent],
      ['Staff absent', (report) => report.staffAbsent],
      ['Pending cases', (report) => report.pendingCases],
      ['Problems/incidents', (report) => report.problemsIncidents],
      ['Medicine/supply status', (report) => report.medicineSupplyStatus],
      ['Additional notes', (report) => report.additionalNotes],
    ];
    const content = [
      columns.map(([label]) => escapeCell(label)).join(','),
      ...filteredReports.map((report) => columns.map(([, value]) => escapeCell(value(report))).join(',')),
    ].join('\r\n');
    const url = URL.createObjectURL(new Blob([`\uFEFF${content}`], { type: 'text/csv;charset=utf-8;' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'department-reports.csv';
    link.click();
    URL.revokeObjectURL(url);
  };

  const downloadPdf = async () => {
    if (!filteredReports.length) return;
    setExportingPdf(true);
    setError('');
    try {
      const [{ jsPDF }, { default: autoTable }] = await Promise.all([
        import('jspdf'),
        import('jspdf-autotable'),
      ]);
      const pdf = new jsPDF({ orientation: 'landscape' });
      pdf.setFontSize(16);
      pdf.text('MAU Clinic · Department Reports', 14, 16);
      pdf.setFontSize(10);
      pdf.text(`Period: ${appliedFilters.startDate} to ${appliedFilters.endDate} · ${filteredReports.length} reports shown`, 14, 23);
      autoTable(pdf, {
        startY: 29,
        head: [['Department', 'Report / Type', 'Report date', 'Submitted by', 'Status', 'Patients', 'Services', 'Present', 'Absent', 'Pending']],
        body: filteredReports.map((report) => [
          report.department,
          `${report.title} / ${report.reportType}`,
          formatDate(report.reportDate || report.submittedAt),
          report.submittedBy?.name || report.submittedBy?.username || '—',
          statusDetails[report.status]?.label || report.status,
          report.patientsServed ?? '—',
          report.completedServices ?? '—',
          report.staffPresent ?? '—',
          report.staffAbsent ?? '—',
          report.pendingCases ?? '—',
        ]),
        styles: { fontSize: 8, cellPadding: 2 },
        headStyles: { fillColor: [30, 64, 175] },
      });
      pdf.save('department-reports.pdf');
    } catch (exportError) {
      console.error('Failed to generate department report PDF:', exportError);
      setError(exportError.message || 'Unable to download the PDF report.');
    } finally {
      setExportingPdf(false);
    }
  };

  const shareSelectedReport = async () => {
    if (!selectedReport) return;
    const text = `${selectedReport.department}: ${selectedReport.title} (${statusDetails[selectedReport.status]?.label || selectedReport.status})`;
    try {
      if (navigator.share) await navigator.share({ title: selectedReport.title, text });
      else if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(text);
      else throw new Error('Sharing is not supported in this browser.');
      setActionMessage('Report details shared.');
    } catch (shareError) {
      if (shareError.name === 'AbortError') return;
      console.error('Failed to share department report:', shareError);
      setError(shareError.message || 'Unable to share report details.');
    }
  };

  const status = selectedReport ? getStatusDetails(selectedReport.status) : null;
  const isSelectedCardRoomReport = String(selectedReport?.department || '').toLowerCase().includes('card room');
  const search = appliedFilters.search.trim().toLowerCase();
  const selectedShift = shifts.find((shift) => shift.id === appliedFilters.shift);
  const shiftKeys = selectedShift
    ? [selectedShift.id, selectedShift.shiftId, selectedShift.shiftName]
        .filter(Boolean)
        .map((value) => String(value).trim().toLowerCase())
    : [];
  const filteredReports = reports.filter((report) => {
    if (shiftKeys.length && !collectShiftValues(report).some((value) => shiftKeys.includes(value))) {
      return false;
    }
    if (!search) return true;
    const reportText = [
      report.department,
      report.title,
      report.reportType,
      report.status,
      report.submittedBy?.name,
      report.submittedBy?.username,
      report.content,
      report.problemsIncidents,
      report.additionalNotes,
      JSON.stringify(report.reportSummary || {}),
      JSON.stringify(report.reportRecords || {}),
    ].filter(Boolean).join(' ').toLowerCase();
    return reportText.includes(search);
  });
  const departmentRows = clinicDepartments.map((department) => {
    const departmentReports = filteredReports.filter(
      (report) => normalizeDepartment(report.department) === normalizeDepartment(department.name)
    );
    const count = (value) => {
      const number = Number(value);
      return Number.isFinite(number) && number >= 0 ? number : 0;
    };
    const readActivityCount = (...values) => {
      for (const value of values) {
        if (value == null || (typeof value === 'string' && !value.trim())) continue;
        const number = Number(value);
        if (Number.isFinite(number) && number >= 0) return number;
      }
      return null;
    };
    const newRegistrations = departmentReports.reduce((total, report) =>
      total + count(report.reportSummary?.newRegistrations ?? report.reportSummary?.registrations), 0);
    const returningVisits = departmentReports.reduce((total, report) =>
      total + count(report.reportSummary?.returningStudentVisits ?? report.reportSummary?.repeatVisits), 0);
    const activityValues = departmentReports.map((report) => {
      const reportSummary = report.reportSummary || {};
      if (department.name === 'Card Room') {
        const attendance = readActivityCount(reportSummary.totalAttendance, report.patientsServed);
        if (attendance !== null) return attendance;
        const registrations = readActivityCount(reportSummary.newRegistrations, reportSummary.registrations);
        const returning = readActivityCount(reportSummary.returningStudentVisits, reportSummary.repeatVisits);
        return registrations !== null || returning !== null
          ? (registrations ?? 0) + (returning ?? 0)
          : null;
      }
      if (department.name === 'Laboratory Room') {
        return readActivityCount(reportSummary.tests, reportSummary.totalTests, report.completedServices, report.patientsServed);
      }
      if (['Dispensary', 'Drug Store', 'Injection & Dressing Room'].includes(department.name)) {
        return readActivityCount(report.completedServices, reportSummary.totalServices, report.patientsServed);
      }
      return readActivityCount(report.patientsServed, reportSummary.totalVisits, reportSummary.visits, report.completedServices);
    });
    const activity = activityValues.some((value) => value !== null)
      ? activityValues.reduce((total, value) => total + (value ?? 0), 0)
      : null;
    const totalVisits = departmentReports.reduce((sum, report) => {
      const reportSummary = report.reportSummary || {};
      if (department.name === 'Card Room') {
        const newCount = count(reportSummary.newRegistrations ?? reportSummary.registrations);
        const returningCount = count(reportSummary.returningStudentVisits ?? reportSummary.repeatVisits);
        return sum + count(reportSummary.totalAttendance ?? report.patientsServed ?? newCount + returningCount);
      }
      return sum + count(report.patientsServed ?? reportSummary.totalVisits ?? reportSummary.visits);
    }, 0);
    const total = departmentReports.reduce((sum, report) => {
      const reportSummary = report.reportSummary || {};
      if (department.name === 'Laboratory Room') {
        return sum + count(reportSummary.tests ?? reportSummary.totalTests ?? report.completedServices ?? report.patientsServed);
      }
      if (['Dispensary', 'Drug Store', 'Injection & Dressing Room'].includes(department.name)) {
        return sum + count(report.completedServices ?? reportSummary.totalServices ?? report.patientsServed);
      }
      return sum + count(report.patientsServed ?? reportSummary.totalVisits ?? reportSummary.visits ?? report.completedServices);
    }, 0);
    const latestReport = departmentReports.reduce((latest, report) => {
      if (!latest) return report;
      const reportDate = new Date(getSubmissionDate(report) || 0).getTime();
      const latestDate = new Date(getSubmissionDate(latest) || 0).getTime();
      return reportDate > latestDate ? report : latest;
    }, null);
    return {
      ...department,
      reports: departmentReports,
      count: departmentReports.length,
      newRegistrations,
      returningVisits,
      totalVisits,
      total,
      activity,
      latestReport,
    };
  });
  const selectedDepartment = departmentRows.find(
    (department) => normalizeDepartment(department.name) === normalizeDepartment(appliedFilters.department)
  ) || departmentRows[0];
  const selectedDepartmentReports = selectedDepartment?.reports || [];
  const activeAttendanceRows = selectedDepartmentReports.flatMap((report) =>
    Object.entries(report.reportRecords || {}).flatMap(([group, rows]) => {
      if (!Array.isArray(rows)) return [];
      return rows
        .filter((row) => {
          const value = `${group} ${row.visit_type || row.visitType || row.record_type || row.recordType || ''}`.toLowerCase();
          return attendanceTab === 'new'
            ? /registration|new visit|newpatient/.test(value)
            : /returning|repeat/.test(value);
        })
        .map((row) => ({ ...row, reportId: report._id, reportTitle: report.title }));
    })
  );
  const activeAttendanceCount = selectedDepartmentReports.reduce((total, report) => {
    const value = attendanceTab === 'new'
      ? report.reportSummary?.newRegistrations ?? report.reportSummary?.registrations
      : report.reportSummary?.returningStudentVisits ?? report.reportSummary?.repeatVisits;
    const count = Number(value);
    return total + (Number.isFinite(count) && count >= 0 ? count : 0);
  }, 0);
  const displayedSummary = (value) => (loading || reportLoadError ? '—' : value ?? 0);

  return (
    <div className="min-h-full bg-gradient-to-br from-slate-100 via-slate-50 to-blue-50/60 p-3 sm:p-5">
      <div className="mx-auto max-w-[1500px] space-y-4">
        <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-blue-100 bg-gradient-to-r from-blue-50 via-white to-indigo-50 px-4 py-3 shadow-sm sm:px-5">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-700 text-white shadow-md shadow-blue-200">
              <BarChart3 size={21} aria-hidden="true" />
            </span>
            <div>
              <p className="text-[9px] font-bold uppercase tracking-[0.18em] text-blue-700">Clinic Student Head</p>
              <h1 className="text-xl font-extrabold tracking-tight text-slate-900 sm:text-2xl">Department Report</h1>
              <p className="text-xs text-slate-600 sm:text-sm">View and analyze department-wise clinic activities</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-2 rounded-lg border border-blue-100 bg-white px-3 py-2 text-xs font-semibold text-blue-800 shadow-sm transition hover:bg-blue-50">
              <Printer size={14} aria-hidden="true" /> Print Report
            </button>
            <button type="button" onClick={() => void downloadPdf()} disabled={!reports.length || exportingPdf} className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-3 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50">
              <FileText size={14} aria-hidden="true" /> {exportingPdf ? 'Exporting…' : 'Export PDF'}
            </button>
            <button type="button" onClick={downloadExcelCsv} disabled={!reports.length} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50">
              <FileText size={14} aria-hidden="true" /> CSV
            </button>
          </div>
        </header>

        {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div>}

        <form onSubmit={applyFilters} className="rounded-xl border border-blue-100 bg-white p-3 shadow-sm sm:p-4">
          <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-[1.2fr_1.2fr_1.2fr_auto_auto] md:items-end">
            <label className="space-y-1 text-[10px] font-bold text-slate-700">
              <span>Department</span>
              <select value={draftFilters.department} onChange={(event) => updateDraft('department', event.target.value)} className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-medium text-slate-800 outline-none transition focus:border-blue-500 focus:bg-white focus:ring-2 focus:ring-blue-100">
                {clinicDepartments.map((department) => <option key={department.name} value={department.name}>{department.name}</option>)}
              </select>
            </label>
            <label className="space-y-1 text-[10px] font-bold text-slate-700">
              <span>Date Range</span>
              <select value={draftFilters.dateRange} onChange={(event) => updateDateRange(event.target.value)} className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-medium text-slate-800 outline-none transition focus:border-blue-500 focus:bg-white focus:ring-2 focus:ring-blue-100">
                <option value="7">Last 7 Days</option>
                <option value="30">Last 30 Days</option>
                <option value="90">Last 90 Days</option>
                <option value="custom">Custom Range</option>
              </select>
            </label>
            <label className="space-y-1 text-[10px] font-bold text-slate-700">
              <span>Shift</span>
              <select value={draftFilters.shift} onChange={(event) => updateDraft('shift', event.target.value)} disabled={shiftOptionsLoading} className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-medium text-slate-800 outline-none transition focus:border-blue-500 focus:bg-white focus:ring-2 focus:ring-blue-100 disabled:cursor-wait disabled:opacity-60">
                <option value="All">All Shifts</option>
                {shifts.map((shift) => <option key={shift.id} value={shift.id}>{shift.shiftName || shift.name || '—'} · {shift.startTime || '—'}–{shift.endTime || '—'}</option>)}
              </select>
            </label>
            <button type="submit" className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-700 px-5 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-blue-800 focus:outline-none focus:ring-4 focus:ring-blue-100">
              <Search size={14} aria-hidden="true" /> Apply Filter
            </button>
            <button type="button" onClick={resetFilters} className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-slate-100 px-4 py-2.5 text-xs font-bold text-slate-700 transition hover:bg-slate-200">
              <RefreshCw size={13} aria-hidden="true" /> Reset
            </button>
          </div>
          {draftFilters.dateRange === 'custom' && (
            <div className="mt-3 grid gap-3 rounded-lg bg-blue-50/70 p-3 sm:grid-cols-2">
              <label className="space-y-1 text-[10px] font-semibold text-slate-600">
                <span>From</span>
                <input type="date" value={draftFilters.startDate} onChange={(event) => updateDraft('startDate', event.target.value)} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100" />
              </label>
              <label className="space-y-1 text-[10px] font-semibold text-slate-600">
                <span>To</span>
                <input type="date" value={draftFilters.endDate} onChange={(event) => updateDraft('endDate', event.target.value)} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100" />
              </label>
            </div>
          )}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
            <label className="relative min-w-[220px] flex-1 sm:max-w-sm">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
              <input type="search" value={draftFilters.search} onChange={(event) => updateDraft('search', event.target.value)} maxLength={120} placeholder="Search reports, staff, details..." className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-xs outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:bg-white focus:ring-2 focus:ring-blue-100" />
            </label>
            <details className="w-full sm:w-auto">
              <summary className="cursor-pointer select-none text-[10px] font-semibold text-blue-700 hover:text-blue-900">Advanced report filters</summary>
              <div className="mt-2 grid gap-3 rounded-lg border border-slate-100 bg-slate-50 p-3 sm:grid-cols-3">
                <label className="space-y-1 text-[10px] font-semibold text-slate-600">
                  <span>Report Type</span>
                  <select value={draftFilters.reportType} onChange={(event) => updateDraft('reportType', event.target.value)} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100">
                    <option value="All">All Report Types</option>
                    {reportTypes.map((reportType) => <option key={reportType} value={reportType}>{reportType}</option>)}
                  </select>
                </label>
                <label className="space-y-1 text-[10px] font-semibold text-slate-600">
                  <span>Status</span>
                  <select value={draftFilters.status} onChange={(event) => updateDraft('status', event.target.value)} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100">
                    <option value="All">All Statuses</option>
                    {Object.entries(statusDetails).map(([value, detail]) => <option key={value} value={value}>{detail.label}</option>)}
                  </select>
                </label>
                <label className="space-y-1 text-[10px] font-semibold text-slate-600">
                  <span>Submitted By</span>
                  <select value={draftFilters.submittedBy} onChange={(event) => updateDraft('submittedBy', event.target.value)} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100">
                    <option value="All">All Submitters</option>
                    {submitters.map((submitter) => <option key={submitter._id} value={submitter._id}>{submitter.name}</option>)}
                  </select>
                </label>
              </div>
            </details>
          </div>
          {(filterError || shiftOptionsError) && (
            <p role={filterError ? 'alert' : 'status'} className={`mt-2 text-xs ${filterError ? 'text-rose-600' : 'text-amber-700'}`}>
              {filterError || shiftOptionsError}
            </p>
          )}
        </form>

        <section className="space-y-2">
          <div className="flex flex-wrap items-end justify-between gap-2 px-1">
            <div>
              <h2 className="text-sm font-extrabold text-slate-800">Department Activity</h2>
              <p className="text-[10px] text-slate-500">{formatDate(appliedFilters.startDate)} – {formatDate(appliedFilters.endDate)} · Choose View Details to open a department report</p>
            </div>
            <span className="text-[10px] font-medium text-slate-500">{loading ? 'Updating…' : `${filteredReports.length} reports in view`}</span>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 md:grid-cols-7">
            {departmentRows.map((department) => (
              <DepartmentMetricCard
                key={department.name}
                department={{
                  ...department,
                  total: loading || reportLoadError ? '—' : department.total,
                }}
                selected={department.name === selectedDepartment?.name}
                onSelect={() => {
                  updateDraft('department', department.name);
                  setAppliedFilters((current) => ({ ...current, department: department.name }));
                  setDepartmentDetailsOpen(true);
                }}
              />
            ))}
          </div>
        </section>

        <div className={`grid min-w-0 gap-4 ${departmentDetailsOpen && selectedDepartment ? 'xl:grid-cols-[minmax(0,1.25fr)_minmax(420px,1fr)]' : 'grid-cols-1'}`}>
          <section className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            <header className="flex items-center gap-2 bg-[#081b33] px-4 py-3 text-white">
              <BarChart3 size={16} aria-hidden="true" />
              <h2 className="text-xs font-bold">Department Breakdown</h2>
              <span className="ml-auto rounded-full bg-white/10 px-2 py-1 text-[9px] font-semibold text-blue-100">7 clinic areas</span>
            </header>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-left text-[10px] sm:text-xs">
                <thead className="bg-slate-50 text-[10px] text-slate-500">
                  <tr>
                    <th className="w-10 px-3 py-3 font-bold">#</th>
                    <th className="px-3 py-3 font-bold">Department</th>
                    <th className="px-3 py-3 text-right font-bold">Submitted Reports</th>
                    <th className="px-3 py-3 text-right font-bold">Activity / Cases</th>
                    <th className="px-3 py-3 text-right font-bold">Latest Submission</th>
                    <th className="px-3 py-3 text-center font-bold">Status</th>
                    <th className="px-3 py-3 text-right font-bold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {departmentRows.map((department, index) => {
                    const selected = department.name === selectedDepartment?.name;
                    const latestStatus = department.latestReport
                      ? getStatusDetails(department.latestReport.status)
                      : { label: 'No Report', classes: 'bg-slate-100 text-slate-600' };
                    const latestSubmission = getSubmissionDate(department.latestReport);
                    return (
                      <tr key={department.name} className={`transition hover:bg-blue-50/70 ${selected ? 'bg-blue-50/60' : 'bg-white'}`}>
                        <td className="px-3 py-2.5 text-slate-400">{index + 1}</td>
                        <td className="px-3 py-2.5 font-semibold text-slate-800">{department.name}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-slate-700">{displayedSummary(department.count)}</td>
                        <td className="px-3 py-2.5 text-right font-bold tabular-nums text-slate-900">{loading || reportLoadError ? '—' : department.activity ?? '—'}</td>
                        <td className="px-3 py-2.5 text-right text-slate-700">
                          {loading || reportLoadError || !latestSubmission
                            ? '—'
                            : formatDate(latestSubmission, { hour: 'numeric', minute: '2-digit' })}
                        </td>
                        <td className="px-3 py-2.5 text-center">
                          {loading || reportLoadError ? (
                            <span className="text-slate-400">—</span>
                          ) : (
                            <span className={`inline-flex rounded-full px-2 py-1 text-[9px] font-semibold ${latestStatus.classes}`}>
                              {latestStatus.label}
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => {
                              updateDraft('department', department.name);
                              setAppliedFilters((current) => ({ ...current, department: department.name }));
                              setDepartmentDetailsOpen(true);
                            }}
                            className="inline-flex items-center gap-1 rounded-md bg-blue-700 px-2.5 py-1.5 text-[10px] font-bold text-white shadow-sm transition hover:bg-blue-800"
                          >
                            <Eye size={12} aria-hidden="true" /> View Details
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {departmentDetailsOpen && selectedDepartment ? (
            <aside className="flex min-h-[480px] min-w-0 flex-col overflow-hidden rounded-xl border border-blue-200 bg-white shadow-sm">
              <header className="flex items-center justify-between gap-2 border-b border-blue-100 bg-gradient-to-r from-blue-50 to-white px-4 py-3">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-100 text-blue-700">
                    <Building2 size={16} aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <h2 className="break-words text-xs font-extrabold leading-tight text-blue-900">{selectedDepartment.name === 'Card Room' ? 'Card Room Report' : `${selectedDepartment.name} Report`}</h2>
                    <p className="mt-0.5 flex flex-wrap gap-x-1 text-[9px] leading-4 text-slate-500">
                      <span>{selectedDepartment.count} reports</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatDate(appliedFilters.startDate)} – {formatDate(appliedFilters.endDate)}</span>
                    </p>
                  </div>
                </div>
                <button type="button" onClick={() => setDepartmentDetailsOpen(false)} aria-label="Close department details" className="rounded-md p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700">
                  <X size={15} aria-hidden="true" />
                </button>
              </header>

              {selectedDepartment.name === 'Card Room' ? (
                <div className="flex flex-1 flex-col p-3">
                  <div className="mb-3 grid grid-cols-2 gap-2">
                    <div className="rounded-lg border border-blue-100 bg-blue-50 p-2.5">
                      <p className="text-[9px] font-semibold text-blue-700">New Registrations</p>
                      <p className="mt-1 text-xl font-extrabold text-slate-900">{displayedSummary(selectedDepartment.newRegistrations)}</p>
                    </div>
                    <div className="rounded-lg border border-emerald-100 bg-emerald-50 p-2.5">
                      <p className="text-[9px] font-semibold text-emerald-700">Returning Visits</p>
                      <p className="mt-1 text-xl font-extrabold text-slate-900">{displayedSummary(selectedDepartment.returningVisits)}</p>
                    </div>
                  </div>
                  <div className="mb-3 flex gap-1 rounded-lg bg-slate-100 p-1">
                    <button type="button" onClick={() => setAttendanceTab('new')} className={`flex-1 rounded-md px-2 py-2 text-[10px] font-bold transition ${attendanceTab === 'new' ? 'bg-blue-700 text-white shadow-sm' : 'text-slate-600 hover:bg-white'}`}>
                      New Registrations
                    </button>
                    <button type="button" onClick={() => setAttendanceTab('returning')} className={`flex-1 rounded-md px-2 py-2 text-[10px] font-bold transition ${attendanceTab === 'returning' ? 'bg-blue-700 text-white shadow-sm' : 'text-slate-600 hover:bg-white'}`}>
                      Returning Visits
                    </button>
                  </div>
                  <div className="flex min-h-[250px] flex-1 flex-col overflow-hidden rounded-lg border border-slate-200">
                    <div className="flex items-center justify-between bg-slate-50 px-3 py-2">
                      <h3 className="text-[10px] font-bold text-slate-700">{attendanceTab === 'new' ? 'New Registration Records' : 'Returning Visit Records'}</h3>
                      <span className="rounded-full bg-white px-2 py-0.5 text-[9px] font-bold text-slate-600 ring-1 ring-slate-200">{displayedSummary(activeAttendanceCount)}</span>
                    </div>
                    {activeAttendanceRows.length ? (
                      <div className="w-full flex-1 overflow-y-auto">
                      <table className="w-full table-fixed text-left text-[9px]">
                        <colgroup>
                          <col className="w-[7%]" />
                          <col className="w-[28%]" />
                          <col className="w-[25%]" />
                          <col className="w-[24%]" />
                          <col className="w-[16%]" />
                        </colgroup>
                        <thead className="bg-white text-slate-500">
                          <tr>
                            <th className="break-words px-1.5 py-2 font-semibold">#</th>
                            <th className="break-words px-1.5 py-2 font-semibold">Patient Name</th>
                            <th className="break-words px-1.5 py-2 font-semibold">Employee ID</th>
                            <th className="break-words px-1.5 py-2 font-semibold">Visit Date</th>
                            <th className="break-words px-1.5 py-2 text-right font-semibold">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 text-slate-700">
                          {activeAttendanceRows.length ? activeAttendanceRows.map((row, index) => (
                            <tr key={`${row.reportId}-${row.patient_record_id || row.mrn || index}`}>
                              <td className="break-words px-1.5 py-2 align-top">{index + 1}</td>
                              <td className="break-words px-1.5 py-2 align-top font-medium">{row.full_name || row.fullName || row.patientName || row.name || '—'}</td>
                              <td className="break-all px-1.5 py-2 align-top">{row.student_id_no || row.studentId || row.universityIdNumber || row.mrn || '—'}</td>
                              <td className="break-words px-1.5 py-2 align-top">{formatDate(row.visit_date || row.visitDate || row.date, { year: '2-digit', month: 'short', day: 'numeric' })}</td>
                              <td className="px-1.5 py-2 text-right align-top">
                                <button type="button" onClick={() => {
                                  setSelectedReport(reports.find((report) => report._id === row.reportId) || null);
                                  setReviewQueueOpen(true);
                                }} className="rounded-md bg-blue-700 px-1.5 py-1 text-[9px] font-bold text-white hover:bg-blue-800">View</button>
                              </td>
                            </tr>
                          )) : null}
                        </tbody>
                      </table>
                      </div>
                    ) : (
                      <div role="status" className="flex min-h-28 flex-1 flex-col items-center justify-center gap-2 px-4 py-5 text-center">
                        <ClipboardList size={20} className="text-slate-300" aria-hidden="true" />
                        <p className="max-w-full whitespace-normal break-words text-[10px] leading-5 text-slate-500">
                          {loading ? 'Loading attendance details…' : 'No patient-level records were included in submitted reports.'}
                        </p>
                        {!loading && (
                          <p className="text-[9px] text-slate-400">
                            Summary count: {activeAttendanceCount || '0'}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="max-h-[calc(100vh-14rem)] min-h-[390px] flex-1 space-y-2 overflow-y-auto p-3">
                  {selectedDepartmentReports.length ? selectedDepartmentReports.map((report) => (
                    <article key={report._id} className="rounded-lg border border-slate-200 p-3 transition hover:border-blue-200 hover:bg-blue-50/40">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="whitespace-normal break-words text-[10px] font-bold leading-4 text-slate-800">{report.title || report.reportType}</p>
                          <p className="mt-1 whitespace-normal break-words text-[9px] leading-4 text-slate-500">{report.reportType} · {formatDate(report.reportDate || report.submittedAt)}</p>
                        </div>
                        <span className={`shrink-0 rounded-full px-2 py-1 text-[9px] font-semibold ${getStatusDetails(report.status).classes}`}>{getStatusDetails(report.status).label}</span>
                      </div>
                      <button type="button" onClick={() => {
                        setSelectedReport(report);
                        setReviewQueueOpen(true);
                      }} className="mt-2 inline-flex items-center gap-1 text-[10px] font-bold text-blue-700 hover:text-blue-900">
                        Review report <ArrowRight size={12} aria-hidden="true" />
                      </button>
                    </article>
                  )) : (
                    <p className="rounded-lg bg-slate-50 p-6 text-center text-[10px] text-slate-500">
                      {loading ? 'Loading department reports…' : 'No reports for this department in the selected range.'}
                    </p>
                  )}
                </div>
              )}
            </aside>
          ) : null}
        </div>

        <details open={reviewQueueOpen} onToggle={(event) => setReviewQueueOpen(event.currentTarget.open)} className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 bg-white px-4 py-3 transition hover:bg-slate-50">
            <span className="flex items-center gap-2 text-xs font-extrabold text-slate-800">
              <ClipboardList size={15} className="text-blue-700" aria-hidden="true" />
              Report review queue
            </span>
            <span className="text-[10px] font-medium text-slate-500">{displayedSummary(summary.needsReview)} awaiting review · {filteredReports.length} reports</span>
          </summary>
          <div className="space-y-4 border-t border-slate-100 p-3 sm:p-4">

        <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1.8fr)_minmax(300px,0.9fr)]">
          <section className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <header className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3">
              <div>
                <h2 className="text-sm font-bold text-slate-800">Department Reports</h2>
                <p className="mt-0.5 text-[11px] text-slate-500">{summary.total} reports match the selected filters</p>
              </div>
              <span className="rounded-full bg-blue-50 px-2.5 py-1 text-[10px] font-semibold text-blue-700">{reports.length} shown</span>
            </header>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-xs">
                <thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-3 py-3 font-semibold">Department</th>
                    <th className="px-3 py-3 font-semibold">Report Type / Title</th>
                    <th className="px-3 py-3 font-semibold">Date</th>
                    <th className="px-3 py-3 font-semibold">Submitted By</th>
                    <th className="px-3 py-3 font-semibold">Status</th>
                    <th className="px-3 py-3 text-right font-semibold">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  {loading ? (
                    <tr><td colSpan="6" className="p-8 text-center text-slate-500">Loading department reports…</td></tr>
                  ) : filteredReports.length ? filteredReports.map((report) => {
                    const reportStatus = getStatusDetails(report.status);
                    return (
                      <tr key={report._id} className={`transition hover:bg-blue-50/50 ${selectedReport?._id === report._id ? 'bg-blue-50' : ''}`}>
                        <td className="px-3 py-3 font-semibold text-slate-800">{report.department}</td>
                        <td className="max-w-64 px-3 py-3">
                          <p className="font-semibold text-slate-700">{report.reportType}</p>
                          <p className="mt-0.5 truncate text-[11px] text-slate-500">{report.title}</p>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3">{formatDate(report.reportDate || report.submittedAt)}</td>
                        <td className="px-3 py-3">{report.submittedBy?.name || report.submittedBy?.username || '—'}</td>
                        <td className="px-3 py-3"><span className={`rounded-full px-2 py-1 text-[10px] font-semibold ${reportStatus.classes}`}>{reportStatus.label}</span></td>
                        <td className="px-3 py-3 text-right">
                          <button type="button" onClick={() => setSelectedReport(report)} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 font-semibold text-blue-700 hover:bg-blue-50">
                            <Eye size={13} aria-hidden="true" /> View
                          </button>
                        </td>
                      </tr>
                    );
                  }) : (
                    <tr><td colSpan="6" className="p-8 text-center text-slate-500">No department reports match these filters.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
            <footer className="flex items-center justify-between border-t border-slate-100 px-4 py-2.5 text-[10px] text-slate-500">
              <span>Showing up to {filteredReports.length} reports (maximum 200 loaded)</span>
              <button type="button" onClick={() => void fetchReports()} disabled={loading} className="inline-flex items-center gap-1 font-semibold text-blue-700 disabled:opacity-50">
                <RefreshCw size={12} className={loading ? 'animate-spin' : ''} aria-hidden="true" /> Refresh
              </button>
            </footer>
          </section>

          <aside className="min-w-0 space-y-4">
            <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <header className="border-b border-slate-100 px-4 py-3">
                {selectedReport ? (
                  <>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[10px] font-bold uppercase tracking-wide text-blue-700">Report Review · {selectedReport.department}</p>
                        <h2 className="mt-1 truncate text-sm font-bold text-slate-900">{selectedReport.title}</h2>
                      </div>
                      <span className={`shrink-0 rounded-full px-2 py-1 text-[10px] font-semibold ${status.classes}`}>{status.label}</span>
                    </div>
                    <p className="mt-1 text-[10px] text-slate-500">{selectedReport.reportType} · {formatDate(selectedReport.submittedAt)}</p>
                  </>
                ) : (
                  <h2 className="text-sm font-bold text-slate-800">Report Review</h2>
                )}
              </header>
              {selectedReport ? (
                <div className="space-y-3 p-3">
                  <div className="grid grid-cols-2 gap-2">
                    <div className="rounded-lg bg-blue-50 p-2.5">
                      <p className="text-[10px] font-semibold text-blue-700">Department</p>
                      <p className="mt-1 truncate text-xs font-bold text-slate-800">{selectedReport.department}</p>
                    </div>
                    <div className="rounded-lg bg-emerald-50 p-2.5">
                      <p className="text-[10px] font-semibold text-emerald-700">Submitted By</p>
                      <p className="mt-1 truncate text-xs font-bold text-slate-800">{selectedReport.submittedBy?.name || selectedReport.submittedBy?.username || '—'}</p>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {(isSelectedCardRoomReport
                      ? [
                          ['New Registrations', selectedReport.reportSummary?.newRegistrations ?? selectedReport.reportSummary?.registrations ?? '—'],
                          ['Returning Visits', selectedReport.reportSummary?.returningStudentVisits ?? selectedReport.reportSummary?.repeatVisits ?? '—'],
                        ]
                      : [
                          ['Patients served', selectedReport.patientsServed],
                          ['Completed services', selectedReport.completedServices],
                          ['Staff present', selectedReport.staffPresent],
                          ['Staff absent', selectedReport.staffAbsent],
                          ['Pending cases', selectedReport.pendingCases],
                          ['Period', `${selectedReport.periodType || '—'} · ${formatDate(selectedReport.periodStart || selectedReport.reportDate)}`],
                        ]
                    ).map(([label, value]) => (
                      <div key={label} className="rounded-lg border border-slate-100 bg-slate-50 p-2">
                        <p className="text-[10px] font-semibold text-slate-500">{label}</p>
                        <p className="mt-1 text-xs font-bold text-slate-800">{value ?? '—'}</p>
                      </div>
                    ))}
                  </div>
                  {!isSelectedCardRoomReport && [
                    ['Problems / incidents', selectedReport.problemsIncidents],
                    ['Medicine / supply status', selectedReport.medicineSupplyStatus],
                    ['Additional notes', selectedReport.additionalNotes],
                    ['Legacy report details', selectedReport.content],
                  ].filter(([, value]) => value).map(([label, value]) => (
                    <div key={label}>
                      <h3 className="mb-1 text-[11px] font-bold text-slate-700">{label}</h3>
                      <div className="max-h-32 overflow-auto rounded-lg border border-slate-200 bg-slate-50 p-3">
                        <pre className="whitespace-pre-wrap break-words font-sans text-xs leading-5 text-slate-700">{label === 'Legacy report details' ? getReportContent(value) : value}</pre>
                      </div>
                    </div>
                  ))}
                  {selectedReport.reportType === 'Card Room Attendance Report' && selectedReport.reportSummary && (
                    <p className="rounded-lg border border-teal-100 bg-teal-50 px-3 py-2 text-[10px] text-teal-800">
                      Attendance period: {selectedReport.reportFilters?.from || '—'} – {selectedReport.reportFilters?.to || '—'}
                    </p>
                  )}
                  {String(selectedReport.reportType || '').startsWith('Examination Report') && selectedReport.deliveryStatus === 'SENT' && (
                    <section className="space-y-3 rounded-lg border border-blue-200 bg-blue-50/50 p-3">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-[11px] font-bold text-blue-900">Examination report · SENT</h3>
                        <span className="text-[10px] text-slate-500">{selectedReport.reportFilters?.startDate || 'All dates'}{selectedReport.reportFilters?.endDate ? ` – ${selectedReport.reportFilters.endDate}` : ''}</span>
                      </div>
                      {selectedReport.reportSummary && (
                        <div className="grid grid-cols-3 gap-2">
                          {[
                            ['Outpatients', selectedReport.reportSummary.outpatient],
                            ['Inpatients', selectedReport.reportSummary.inpatient],
                            ['Referral log', selectedReport.reportSummary.referralLogBook],
                          ].map(([label, value]) => (
                            <div key={label} className="rounded-md bg-white p-2 text-center">
                              <p className="text-[9px] font-semibold text-slate-500">{label}</p>
                              <p className="text-sm font-bold text-slate-900">{value ?? 0}</p>
                            </div>
                          ))}
                        </div>
                      )}
                      {Object.entries(selectedReport.reportRecords || {})
                        .filter(([, rows]) => Array.isArray(rows))
                        .map(([group, rows]) => {
                          const headers = rows[0] ? Object.keys(rows[0]) : [];
                          return (
                            <div key={group} className="overflow-x-auto rounded-md border border-blue-100 bg-white">
                              <p className="px-2 py-1.5 text-[10px] font-bold text-slate-700">{group.replace(/([A-Z])/g, ' $1').replace('Records', '').trim()} ({rows.length})</p>
                              {rows.length ? (
                                <table className="w-full min-w-[500px] text-left text-[9px]">
                                  <thead className="bg-slate-50 text-slate-500">
                                    <tr>{headers.map((header) => <th key={header} className="px-2 py-1.5 font-semibold">{header.replace(/([A-Z])/g, ' $1')}</th>)}</tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100">
                                    {rows.map((row, rowIndex) => (
                                      <tr key={`${row.mrn || 'record'}-${rowIndex}`}>
                                        {headers.map((header) => <td key={header} className="px-2 py-1.5 align-top">{row[header] || '—'}</td>)}
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              ) : <p className="px-2 py-2 text-[10px] text-slate-500">No records in this category.</p>}
                            </div>
                          );
                        })}
                    </section>
                  )}
                  <div className="rounded-lg border border-slate-200 p-3">
                    <p className="text-[10px] font-semibold text-slate-500">Review status</p>
                    <div className="mt-1 flex items-center justify-between gap-2">
                      <span className={`rounded-full px-2 py-1 text-[10px] font-semibold ${status.classes}`}>{status.label}</span>
                      <span className="text-[10px] text-slate-500">{selectedReport.reviewedAt ? `Reviewed ${formatDate(selectedReport.reviewedAt)}` : 'Awaiting review'}</span>
                    </div>
                  </div>
                  {selectedReport.reviewHistory?.length > 0 && (
                    <div className="rounded-lg border border-slate-200 p-3">
                      <h3 className="mb-2 text-[11px] font-bold text-slate-700">Comments and review history</h3>
                      <div className="max-h-40 space-y-2 overflow-auto">
                        {selectedReport.reviewHistory.slice().reverse().map((entry, index) => (
                          <div key={`${entry._id || entry.actedAt}-${index}`} className="border-l-2 border-blue-200 pl-2">
                            <p className="text-[10px] font-semibold capitalize text-slate-600">{entry.action.replaceAll('_', ' ')} · {entry.actorName || entry.actorId?.name || 'Clinic staff'} · {formatDate(entry.actedAt)}</p>
                            {entry.comment && <p className="mt-1 whitespace-pre-wrap text-xs text-slate-700">{entry.comment}</p>}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  <label className="block text-[11px] font-semibold text-slate-600">
                    Review comment
                    <textarea value={reviewComment} onChange={(event) => setReviewComment(event.target.value)} maxLength={2000} className="mt-1 min-h-20 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100" placeholder="Add feedback or explain corrections required." />
                  </label>
                  {actionMessage && <p role="status" className="text-xs font-medium text-emerald-700">{actionMessage}</p>}
                  <div className="flex flex-wrap gap-2">
                    {['submitted', 'new'].includes(selectedReport.status) && (
                      <button type="button" onClick={() => void reviewAction('under_review')} disabled={savingReview} className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-amber-600 px-3 py-2 text-xs font-bold text-white transition hover:bg-amber-700 disabled:opacity-50">
                        <Eye size={14} aria-hidden="true" /> Start Review
                      </button>
                    )}
                    {selectedReport.status === 'under_review' && (
                      <>
                        <button type="button" onClick={() => void reviewAction('approved')} disabled={savingReview} className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white transition hover:bg-emerald-700 disabled:opacity-50">
                          <Check size={14} aria-hidden="true" /> Approve
                        </button>
                        <button type="button" onClick={() => void reviewAction('returned')} disabled={savingReview} className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-orange-600 px-3 py-2 text-xs font-bold text-white transition hover:bg-orange-700 disabled:opacity-50">
                          <RotateCcw size={14} aria-hidden="true" /> Return
                        </button>
                        <button type="button" onClick={() => void reviewAction('rejected')} disabled={savingReview} className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-rose-600 px-3 py-2 text-xs font-bold text-white transition hover:bg-rose-700 disabled:opacity-50">
                          <XCircle size={14} aria-hidden="true" /> Reject
                        </button>
                      </>
                    )}
                    <button type="button" onClick={() => void reviewAction('commented')} disabled={savingReview || !reviewComment.trim()} className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg border border-blue-200 px-3 py-2 text-xs font-bold text-blue-700 hover:bg-blue-50 disabled:opacity-50">
                      <MessageSquare size={14} aria-hidden="true" /> Add Comment
                    </button>
                    <button type="button" onClick={() => void shareSelectedReport()} className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                      <Share2 size={14} aria-hidden="true" /> Share
                    </button>
                    <Link to="/clinic-head/reports" className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                      <BarChart3 size={14} aria-hidden="true" /> Analytics
                    </Link>
                  </div>
                </div>
              ) : (
                <div className="p-8 text-center">
                  <FileText size={24} className="mx-auto text-slate-300" aria-hidden="true" />
                  <p className="mt-2 text-xs font-semibold text-slate-700">{loading ? 'Loading reports…' : 'Select a report to review.'}</p>
                  <p className="mt-1 text-[11px] text-slate-500">Choose a row in the table to see its details.</p>
                </div>
              )}
            </section>

            <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <h2 className="flex items-center gap-2 text-xs font-bold text-slate-800"><Users size={15} className="text-blue-600" aria-hidden="true" /> Review Summary</h2>
              <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                <div className="rounded-lg bg-amber-50 p-2.5"><p className="text-[10px] text-amber-700">Awaiting review</p><p className="mt-1 font-bold text-slate-900">{summary.needsReview}</p></div>
                <div className="rounded-lg bg-emerald-50 p-2.5"><p className="text-[10px] text-emerald-700">Approved</p><p className="mt-1 font-bold text-slate-900">{summary.approved}</p></div>
              </div>
              <p className="mt-3 text-[10px] leading-4 text-slate-500">Department metrics are self-reported and are not automatically reconciled against attendance or patient records.</p>
              <Link to="/clinic-head/reports" className="mt-3 inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 hover:underline">
                Open full clinic analytics <ArrowRight size={12} aria-hidden="true" />
              </Link>
            </section>

          </aside>
        </div>
          </div>
        </details>
      </div>
    </div>
  );
}

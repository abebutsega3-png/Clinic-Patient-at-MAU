import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ShieldCheck,
  Stethoscope,
  RefreshCw,
  Search,
  Download,
  Printer,
  AlertCircle,
  FileText,
  Send,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { systemAdminReportAnalyticsApi } from '../../services/systemAdminReportAnalyticsApi';
import { useAuth } from '../context/AuthContext.jsx';
import {
  exportSystemAdminReportToExcel,
  exportSystemAdminReportToPDF,
  printSystemAdminReport,
} from '../../utile/systemAdminReportAnalyticsExport';
import SystemAdminReportAnalyticsKpiGrid from '../../components/admin/SystemAdminReportAnalyticsKpiGrid';
import SystemAdminReportAnalyticsCharts from '../../components/admin/SystemAdminReportAnalyticsCharts';
import SystemAdminReportAnalyticsClinicHeadBox from '../../components/admin/SystemAdminReportAnalyticsClinicHeadBox';

const SYSTEM_ADMIN_CLINIC_REPORT_OPTIONS = [
  { value: 'DAILY_PATIENT_VISITS', label: 'Daily Patient Visit Report', endpoint: 'patient-visits' },
  { value: 'DEPARTMENT_PERFORMANCE', label: 'Department Performance Report', endpoint: 'department-performance' },
  { value: 'QUEUE_WAITING_TIME', label: 'Queue & Waiting Time Report', endpoint: 'queue-waiting-time' },
  { value: 'PATIENT_FLOW_ROUTING', label: 'Patient Flow & Routing Report', endpoint: 'patient-flow' },
  { value: 'LABORATORY_ACTIVITY', label: 'Laboratory Activity Report', endpoint: 'laboratory' },
  { value: 'EMERGENCY_REFERRALS', label: 'Emergency & Referral Report', endpoint: 'emergency-referrals' },
  { value: 'INVENTORY_MEDICINE', label: 'Inventory & Medicine Report', endpoint: 'inventory' },
  { value: 'STAFF_WORKLOAD', label: 'Staff Workload Report', endpoint: 'staff-workload' },
];

export default function SystemAdminReportAnalyticsPage({ currentUser, onNotify }) {
  const { user: authenticatedUser, token } = useAuth();
  const reportUser = authenticatedUser || currentUser;
  const [activeTab, setActiveTab] = useState('admin');
  const [range, setRange] = useState('this_month');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [departments, setDepartments] = useState([]);

  const [adminOverview, setAdminOverview] = useState(null);
  const [auditLogs, setAuditLogs] = useState([]);
  const [auditSearch, setAuditSearch] = useState('');
  const [auditPage, setAuditPage] = useState(1);
  const [auditTotalPages, setAuditTotalPages] = useState(1);

  const [selectedReportType, setSelectedReportType] = useState('DAILY_PATIENT_VISITS');
  const [clinicReportData, setClinicReportData] = useState(null);
  const [sentReports, setSentReports] = useState([]);
  const [clinicHeadRecipientId, setClinicHeadRecipientId] = useState('');
  const [clinicHeads, setClinicHeads] = useState([]);
  const [generatedReportId, setGeneratedReportId] = useState('');

  const [loading, setLoading] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [notice, setNotice] = useState(null);

  const notify = useCallback(
    (type, message) => {
      setNotice({ type, message });
      if (typeof onNotify === 'function') onNotify(type, message);
    },
    [onNotify]
  );

  const queryParams = useMemo(() => {
    const params = { range };
    if (departmentId) params.departmentId = departmentId;
    if (range === 'custom') {
      if (customStart) params.startDate = customStart;
      if (customEnd) params.endDate = customEnd;
    }
    return params;
  }, [range, departmentId, customStart, customEnd]);

  useEffect(() => {
    let active = true;
    Promise.all([
      systemAdminReportAnalyticsApi.getDepartments(token),
      systemAdminReportAnalyticsApi.getClinicHeads(token),
    ])
      .then(([departmentsResponse, clinicHeadsResponse]) => {
        if (!active) return;
        const departmentRows = departmentsResponse.data?.data || [];
        const users = clinicHeadsResponse.data?.data || [];
        setDepartments(departmentRows);
        setClinicHeads(users);
        if (users.length > 0) setClinicHeadRecipientId(users[0].id);
      })
      .catch((err) => {
        if (!active) return;
        const message = err.response?.data?.message || 'Unable to load report filters and recipients.';
        setErrorMsg(message);
      });

    return () => {
      active = false;
    };
  }, [token]);

  const loadAdminTab = useCallback(async () => {
    if (range === 'custom' && (!customStart || !customEnd || customStart > customEnd)) {
      setErrorMsg('Choose both custom dates and ensure the start date is not after the end date.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setErrorMsg('');
    try {
      const [overviewResult, auditResult] = await Promise.allSettled([
        systemAdminReportAnalyticsApi.getUserActivity(token, queryParams),
        systemAdminReportAnalyticsApi.getAuditLogs(token, {
          ...queryParams,
          search: auditSearch,
          page: auditPage,
          limit: 5,
        }),
      ]);
      if (overviewResult.status === 'fulfilled') {
        setAdminOverview(overviewResult.value.data?.data || null);
      } else {
        const message = overviewResult.reason?.response?.data?.message
          || overviewResult.reason?.message
          || 'Failed to load System Admin overview.';
        setErrorMsg(message);
        setAdminOverview(null);
      }

      if (auditResult.status === 'fulfilled') {
        setAuditLogs(auditResult.value.data?.items || []);
        setAuditTotalPages(auditResult.value.data?.pagination?.totalPages || 1);
      } else {
        setAuditLogs([]);
        setAuditTotalPages(1);
      }
    } catch (err) {
      const message = err.response?.data?.message || 'Failed to load System Admin reports.';
      setErrorMsg(message);
      notify('error', message);
    } finally {
      setLoading(false);
    }
  }, [token, queryParams, auditSearch, auditPage, notify, range, customStart, customEnd]);

  const loadClinicHeadTab = useCallback(async () => {
    if (range === 'custom' && (!customStart || !customEnd || customStart > customEnd)) {
      setErrorMsg('Choose both custom dates and ensure the start date is not after the end date.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setErrorMsg('');
    try {
      const option =
        SYSTEM_ADMIN_CLINIC_REPORT_OPTIONS.find((item) => item.value === selectedReportType) ||
        SYSTEM_ADMIN_CLINIC_REPORT_OPTIONS[0];
      const [reportResult, sentResult] = await Promise.allSettled([
        systemAdminReportAnalyticsApi.getClinicReport(token, option.endpoint, queryParams),
        systemAdminReportAnalyticsApi.getSentReports(token),
      ]);
      if (reportResult.status === 'fulfilled') {
        setClinicReportData(reportResult.value.data?.data || null);
      } else {
        const message = reportResult.reason?.response?.data?.message
          || reportResult.reason?.message
          || 'Failed to load Clinic Head report.';
        setErrorMsg(message);
        setClinicReportData(null);
      }
      if (sentResult.status === 'fulfilled') {
        setSentReports(sentResult.value.data?.data || []);
      } else {
        setSentReports([]);
      }
    } catch (err) {
      const message = err.response?.data?.message || 'Failed to load Clinic Head report.';
      setErrorMsg(message);
      notify('error', message);
    } finally {
      setLoading(false);
    }
  }, [token, selectedReportType, queryParams, notify, range, customStart, customEnd]);

  useEffect(() => {
    void Promise.resolve().then(() => (
      activeTab === 'admin' ? loadAdminTab() : loadClinicHeadTab()
    ));
  }, [activeTab, loadAdminTab, loadClinicHeadTab]);

  const handleGenerate = async () => {
    setActionLoading(true);
    try {
      const option = SYSTEM_ADMIN_CLINIC_REPORT_OPTIONS.find((item) => item.value === selectedReportType);
      const response = await systemAdminReportAnalyticsApi.generateReport(token, {
        title: `${option?.label || selectedReportType} — MAU Clinic`,
        reportType: selectedReportType,
        recipientId: clinicHeadRecipientId || undefined,
        ...queryParams,
      });
      setGeneratedReportId(response.data?.data?.id || '');
      notify('success', 'Clinic report generated.');
      await loadClinicHeadTab();
    } catch (err) {
      notify('error', err.response?.data?.message || 'Failed to generate report.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleSend = async () => {
    setActionLoading(true);
    try {
      const option = SYSTEM_ADMIN_CLINIC_REPORT_OPTIONS.find((item) => item.value === selectedReportType);
      await systemAdminReportAnalyticsApi.sendToClinicHead(token, {
        title: `${option?.label || selectedReportType} — MAU Clinic`,
        reportType: selectedReportType,
        reportId: generatedReportId || undefined,
        recipientId: clinicHeadRecipientId || undefined,
        ...queryParams,
      });
      setGeneratedReportId('');
      notify('success', 'Report sent to Clinic Head.');
      await loadClinicHeadTab();
    } catch (err) {
      notify('error', err.response?.data?.message || 'Failed to send report.');
    } finally {
      setActionLoading(false);
    }
  };

  const dateRangeLabel =
    range === 'custom'
      ? `${customStart || 'Start'} to ${customEnd || 'End'}`
      : range.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

  const handleExportExcel = async () => {
    try {
      if (activeTab === 'admin') {
        await exportSystemAdminReportToExcel({
        title: 'System Admin Report — MAU Clinic',
        dateRangeLabel,
        generatedBy: reportUser?.name || reportUser?.fullName || 'System Admin',
        kpis: adminOverview?.kpis || {},
        rows: auditLogs,
        filename: 'mau-system-admin-report.xlsx',
      });
      } else {
        await exportSystemAdminReportToExcel({
        title: `${selectedReportType} — MAU Clinic`,
        dateRangeLabel,
        generatedBy: reportUser?.name || reportUser?.fullName || 'System Admin',
        kpis: clinicReportData?.kpis || {},
        rows: clinicReportData?.records || clinicReportData?.departmentPerformance || [],
        filename: 'mau-clinic-head-report.xlsx',
      });
      }
      notify('success', 'Excel exported.');
    } catch (error) {
      notify('error', error.message || 'Unable to export Excel.');
    }
  };

  const handleExportPDF = async () => {
    try {
      if (activeTab === 'admin') {
        await exportSystemAdminReportToPDF({
        title: 'System Admin Report — MAU Clinic',
        dateRangeLabel,
        generatedBy: reportUser?.name || reportUser?.fullName || 'System Admin',
        kpis: adminOverview?.kpis || {},
        rows: auditLogs.slice(0, 30),
        filename: 'mau-system-admin-report.pdf',
      });
      } else {
        await exportSystemAdminReportToPDF({
        title: `${selectedReportType} — MAU Clinic`,
        dateRangeLabel,
        generatedBy: reportUser?.name || reportUser?.fullName || 'System Admin',
        kpis: clinicReportData?.kpis || {},
        rows: (clinicReportData?.records || clinicReportData?.departmentPerformance || []).slice(0, 30),
        filename: 'mau-clinic-head-report.pdf',
      });
      }
      notify('success', 'PDF exported.');
    } catch (error) {
      notify('error', error.message || 'Unable to export PDF.');
    }
  };

  const health = adminOverview?.health || {};
  const reportKpis = adminOverview?.kpis || {};
  const quickExportPanel = (
    <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm print:hidden">
      <div className="mb-3 flex items-center gap-2">
        <Download className="h-4 w-4 text-blue-700" aria-hidden="true" />
        <div>
          <h2 className="text-sm font-bold text-slate-900">Quick Export</h2>
          <p className="text-[11px] text-slate-500">Export currently filtered report data.</p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={handleExportPDF}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-rose-600 px-3 text-xs font-semibold text-white hover:bg-rose-700 cursor-pointer"
        >
          <Download className="h-4 w-4" />
          Export PDF
        </button>
        <button
          type="button"
          onClick={handleExportExcel}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer"
        >
          <Download className="h-4 w-4" />
          Export Excel
        </button>
        <button
          type="button"
          onClick={printSystemAdminReport}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
        >
          <Printer className="h-4 w-4" />
          Print Report
        </button>
      </div>
    </section>
  );

  return (
    <div className="min-h-screen bg-slate-50 p-3 text-slate-900 sm:p-4">
      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-sm">
            <Activity className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
              Reports &amp; Analytics
            </h1>
            <p className="text-xs text-slate-500 sm:text-sm">
              System administration monitoring and operational reports for the Clinic Head.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <select
            aria-label="Date Range"
            value={range}
            onChange={(e) => {
              setRange(e.target.value);
              setGeneratedReportId('');
              setAuditPage(1);
            }}
            className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700"
          >
            <option value="today">Today</option>
            <option value="this_week">This Week</option>
            <option value="this_month">This Month</option>
            <option value="this_year">This Year</option>
            <option value="custom">Custom Range</option>
          </select>

          {range === 'custom' && (
            <div className="flex items-center gap-1.5">
              <input
                type="date"
                value={customStart}
                onChange={(e) => {
                  setCustomStart(e.target.value);
                  setGeneratedReportId('');
                  setAuditPage(1);
                }}
                className="h-10 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-700"
              />
              <input
                type="date"
                value={customEnd}
                onChange={(e) => {
                  setCustomEnd(e.target.value);
                  setGeneratedReportId('');
                  setAuditPage(1);
                }}
                className="h-10 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-700"
              />
            </div>
          )}

          <select
            aria-label="Department Filter"
            value={departmentId}
            onChange={(e) => {
              setDepartmentId(e.target.value);
              setGeneratedReportId('');
              setAuditPage(1);
            }}
            className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700"
          >
            <option value="">All Departments</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => (activeTab === 'admin' ? loadAdminTab() : loadClinicHeadTab())}
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700 cursor-pointer"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2 print:hidden">
        <button
          type="button"
          onClick={() => setActiveTab('admin')}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold cursor-pointer ${
            activeTab === 'admin'
              ? 'bg-blue-600 text-white shadow-xs'
              : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
          }`}
        >
          <ShieldCheck className="h-4 w-4" />
          System Admin Reports
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('clinic_head')}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold cursor-pointer ${
            activeTab === 'clinic_head'
              ? 'bg-blue-600 text-white shadow-xs'
              : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
          }`}
        >
          <Stethoscope className="h-4 w-4" />
          Reports for Clinic Head
        </button>
        {activeTab === 'admin' && (
          <Link to="/admin/reports/details" className="ml-auto inline-flex items-center rounded-lg px-3 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-50">
            Detailed user &amp; security report
          </Link>
        )}
      </div>

      {errorMsg && (
        <div className="mb-6 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700 flex items-center gap-2">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}
      {notice && notice.message !== errorMsg && (
        <div role="status" className={`mb-6 rounded-xl border p-3 text-sm ${notice.type === 'error' ? 'border-red-200 bg-red-50 text-red-700' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}>
          {notice.message}
        </div>
      )}
      {loading && <p className="mb-4 text-xs text-slate-500" role="status">Loading report data…</p>}

      {activeTab === 'admin' ? (
        <div className="space-y-3">
          <SystemAdminReportAnalyticsKpiGrid
            mode="admin"
            kpis={reportKpis}
            health={health}
          />
          {adminOverview?.scopeNote && (
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">{adminOverview.scopeNote}</p>
          )}

          <SystemAdminReportAnalyticsCharts mode="admin" charts={adminOverview?.charts || {}} />

          <div className="grid gap-3">
            <section className="min-w-0 rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm sm:p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-slate-900">Audit Log Summary</h2>
                <Link to="/admin/audit-logs" className="text-[11px] font-semibold text-blue-700 hover:text-blue-800">
                  View All Logs →
                </Link>
              </div>
              <div className="relative mb-3">
                <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Search audit logs..."
                  value={auditSearch}
                  onChange={(e) => {
                    setAuditSearch(e.target.value);
                    setAuditPage(1);
                  }}
                  className="h-9 w-full rounded-lg border border-slate-200 pl-9 pr-3 text-xs"
                />
              </div>

              {auditLogs.length === 0 ? (
                <div className="flex h-36 items-center justify-center rounded-lg border border-dashed border-slate-200 text-xs text-slate-500">
                  No audit logs found.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[400px] text-left text-[11px]">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                        <th className="px-2.5 py-2 font-semibold">Action</th>
                        <th className="px-2.5 py-2 font-semibold">User</th>
                        <th className="px-2.5 py-2 font-semibold">Time</th>
                        <th className="px-2.5 py-2 font-semibold">Details</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {auditLogs.map((log) => (
                        <tr key={log.id} className="hover:bg-slate-50/70">
                          <td className="px-2.5 py-2 font-medium text-slate-800">{String(log.action || '').replace(/_/g, ' ')}</td>
                          <td className="px-2.5 py-2 text-slate-700">{log.user}</td>
                          <td className="whitespace-nowrap px-2.5 py-2 text-slate-500">{new Date(log.createdAt).toLocaleString()}</td>
                          <td className="px-2.5 py-2 text-slate-600">{log.entity}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2 text-[11px] text-slate-600">
                <span>Page {auditPage} of {auditTotalPages}</span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={auditPage <= 1}
                    onClick={() => setAuditPage((p) => Math.max(1, p - 1))}
                    className="rounded-md border border-slate-200 px-2.5 py-1 disabled:opacity-40 cursor-pointer"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={auditPage >= auditTotalPages}
                    onClick={() => setAuditPage((p) => Math.min(auditTotalPages, p + 1))}
                    className="rounded-md border border-slate-200 px-2.5 py-1 disabled:opacity-40 cursor-pointer"
                  >
                    Next
                  </button>
                </div>
              </div>
            </section>
          </div>

          <div className="grid gap-3 lg:grid-cols-2">
            <section className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm sm:p-4">
              <div className="mb-3 flex items-center gap-2">
                <Send className="h-4 w-4 text-blue-700" aria-hidden="true" />
                <div>
                  <h2 className="text-sm font-bold text-slate-900">Send Report to Clinic Head</h2>
                  <p className="text-[11px] text-slate-500">Generate a clinic report using the selected date and department filters.</p>
                </div>
              </div>
              <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
                <label className="text-[11px] font-medium text-slate-600">
                  Report Type
                  <select
                    value={selectedReportType}
                    onChange={(event) => {
                      setSelectedReportType(event.target.value);
                      setGeneratedReportId('');
                    }}
                    className="mt-1 block h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-800"
                  >
                    {SYSTEM_ADMIN_CLINIC_REPORT_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </select>
                </label>
                <label className="text-[11px] font-medium text-slate-600">
                  Clinic Head
                  <select
                    value={clinicHeadRecipientId}
                    onChange={(event) => setClinicHeadRecipientId(event.target.value)}
                    className="mt-1 block h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-800"
                  >
                    <option value="">Select a recipient</option>
                    {clinicHeads.map((head) => (
                      <option key={head.id} value={head.id}>{head.name}{head.department ? ` · ${head.department}` : ''}</option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  onClick={handleSend}
                  disabled={actionLoading || !clinicHeadRecipientId}
                  className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-3 text-xs font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                  {actionLoading ? 'Working…' : 'Generate & Send'}
                </button>
              </div>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-500">
                <span>Period: {dateRangeLabel}</span>
                {!clinicHeads.length && <span className="text-amber-700">No active Clinic Head recipient is available.</span>}
              </div>
            </section>
            {quickExportPanel}
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <SystemAdminReportAnalyticsKpiGrid mode="clinic_head" kpis={clinicReportData?.kpis || {}} />

          <SystemAdminReportAnalyticsCharts
            mode="clinic_head"
            departmentPerformance={
              clinicReportData?.departmentPerformance?.length
                ? clinicReportData.departmentPerformance
                : clinicReportData?.records || []
            }
          />

          <SystemAdminReportAnalyticsClinicHeadBox
            reportOptions={SYSTEM_ADMIN_CLINIC_REPORT_OPTIONS}
            selectedReportType={selectedReportType}
            onSelectReportType={(value) => {
              setSelectedReportType(value);
              setGeneratedReportId('');
            }}
            clinicHeads={clinicHeads}
            recipientId={clinicHeadRecipientId}
            onChangeRecipient={setClinicHeadRecipientId}
            onGenerate={handleGenerate}
            onSend={handleSend}
            actionLoading={actionLoading}
            sentReports={sentReports}
            reportData={clinicReportData}
            generatedReportId={generatedReportId}
          />
          {quickExportPanel}
        </div>
      )}
    </div>
  );
}
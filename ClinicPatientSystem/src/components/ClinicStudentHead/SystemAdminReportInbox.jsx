import { useCallback, useEffect, useState } from 'react';
import { FileText, RefreshCw } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { systemAdminReportAnalyticsApi } from '../../services/systemAdminReportAnalyticsApi.jsx';
import { useAuth } from '../context/AuthContext.jsx';

const valueText = (value) => {
  if (value === null || value === undefined || value === '') return '—';
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
};

export default function SystemAdminReportInbox() {
  const { token } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [reports, setReports] = useState([]);
  const [selectedReport, setSelectedReport] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const requestedReportId = searchParams.get('systemAdminReportId');

  const loadReports = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError('');
    try {
      const response = await systemAdminReportAnalyticsApi.getSentReports(token);
      setReports(response.data.data || []);
      if (requestedReportId) {
        const detailResponse = await systemAdminReportAnalyticsApi.getSentReport(token, requestedReportId);
        setSelectedReport(detailResponse.data.data);
      }
    } catch (loadError) {
      setError(loadError.response?.data?.message || 'Unable to load reports sent by the System Admin.');
    } finally {
      setLoading(false);
    }
  }, [token, requestedReportId]);

  useEffect(() => {
    void Promise.resolve().then(loadReports);
  }, [loadReports]);

  const openReport = async (id) => {
    setLoading(true);
    setError('');
    try {
      const response = await systemAdminReportAnalyticsApi.getSentReport(token, id);
      setSelectedReport(response.data.data);
      setReports((current) => current.map((report) => (
        report.id === id ? { ...report, status: response.data.data.status } : report
      )));
    } catch (openError) {
      setError(openError.response?.data?.message || 'Unable to open this report.');
    } finally {
      setLoading(false);
    }
  };

  const closeReport = () => {
    setSelectedReport(null);
    const next = new URLSearchParams(searchParams);
    next.delete('systemAdminReportId');
    setSearchParams(next, { replace: true });
  };

  const data = selectedReport?.reportData;
  const rows = Array.isArray(data?.records) ? data.records : [];
  const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))].slice(0, 8);

  return (
    <section className="mb-6 rounded-xl border border-blue-200 bg-white p-4 shadow-sm sm:p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <FileText size={17} className="text-blue-700" aria-hidden="true" />
          <div>
            <h2 className="text-sm font-bold text-slate-900">Reports from System Admin</h2>
            <p className="text-xs text-slate-500">Private reports addressed to your Clinic Head account.</p>
          </div>
        </div>
        <button type="button" onClick={() => void loadReports()} disabled={loading} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 disabled:opacity-50">
          <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
          Refresh
        </button>
      </div>
      {error && <p role="alert" className="mb-3 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">{error}</p>}
      {reports.length ? (
        <div className="divide-y divide-slate-100">
          {reports.map((report) => (
            <button key={report.id} type="button" onClick={() => void openReport(report.id)} className="flex w-full flex-wrap items-center justify-between gap-2 py-3 text-left hover:bg-slate-50">
              <span>
                <span className="block text-xs font-semibold text-slate-800">{report.title}</span>
                <span className="mt-1 block text-[11px] text-slate-500">
                  {new Date(report.periodStart).toLocaleDateString()} – {new Date(report.periodEnd).toLocaleDateString()}
                  {report.generatedBy?.name ? ` · From ${report.generatedBy.name}` : ''}
                </span>
              </span>
              <span className="rounded-full bg-blue-50 px-2.5 py-1 text-[10px] font-semibold text-blue-800">{report.status}</span>
            </button>
          ))}
        </div>
      ) : (
        !loading && <p className="py-4 text-center text-xs text-slate-500">No System Admin reports have been sent to you.</p>
      )}
      {selectedReport && (
        <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-4">
          <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900">{selectedReport.title}</h3>
              <p className="mt-1 text-xs text-slate-500">
                {data?.period?.startDate || new Date(selectedReport.periodStart).toLocaleDateString()} – {data?.period?.endDate || new Date(selectedReport.periodEnd).toLocaleDateString()}
                {data?.department ? ` · ${data.department}` : ''}
              </p>
            </div>
            <button type="button" onClick={closeReport} className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-600">Close</button>
          </div>
          {data?.dataNote && <p className="mb-3 rounded-md bg-blue-50 px-3 py-2 text-xs text-blue-800">{data.dataNote}</p>}
          {data?.kpis && (
            <div className="mb-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {Object.entries(data.kpis).map(([key, value]) => (
                <div key={key} className="rounded-md bg-white px-3 py-2">
                  <p className="text-[10px] text-slate-500">{key.replace(/([a-z])([A-Z])/g, '$1 $2')}</p>
                  <p className="mt-1 text-sm font-bold text-slate-800">{valueText(value)}</p>
                </div>
              ))}
            </div>
          )}
          {rows.length ? (
            <div className="overflow-x-auto">
              <table className="min-w-full text-left text-xs">
                <thead className="bg-white text-slate-600">
                  <tr>{columns.map((column) => <th key={column} className="px-3 py-2 font-semibold">{column}</th>)}</tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {rows.slice(0, 50).map((row, index) => (
                    <tr key={row.id || row.date || row.label || index}>
                      {columns.map((column) => <td key={column} className="px-3 py-2 text-slate-700">{valueText(row[column])}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="py-4 text-center text-xs text-slate-500">This report has no detail rows for its selected period.</p>
          )}
        </div>
      )}
    </section>
  );
}

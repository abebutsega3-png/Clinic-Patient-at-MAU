import { FileText, Send } from 'lucide-react';

const formatValue = (value) => {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
};

const reportDate = (value) => value ? new Date(value).toLocaleString() : '—';

export default function SystemAdminReportAnalyticsClinicHeadBox({
  reportOptions,
  selectedReportType,
  onSelectReportType,
  clinicHeads,
  recipientId,
  onChangeRecipient,
  onGenerate,
  onSend,
  actionLoading,
  sentReports,
  reportData,
  generatedReportId,
}) {
  const rows = Array.isArray(reportData?.records) ? reportData.records : [];
  const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))].slice(0, 8);

  return (
    <div className="space-y-5">
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex items-center gap-2">
          <FileText size={18} className="text-blue-700" aria-hidden="true" />
          <div>
            <h2 className="text-base font-bold text-slate-900">Clinic Head operational report</h2>
            <p className="text-xs text-slate-500">Generate a snapshot from live PostgreSQL data or send it to an active Clinic Head.</p>
          </div>
        </div>
        <div className="grid gap-3 md:grid-cols-[1fr_1fr_auto_auto] md:items-end">
          <label className="text-xs font-medium text-slate-600">
            Report type
            <select
              value={selectedReportType}
              onChange={(event) => onSelectReportType(event.target.value)}
              className="mt-1 block h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-800"
            >
              {reportOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </label>
          <label className="text-xs font-medium text-slate-600">
            Send to
            <select
              value={recipientId}
              onChange={(event) => onChangeRecipient(event.target.value)}
              className="mt-1 block h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-800"
            >
              <option value="">Select a Clinic Head</option>
              {clinicHeads.map((head) => (
                <option key={head.id} value={head.id}>{head.name}{head.department ? ` · ${head.department}` : ''}</option>
              ))}
            </select>
          </label>
          <button
            type="button"
            onClick={onGenerate}
            disabled={actionLoading}
            className="h-10 rounded-lg border border-slate-300 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            {actionLoading ? 'Working…' : 'Generate'}
          </button>
          <button
            type="button"
            onClick={onSend}
            disabled={actionLoading || !recipientId}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 text-sm font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Send size={14} aria-hidden="true" />
            Send to Clinic Head
          </button>
        </div>
        {!clinicHeads.length && (
          <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
            No active Clinic Head account is available as a recipient.
          </p>
        )}
        {generatedReportId && (
          <p className="mt-3 text-xs font-medium text-emerald-700">A report snapshot has been generated and is ready to send.</p>
        )}
      </section>

      {reportData && (
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900">{reportData.title || 'Report data preview'}</h2>
              <p className="mt-1 text-xs text-slate-500">
                {reportData.department || 'All Departments'} · {reportData.period?.startDate || '—'} to {reportData.period?.endDate || '—'}
              </p>
            </div>
            <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-600">Live database report</span>
          </div>
          {reportData.dataNote && <p className="mb-3 rounded-md bg-blue-50 px-3 py-2 text-xs text-blue-800">{reportData.dataNote}</p>}
          {rows.length ? (
            <div className="overflow-x-auto">
              <table className="min-w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>{columns.map((column) => <th key={column} className="px-3 py-2 font-semibold">{column.replace(/([a-z])([A-Z])/g, '$1 $2')}</th>)}</tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.slice(0, 20).map((row, index) => (
                    <tr key={`${row.id || row.date || row.label || index}`} className="text-slate-700">
                      {columns.map((column) => <td key={column} className="max-w-64 px-3 py-2">{formatValue(row[column])}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
              {rows.length > 20 && <p className="mt-2 text-[11px] text-slate-500">Showing 20 of {rows.length} records.</p>}
            </div>
          ) : (
            <p className="py-6 text-center text-xs text-slate-500">No records were found for this report and date range.</p>
          )}
        </section>
      )}

      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="mb-3 text-sm font-bold text-slate-900">Reports sent to Clinic Heads</h2>
        {sentReports.length ? (
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-3 py-2 font-semibold">Report</th>
                  <th className="px-3 py-2 font-semibold">Recipient</th>
                  <th className="px-3 py-2 font-semibold">Period</th>
                  <th className="px-3 py-2 font-semibold">Status</th>
                  <th className="px-3 py-2 font-semibold">Sent</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {sentReports.map((report) => (
                  <tr key={report.id}>
                    <td className="px-3 py-2 font-medium text-slate-800">{report.title}</td>
                    <td className="px-3 py-2 text-slate-600">{report.recipient?.name || 'Clinic Head'}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-slate-600">
                      {new Date(report.periodStart).toLocaleDateString()} – {new Date(report.periodEnd).toLocaleDateString()}
                    </td>
                    <td className="px-3 py-2 text-slate-600">{report.status}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-slate-500">{reportDate(report.sentAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="py-6 text-center text-xs text-slate-500">No reports have been sent yet.</p>
        )}
      </section>
    </div>
  );
}

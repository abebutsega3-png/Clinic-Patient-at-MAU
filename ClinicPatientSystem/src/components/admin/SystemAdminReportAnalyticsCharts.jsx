const rowValue = (row) => {
  for (const key of ['count', 'visits', 'requests', 'queueEntries', 'attendanceRecords', 'items', 'referrals']) {
    if (typeof row[key] === 'number') return row[key];
  }
  return 0;
};

const rowLabel = (row) => row.label
  || row.department
  || row.status
  || row.category
  || row.roleAndDepartment
  || row.date
  || 'Unlabelled';

const COLORS = ['#2878f0', '#22b573', '#f59e0b', '#8b5cf6', '#06b6d4', '#ef4444'];

function ChartCard({ title, children }) {
  return (
    <section className="min-w-0 rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm sm:p-4">
      <h3 className="mb-3 flex items-center gap-2 text-sm font-bold text-slate-800">
        <span className="h-4 w-1 rounded-full bg-blue-600" aria-hidden="true" />
        {title}
      </h3>
      {children}
    </section>
  );
}

function ActivityTrend({ activity = [], registrations = [] }) {
  const length = Math.max(activity.length, registrations.length);
  const rows = Array.from({ length }, (_, index) => ({
    date: activity[index]?.date || registrations[index]?.date || '',
    label: activity[index]?.label || registrations[index]?.label || '',
    activity: activity[index]?.count || 0,
    registrations: registrations[index]?.count || 0,
  }));
  const max = Math.max(1, ...rows.flatMap((row) => [row.activity, row.registrations]));
  const left = 40;
  const right = 610;
  const top = 14;
  const bottom = 180;
  const x = (index) => rows.length < 2 ? (left + right) / 2 : left + (index / (rows.length - 1)) * (right - left);
  const y = (value) => bottom - (value / max) * (bottom - top);
  const activityPoints = rows.map((row, index) => `${x(index)},${y(row.activity)}`).join(' ');
  const registrationPoints = rows.map((row, index) => `${x(index)},${y(row.registrations)}`).join(' ');
  const hasData = rows.some((row) => row.activity || row.registrations);
  const ticks = [...new Set([0, Math.floor((rows.length - 1) / 3), Math.floor((rows.length - 1) * 2 / 3), rows.length - 1])]
    .filter((index) => index >= 0);

  return (
    <ChartCard title="User Activity Trend">
      {hasData ? (
        <>
          <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-600">
            <span className="inline-flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-blue-600" />Audit events</span>
            <span className="inline-flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-emerald-500" />New accounts</span>
          </div>
          <svg className="h-44 w-full overflow-visible" viewBox="0 0 620 210" role="img" aria-label="Daily audit events and new account registrations">
            {[0, 1, 2, 3].map((step) => {
              const value = max * (3 - step) / 3;
              const lineY = top + ((bottom - top) * step / 3);
              return (
                <g key={step}>
                  <line x1={left} x2={right} y1={lineY} y2={lineY} stroke="#e8edf5" strokeWidth="1" />
                  <text x="32" y={lineY + 4} textAnchor="end" fill="#64748b" fontSize="10">{Math.round(value)}</text>
                </g>
              );
            })}
            <polyline points={activityPoints} fill="none" stroke="#2878f0" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
            <polyline points={registrationPoints} fill="none" stroke="#22b573" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
            {rows.length <= 35 && rows.map((row, index) => (
              <g key={row.date || index}>
                <circle cx={x(index)} cy={y(row.activity)} r="2.5" fill="#2878f0">
                  <title>{`${row.date}: ${row.activity} audit events`}</title>
                </circle>
                <circle cx={x(index)} cy={y(row.registrations)} r="2.5" fill="#22b573">
                  <title>{`${row.date}: ${row.registrations} new accounts`}</title>
                </circle>
              </g>
            ))}
            {ticks.map((index) => (
              <text key={rows[index]?.date || index} x={x(index)} y="202" textAnchor="middle" fill="#64748b" fontSize="10">
                {rows[index]?.label}
              </text>
            ))}
          </svg>
        </>
      ) : (
        <p className="flex h-44 items-center justify-center text-center text-xs text-slate-500">
          No user activity or registrations were recorded for this period.
        </p>
      )}
    </ChartCard>
  );
}

function ModuleBreakdown({ rows = [] }) {
  const total = rows.reduce((sum, row) => sum + rowValue(row), 0);
  const visible = rows.slice(0, 5).map((row, index) => ({
    label: rowLabel(row),
    count: rowValue(row),
    color: COLORS[index % COLORS.length],
  }));
  const remainder = rows.slice(5).reduce((sum, row) => sum + rowValue(row), 0);
  if (remainder > 0) visible.push({ label: 'Other modules', count: remainder, color: '#94a3b8' });

  const gradient = visible.reduce((result, slice) => {
    const end = result.cursor + (total ? slice.count / total * 100 : 0);
    return {
      cursor: end,
      parts: [...result.parts, `${slice.color} ${result.cursor}% ${end}%`],
    };
  }, { cursor: 0, parts: [] }).parts.join(', ');

  return (
    <ChartCard title="Audit Events by Module">
      {total ? (
        <div className="grid min-h-44 grid-cols-[minmax(130px,1fr)_minmax(115px,1fr)] items-center gap-3">
          <div
            className="mx-auto flex h-36 w-36 items-center justify-center rounded-full"
            style={{ backgroundImage: `conic-gradient(${gradient})` }}
            role="img"
            aria-label={`Donut chart showing ${total} audit events across modules`}
          >
            <div className="flex h-24 w-24 flex-col items-center justify-center rounded-full bg-white text-center shadow-inner">
              <strong className="text-xl leading-tight text-slate-900">{new Intl.NumberFormat().format(total)}</strong>
              <span className="text-[10px] text-slate-500">Audit Events</span>
            </div>
          </div>
          <ul className="space-y-2">
            {visible.map((slice) => (
              <li key={slice.label} className="flex items-center justify-between gap-2 text-[11px]">
                <span className="flex min-w-0 items-center gap-1.5 text-slate-600">
                  <i className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: slice.color }} />
                  <span className="truncate" title={slice.label}>{slice.label}</span>
                </span>
                <span className="shrink-0 font-semibold text-slate-800">
                  {Math.round(slice.count / total * 100)}%
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="flex h-44 items-center justify-center text-center text-xs text-slate-500">
          No audit events were recorded for this period.
        </p>
      )}
    </ChartCard>
  );
}

function BarList({ title, rows }) {
  const visible = rows.slice(0, 12);
  const max = Math.max(1, ...visible.map(rowValue));
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <h3 className="mb-4 text-sm font-bold text-slate-800">{title}</h3>
      {visible.length ? (
        <div className="space-y-3">
          {visible.map((row, index) => {
            const value = rowValue(row);
            return (
              <div key={`${rowLabel(row)}-${index}`} className="grid grid-cols-[minmax(85px,140px)_1fr_42px] items-center gap-2">
                <span className="truncate text-xs text-slate-600" title={rowLabel(row)}>{rowLabel(row)}</span>
                <span className="h-2.5 overflow-hidden rounded-full bg-slate-100">
                  <span className="block h-full rounded-full bg-blue-600" style={{ width: `${value ? Math.max(3, value / max * 100) : 0}%` }} />
                </span>
                <span className="text-right text-xs font-semibold tabular-nums text-slate-800">{new Intl.NumberFormat().format(value)}</span>
              </div>
            );
          })}
          {rows.length > visible.length && (
            <p className="text-[11px] text-slate-400">Showing the first {visible.length} of {rows.length} groups.</p>
          )}
        </div>
      ) : (
        <p className="py-8 text-center text-xs text-slate-500">No recorded data is available for this period.</p>
      )}
    </section>
  );
}

export default function SystemAdminReportAnalyticsCharts({ mode, charts = {}, departmentPerformance = [] }) {
  if (mode === 'admin') {
    return (
      <section aria-label="Report charts" className="grid gap-3 lg:grid-cols-2">
        <ActivityTrend
          activity={Array.isArray(charts.activityTrend) ? charts.activityTrend : []}
          registrations={Array.isArray(charts.registrationTrend) ? charts.registrationTrend : []}
        />
        <ModuleBreakdown rows={Array.isArray(charts.reportsByModule) ? charts.reportsByModule : []} />
      </section>
    );
  }

  const chartEntries = [[
    'Operational report breakdown',
    Array.isArray(departmentPerformance) ? departmentPerformance : [],
  ]];

  return (
    <section aria-label="Report charts" className="grid gap-4 lg:grid-cols-2">
      {chartEntries.map(([title, rows]) => <BarList key={title} title={title} rows={rows} />)}
    </section>
  );
}

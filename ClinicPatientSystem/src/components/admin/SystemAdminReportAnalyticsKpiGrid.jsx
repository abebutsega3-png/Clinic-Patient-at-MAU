import { Activity, Database, LogIn, UserCheck, Users } from 'lucide-react';

const LABELS = {
  totalUsers: 'Total Users',
  activeUsers: 'Active Accounts',
  loginAttempts: 'Login Attempts',
};

const formatValue = (value) => {
  if (value === null || value === undefined || value === '') return 'Not Available';
  if (typeof value === 'number') return new Intl.NumberFormat().format(value);
  return String(value);
};

const formatUptime = (seconds) => {
  if (typeof seconds !== 'number') return null;
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return days ? `${days}d ${hours}h` : `${hours}h ${minutes}m`;
};

export default function SystemAdminReportAnalyticsKpiGrid({ mode, kpis = {}, health = {} }) {
  if (mode === 'admin') {
    const backupAvailable = health.backups?.available === true;
    const cards = [
      { label: LABELS.totalUsers, value: kpis.totalUsers, detail: 'Registered system accounts', Icon: Users, tone: 'blue' },
      { label: LABELS.activeUsers, value: kpis.activeUsers, detail: 'Currently active accounts', Icon: UserCheck, tone: 'emerald' },
      { label: LABELS.loginAttempts, value: kpis.loginAttempts, detail: 'Recorded in selected period', Icon: LogIn, tone: 'violet' },
      { label: 'System Uptime', value: formatUptime(health.uptimeSeconds), detail: 'Current server process', Icon: Activity, tone: 'amber' },
      { label: 'Backup History', value: backupAvailable ? 'Available' : 'Not tracked', detail: health.backups?.message || 'Backup history status', Icon: Database, tone: 'cyan' },
    ];
    const tones = {
      blue: 'bg-blue-50 text-blue-700',
      emerald: 'bg-emerald-50 text-emerald-700',
      violet: 'bg-violet-50 text-violet-700',
      amber: 'bg-amber-50 text-amber-700',
      cyan: 'bg-cyan-50 text-cyan-700',
    };
    const cardTones = {
      blue: 'border-blue-100 bg-gradient-to-br from-blue-50 to-white',
      emerald: 'border-emerald-100 bg-gradient-to-br from-emerald-50 to-white',
      violet: 'border-violet-100 bg-gradient-to-br from-violet-50 to-white',
      amber: 'border-amber-100 bg-gradient-to-br from-amber-50 to-white',
      cyan: 'border-cyan-100 bg-gradient-to-br from-cyan-50 to-white',
    };

    return (
      <section aria-label="Report key performance indicators" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {cards.map(({ label, value, detail, Icon, tone }) => (
          <article key={label} className={`flex min-h-24 items-center gap-3 rounded-xl border p-3.5 shadow-sm ${cardTones[tone]}`}>
            <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${tones[tone]}`}>
              <Icon className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="truncate text-xs font-medium text-slate-500">{label}</p>
              <p className="mt-1 truncate text-xl font-bold tracking-tight text-slate-900">{formatValue(value)}</p>
              <p className="truncate text-[10px] text-slate-500" title={detail}>{detail}</p>
            </div>
          </article>
        ))}
      </section>
    );
  }

  const cards = Object.entries(kpis);
  return (
    <section aria-label="Report key performance indicators" className="space-y-3">
      {cards.length ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {cards.map(([key, value]) => (
            <article key={key} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-xs font-medium text-slate-500">{key.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^\w/, (letter) => letter.toUpperCase())}</p>
              <p className="mt-2 text-2xl font-bold tracking-tight text-slate-900">{formatValue(value)}</p>
            </article>
          ))}
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
          KPI data is not available for this report.
        </div>
      )}
    </section>
  );
}

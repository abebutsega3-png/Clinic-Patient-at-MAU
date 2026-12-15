import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import { io } from 'socket.io-client';
import {
  AlertTriangle,
  ArrowRight,
  CalendarDays,
  CalendarCheck,
  ClipboardList,
  Clock3,
  FileText,
  Package,
  Pill,
  ReceiptText,
  RefreshCw,
  TrendingUp,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';

const EmployeeAttendanceCard = () => {
  const { token } = useAuth();
  const [summary, setSummary] = useState(null);
  const [loadingAttendance, setLoadingAttendance] = useState(true);
  const [attendanceError, setAttendanceError] = useState('');

  const loadAttendance = useCallback(async () => {
    try {
      const { data } = await axios.get('/api/attendance/summary', {
        headers: { Authorization: `Bearer ${token}` }
      });
      setSummary(data.data);
      setAttendanceError('');
    } catch (loadError) {
      console.error('Failed to load dashboard attendance:', loadError);
      setAttendanceError(loadError.response?.data?.message || 'Unable to load attendance.');
    } finally {
      setLoadingAttendance(false);
    }
  }, [token]);

  useEffect(() => {
    void Promise.resolve().then(loadAttendance);
    const timer = window.setInterval(loadAttendance, 30000);
    const socket = io({ auth: { token } });
    socket.on('staff-attendance-updated', loadAttendance);
    return () => {
      window.clearInterval(timer);
      socket.off('staff-attendance-updated', loadAttendance);
      socket.disconnect();
    };
  }, [loadAttendance, token]);

  const present = summary?.present || 0;
  const absent = summary?.absent || 0;
  const unreported = summary?.unreported || 0;
  const percentage = summary?.percentage || 0;
  const absentPercentage = summary?.total ? (absent / summary.total) * 100 : 0;

  return (
    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      <header className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
        <div className="flex items-center gap-2">
          <CalendarCheck size={18} className="text-blue-700" aria-hidden="true" />
          <h2 className="font-bold text-slate-900">Employee Attendance</h2>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-1 text-[10px] font-bold text-emerald-700">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />Live
        </span>
      </header>

      <div className="p-3">
        {loadingAttendance && !summary ? (
          <p className="py-12 text-center text-xs text-slate-500">Loading attendance…</p>
        ) : attendanceError && !summary ? (
          <div className="space-y-3 py-5 text-center">
            <p role="alert" className="text-xs text-rose-700">{attendanceError}</p>
            <button type="button" onClick={() => void loadAttendance()} className="text-xs font-semibold text-blue-700 hover:underline">Try again</button>
          </div>
        ) : (
          <>
            <div
              role="img"
              aria-label={`${percentage}% attendance: ${present} present, ${absent} absent`}
              className="mx-auto flex h-28 w-28 items-center justify-center rounded-full"
              style={{
                background: summary?.total
                  ? `conic-gradient(#10b981 0% ${percentage}%, #f43f5e ${percentage}% ${Math.min(percentage + absentPercentage, 100)}%, #e2e8f0 ${Math.min(percentage + absentPercentage, 100)}% 100%)`
                  : 'conic-gradient(#e2e8f0 0% 100%)'
              }}
            >
              <div className="flex h-[84px] w-[84px] flex-col items-center justify-center rounded-full bg-white">
                <span className="text-xl font-extrabold leading-tight text-slate-900">{loadingAttendance ? '—' : `${percentage}%`}</span>
                <span className="text-[10px] font-semibold text-slate-600">Present</span>
              </div>
            </div>

            <div className="mt-3 space-y-1.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700"><span className="h-2 w-2 rounded-full bg-emerald-500" />Present</span>
                <strong className="text-slate-800">{present}</strong>
              </div>
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 font-semibold text-rose-600"><span className="h-2 w-2 rounded-full bg-rose-500" />Absent</span>
                <strong className="text-slate-800">{absent}</strong>
              </div>
              {unreported > 0 && (
                <div className="flex items-center justify-between text-slate-500">
                  <span>Not yet reported</span>
                  <strong>{unreported}</strong>
                </div>
              )}
            </div>

            {attendanceError && <p role="alert" className="mt-2 text-center text-[10px] text-rose-700">{attendanceError}</p>}
            <Link to="/dispensary/attendance" className="mx-auto mt-3 flex w-fit items-center gap-1 rounded-md bg-blue-600 px-3 py-1.5 text-[11px] font-bold text-white transition hover:bg-blue-700">
              View Details <ArrowRight size={13} aria-hidden="true" />
            </Link>
          </>
        )}
      </div>
    </section>
  );
};

const emptyDashboard = {
  summary: {},
  queueAvailable: false,
  pendingQueue: [],
  pendingPrescriptions: [],
  alerts: { lowStockItems: [], expiryItems: [] },
  model22Alerts: [],
  weeklyTrend: [],
  topDispensed: [],
};

const formatDate = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString();
};

const metricStyles = [
  'border-sky-300 bg-sky-50',
  'border-emerald-300 bg-emerald-50',
  'border-orange-300 bg-orange-50',
  'border-violet-300 bg-violet-50',
];

const DispensaryDashboard = ({ showAllPrescriptions = false }) => {
  const { token } = useAuth();
  const [dashboard, setDashboard] = useState(emptyDashboard);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const [todayLabel] = useState(() => new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(new Date()));
  const [priceInputs, setPriceInputs] = useState({});
  const [processingVisitId, setProcessingVisitId] = useState('');

  const loadDashboard = useCallback(async () => {
    try {
      const response = await fetch('/api/dispensary/dashboard', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.success || !result.data) {
        throw new Error(result?.message || `Unable to load dispensary data (${response.status}).`);
      }
      setDashboard(result.data);
      setError('');
      setPriceInputs((current) => Object.fromEntries((result.data.pendingPrescriptions || []).flatMap((visit) => visit.prescriptions.map((item) => [
        item.id,
        current[item.id] || {
          birr: String(Math.floor((item.priceCents || 0) / 100)),
          cent: String((item.priceCents || 0) % 100).padStart(2, '0'),
        },
      ]))));
    } catch (loadError) {
      console.error('Failed to load dispensary dashboard:', loadError);
      setError(loadError.message || 'Unable to load dispensary dashboard.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void Promise.resolve().then(loadDashboard);
    const timer = window.setInterval(loadDashboard, 30000);
    const socket = io({ auth: { token } });
    socket.on('clinic:prescription-updated', loadDashboard);
    socket.on('clinic:inventory-updated', loadDashboard);
    socket.on('clinic:queue-updated', loadDashboard);
    return () => {
      window.clearInterval(timer);
      socket.off('clinic:prescription-updated', loadDashboard);
      socket.off('clinic:inventory-updated', loadDashboard);
      socket.off('clinic:queue-updated', loadDashboard);
      socket.disconnect();
    };
  }, [loadDashboard, refreshKey, token]);

  const refreshDashboard = () => {
    setLoading(true);
    setError('');
    setRefreshKey((key) => key + 1);
  };

  const updatePrescription = async (visit, status) => {
    const prices = visit.prescriptions.map((item) => {
      const value = priceInputs[item.id] || { birr: '0', cent: '0' };
      return {
        id: item.id,
        priceCents: Number(value.birr) * 100 + Number(value.cent),
      };
    });
    if (visit.prescriptions.some((item) => {
      const value = priceInputs[item.id] || { birr: '0', cent: '0' };
      return !/^\d+$/.test(value.birr) || !/^\d{1,2}$/.test(value.cent) || Number(value.cent) > 99;
    })) {
      setError('Enter whole Birr and Cent values (Cent must be between 0 and 99) for every medicine.');
      return;
    }
    setProcessingVisitId(visit.visitId);
    setError('');
    try {
      const response = await fetch(`/api/dispensary/prescriptions/${encodeURIComponent(visit.visitId)}`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ status, prices }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.success) {
        throw new Error(result?.message || `Unable to update prescription (${response.status}).`);
      }
      await loadDashboard();
    } catch (updateError) {
      console.error('Failed to process prescription:', updateError);
      setError(updateError.message || 'Unable to process prescription.');
    } finally {
      setProcessingVisitId('');
    }
  };

  const pendingPrescriptionCount = dashboard.summary.pendingDispenseCount ?? dashboard.pendingPrescriptions?.length ?? 0;
  const metrics = useMemo(() => [
    {
      label: 'Pending Prescriptions',
      value: dashboard.summary.pendingDispenseCount ?? 0,
      icon: Pill,
      description: 'Waiting from Exam & EM',
    },
    {
      label: 'Dispensed Today',
      value: dashboard.summary.dispensedTodayCount ?? 0,
      icon: Clock3,
      description: 'Completed Prescriptions',
    },
    {
      label: 'Low / Near-Expiry Stock',
      value: (dashboard.summary.lowStockCount ?? 0) + (dashboard.summary.expiringSoonCount ?? 0),
      icon: Package,
      description: 'Items Need Attention',
    },
    {
      label: 'Pending Model 20 / Model 22',
      value: (dashboard.summary.pendingModel20Count ?? 0) + (dashboard.summary.pendingModel22Count ?? 0),
      icon: AlertTriangle,
      description: 'Requisition & Stock Issues',
    },
  ], [dashboard.summary, pendingPrescriptionCount]);

  const trendMaximum = Math.max(...dashboard.weeklyTrend.map((day) => day.quantityDispensed || 0), 1);
  const totalDispensedThisWeek = dashboard.weeklyTrend.reduce((sum, day) => sum + (day.quantityDispensed || 0), 0);
  const trendPoints = dashboard.weeklyTrend.map((day, index) => ({
    ...day,
    x: dashboard.weeklyTrend.length > 1 ? 12 + (index * 276) / (dashboard.weeklyTrend.length - 1) : 150,
    y: 112 - ((day.quantityDispensed || 0) / trendMaximum) * 92,
  }));
  const trendPath = trendPoints.map(({ x, y }, index) => `${index ? 'L' : 'M'} ${x} ${y}`).join(' ');
  return (
    <div className="mx-auto max-w-[1500px] space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-slate-200 bg-white px-5 py-4 shadow-sm">
        <div>
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-lg bg-blue-100 text-blue-700"><Pill size={22} aria-hidden="true" /></span>
            <div>
              <h1 className="text-lg font-bold tracking-tight text-slate-900 sm:text-xl">Dispensary Room Dashboard</h1>
              <p className="mt-0.5 text-xs font-medium text-slate-500">Real-Time Pharmacy Operations Overview</p>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-2 rounded-lg border border-blue-100 bg-white px-3 py-2 text-sm font-semibold text-slate-700 shadow-sm">
            <CalendarDays size={16} className="text-blue-700" aria-hidden="true" />{todayLabel}
          </span>
          <button type="button" onClick={refreshDashboard} disabled={loading} aria-label="Refresh dashboard" className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50 disabled:opacity-60">
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} aria-hidden="true" />
            <span className="hidden sm:inline">Refresh</span>
          </button>
        </div>
      </header>

      {error && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
          <span>{error}</span>
          <button type="button" onClick={refreshDashboard} className="font-semibold underline">Try again</button>
        </div>
      )}

      <section aria-label="Pharmacy daily summary" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {metrics.map(({ label, value, icon: Icon, description }, index) => (
          <article key={label} className={`relative overflow-hidden rounded-lg border p-4 shadow-sm ${metricStyles[index]} ${index === 0 ? 'border-t-sky-600' : index === 1 ? 'border-t-emerald-600' : index === 2 ? 'border-t-orange-500' : 'border-t-violet-600'}`}>
            <div className="flex items-center gap-3">
              <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full ${index === 0 ? 'bg-sky-100 text-sky-700' : index === 1 ? 'bg-emerald-100 text-emerald-700' : index === 2 ? 'bg-orange-100 text-orange-700' : 'bg-violet-100 text-violet-700'}`}><Icon size={22} aria-hidden="true" /></span>
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-800">{label}</p>
                <p className="mt-0.5 text-2xl font-extrabold tracking-tight text-slate-950">
                  {loading ? <span className="inline-block h-9 w-12 animate-pulse rounded bg-white/25" /> : value ?? '—'}
                </p>
              </div>
            </div>
            <p className="mt-2 text-center text-[10px] font-semibold text-slate-600">{description}</p>
          </article>
        ))}
      </section>

      <div className="grid gap-4 2xl:grid-cols-[minmax(0,1.65fr)_minmax(340px,1fr)]">
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-gradient-to-r from-blue-800 to-blue-700 px-4 py-3 text-white">
            <div className="flex items-center gap-2">
              <ClipboardList size={18} aria-hidden="true" />
              <h2 className="font-bold">Pending Prescriptions Queue</h2>
            </div>
            <Link to={showAllPrescriptions ? '/dispensary' : '/dispensary/pending-orders'} className="inline-flex items-center gap-1 text-xs font-semibold text-white/90 hover:text-white">
            {showAllPrescriptions ? 'Dashboard' : 'View all'} <ArrowRight size={14} aria-hidden="true" />
            </Link>
          </div>
          {!dashboard.queueAvailable ? (
            <p className="p-5 text-sm text-slate-600">Prescription processing is available to pharmacist accounts.</p>
          ) : dashboard.pendingPrescriptions.length === 0 ? (
            <p className="p-8 text-center text-sm text-slate-500">No prescriptions are waiting for pharmacy processing.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[900px] text-left text-xs">
                <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-600">
                  <tr>
                    <th scope="col" className="px-3 py-3">Card No.</th>
                    <th scope="col" className="px-3 py-3">Patient&apos;s Full Name</th>
                    <th scope="col" className="px-3 py-3">Diagnosis</th>
                    <th scope="col" className="px-3 py-3">Prescriber&apos;s Name</th>
                    <th scope="col" className="px-3 py-3">Source Room</th>
                    <th scope="col" className="px-3 py-3">Status</th>
                    <th scope="col" className="px-3 py-3">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(showAllPrescriptions ? dashboard.pendingPrescriptions : dashboard.pendingPrescriptions.slice(0, 5)).map((visit) => {
                    const hasStockForAll = visit.prescriptions.every((item) => (
                      Number(item.stock?.quantity) > 0
                      && /^\d+(?:\.\d+)?$/.test(String(item.quantity || '').trim())
                      && Number(item.quantity) <= Number(item.stock.quantity)
                    ));
                    const validPrices = visit.prescriptions.every((item) => {
                      const value = priceInputs[item.id] || { birr: '0', cent: '00' };
                      return /^\d+$/.test(value.birr)
                        && /^\d{1,2}$/.test(value.cent)
                        && Number(value.cent) <= 99;
                    });
                    const cents = visit.prescriptions.reduce((sum, item) => {
                      const value = priceInputs[item.id] || { birr: '0', cent: '0' };
                      return sum + (Number(value.birr) * 100) + Number(value.cent);
                    }, 0);
                    const hasDocumentedAllergies = visit.allergies?.some((allergy) => (
                      typeof allergy === 'string'
                      && allergy.trim()
                      && !/^(nka|no known allergies)$/i.test(allergy.trim())
                    ));
                    const allergyVerified = Boolean(
                      visit.allergyReviewed
                      && visit.allergyVerification === (hasDocumentedAllergies ? 'known-allergies' : 'nka'),
                    );
                    return (
                      <tr key={visit.visitId} className="align-top hover:bg-slate-50/70">
                        <td className="min-w-[180px] px-3 py-3">
                          <span className="font-bold text-slate-800">{visit.cardNumber || '—'}</span>
                        </td>
                        <td className="min-w-[110px] px-3 py-3 font-medium text-slate-700">
                          <p className="font-semibold text-slate-800">{visit.patientName || '—'}</p>
                          <p className="mt-0.5 text-[10px] text-slate-400">{visit.visitNumber || visit.visitId}</p>
                        </td>
                        <td className="min-w-[180px] px-3 py-3 text-slate-700">{visit.diagnosis || '—'}</td>
                        <td className="min-w-[110px] px-3 py-3 font-medium text-slate-700">{visit.prescriber?.name || '—'}</td>
                        <td className="min-w-[110px] px-3 py-3 text-slate-700">{visit.sourceRoom || '—'}</td>
                        <td className="whitespace-nowrap px-3 py-3">
                          <span className="rounded-full bg-amber-100 px-2.5 py-1 text-[10px] font-bold text-amber-800">{visit.status}</span>
                        </td>
                        <td className="min-w-[120px] px-3 py-3">
                          <div className="flex flex-col items-start gap-2">
                            <Link
                              to="/dispensary/pending-orders"
                              className="font-semibold text-blue-700 hover:text-blue-900 hover:underline"
                            >
                              Open Prescription
                            </Link>
                            <button
                              type="button"
                              disabled={processingVisitId === visit.visitId || !hasStockForAll || !validPrices || !allergyVerified}
                              onClick={() => void updatePrescription(visit, 'Dispensed')}
                              title={!allergyVerified ? 'Save allergy verification from the prescription details before dispensing.' : ''}
                              className="rounded-md bg-emerald-700 px-3 py-1.5 font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              {processingVisitId === visit.visitId ? 'Saving…' : 'Dispense'}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="overflow-hidden rounded-xl border border-rose-200 bg-white shadow-sm">
          <div className="flex items-center justify-between gap-3 bg-gradient-to-r from-rose-700 to-red-600 px-4 py-3 text-white">
            <div className="flex items-center gap-2"><AlertTriangle size={18} aria-hidden="true" /><h2 className="font-bold">Alerts &amp; Notifications</h2></div>
            <Link to="/dispensary/stock" className="inline-flex items-center gap-1 text-xs font-semibold text-white/90 hover:text-white">Inventory <ArrowRight size={14} aria-hidden="true" /></Link>
          </div>
          <div className="space-y-2 p-3">
            <div>
              {dashboard.alerts.lowStockItems.length ? (
                <ul className="space-y-1.5">
                  {dashboard.alerts.lowStockItems.map((item) => (
                    <li key={item.itemName} className="flex items-start gap-2 rounded-lg bg-rose-50 px-2.5 py-2 text-[11px]">
                      <AlertTriangle size={15} className="mt-0.5 shrink-0 text-rose-600" aria-hidden="true" />
                      <span className="min-w-0 flex-1"><strong className="block text-slate-800">Low stock warning</strong><span className="text-slate-600">{item.itemName} · Remaining: {item.quantity} {item.unit}</span></span>
                    </li>
                  ))}
                </ul>
              ) : <p className="rounded-lg bg-slate-50 px-3 py-2.5 text-xs text-slate-500">No low-stock items.</p>}
              {dashboard.alerts.lowStockItems.length > 0 && (
                <Link to="/dispensary/model20" className="mt-2 inline-flex items-center gap-1 text-[11px] font-bold text-rose-700 hover:underline">
                  Submit Drug Requisition (Model 20) <ArrowRight size={12} aria-hidden="true" />
                </Link>
              )}
            </div>
            <div>
              {dashboard.alerts.expiryItems.length ? (
                <ul className="space-y-1.5">
                  {dashboard.alerts.expiryItems.map((item) => (
                    <li key={`${item.itemName}-${item.expiryDate}`} className="flex items-start gap-2 rounded-lg bg-amber-50 px-2.5 py-2 text-[11px]">
                      <Clock3 size={15} className="mt-0.5 shrink-0 text-amber-600" aria-hidden="true" />
                      <span className="min-w-0 flex-1"><strong className="block text-slate-800">{item.status}</strong><span className="text-slate-600">{item.itemName} · {formatDate(item.expiryDate)}</span></span>
                    </li>
                  ))}
                </ul>
              ) : <p className="rounded-lg bg-slate-50 px-3 py-2.5 text-xs text-slate-500">No expired or soon-to-expire items.</p>}
            </div>
            <div>
              {(dashboard.model22Alerts || []).length ? (
                <ul className="space-y-1.5">
                  {(dashboard.model22Alerts || []).map((voucher) => (
                    <li key={`${voucher.requisitionNo}-${voucher.model22Reference}`} className="rounded-lg bg-sky-50 px-2.5 py-2 text-[11px]">
                      <strong className="block text-slate-800">Model 22 awaiting verification</strong>
                      <span className="text-slate-600">Voucher: {voucher.model22Reference || '—'} · {voucher.requisitionNo || '—'}</span>
                      <Link to="/dispensary/model22" className="mt-1 block font-bold text-sky-700 hover:underline">Open Stock Receiving (Model 22)</Link>
                    </li>
                  ))}
                </ul>
              ) : <p className="rounded-lg bg-slate-50 px-3 py-2.5 text-xs text-slate-500">No Model 22 issues awaiting receipt.</p>}
            </div>
          </div>
        </section>
      </div>

      <section className="overflow-hidden rounded-lg border border-sky-900 bg-white shadow-sm">
        <header className="flex items-center justify-between bg-gradient-to-r from-blue-950 to-blue-800 px-4 py-3 text-white">
          <div className="flex items-center gap-2"><span className="text-lg">⚡</span><h2 className="text-sm font-bold">Quick Shortcuts</h2></div>
        </header>
        <div className="grid grid-cols-2 gap-2 p-3 sm:grid-cols-3 xl:grid-cols-6">
          <Link to="/dispensary/pending-orders" className="flex min-h-24 flex-col items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-2 py-3 text-center text-xs font-bold text-slate-700 shadow-sm hover:border-sky-300 hover:bg-sky-50"><Pill size={19} className="text-blue-700" aria-hidden="true" />Prescription Queue<span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-blue-600 px-1 text-[10px] text-white">{dashboard.summary.pendingDispenseCount ?? 0}</span></Link>
          <Link to="/dispensary/history" className="flex min-h-24 flex-col items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-2 py-3 text-center text-xs font-bold text-slate-700 shadow-sm hover:border-emerald-300 hover:bg-emerald-50"><Clock3 size={19} className="text-emerald-700" aria-hidden="true" />Dispensing History<span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-emerald-600 px-1 text-[10px] text-white">{dashboard.summary.dispensedTodayCount ?? 0}</span></Link>
          <Link to="/dispensary/stock" className="flex min-h-24 flex-col items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-2 py-3 text-center text-xs font-bold text-slate-700 shadow-sm hover:border-violet-300 hover:bg-violet-50"><Package size={19} className="text-violet-700" aria-hidden="true" />Dispensary Inventory<span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-violet-600 px-1 text-[10px] text-white">{dashboard.summary.totalStockItems ?? 0}</span></Link>
          <Link to="/dispensary/model20" className="flex min-h-24 flex-col items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-2 py-3 text-center text-xs font-bold text-slate-700 shadow-sm hover:border-orange-300 hover:bg-orange-50"><ReceiptText size={19} className="text-orange-600" aria-hidden="true" />Drug Requisition (Model 20)<span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-orange-500 px-1 text-[10px] text-white">{dashboard.summary.pendingModel20Count ?? 0}</span></Link>
          <Link to="/dispensary/model22" className="flex min-h-24 flex-col items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-2 py-3 text-center text-xs font-bold text-slate-700 shadow-sm hover:border-sky-300 hover:bg-sky-50"><Package size={19} className="text-sky-600" aria-hidden="true" />Stock Receiving (Model 22)<span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-sky-600 px-1 text-[10px] text-white">{dashboard.summary.pendingModel22Count ?? 0}</span></Link>
          <Link to="/dispensary/department-report" className="flex min-h-24 flex-col items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-2 py-3 text-center text-xs font-bold text-slate-700 shadow-sm hover:border-teal-300 hover:bg-teal-50"><FileText size={19} className="text-teal-700" aria-hidden="true" />Department Report<span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-cyan-600 px-1 text-[10px] text-white">—</span></Link>
        </div>
      </section>
    </div>
  );
};

export default DispensaryDashboard;

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Ambulance,
  ArrowLeft,
  Building2,
  Bug,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Download,
  Droplet,
  Droplets,
  Eye,
  FlaskConical,
  Microscope,
  Printer,
  RefreshCw,
  Search,
  Save,
  TrendingDown,
  TrendingUp,
  ShieldCheck,
} from 'lucide-react';
import { io } from 'socket.io-client';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import LabRequestForm from '../Examination Room/LabRequestForm.jsx';
import {
  classifyRegistrationTest,
  completedLaboratoryDate,
  isCompletedLaboratoryVisit,
  mapRegistrationBookTests,
  registrationBookRoom,
  registrationBookSections,
} from './laboratoryRegistrationBook.jsx';
import LaboratoryDashboard from './LaboratoryDashboard.jsx';
import LaboratoryNavbar from './laboratorynavbar.jsx';
import LaboratorySidebar from './laboratorysidbar.jsx';
import { loadLaboratorySettings } from './laboratorySettingsApi.js';
import { readLaboratorySettings } from './laboratorySettingsStorage.js';

const pageTitles = {
  Dashboard: ['Laboratory Dashboard', 'Live overview of laboratory requests and sample processing.'],
  'Lab Requests': ['Lab Requests (Queue)', 'Incoming test orders from Examination and Emergency Rooms.'],
  'In Progress': ['In Progress / Sample Processing', 'Track collected samples and enter test results.'],
  'Completed Results': ['Completed Results / Lab Logbook', 'Search submitted results and print the laboratory record.'],
  'Lab Report': ['Lab Report', 'Comprehensive Laboratory Registration Book and section totals.'],
  Settings: ['Laboratory Settings', 'View your account details and manage account security.'],
};

const registrationMetadataColumns = [
  { key: 'serialNo', label: 'Ser. No.' },
  { key: 'dateOfTesting', label: 'Date of Testing' },
  { key: 'patientId', label: 'Patient ID / Card No.' },
  { key: 'patientName', label: 'Name of Patient' },
  { key: 'room', label: 'OPD / Ward' },
  { key: 'age', label: 'Age' },
  { key: 'sex', label: 'Sex' },
  { key: 'address', label: 'Patient Address' },
];

const registrationColumnGroups = [
  {
    id: 'parasitology',
    name: 'PARASITOLOGY',
    columns: [
      { key: 'slideId', label: 'Slide ID for BF', fieldLabel: 'Slide ID for BF' },
      { key: 'hemoNegative', label: 'Hemo Parasite — Neg.', special: 'hemoNegative' },
      { key: 'hemoSpecies', label: 'Malaria Positive — Species', special: 'hemoSpecies' },
      { key: 'hemoStage', label: 'Stage', special: 'hemoStage' },
      { key: 'hemoCount', label: 'Parasite Count (%)', special: 'hemoCount' },
      { key: 'parasitologyOthers', label: 'Others', fieldLabel: 'Others' },
      { key: 'stoolAppearance', label: 'Stool Appearance', special: 'stoolAppearance' },
      { key: 'stoolConsistency', label: 'Stool Consistency', special: 'stoolConsistency' },
      { key: 'ovaParasites', label: 'Ova & Parasites', fieldLabel: 'Ova & Parasites' },
    ],
  },
  {
    id: 'urinalysis',
    name: 'URINALYSIS',
    columns: [
      { key: 'urineMacroscopic', label: 'Macroscopic Exam', fieldLabel: 'Macroscopic Exam' },
      { key: 'urineFindings', label: 'Urine Findings', fieldLabel: 'Urine Findings' },
      { key: 'urineOthers', label: 'Others', fieldLabel: 'Others' },
    ],
  },
  {
    id: 'hematology',
    name: 'HEMATOLOGY',
    columns: [
      { key: 'wbc', label: 'WBC', fieldLabel: 'WBC' },
      { key: 'hgb', label: 'Hgb', fieldLabel: 'Hgb' },
      { key: 'hct', label: 'Hct', fieldLabel: 'Hct' },
      { key: 'diffCount', label: 'Diff. Count', fieldLabel: 'Diff. Count' },
      { key: 'esr', label: 'ESR', fieldLabel: 'ESR' },
      { key: 'hematologyOthers', label: 'Others', fieldLabel: 'Others' },
    ],
  },
  {
    id: 'bloodGlucoseRapid',
    name: 'BLOOD GLUCOSE',
    columns: [
      { key: 'fbsRbs', label: 'FBS / RBS', fieldLabel: 'FBS / RBS' },
      { key: 'vdrlRpr', label: 'VDRL / RPR', fieldLabel: 'VDRL / RPR' },
      { key: 'hcg', label: 'HCG', fieldLabel: 'HCG' },
      { key: 'glucoseOthers', label: 'Others', fieldLabel: 'Others' },
    ],
  },
  {
    id: 'serology',
    name: 'SEROLOGY',
    columns: [
      { key: 'hPylori', label: 'H. pylori', fieldLabel: 'H. pylori' },
      { key: 'hbsAg', label: 'HBs Ag', fieldLabel: 'HBs Ag' },
      { key: 'serologyOthers', label: 'Other', fieldLabel: 'Others' },
    ],
  },
  {
    id: 'bloodBank',
    name: 'BLOOD BANK',
    columns: [
      { key: 'bloodGroupRh', label: 'Blood Group & Rh Factor', fieldLabel: 'Blood Group & Rh Factor' },
      { key: 'crossMatch', label: 'Cross match', fieldLabel: 'Cross match' },
      { key: 'bloodBankOthers', label: 'Others', fieldLabel: 'Others' },
    ],
  },
  {
    id: 'microbiology',
    name: 'MICROBIOLOGY & REMARK',
    columns: [
      { key: 'widalWeilFelix', label: 'Widal Test / Weil Felix', fieldLabel: 'Widal Test / Weil Felix' },
      { key: 'wetMount', label: 'Wet Mount', fieldLabel: 'Wet Mount' },
      { key: 'microbiologyOthers', label: 'Others', fieldLabel: 'Others' },
      { key: 'remark', label: 'Remark' },
    ],
  },
  {
    id: 'other',
    name: 'OTHER / UNCLASSIFIED',
    columns: [
      { key: 'otherTests', label: 'Other Tests', fieldLabel: 'Other / Unclassified Tests' },
    ],
  },
];

const reportSectionTabs = [
  { id: 'overview', name: 'Overview', icon: ClipboardList },
  { id: 'hematology', name: 'Hematology', icon: Activity },
  { id: 'parasitology', name: 'Parasitology', icon: Bug },
  { id: 'urinalysis', name: 'Urinalysis', icon: Droplets },
  { id: 'bloodGlucoseRapid', name: 'Blood Glucose', icon: Droplet },
  { id: 'serology', name: 'Serology', icon: ShieldCheck },
  { id: 'bloodBank', name: 'Blood Bank', icon: Building2 },
  { id: 'microbiology', name: 'Microbiology & Remark', icon: Microscope },
];

const savedRegisterValue = (row, fieldKey) => {
  const section = registrationColumnGroups.find((group) => (
    group.columns.some((column) => column.key === fieldKey)
  ));
  return (section && row.registerEntries?.[section.id]?.[fieldKey]) ?? row.cells[fieldKey] ?? '';
};

const clinicDate = (value = new Date()) => {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: 'Africa/Addis_Ababa',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value: part }) => [type, part]));
  return `${values.year}-${values.month}-${values.day}`;
};

const reportPeriodId = (period) => ({
  Today: 'today',
  'This Week': 'week',
  'This Month': 'month',
}[period] || 'custom');

const defaultHistoryRange = (period = 'This Month') => {
  const today = new Date();
  const from = new Date(today);
  if (period === 'Today') {
    from.setTime(today.getTime());
  } else if (period === 'This Week') {
    from.setDate(from.getDate() - ((from.getDay() + 6) % 7));
  } else if (period === 'This Month') {
    from.setDate(1);
  } else {
    from.setDate(from.getDate() - 29);
  }
  return { from: clinicDate(from), to: clinicDate(today) };
};

const previousHistoryRange = (from, to) => {
  const start = new Date(`${from}T00:00:00.000Z`);
  const end = new Date(`${to}T00:00:00.000Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) return null;

  const periodDays = Math.floor((end - start) / 86400000) + 1;
  const previousEnd = new Date(start);
  previousEnd.setUTCDate(previousEnd.getUTCDate() - 1);
  const previousStart = new Date(previousEnd);
  previousStart.setUTCDate(previousStart.getUTCDate() - periodDays + 1);
  const dateKey = (date) => date.toISOString().slice(0, 10);
  return { from: dateKey(previousStart), to: dateKey(previousEnd) };
};

const visitStatus = (visit) => {
  const examination = visit?.examination || {};
  return examination.labStatus
    || examination.labRequests?.[0]?.status
    || 'Pending';
};

const visitKey = (visit) => String(visit?._id || visit?.id || '');

const isLabStaffUser = (user) => [
  user?.activeRole,
  user?.role,
  ...(Array.isArray(user?.roles) ? user.roles : []),
  user?.position,
  user?.department,
]
  .filter(Boolean)
  .map((role) => String(role).trim().toLowerCase().replace(/[_-]+/g, ' '))
  .some((role) => role.includes('lab') || role.includes('laboratory'));

const resizeRegisterTextarea = (element) => {
  if (!element) return;
  element.style.height = 'auto';
  element.style.height = `${element.scrollHeight}px`;
};

const isUrgent = (visit, request) => (
  String(request?.priority || '').toLowerCase() === 'urgent'
  || String(visit?.priority || '').toLowerCase() === 'urgent'
  || Boolean(visit?.emergency)
);

const getRequestingRoom = (visit) => (
  visit?.emergency || /emergency/i.test(String(visit?.department || ''))
    ? 'Emergency Room'
    : visit?.department || 'Examination Room'
);

const getStudentName = (visit, patient) => {
  const fullName = String(patient?.fullName || visit?.patientName || '').trim();
  return fullName.split(/\s+/).slice(0, 2).join(' ') || 'Student';
};

const flattenLabRequests = (visits = []) => visits.flatMap((visit) => {
  const examination = visit?.examination || {};
  const requestItems = Array.isArray(examination.labRequests) ? examination.labRequests : [];
  const patient = visit?.patientRecordId || {};
  const id = visitKey(visit);

  return requestItems.map((request) => ({
    ...request,
    visitId: id,
    patientName: getStudentName(visit, patient),
    patientId: visit.patientId || '',
    mrn: patient.cardNumber || visit.patientId || '—',
    age: patient.age ?? null,
    gender: patient.sex || '',
    telephone: patient.phoneNumber || '',
    poBox: patient.poBox || '',
    visitDate: visit.visitDate || '',
    department: visit.department || '',
    requestingRoom: getRequestingRoom(visit),
    labRequestNumber: examination.labRequestNumber || '',
    labStatus: examination.labStatus || request.status || 'Pending',
    labRequestedBy: examination.labRequestedBy || '',
    labRequestedAt: examination.labRequestedAt || null,
    labTestedBy: examination.labTestedBy || '',
    labTechnicianSignature: examination.labTechnicianSignature || '',
    labEnteredAt: examination.labEnteredAt || null,
    labTechnicianNotes: examination.labTechnicianNotes || '',
    labDateOfReport: examination.labDateOfReport || null,
    labResultReadyAt: examination.labResultReadyAt || null,
    labApprovedBy: examination.labApprovedBy || '',
    labReviewedAt: examination.labReviewedAt || null,
    labApprovedAt: examination.labApprovedAt || null,
    priority: isUrgent(visit, request) ? 'urgent' : 'routine',
  }));
});

const requestMatches = (request, search) => {
  const query = search.trim().toLowerCase();
  if (!query) return true;
  return [
    request.patientName,
    request.mrn,
    request.patientId,
    request.labRequestNumber,
    request.requestingRoom,
    request.testName,
    request.category,
    request.labRequestedBy,
  ].some((value) => String(value || '').toLowerCase().includes(query));
};

const displayDate = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
};

const displayTime = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
};

const labQueueTabs = [
  { value: 'all', label: 'All Requests' },
  { value: 'Pending', label: 'Pending Receipt' },
  { value: 'Received', label: 'Received' },
  { value: 'Sample Collected', label: 'Sample Collected' },
  { value: 'In Progress', label: 'Testing' },
  { value: 'Results Ready', label: 'Results Ready' },
  { value: 'Reviewed', label: 'Completed' },
];

const labStatusStyles = {
  Pending: 'bg-amber-100 text-amber-800',
  Received: 'bg-blue-100 text-blue-800',
  'Sample Collected': 'bg-cyan-100 text-cyan-800',
  'In Progress': 'bg-blue-100 text-blue-800',
  'Results Ready': 'bg-violet-100 text-violet-800',
  Reviewed: 'bg-emerald-100 text-emerald-800',
};

const labStatusLabels = {
  Pending: 'Pending',
  Received: 'Received',
  'Sample Collected': 'Sample Collected',
  'In Progress': 'Testing',
  'Results Ready': 'Awaiting Verification',
  Reviewed: 'Completed',
};

const displayFlag = (test) => {
  const savedFlag = String(test.flag || '').toUpperCase();
  if (savedFlag && savedFlag !== '—') return savedFlag;
  const result = Number(test.result);
  const range = String(test.referenceRange || '').match(/^\s*(-?\d+(?:\.\d+)?)\s*[-–]\s*(-?\d+(?:\.\d+)?)\s*$/);
  if (!String(test.result || '').trim() || !Number.isFinite(result) || !range) return '—';
  if (result < Number(range[1])) return 'LOW';
  if (result > Number(range[2])) return 'HIGH';
  return 'NORMAL';
};

function EmptyState({ children }) {
  return (
    <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
      <FlaskConical className="mx-auto mb-3 text-slate-300" size={30} aria-hidden="true" />
      {children}
    </div>
  );
}

function ReportSummaryCard({ label, value, tone, previousValue, comparisonLoading }) {
  const tones = {
    blue: 'border-blue-200 bg-blue-50 text-blue-700',
    green: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    amber: 'border-amber-200 bg-amber-50 text-amber-700',
    violet: 'border-violet-200 bg-violet-50 text-violet-700',
  };
  const Icon = {
    reports: ClipboardList,
    tests: FlaskConical,
    examination: Building2,
    emergency: Ambulance,
  }[tone];
  const accent = tones[tone] || tones.blue;
  const percentage = previousValue > 0
    ? Math.round(((value - previousValue) / previousValue) * 100)
    : null;
  const TrendIcon = percentage === null || percentage === 0
    ? Activity
    : percentage > 0
      ? TrendingUp
      : TrendingDown;
  const trendText = comparisonLoading
    ? 'Comparing periods…'
    : previousValue === null
      ? 'Comparison unavailable'
      : previousValue === 0
        ? (value > 0 ? 'New this period' : '0% vs previous period')
        : `${percentage > 0 ? '+' : ''}${percentage}% vs previous period`;
  const trendTone = percentage === null || percentage >= 0
    ? 'text-emerald-700'
    : 'text-rose-700';

  return (
    <article className={`flex items-center gap-3 rounded-xl border border-l-4 bg-white p-3 shadow-sm ${accent}`}>
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-white/80">
        <Icon size={20} aria-hidden="true" />
      </span>
      <div className="min-w-0">
        <p className="truncate text-xs font-semibold text-slate-600">{label}</p>
        <p className="mt-0.5 text-2xl font-extrabold leading-none text-slate-900">{value.toLocaleString()}</p>
        <p className={`mt-1 flex items-center gap-1 text-[10px] font-semibold ${comparisonLoading || previousValue === null ? 'text-slate-500' : trendTone}`}>
          <TrendIcon size={12} aria-hidden="true" />
          {trendText}
        </p>
      </div>
    </article>
  );
}

function HistoryRange({ from, to, onFromChange, onToChange }) {
  return (
    <div className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-3">
      <label className="text-xs font-semibold text-slate-600">
        From
        <input
          type="date"
          value={from}
          onChange={(event) => onFromChange(event.target.value)}
          className="mt-1 block rounded-md border border-slate-300 px-2.5 py-2 text-sm text-slate-800"
        />
      </label>
      <label className="text-xs font-semibold text-slate-600">
        To
        <input
          type="date"
          value={to}
          onChange={(event) => onToChange(event.target.value)}
          className="mt-1 block rounded-md border border-slate-300 px-2.5 py-2 text-sm text-slate-800"
        />
     </label>
    </div>
  );
}

export default function LaboratoryRoom({ initialPage = 'Dashboard' }) {
  const { token, expireSession, user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const canEditLabRegister = isLabStaffUser(user);
  const [labSettings, setLabSettings] = useState(readLaboratorySettings);
  const [labSettingsLoaded, setLabSettingsLoaded] = useState(false);
  const registerTypographyStyle = labSettings.registerTypography === 'Handwriting (Caveat, 12pt)'
    ? { fontFamily: 'Caveat, cursive', fontSize: '12pt' }
    : { fontFamily: '"Times New Roman", Times, serif', fontSize: '12pt' };
  const [activePage, setActivePage] = useState(initialPage);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [queueFormRequest, setQueueFormRequest] = useState(null);
  const [visits, setVisits] = useState([]);
  const [historyVisits, setHistoryVisits] = useState([]);
  const [loading, setLoading] = useState(true);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [liveConnected, setLiveConnected] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [historyError, setHistoryError] = useState('');
  const [notice, setNotice] = useState('');
  const [search, setSearch] = useState('');
  const [queueStatusFilter, setQueueStatusFilter] = useState('all');
  const [queueDateFilter, setQueueDateFilter] = useState('');
  const [queuePage, setQueuePage] = useState(1);
  const [historySearch, setHistorySearch] = useState('');
  const [selectedHistoryId, setSelectedHistoryId] = useState('');
  const [reportSection, setReportSection] = useState('overview');
  const [reportRoomFilter, setReportRoomFilter] = useState('all');
  const [reportPeriod, setReportPeriod] = useState(() => reportPeriodId(readLaboratorySettings().defaultReportPeriod));
  const [historyRefreshKey, setHistoryRefreshKey] = useState(0);
  const [registerDrafts, setRegisterDrafts] = useState({});
  const [registerSaving, setRegisterSaving] = useState(false);
  const [registerSaveError, setRegisterSaveError] = useState('');
  const [registerSaveSuccess, setRegisterSaveSuccess] = useState('');
  const [comparisonResult, setComparisonResult] = useState({ key: '', visits: null, error: '' });
  const [dateRange, setDateRange] = useState(() => defaultHistoryRange(readLaboratorySettings().defaultReportPeriod));
  const reportFiltersTouchedRef = useRef(false);
  const comparisonPeriodKey = `${dateRange.from}|${dateRange.to}|${historyRefreshKey}`;
  const comparisonRange = useMemo(
    () => previousHistoryRange(dateRange.from, dateRange.to),
    [dateRange.from, dateRange.to],
  );
  const currentComparison = comparisonResult.key === comparisonPeriodKey ? comparisonResult : null;
  const comparisonVisits = currentComparison?.visits ?? null;
  const comparisonError = currentComparison?.error || '';
  const comparisonLoading = activePage === 'Lab Report' && Boolean(comparisonRange) && !currentComparison;

  useEffect(() => {
    let active = true;
    void loadLaboratorySettings(token).then((result) => {
      if (!active) return;
      setLabSettings(result.settings);
      setLabSettingsLoaded(true);
      if (!reportFiltersTouchedRef.current && activePage === 'Lab Report') {
        setReportPeriod(reportPeriodId(result.settings.defaultReportPeriod));
        setDateRange(defaultHistoryRange(result.settings.defaultReportPeriod));
      }
    });
    return () => {
      active = false;
    };
  }, [activePage, token]);

  const apiRequest = useCallback(async (path, options = {}) => {
    const response = await fetch(`/api/examination${path}`, {
      ...options,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...options.headers,
      },
    });
    const result = await response.json().catch(() => null);
    if (response.status === 401) expireSession();
    if (!response.ok || !result?.success) {
      throw new Error(result?.message || `Request failed (${response.status}).`);
    }
    return result.data;
  }, [expireSession, token]);

  const loadRequests = useCallback(async () => {
    if (!token) {
      return;
    }
    try {
      const result = await apiRequest('/lab-requests');
      setVisits(Array.isArray(result) ? result : []);
      setError('');
    } catch (loadError) {
      setError(loadError.message || 'Unable to load laboratory requests.');
    } finally {
      setLoading(false);
    }
  }, [apiRequest, token]);

  useEffect(() => {
    if (activePage === 'Dashboard') return undefined;
    let active = true;
    const refresh = () => {
      if (active) void loadRequests();
    };
    const refreshLabHistory = () => {
      if (active && ['Completed Results', 'Lab Report'].includes(activePage)) {
        setHistoryRefreshKey((current) => current + 1);
      }
    };
    queueMicrotask(refresh);
    const timer = window.setInterval(refresh, 30000);
    const socket = token ? io('/', { path: '/socket.io', auth: { token } }) : null;
    const handleConnect = () => setLiveConnected(true);
    const handleDisconnect = () => setLiveConnected(false);
    socket?.on('connect', handleConnect);
    socket?.on('disconnect', handleDisconnect);
    socket?.on('clinic:lab-updated', refresh);
    socket?.on('clinic:lab-request-updated', refresh);
    socket?.on('clinic:queue-updated', refresh);
    socket?.on('lab:result-ready', refresh);
    socket?.on('lab:order-created', refresh);
    socket?.on('lab:register:updated', refreshLabHistory);

    return () => {
      active = false;
      window.clearInterval(timer);
      socket?.off('connect', handleConnect);
      socket?.off('disconnect', handleDisconnect);
      socket?.off('clinic:lab-updated', refresh);
      socket?.off('clinic:lab-request-updated', refresh);
      socket?.off('clinic:queue-updated', refresh);
      socket?.off('lab:result-ready', refresh);
      socket?.off('lab:order-created', refresh);
      socket?.off('lab:register:updated', refreshLabHistory);
      socket?.disconnect();
    };
  }, [activePage, loadRequests, token]);

  useEffect(() => {
    if (!['Completed Results', 'Lab Report'].includes(activePage)) return undefined;
    let active = true;
    const loadHistory = async () => {
      setHistoryLoading(true);
      setHistoryError('');
      const query = new URLSearchParams({
        history: 'true',
        from: dateRange.from,
        to: dateRange.to,
      });
      try {
        const result = await apiRequest(`/lab-requests?${query.toString()}`);
        if (active) setHistoryVisits(Array.isArray(result) ? result : []);
      } catch (loadError) {
        if (active) {
          setHistoryError(loadError.message || 'Unable to load laboratory history.');
          setHistoryVisits([]);
        }
      } finally {
        if (active) setHistoryLoading(false);
      }
    };
    void loadHistory();
    return () => { active = false; };
  }, [activePage, apiRequest, dateRange.from, dateRange.to, historyRefreshKey]);

  useEffect(() => {
    if (activePage !== 'Lab Report' || !comparisonRange) return undefined;
    let active = true;
    const query = new URLSearchParams({
      history: 'true',
      from: comparisonRange.from,
      to: comparisonRange.to,
    });
    apiRequest(`/lab-requests?${query.toString()}`)
      .then((result) => {
        if (active) {
          setComparisonResult({
            key: comparisonPeriodKey,
            visits: Array.isArray(result) ? result : [],
            error: '',
          });
        }
      })
      .catch((loadError) => {
        if (active) {
          setComparisonResult({
            key: comparisonPeriodKey,
            visits: null,
            error: loadError.message || 'Unable to load previous-period comparison.',
          });
        }
      });

    return () => { active = false; };
  }, [activePage, apiRequest, comparisonPeriodKey, comparisonRange]);

  const pendingVisits = useMemo(
    () => visits.filter((visit) => visitStatus(visit) === 'Pending'),
    [visits],
  );
  const processingVisits = useMemo(
    () => visits.filter((visit) => ['Received', 'Sample Collected', 'In Progress', 'Results Ready'].includes(visitStatus(visit))),
    [visits],
  );
  const pendingCount = pendingVisits.length;

  const updateDateRange = (field, value) => {
    setDateRange((current) => ({ ...current, [field]: value }));
  };

  const updateReportDateRange = (field, value) => {
    reportFiltersTouchedRef.current = true;
    updateDateRange(field, value);
    setReportPeriod('custom');
  };

  const selectReportPeriod = (period) => {
    reportFiltersTouchedRef.current = true;
    const today = clinicDate();
    const [year, month, day] = today.split('-').map(Number);
    const start = new Date(Date.UTC(year, month - 1, day));
    if (period === 'week') {
      start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
    } else if (period === 'month') {
      start.setUTCDate(1);
    }
    const from = [
      start.getUTCFullYear(),
      String(start.getUTCMonth() + 1).padStart(2, '0'),
      String(start.getUTCDate()).padStart(2, '0'),
    ].join('-');
    setDateRange({ from, to: today });
    setReportPeriod(period);
  };

  const exportRegistrationCsv = () => {
    const columns = [
      { key: 'requestNo', label: 'Request No.' },
      { key: 'recordNo', label: 'Record No.' },
      ...registrationMetadataColumns,
      ...registrationColumnGroups.flatMap((group) => group.columns.map((column) => ({
        key: column.key,
        label: `${group.name} — ${column.label}`,
      }))),
    ];
    const escapeCsv = (value) => {
      const text = String(value ?? '');
      const safeText = /^[=+\-@]/.test(text) ? `'${text}` : text;
      return `"${safeText.replace(/"/g, '""')}"`;
    };
    const csvRows = [
      columns.map((column) => column.label),
      ...filteredRegistrationRows.map((row) => columns.map((column) => savedRegisterValue(row, column.key))),
    ];
    const csv = `\uFEFF${csvRows.map((row) => row.map(escapeCsv).join(',')).join('\r\n')}`;
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `laboratory-registration-book-${dateRange.from}-to-${dateRange.to}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const navigateTo = (page) => {
    const nextPage = pageTitles[page] ? page : 'Dashboard';
    const pagePaths = {
      Dashboard: '/laboratory-room',
      'Lab Requests': '/laboratory-room/requests',
      'In Progress': '/laboratory-room/results',
      'Completed Results': '/laboratory-room/logbook',
      'Lab Report': '/laboratory-room/report',
      Settings: '/laboratory-room/settings',
    };
    setActivePage(nextPage);
    setSidebarOpen(false);
    setNotice('');
    setError('');
    setHistoryError('');
    navigate(pagePaths[nextPage]);
  };

  const openLabRequest = (visit, requests) => {
    const firstRequest = requests[0] || {};
    const examination = visit?.examination || {};
    setQueueFormRequest({
      visitId: visitKey(visit),
      tests: requests,
      patientName: firstRequest.patientName || '',
      patientId: firstRequest.patientId || '',
      mrn: firstRequest.mrn || '',
      age: firstRequest.age ?? null,
      gender: firstRequest.gender || '',
      telephone: firstRequest.telephone || '',
      poBox: firstRequest.poBox || '',
      visitDate: visit?.visitDate || '',
      requestingRoom: getRequestingRoom(visit),
      requestedBy: examination.labRequestedBy || '',
      requestNumber: examination.labRequestNumber || '',
      requestedAt: examination.labRequestedAt || visit?.visitDate || '',
      status: visitStatus(visit),
      testedBy: examination.labTestedBy || '',
      technicianSignature: examination.labTechnicianSignature || '',
      technicianNotes: examination.labTechnicianNotes || '',
      dateOfReport: examination.labDateOfReport || '',
      resultReadyAt: examination.labResultReadyAt || '',
      approvedBy: examination.labApprovedBy || '',
      approvedAt: examination.labApprovedAt || '',
    });
    setError('');
    setNotice('');
  };

  const updateProcessingStatus = async ({ visitId, action }) => {
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const result = await apiRequest(`/visits/${encodeURIComponent(visitId)}/lab-status`, {
        method: 'PATCH',
        body: JSON.stringify({ action }),
      });
      setNotice(result?.message || 'Laboratory status updated.');
      await loadRequests();
      clearRoutedRequest();
      setQueueFormRequest((current) => {
        if (!current || current.visitId !== visitId) return current;
        const status = {
          'receive-request': 'Received',
          'collect-sample': 'Sample Collected',
          'start-processing': 'In Progress',
        }[action] || current.status;
        return {
          ...current,
          status,
          tests: current.tests.map((test) => ({ ...test, status, labStatus: status })),
        };
      });
    } catch (actionError) {
      setError(actionError.message || 'Unable to update laboratory status.');
    } finally {
      setSaving(false);
    }
  };

  const saveResults = async (payload) => {
    if (
      labSettings.requireConfirmationBeforeSending
      && !window.confirm('Submit these laboratory results to the requesting room? Submitted results will be read-only.')
    ) return;

    setSaving(true);
    setError('');
    setNotice('');
    try {
      const result = await apiRequest(`/visits/${encodeURIComponent(payload.visitId)}/lab-results`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      setNotice(result?.message || 'Laboratory results saved.');
      await loadRequests();
      clearRoutedRequest();
      setQueueFormRequest(null);
    } catch (saveError) {
      setError(saveError.message || 'Unable to save laboratory results.');
    } finally {
      setSaving(false);
    }
  };

  const approveResults = async (visitId) => {
    if (
      labSettings.requireConfirmationBeforeSending
      && !window.confirm('Approve and return these laboratory results to the requesting room?')
    ) return;

    setSaving(true);
    setError('');
    setNotice('');
    try {
      const result = await apiRequest(`/visits/${encodeURIComponent(visitId)}/lab-results/approve`, {
        method: 'POST',
      });
      setNotice(result?.message || 'Laboratory results approved.');
      await loadRequests();
      clearRoutedRequest();
      setQueueFormRequest(null);
    } catch (approveError) {
      setError(approveError.message || 'Unable to approve laboratory results.');
    } finally {
      setSaving(false);
    }
  };

  const queueVisits = useMemo(() => visits
    .filter((visit) => flattenLabRequests([visit]).length > 0)
    .sort((left, right) => new Date(right.examination?.labRequestedAt || right.visitDate || 0)
      - new Date(left.examination?.labRequestedAt || left.visitDate || 0)), [visits]);
  const queueCounts = useMemo(() => queueVisits.reduce((counts, visit) => {
    const status = visitStatus(visit);
    counts.all += 1;
    counts[status] = (counts[status] || 0) + 1;
    return counts;
  }, { all: 0 }), [queueVisits]);
  const filteredQueueVisits = queueVisits.filter((visit) => {
    if (queueStatusFilter !== 'all' && visitStatus(visit) !== queueStatusFilter) return false;
    const requestedAt = visit.examination?.labRequestedAt || visit.visitDate;
    if (queueDateFilter && (!requestedAt || clinicDate(requestedAt) !== queueDateFilter)) return false;
    return flattenLabRequests([visit]).some((request) => requestMatches(request, search));
  });
  const queuePageCount = Math.max(1, Math.ceil(filteredQueueVisits.length / 10));
  const currentQueuePage = Math.min(queuePage, queuePageCount);
  const paginatedQueueVisits = filteredQueueVisits.slice((currentQueuePage - 1) * 10, currentQueuePage * 10);
  const completedVisits = useMemo(
    () => historyVisits.filter(isCompletedLaboratoryVisit),
    [historyVisits],
  );
  const reportVisits = useMemo(
    () => completedVisits.filter((visit) => (
      reportRoomFilter === 'all' || registrationBookRoom(visit) === reportRoomFilter
    )),
    [completedVisits, reportRoomFilter],
  );
  const reportRequests = useMemo(() => flattenLabRequests(reportVisits), [reportVisits]);
  const filteredCompletedVisits = completedVisits.filter((visit) => (
    flattenLabRequests([visit]).some((request) => requestMatches(request, historySearch))
  ));
  const selectedCompletedVisit = filteredCompletedVisits.find((visit) => visitKey(visit) === selectedHistoryId)
    || filteredCompletedVisits[0]
    || null;
  const selectedCompletedRequests = selectedCompletedVisit
    ? flattenLabRequests([selectedCompletedVisit])
    : [];

  const registrationRows = completedVisits.map((visit) => {
    const examination = visit.examination || {};
    const tests = Array.isArray(examination.labRequests) ? examination.labRequests : [];
    const patient = visit.patientRecordId || visit.patient || {};
    const mappedSections = mapRegistrationBookTests(tests, {
      slideId: examination.labSlideId || examination.labSlideID,
    });
    const sectionById = new Map(mappedSections.map((section) => [section.id, section]));
    const getField = (sectionId, label) => (
      sectionById.get(sectionId)?.fields.find((field) => field.label === label)
    );
    const fieldValue = (sectionId, label) => (
      getField(sectionId, label)?.values.join(' · ') || '—'
    );
    const cells = {};

    registrationColumnGroups.forEach((group) => {
      group.columns.forEach((column) => {
        if (column.fieldLabel) {
          cells[column.key] = fieldValue(group.id, column.fieldLabel);
        }
      });
    });

    const hemoTests = getField('parasitology', 'Hemo Parasite (Neg./Malaria Positive)')?.tests || [];
    const hemoResult = (test) => String(test.result || test.flag || '').trim();
    const negativeParasites = hemoTests.filter((test) => (
      /^(negative|neg\.?|n)$/i.test(hemoResult(test))
    ));
    const malariaPositive = hemoTests.filter((test) => (
      /positive|malaria|^pos\.?$|^p$/i.test(hemoResult(test))
      || test.species
      || test.stage
      || test.parasiteCount !== undefined
    ));
    const stoolTests = getField('parasitology', 'Stool Appearance & Consistency')?.tests || [];
    const resultText = (test) => [test.result, test.unit].filter(Boolean).join(' ') || '';
    const stoolValue = (key, namePattern) => {
      const values = stoolTests.map((test) => (
        test[key]
        || (namePattern.test(`${test.testCode || ''} ${test.testName || ''}`) ? resultText(test) : '')
      )).filter(Boolean);
      return values.join(' · ') || (stoolTests.length === 1 ? resultText(stoolTests[0]) || '—' : '—');
    };
    const renderParasiteValues = (property, useResult = false) => (
      malariaPositive.map((test) => (
        test[property] ?? (useResult ? (resultText(test) || hemoResult(test)) : '')
      )).filter(Boolean).join(' · ') || '—'
    );
    const address = typeof patient.address === 'string' && patient.address.trim()
      ? patient.address
      : [
        patient.region,
        patient.town,
        patient.woreda,
        patient.kebele,
        patient.dormBlock,
        patient.houseNumber,
      ].filter(Boolean).join(', ');

    cells.slideId = fieldValue('parasitology', 'Slide ID for BF');
    cells.hemoNegative = negativeParasites.map((test) => resultText(test) || hemoResult(test)).filter(Boolean).join(' · ') || '—';
    cells.hemoSpecies = renderParasiteValues('species', true);
    cells.hemoStage = renderParasiteValues('stage');
    cells.hemoCount = renderParasiteValues('parasiteCount');
    cells.stoolAppearance = stoolValue('appearance', /appearance/i);
    cells.stoolConsistency = stoolValue('consistency', /consistency/i);
    cells.remark = examination.labRemark || examination.labTechnicianNotes || '—';
    const requestWithNumber = tests.find((test) => test.requestNo || test.requestNumber);
    cells.requestNo = examination.labRequestNumber
      || requestWithNumber?.requestNo
      || requestWithNumber?.requestNumber
      || '—';
    cells.recordNo = visit.registrationBook?.serialNo
      || examination.labSerialNo
      || examination.labSerialNumber
      || '—';
    cells.serialNo = cells.recordNo;
    cells.dateOfTesting = clinicDate(completedLaboratoryDate(visit)) || '—';
    cells.patientId = patient.cardNumber || visit.patientId || '—';
    cells.patientName = patient.fullName || visit.patientName || '—';
    cells.room = registrationBookRoom(visit);
    cells.age = patient.age ?? '—';
    cells.sex = patient.sex || '—';
    cells.address = address || '—';

    return {
      id: visitKey(visit),
      cells,
      room: cells.room,
      registerEntries: visit.registrationBook?.entries || {},
    };
  });

  const filteredRegistrationRows = registrationRows.filter((row) => (
    reportRoomFilter === 'all' || row.room === reportRoomFilter
  ));

  const sectionReportRows = useMemo(() => {
    const sections = [
      ...registrationBookSections.map((section) => ({
        id: section.id,
        name: section.id === 'bloodGlucoseRapid'
          ? 'BLOOD GLUCOSE'
          : section.id === 'microbiology'
            ? 'MICROBIOLOGY & REMARK'
            : section.name,
        examination: 0,
        emergency: 0,
        total: 0,
      })),
      { id: 'other', name: 'OTHER / UNCLASSIFIED', examination: 0, emergency: 0, total: 0 },
    ];
    const sectionById = new Map(sections.map((section) => [section.id, section]));

    reportVisits.forEach((visit) => {
      const room = registrationBookRoom(visit);
      const roomKey = room === 'Emergency Room' ? 'emergency' : 'examination';
      const tests = Array.isArray(visit.examination?.labRequests) ? visit.examination.labRequests : [];
      tests.forEach((test) => {
        const section = sectionById.get(classifyRegistrationTest(test));
        if (!section) return;
        section[roomKey] += 1;
        section.total += 1;
      });
    });
    const otherSection = sectionById.get('other');
    return [
      ...reportSectionTabs.slice(1).map((tab) => sectionById.get(tab.id)).filter(Boolean),
      ...(otherSection.total ? [otherSection] : []),
    ];
  }, [reportVisits]);

  const reportSectionTotals = sectionReportRows.reduce((totals, row) => ({
    examination: totals.examination + row.examination,
    emergency: totals.emergency + row.emergency,
    total: totals.total + row.total,
  }), { examination: 0, emergency: 0, total: 0 });

  const reportTotals = {
    reports: filteredRegistrationRows.length,
    tests: reportRequests.length,
    examination: filteredRegistrationRows.filter((row) => row.room === 'Examination Room').length,
    emergency: filteredRegistrationRows.filter((row) => row.room === 'Emergency Room').length,
  };
  const previousReportVisits = comparisonVisits?.filter((visit) => (
    isCompletedLaboratoryVisit(visit)
    && (reportRoomFilter === 'all' || registrationBookRoom(visit) === reportRoomFilter)
  )) || null;
  const previousReportRequests = previousReportVisits
    ? flattenLabRequests(previousReportVisits)
    : null;
  const previousReportTotals = previousReportVisits ? {
    reports: previousReportVisits.length,
    tests: previousReportRequests.length,
    examination: previousReportVisits.filter((visit) => registrationBookRoom(visit) === 'Examination Room').length,
    emergency: previousReportVisits.filter((visit) => registrationBookRoom(visit) === 'Emergency Room').length,
  } : null;

  const activeReportGroup = registrationColumnGroups.find((group) => group.id === reportSection);
  const activeReportColumns = activeReportGroup?.columns || [];
  const getRegisterFieldValue = (row, fieldKey) => {
    const draftSection = registerDrafts[row.id]?.[reportSection];
    if (draftSection && Object.prototype.hasOwnProperty.call(draftSection, fieldKey)) {
      return draftSection[fieldKey];
    }
    const savedValue = row.registerEntries?.[reportSection]?.[fieldKey];
    if (typeof savedValue === 'string') return savedValue;
    const submittedValue = row.cells[fieldKey];
    return submittedValue && submittedValue !== '—' ? String(submittedValue) : '';
  };
  const updateRegisterField = (visitId, fieldKey, value) => {
    setRegisterDrafts((current) => ({
      ...current,
      [visitId]: {
        ...current[visitId],
        [reportSection]: {
          ...current[visitId]?.[reportSection],
          [fieldKey]: value,
        },
      },
    }));
    setRegisterSaveError('');
    setRegisterSaveSuccess('');
  };
  const saveRegisterEntries = async () => {
    if (!labSettingsLoaded) {
      setRegisterSaveError('Laboratory settings are still loading. Please try again.');
      setRegisterSaveSuccess('');
      return;
    }
    if (!labSettings.allowManualRegisterSave) {
      setRegisterSaveError('Manual register saving is disabled in Laboratory Settings.');
      setRegisterSaveSuccess('');
      return;
    }
    const entries = Object.entries(registerDrafts).flatMap(([visitId, sections]) => (
      Object.entries(sections).map(([sectionId, fields]) => ({
        visitId,
        sectionId,
        fields,
      }))
    ));
    if (!entries.length) {
      setRegisterSaveSuccess('There are no unsaved register entries.');
      setRegisterSaveError('');
      return;
    }

    setRegisterSaving(true);
    setRegisterSaveError('');
    setRegisterSaveSuccess('');
    try {
      const result = await apiRequest('/lab-register', {
        method: 'PUT',
        body: JSON.stringify({ entries }),
      });
      const savedByVisit = new Map();
      entries.forEach((entry) => {
        const sections = savedByVisit.get(entry.visitId) || {};
        sections[entry.sectionId] = {
          ...sections[entry.sectionId],
          ...entry.fields,
        };
        savedByVisit.set(entry.visitId, sections);
      });
      setHistoryVisits((current) => current.map((visit) => {
        const savedSections = savedByVisit.get(visitKey(visit));
        if (!savedSections) return visit;
        return {
          ...visit,
          registrationBook: {
            ...visit.registrationBook,
            entries: {
              ...(visit.registrationBook?.entries || {}),
              ...savedSections,
            },
          },
        };
      }));
      setRegisterDrafts({});
      setRegisterSaveSuccess(result?.message || 'Register entries saved.');
    } catch (saveError) {
      setRegisterSaveError(saveError.message || 'Unable to save register entries.');
    } finally {
      setRegisterSaving(false);
    }
  };

  const routedRequest = location.state?.request;
  const routedFormRequests = Array.isArray(routedRequest?.tests)
    ? routedRequest.tests.map((test) => ({
        ...test,
        visitId: routedRequest.visitId,
        patientName: routedRequest.patientName || routedRequest.studentName || 'Student',
        patientId: routedRequest.patientId || '',
        mrn: routedRequest.mrn || routedRequest.patientId || '—',
        age: routedRequest.age ?? null,
        gender: routedRequest.gender || '',
        telephone: routedRequest.telephone || '',
        poBox: routedRequest.poBox || '',
        visitDate: routedRequest.visitDate || '',
        department: routedRequest.requestingRoom || '',
        labRequestNumber: routedRequest.requestNumber || '',
        labStatus: routedRequest.status || routedRequest.labStatus || test.status || 'Pending',
        labRequestedBy: routedRequest.requestedBy || routedRequest.labRequestedBy || '',
        labRequestedAt: routedRequest.requestedAt || null,
        labTestedBy: routedRequest.testedBy || '',
        labTechnicianSignature: routedRequest.technicianSignature || '',
        labTechnicianNotes: routedRequest.technicianNotes || '',
        labDateOfReport: routedRequest.dateOfReport || null,
        labResultReadyAt: routedRequest.resultReadyAt || null,
        labApprovedBy: routedRequest.approvedBy || '',
        labApprovedAt: routedRequest.approvedAt || null,
      }))
    : [];
  const readOnlyRoutedRequest = Boolean(location.state?.readOnly);
  const clearRoutedRequest = () => {
    if (location.state?.request) {
      navigate(location.pathname, { replace: true, state: null });
    }
  };
  const pageTitle = pageTitles[activePage] || pageTitles.Dashboard;

  return (
    <div className="min-h-screen bg-slate-50">
      {sidebarOpen && (
        <button
          type="button"
          aria-label="Close Laboratory Room navigation"
          className="fixed inset-0 z-30 bg-slate-950/50 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}
      <LaboratorySidebar
        activePage={activePage}
        isOpen={sidebarOpen}
        onNavigate={navigateTo}
        pendingCount={pendingCount}
      />
      <div className="min-h-screen lg:pl-64">
        <LaboratoryNavbar
          onToggleSidebar={() => setSidebarOpen((open) => !open)}
          onNavigate={navigateTo}
        />
        <main className="mx-auto max-w-[1600px] space-y-5 p-4 sm:p-6 lg:p-8">
          {activePage !== 'Dashboard' && activePage !== 'Lab Report' && (
            <>
              <header className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h1 className={`flex items-center gap-2 font-extrabold text-slate-900 ${activePage === 'Lab Requests' ? 'text-xl' : 'text-2xl'}`}>
                    {activePage === 'Lab Requests' && <FlaskConical size={26} className="text-blue-700" aria-hidden="true" />}
                    {pageTitle[0]}
                  </h1>
                  <p className="mt-1 text-sm text-slate-500">{pageTitle[1]}</p>
                  <p className="mt-1 text-xs text-slate-500">
                    {user?.name || user?.username || 'Laboratory staff'} · MAU Student Clinic
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold ${liveConnected ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>
                    <Activity size={14} aria-hidden="true" />
                    {liveConnected ? 'Live updates connected' : 'Auto-refresh enabled'}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setLoading(true);
                      void loadRequests();
                    }}
                    className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <RefreshCw size={14} aria-hidden="true" />
                    Refresh
                  </button>
                </div>
              </header>

              {(error || historyError) && (
                <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
                  {error || historyError}
                </p>
              )}
              {notice && (
                <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
                  {notice}
                </p>
              )}
            </>
          )}

          {activePage === 'Dashboard' && <LaboratoryDashboard onNavigate={navigateTo} />}

          {activePage === 'Lab Requests' && (
            queueFormRequest ? (
              <section className="space-y-4">
                <button
                  type="button"
                  onClick={() => setQueueFormRequest(null)}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <ArrowLeft size={16} aria-hidden="true" />
                  Back to Lab Queue
                </button>
                <div className="mx-auto w-full max-w-4xl rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
                  <LabRequestForm
                    key={`queue-form-${queueFormRequest.visitId}`}
                    requestBy={queueFormRequest.requestedBy || queueFormRequest.requestingRoom || ''}
                    patient={{
                      name: queueFormRequest.patientName,
                      patientId: queueFormRequest.patientId,
                      cardNumber: queueFormRequest.mrn,
                      age: queueFormRequest.age,
                      sex: queueFormRequest.gender,
                      telephone: queueFormRequest.telephone,
                      poBox: queueFormRequest.poBox,
                      visitDate: queueFormRequest.requestedAt || queueFormRequest.visitDate,
                    }}
                    technicianName={user?.name || user?.username || ''}
                    requests={queueFormRequest.tests}
                    initialTab="request-preview"
                    collectSampleLabel="Accept / Collect Sample"
                    onUpdateProcessing={updateProcessingStatus}
                    onSaveResults={saveResults}
                    onApproveResults={approveResults}
                    canProcessResults
                    submitting={saving}
                    error={error}
                    notice={notice}
                  />
                </div>
              </section>
            ) : (
              <section className="space-y-3">
                <div role="tablist" aria-label="Filter laboratory requests" className="flex gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-white p-1 shadow-sm">
                  {labQueueTabs.map((tab) => {
                    const selected = queueStatusFilter === tab.value;
                    return (
                      <button
                        key={tab.value}
                        type="button"
                        role="tab"
                        aria-selected={selected}
                        onClick={() => {
                          setQueueStatusFilter(tab.value);
                          setQueuePage(1);
                        }}
                        className={`inline-flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition ${selected ? 'bg-blue-700 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100'}`}
                      >
                        {tab.label}
                        <span className={`rounded-full px-1.5 py-0.5 text-[10px] ${selected ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'}`}>
                          {queueCounts[tab.value] || 0}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-col gap-2 sm:flex-row">
                  <label className="relative min-w-0 flex-1">
                    <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                    <input
                      value={search}
                      onChange={(event) => {
                        setSearch(event.target.value);
                        setQueuePage(1);
                      }}
                      placeholder="Search MRN, student ID, name, or request ID..."
                      className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pl-9 pr-3 text-sm focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-100"
                    />
                  </label>
                  <label className="flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2">
                    <CalendarDays size={15} className="shrink-0 text-blue-700" aria-hidden="true" />
                    <span className="whitespace-nowrap text-xs font-semibold text-slate-600">Select Date</span>
                    <input
                      type="date"
                      aria-label="Filter laboratory requests by date"
                      value={queueDateFilter}
                      onChange={(event) => {
                        setQueueDateFilter(event.target.value);
                        setQueuePage(1);
                      }}
                      className="min-w-0 border-0 bg-transparent text-xs text-slate-700 outline-none"
                    />
                  </label>
                </div>

                <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
                  <header className="flex items-center justify-between gap-3 bg-[#0b4e9a] px-4 py-3 text-white">
                    <h2 className="flex items-center gap-2 text-sm font-bold">
                      <FlaskConical size={17} aria-hidden="true" />
                      Incoming Laboratory Requests
                    </h2>
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/20 px-2.5 py-1 text-[10px] font-bold text-emerald-100">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-300" />
                      {liveConnected ? 'Live' : 'Auto-refresh'}
                    </span>
                  </header>

                  {loading ? (
                    <p className="p-8 text-center text-sm text-slate-500">Loading requests…</p>
                  ) : filteredQueueVisits.length ? (
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[900px] table-fixed text-left text-xs">
                        <thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500">
                          <tr>
                            <th className="w-10 px-3 py-3">#</th>
                            <th className="w-36 px-3 py-3">Request No.</th>
                            <th className="w-44 px-3 py-3">Patient Name</th>
                            <th className="px-3 py-3">Tests</th>
                            <th className="w-24 px-3 py-3">Priority</th>
                            <th className="w-36 px-3 py-3">Status</th>
                            <th className="w-24 px-3 py-3">Time</th>
                            <th className="w-20 px-3 py-3 text-right">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {paginatedQueueVisits.map((visit, index) => {
                            const visitRequests = flattenLabRequests([visit]);
                            const first = visitRequests[0];
                            const urgent = visitRequests.some((request) => request.priority === 'urgent');
                            const status = visitStatus(visit);
                            const statusClass = labStatusStyles[status] || 'bg-slate-100 text-slate-700';
                            const tests = visitRequests
                              .map((request) => request.testName || request.testCode)
                              .filter(Boolean)
                              .join(', ');
                            const requestedAt = visit.examination?.labRequestedAt || visit.visitDate;

                            return (
                              <tr key={visitKey(visit)} className="text-slate-700 transition hover:bg-blue-50/60">
                                <td className="px-3 py-3 font-semibold text-slate-500">{(currentQueuePage - 1) * 10 + index + 1}</td>
                                <td className="px-3 py-3 font-bold text-slate-800">{first?.labRequestNumber || '—'}</td>
                                <td className="px-3 py-3">
                                  <p className="truncate font-semibold text-slate-800">{first?.patientName || 'Student'}</p>
                                  <p className="mt-0.5 truncate text-[10px] text-slate-500">MRN: {first?.mrn || '—'}</p>
                                </td>
                                <td className="px-3 py-3">
                                  <p className="truncate" title={tests}>{tests || 'No test names recorded'}</p>
                                </td>
                                <td className="px-3 py-3">
                                  <span className={`rounded-full px-2 py-1 text-[10px] font-bold ${urgent ? 'bg-rose-100 text-rose-800' : 'bg-slate-100 text-slate-700'}`}>
                                    {urgent ? 'STAT' : 'Normal'}
                                  </span>
                                </td>
                                <td className="px-3 py-3">
                                  <span className={`rounded-full px-2 py-1 text-[10px] font-bold ${statusClass}`}>{labStatusLabels[status] || status}</span>
                                </td>
                                <td className="px-3 py-3 text-slate-600">{displayTime(requestedAt)}</td>
                                <td className="px-3 py-3 text-right">
                                  <button
                                    type="button"
                                    onClick={() => openLabRequest(visit, visitRequests)}
                                    className="inline-flex items-center gap-1 rounded-md bg-blue-700 px-2.5 py-1.5 text-[10px] font-bold text-white transition hover:bg-blue-800"
                                  >
                                    <Eye size={12} aria-hidden="true" />
                                    View
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <p className="p-8 text-center text-sm text-slate-500">No laboratory requests match these filters.</p>
                  )}

                  <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-4 py-3 text-[10px] text-slate-500">
                    <span>
                      Showing {filteredQueueVisits.length ? (currentQueuePage - 1) * 10 + 1 : 0}–
                      {Math.min(currentQueuePage * 10, filteredQueueVisits.length)} of {filteredQueueVisits.length} requests
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        aria-label="Previous page"
                        disabled={currentQueuePage <= 1}
                        onClick={() => setQueuePage((page) => Math.max(1, page - 1))}
                        className="rounded border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <ChevronLeft size={14} aria-hidden="true" />
                      </button>
                      <span className="min-w-7 rounded bg-blue-700 px-2 py-1.5 text-center font-bold text-white">{currentQueuePage}</span>
                      <button
                        type="button"
                        aria-label="Next page"
                        disabled={currentQueuePage >= queuePageCount}
                        onClick={() => setQueuePage((page) => Math.min(queuePageCount, page + 1))}
                        className="rounded border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <ChevronRight size={14} aria-hidden="true" />
                      </button>
                    </div>
                  </footer>
                </section>
              </section>
            )
          )}

          {activePage === 'In Progress' && (
            <section className="space-y-4">
              <div className="rounded-lg border border-blue-100 bg-blue-50 p-3 text-xs text-blue-900">
                <strong>Lab-only workflow:</strong> this screen records sample status and laboratory results only. Individual Folder and Patient Card clinical notes remain untouched.
              </div>
              {loading && !routedFormRequests.length ? (
                <p className="rounded-lg bg-white p-8 text-center text-sm text-slate-500">Loading samples…</p>
              ) : routedFormRequests.length || processingVisits.length ? (
                <LabRequestForm
                  key={routedRequest?.visitId || 'laboratory-processing'}
                  requests={routedFormRequests.length ? routedFormRequests : flattenLabRequests(processingVisits)}
                  requestBy={user?.name || user?.username || ''}
                  technicianName={user?.name || user?.username || ''}
                  initialTab="results"
                  officialResultForm
                  onUpdateProcessing={readOnlyRoutedRequest ? undefined : updateProcessingStatus}
                  onSaveResults={readOnlyRoutedRequest ? undefined : saveResults}
                  onApproveResults={readOnlyRoutedRequest ? undefined : approveResults}
                  canProcessResults={!readOnlyRoutedRequest}
                  submitting={saving}
                />
              ) : (
                <EmptyState>No samples are currently being processed.</EmptyState>
              )}
            </section>
          )}

          {activePage === 'Completed Results' && (
            <section className="space-y-4">
              <HistoryRange
                from={dateRange.from}
                to={dateRange.to}
                onFromChange={(value) => updateDateRange('from', value)}
                onToChange={(value) => updateDateRange('to', value)}
              />
              <label className="relative block max-w-xl">
                <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                <input
                  value={historySearch}
                  onChange={(event) => setHistorySearch(event.target.value)}
                  placeholder="Search submitted results by MRN, student, test, or request number"
                  className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pl-9 pr-3 text-sm focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-100"
                />
              </label>
              {historyLoading ? (
                <p className="rounded-lg bg-white p-8 text-center text-sm text-slate-500">Loading submitted results…</p>
              ) : filteredCompletedVisits.length ? (
                <div className="grid gap-4 xl:grid-cols-[minmax(280px,0.8fr)_minmax(0,1.5fr)]">
                  <div className="max-h-[70vh] divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 bg-white">
                    {filteredCompletedVisits.map((visit) => {
                      const visitRequests = flattenLabRequests([visit]);
                      const first = visitRequests[0];
                      const abnormalCount = visitRequests.filter((request) => ['HIGH', 'LOW', 'ABNORMAL'].includes(displayFlag(request))).length;
                      const key = visitKey(visit);
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setSelectedHistoryId(key)}
                          aria-pressed={selectedCompletedVisit ? visitKey(selectedCompletedVisit) === key : false}
                          className={`w-full px-4 py-3 text-left transition hover:bg-teal-50 ${selectedCompletedVisit && visitKey(selectedCompletedVisit) === key ? 'bg-teal-50' : ''}`}
                        >
                          <span className="flex items-start justify-between gap-2">
                            <span className="font-bold text-slate-800">{first?.patientName || 'Student'}</span>
                            {abnormalCount > 0 && <span className="rounded bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-800">{abnormalCount} abnormal</span>}
                          </span>
                          <span className="mt-1 block text-xs text-slate-500">MRN {first?.mrn || '—'} · {displayDate(visit.examination?.labApprovedAt || visit.examination?.labResultReadyAt || visit.visitDate)}</span>
                          <span className={`mt-1 inline-block rounded-full px-2 py-0.5 text-[10px] font-bold ${visitStatus(visit) === 'Reviewed' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-900'}`}>
                            {visitStatus(visit) === 'Reviewed' ? 'Verified' : 'Pending approval'}
                          </span>
                          <span className="mt-1 block truncate text-xs text-slate-600">{visitRequests.map((request) => request.testName).filter(Boolean).join(', ')}</span>
                        </button>
                      );
                    })}
                  </div>
                  <section className="min-w-0">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs text-slate-500">Submitted results are read-only here. Pending reports still require approval in In Progress.</p>
                      <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-2 rounded-lg border border-teal-700 bg-white px-3 py-2 text-xs font-bold text-teal-800 hover:bg-teal-50">
                        <Printer size={15} aria-hidden="true" /> Print result
                      </button>
                    </div>
                    <LabRequestForm
                      key={selectedCompletedVisit ? visitKey(selectedCompletedVisit) : 'no-completed-result'}
                      requests={selectedCompletedRequests}
                      initialTab="results"
                      canProcessResults={false}
                    />
                  </section>
                </div>
              ) : (
                <EmptyState>No submitted results were found for this date range and search.</EmptyState>
              )}
              <p className="text-xs text-slate-500">Logbook entries: {filteredCompletedVisits.length} submitted report(s).</p>
            </section>
          )}

          {activePage === 'Lab Report' && (
            <section className="space-y-4">
              <header className="lab-report-toolbar flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm xl:flex-row xl:items-center xl:justify-between">
                <div className="flex items-start gap-3">
                  <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-blue-50 text-blue-700">
                    <FlaskConical size={22} aria-hidden="true" />
                  </span>
                  <div>
                    <h1 className="text-xl font-extrabold text-slate-900">Lab Report</h1>
                    <p className="text-xs text-slate-500">Laboratory analytics and completed results</p>
                  </div>
                </div>

                <div className="flex min-w-0 flex-col gap-3">
                  <div className="flex flex-wrap items-end gap-2">
                    <div className="flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1" role="group" aria-label="Quick report period">
                      {[
                        { id: 'today', label: 'Today' },
                        { id: 'week', label: 'This Week' },
                        { id: 'month', label: 'This Month' },
                      ].map((period) => (
                        <button
                          key={period.id}
                          type="button"
                          onClick={() => selectReportPeriod(period.id)}
                          aria-pressed={reportPeriod === period.id}
                          className={`rounded-md px-2.5 py-1.5 text-xs font-semibold transition ${
                            reportPeriod === period.id
                              ? 'bg-blue-600 text-white shadow-sm'
                              : 'text-slate-600 hover:bg-white hover:text-slate-900'
                          }`}
                        >
                          {period.label}
                        </button>
                      ))}
                    </div>
                    <label className="text-[10px] font-semibold text-slate-500">
                      From
                      <input
                        type="date"
                        value={dateRange.from}
                        onChange={(event) => updateReportDateRange('from', event.target.value)}
                        className="mt-1 block rounded-md border border-slate-300 px-2 py-1.5 text-xs text-slate-800"
                      />
                    </label>
                    <label className="text-[10px] font-semibold text-slate-500">
                      To
                      <input
                        type="date"
                        value={dateRange.to}
                        onChange={(event) => updateReportDateRange('to', event.target.value)}
                        className="mt-1 block rounded-md border border-slate-300 px-2 py-1.5 text-xs text-slate-800"
                      />
                    </label>
                    <label className="text-[10px] font-semibold text-slate-500">
                      Requesting Room
                      <select
                        value={reportRoomFilter}
                        onChange={(event) => setReportRoomFilter(event.target.value)}
                        className="mt-1 block min-w-36 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800"
                      >
                        <option value="all">All</option>
                        <option value="Examination Room">Examination Room</option>
                        <option value="Emergency Room">Emergency Room</option>
                      </select>
                    </label>
                    <button
                      type="button"
                      onClick={() => setHistoryRefreshKey((current) => current + 1)}
                      disabled={historyLoading}
                      className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                    >
                      <RefreshCw size={14} className={historyLoading ? 'animate-spin' : ''} aria-hidden="true" />
                      Refresh
                    </button>
                    <button
                      type="button"
                      onClick={exportRegistrationCsv}
                      disabled={!labSettings.allowCsvExport || !filteredRegistrationRows.length}
                      title={labSettings.allowCsvExport ? undefined : 'CSV export is disabled in Laboratory Settings.'}
                      className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Download size={14} aria-hidden="true" /> Export CSV
                    </button>
                    <button
                      type="button"
                      onClick={() => window.print()}
                      disabled={!labSettings.allowReportPrinting || !filteredRegistrationRows.length}
                      title={labSettings.allowReportPrinting ? undefined : 'Report printing is disabled in Laboratory Settings.'}
                      className="inline-flex items-center gap-1.5 rounded-md bg-violet-600 px-3 py-2 text-xs font-bold text-white hover:bg-violet-700 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Printer size={14} aria-hidden="true" /> Print Report
                    </button>
                  </div>
                </div>
              </header>

              {historyError && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{historyError}</p>}
              {comparisonError && <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{comparisonError} Current-period results remain available.</p>}
              {historyLoading ? (
                <p role="status" className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">Preparing laboratory report…</p>
              ) : (
                <section className="lab-report-print overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
                  <header className="lab-report-print-heading hidden border-b border-slate-200 px-4 py-3">
                    <h1 className="text-lg font-bold text-slate-900">MAU Clinic · Laboratory Report</h1>
                    <p className="text-xs text-slate-600">{dateRange.from} to {dateRange.to} · {reportRoomFilter === 'all' ? 'All requesting rooms' : reportRoomFilter}</p>
                  </header>

                  <div className="grid grid-cols-2 gap-3 border-b border-slate-100 p-4 lg:grid-cols-4">
                    <ReportSummaryCard label="Completed Reports" value={reportTotals.reports} previousValue={previousReportTotals?.reports ?? null} comparisonLoading={comparisonLoading} tone="reports" />
                    <ReportSummaryCard label="Tests Completed" value={reportTotals.tests} previousValue={previousReportTotals?.tests ?? null} comparisonLoading={comparisonLoading} tone="tests" />
                    <ReportSummaryCard label="Examination Room" value={reportTotals.examination} previousValue={previousReportTotals?.examination ?? null} comparisonLoading={comparisonLoading} tone="examination" />
                    <ReportSummaryCard label="Emergency Room" value={reportTotals.emergency} previousValue={previousReportTotals?.emergency ?? null} comparisonLoading={comparisonLoading} tone="emergency" />
                  </div>

                  <nav className="lab-report-section-nav flex flex-wrap gap-1.5 border-b border-slate-200 bg-slate-50/70 px-4 py-3" role="tablist" aria-label="Laboratory report sections">
                    {reportSectionTabs.map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={reportSection === tab.id}
                        onClick={() => setReportSection(tab.id)}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold transition ${
                          reportSection === tab.id
                            ? 'bg-blue-600 text-white shadow-sm'
                            : 'text-slate-600 hover:bg-white hover:text-blue-700'
                        }`}
                      >
                        <tab.icon size={14} aria-hidden="true" />
                        {tab.name}
                      </button>
                    ))}
                  </nav>

                  {reportSection === 'overview' ? (
                    <section className="p-4">
                      <div className="mb-3">
                        <h2 className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
                          <Activity size={17} className="text-blue-600" aria-hidden="true" />
                          Section Totals Overview
                        </h2>
                        <p className="mt-1 text-xs text-slate-500">Completed laboratory tests by section and requesting room.</p>
                      </div>
                      <div className="overflow-x-auto rounded-lg border border-slate-200">
                        <table className="w-full min-w-[560px] text-left text-xs">
                          <thead className="bg-blue-50 text-[10px] uppercase tracking-wide text-slate-600">
                            <tr>
                              <th className="px-3 py-2.5">Section</th>
                              <th className="px-3 py-2.5 text-right">Examination Room</th>
                              <th className="px-3 py-2.5 text-right">Emergency Room</th>
                              <th className="px-3 py-2.5 text-right">Total</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {sectionReportRows.map((row) => (
                              <tr key={row.id} className="text-slate-700 hover:bg-slate-50">
                                <th scope="row" className="px-3 py-2.5 font-semibold">{row.name}</th>
                                <td className="px-3 py-2.5 text-right tabular-nums">{row.examination}</td>
                                <td className="px-3 py-2.5 text-right tabular-nums">{row.emergency}</td>
                                <td className="px-3 py-2.5 text-right font-bold tabular-nums">{row.total}</td>
                              </tr>
                            ))}
                            <tr className="bg-blue-50/70 font-extrabold text-slate-900">
                              <th scope="row" className="px-3 py-2.5">Total</th>
                              <td className="px-3 py-2.5 text-right tabular-nums">{reportSectionTotals.examination}</td>
                              <td className="px-3 py-2.5 text-right tabular-nums">{reportSectionTotals.emergency}</td>
                              <td className="px-3 py-2.5 text-right tabular-nums">{reportSectionTotals.total}</td>
                            </tr>
                          </tbody>
                        </table>
                      </div>
                    </section>
                  ) : (
                    <section className="p-4" role="tabpanel">
                      <div className="mb-3">
                        <h2 className="text-sm font-extrabold text-slate-900">{activeReportGroup?.name || 'Laboratory Results'}</h2>
                        <p className="mt-1 text-xs text-slate-500">All completed reports for this period and room are listed. Edit this separate register copy; submitted laboratory results and clinical notes remain unchanged.</p>
                      </div>
                      {filteredRegistrationRows.length ? (
                        <div className="overflow-x-auto rounded-lg border border-slate-200">
                          <table className="w-full min-w-max text-left text-xs">
                            <thead className="bg-blue-50 text-[10px] uppercase tracking-wide text-slate-600">
                              <tr>
                                <th className="px-3 py-2.5">Request No.</th>
                                <th className="px-3 py-2.5">Patient Name</th>
                                <th className="px-3 py-2.5">Record No.</th>
                                <th className="px-3 py-2.5">Requesting Room</th>
                                <th className="px-3 py-2.5">Date</th>
                                {activeReportColumns.map((column) => (
                                  <th key={column.key} className="px-3 py-2.5">{column.label}</th>
                                ))}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {filteredRegistrationRows.map((row) => (
                                <tr key={row.id} className="align-top text-slate-700 hover:bg-slate-50">
                                  <td className="whitespace-nowrap px-3 py-2.5">{row.cells.requestNo || '—'}</td>
                                  <td className="whitespace-nowrap px-3 py-2.5 font-semibold text-slate-900">{row.cells.patientName || '—'}</td>
                                  <td className="whitespace-nowrap px-3 py-2.5">{row.cells.recordNo || '—'}</td>
                                  <td className="whitespace-nowrap px-3 py-2.5">{row.cells.room || '—'}</td>
                                  <td className="whitespace-nowrap px-3 py-2.5">{row.cells.dateOfTesting || '—'}</td>
                                  {activeReportColumns.map((column) => {
                                    const fieldValue = getRegisterFieldValue(row, column.key);
                                    const canEditField = canEditLabRegister
                                      && labSettingsLoaded
                                      && labSettings.allowManualRegisterSave
                                      && (labSettings.showBlankManualFields || Boolean(fieldValue));
                                    return (
                                      <td key={column.key} className="min-w-[140px] max-w-sm px-3 py-2">
                                        {canEditField ? (
                                          <textarea
                                            rows={1}
                                            wrap="soft"
                                            maxLength={2000}
                                            disabled={registerSaving}
                                            spellCheck={false}
                                            aria-label={`${column.label} for ${row.cells.patientName}`}
                                            placeholder="—"
                                            value={fieldValue}
                                            ref={resizeRegisterTextarea}
                                            onChange={(event) => {
                                              updateRegisterField(row.id, column.key, event.target.value);
                                              resizeRegisterTextarea(event.currentTarget);
                                            }}
                                            style={registerTypographyStyle}
                                            className="lab-register-value block min-h-8 w-full min-w-[140px] resize-none overflow-hidden whitespace-pre-wrap break-words border-0 border-b border-dashed border-slate-300 bg-transparent px-1 py-1.5 outline-none focus:border-blue-500 focus:ring-0"
                                          />
                                        ) : (
                                          <span
                                            className="lab-register-value block min-h-8 whitespace-pre-wrap break-words border-b border-dashed border-slate-300 px-1 py-1.5"
                                            style={registerTypographyStyle}
                                          >
                                            {fieldValue || '—'}
                                          </span>
                                        )}
                                      </td>
                                    );
                                  })}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      ) : (
                        <EmptyState>No completed reports match the selected period and requesting room.</EmptyState>
                      )}
                      {canEditLabRegister && labSettings.allowManualRegisterSave && <div className="lab-register-save-controls mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-blue-100 bg-blue-50/60 p-3">
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-700">Manual register copy only; saving does not edit submitted laboratory results or clinical notes.</p>
                          {registerSaveError && <p role="alert" className="mt-1 text-xs font-semibold text-rose-700">{registerSaveError}</p>}
                          {registerSaveSuccess && <p role="status" className="mt-1 text-xs font-semibold text-emerald-700">{registerSaveSuccess}</p>}
                        </div>
                        <button
                          type="button"
                          onClick={saveRegisterEntries}
                          disabled={registerSaving || !labSettingsLoaded}
                          className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-sm font-bold text-white shadow-sm hover:bg-blue-800 disabled:cursor-wait disabled:opacity-60"
                        >
                          <Save size={16} aria-hidden="true" />
                          {registerSaving ? 'Saving…' : 'Save'}
                        </button>
                      </div>}
                      {canEditLabRegister && !labSettings.allowManualRegisterSave && (
                        <p role="status" className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                          Manual register saving is disabled in Laboratory Settings.
                        </p>
                      )}
                    </section>
                  )}
                  <p className="border-t border-slate-100 px-4 py-3 text-[11px] text-slate-500">
                    Completed laboratory results only. Individual Folder and Patient Card clinical notes are not accessed or changed.
                  </p>
                </section>
              )}
            </section>
          )}
        </main>
      </div>
      <style>{`
        .lab-register-value {
          color: #1e293b;
          line-height: 1.35;
          overflow-wrap: anywhere;
        }
        @media print {
          body * { visibility: hidden !important; }
          .lab-report-print, .lab-report-print *, .lab-result-print, .lab-result-print * { visibility: visible !important; }
          .lab-report-toolbar { display: none !important; }
          .lab-report-print-heading { display: block !important; }
          .lab-report-print { position: static !important; inset: auto !important; width: 100% !important; overflow: visible !important; border: 0 !important; box-shadow: none !important; }
          .lab-result-print { position: fixed !important; inset: 0 auto auto 0 !important; width: 100% !important; border: 0 !important; box-shadow: none !important; }
          .lab-report-print button, .lab-report-section-nav, .lab-report-screen-only, .lab-result-screen-only, .lab-register-save-controls { display: none !important; }
          .lab-register-value { color: #1e293b !important; font-size: 12pt !important; overflow: visible !important; white-space: pre-wrap !important; border-bottom: 1px dashed #94a3b8 !important; border-radius: 0 !important; background: transparent !important; }
          .overflow-x-auto { overflow: visible !important; }
          @page { size: landscape; margin: 5mm; }
        }
      `}</style>
    </div>
  );
}

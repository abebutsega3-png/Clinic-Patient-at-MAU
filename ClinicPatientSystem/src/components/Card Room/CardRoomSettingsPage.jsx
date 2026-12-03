import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import {
  AlertCircle,
  Check,
  Clock3,
  FileText,
  FolderCog,
  LoaderCircle,
  Printer,
  RefreshCw,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useAuth } from '../../components/context/AuthContext.jsx';
import {
  fetchCardRoomSettings,
  resetCardRoomSettings,
  saveCardRoomSettings,
} from '../../services/cardRoomSettingsApi.js';

const defaults = {
  mrnPrefix: 'MAU-2026-',
  examQueuePrefix: 'EXAM-',
  emergencyQueuePrefix: 'EMER-',
  resetQueueDaily: true,
  defaultRoutingRoom: 'Examination Room',
  requireDxBeforeArchive: true,
  enforceUppercaseHmisDx: true,
  clinicHeaderTitle: 'MEKDELA AMBA UNIVERSITY — TULU AWULIYA CAMPUS STUDENT CLINIC',
  unitDisplayName: 'Card Room',
  printLayoutMode: 'combined',
  enableRealtimeSync: true,
  delayedFolderAlertHours: 4,
  compactTableMode: false,
};

const errorMessage = (error) =>
  error.response?.data?.message || error.message || 'Unable to load Card Room settings.';

function SettingsCard({ icon: Icon, title, description, children }) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <div className="mb-5 flex items-start gap-3">
        <span className="rounded-xl bg-blue-50 p-2.5 text-blue-700">
          <Icon size={19} aria-hidden="true" />
        </span>
        <div>
          <h2 className="font-bold text-slate-900">{title}</h2>
          <p className="mt-1 text-sm leading-5 text-slate-500">{description}</p>
        </div>
      </div>
      <div className="space-y-4">{children}</div>
    </section>
  );
}

function TextField({ label, value, onChange, error, maxLength, placeholder, type = 'text', min, max, step }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-semibold text-slate-700">{label}</span>
      <input
        type={type}
        value={value}
        onChange={onChange}
        maxLength={maxLength}
        placeholder={placeholder}
        min={min}
        max={max}
        step={step}
        className={`w-full rounded-xl border bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none transition focus:border-blue-500 focus:ring-4 focus:ring-blue-100 ${
          error ? 'border-rose-400' : 'border-slate-300'
        }`}
      />
      {error && <span className="mt-1 block text-xs font-medium text-rose-600">{error}</span>}
    </label>
  );
}

function Toggle({ label, description, checked, onChange }) {
  return (
    <div className="flex items-start justify-between gap-4 rounded-xl border border-slate-200 px-3.5 py-3">
      <div>
        <p className="text-sm font-semibold text-slate-800">{label}</p>
        {description && <p className="mt-0.5 text-xs leading-5 text-slate-500">{description}</p>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className={`relative mt-0.5 inline-flex h-6 w-11 shrink-0 rounded-full transition ${
          checked ? 'bg-blue-700' : 'bg-slate-300'
        }`}
      >
        <span
          className={`mt-0.5 h-5 w-5 rounded-full bg-white shadow transition ${
            checked ? 'translate-x-5' : 'translate-x-0.5'
          }`}
        />
      </button>
    </div>
  );
}

function SettingsSkeleton() {
  return (
    <div className="grid gap-5 lg:grid-cols-2" aria-label="Loading settings">
      {[1, 2, 3, 4].map((item) => (
        <div key={item} className="h-72 animate-pulse rounded-2xl border border-slate-200 bg-white p-6">
          <div className="h-5 w-48 rounded bg-slate-200" />
          <div className="mt-3 h-3 w-64 rounded bg-slate-100" />
          <div className="mt-8 space-y-5">
            <div className="h-10 rounded-lg bg-slate-100" />
            <div className="h-10 rounded-lg bg-slate-100" />
            <div className="h-10 rounded-lg bg-slate-100" />
          </div>
        </div>
      ))}
    </div>
  );
}

function validate(values) {
  const issues = {};
  const prefixFields = [
    ['mrnPrefix', 30, 'MRN prefix'],
    ['examQueuePrefix', 20, 'Examination Room queue prefix'],
    ['emergencyQueuePrefix', 20, 'Emergency Room queue prefix'],
  ];
  prefixFields.forEach(([field, maxLength, label]) => {
    const value = values[field];
    if (!value || value.length > maxLength || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(value)) {
      issues[field] = `${label} is required; use letters, numbers, dots, underscores or hyphens (up to ${maxLength}).`;
    }
  });
  if (!values.clinicHeaderTitle.trim() || values.clinicHeaderTitle.length > 180) {
    issues.clinicHeaderTitle = 'Enter a header up to 180 characters.';
  }
  if (!values.unitDisplayName.trim() || values.unitDisplayName.length > 80) {
    issues.unitDisplayName = 'Enter a unit name up to 80 characters.';
  }
  if (
    !Number.isInteger(Number(values.delayedFolderAlertHours))
    || Number(values.delayedFolderAlertHours) < 1
    || Number(values.delayedFolderAlertHours) > 2147483647
  ) {
    issues.delayedFolderAlertHours = 'Enter a whole number greater than or equal to 1.';
  }
  return issues;
}

export default function CardRoomSettingsPage() {
  const { token } = useAuth();
  const [values, setValues] = useState(defaults);
  const [savedValues, setSavedValues] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [validationErrors, setValidationErrors] = useState({});
  const [toast, setToast] = useState('');
  const [socketConnected, setSocketConnected] = useState(false);
  const [remoteChange, setRemoteChange] = useState(false);
  const dirty = useMemo(
    () => Boolean(savedValues && JSON.stringify(values) !== JSON.stringify(savedValues)),
    [savedValues, values]
  );
  const dirtyRef = useRef(false);
  const savingRef = useRef(false);

  useEffect(() => {
    dirtyRef.current = dirty;
  }, [dirty]);

  const loadSettings = useCallback(async (signal) => {
    setError('');
    try {
      const data = await fetchCardRoomSettings(token, signal);
      if (signal?.aborted) return;
      const next = { ...defaults, ...data };
      setValues(next);
      setSavedValues(next);
      setValidationErrors({});
      setRemoteChange(false);
    } catch (loadError) {
      if (!signal?.aborted) setError(errorMessage(loadError));
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    if (!token) return undefined;
    const controller = new AbortController();
    fetchCardRoomSettings(token, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        const next = { ...defaults, ...data };
        setValues(next);
        setSavedValues(next);
        setValidationErrors({});
        setRemoteChange(false);
      })
      .catch((loadError) => {
        if (!controller.signal.aborted) setError(errorMessage(loadError));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [token]);

  useEffect(() => {
    if (!token) return undefined;
    const socket = io('/', { path: '/socket.io', auth: { token } });
    const connected = () => setSocketConnected(true);
    const disconnected = () => setSocketConnected(false);
    const changed = () => {
      if (dirtyRef.current && !savingRef.current) {
        setRemoteChange(true);
        setToast('Settings changed elsewhere. Reload before saving your edits.');
        return;
      }
      if (!savingRef.current) void loadSettings();
    };
    socket.on('connect', connected);
    socket.on('disconnect', disconnected);
    socket.on('settings:updated', changed);
    return () => {
      socket.off('connect', connected);
      socket.off('disconnect', disconnected);
      socket.off('settings:updated', changed);
      socket.disconnect();
    };
  }, [loadSettings, token]);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(() => setToast(''), 3500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const update = (field, value) => {
    setValues((current) => ({ ...current, [field]: value }));
    setValidationErrors((current) => ({ ...current, [field]: '' }));
  };

  const refresh = () => {
    if (dirty && !window.confirm('Discard unsaved changes and reload settings?')) return;
    setLoading(true);
    setError('');
    void loadSettings();
  };

  const save = async (event) => {
    event.preventDefault();
    const issues = validate(values);
    setValidationErrors(issues);
    if (Object.keys(issues).length) {
      setError('Fix the highlighted settings before saving.');
      return;
    }
    if (remoteChange) {
      setError('Settings were updated by another user. Reload the latest values before saving.');
      return;
    }
    setSaving(true);
    savingRef.current = true;
    setError('');
    try {
      const updated = await saveCardRoomSettings(token, {
        ...values,
        delayedFolderAlertHours: Number(values.delayedFolderAlertHours),
      });
      const next = { ...defaults, ...updated };
      setValues(next);
      setSavedValues(next);
      setRemoteChange(false);
      setToast('Card Room settings saved.');
    } catch (saveError) {
      setError(errorMessage(saveError));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const reset = async () => {
    if (!window.confirm('Restore all Card Room settings to the recommended clinic defaults?')) return;
    setSaving(true);
    savingRef.current = true;
    setError('');
    try {
      const updated = await resetCardRoomSettings(token);
      const next = { ...defaults, ...updated };
      setValues(next);
      setSavedValues(next);
      setValidationErrors({});
      setRemoteChange(false);
      setToast('Recommended defaults restored.');
    } catch (resetError) {
      setError(errorMessage(resetError));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <main className="min-h-full bg-slate-50 px-4 py-6 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-7xl">
        <header className="mb-6 flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-6">
          <div className="flex items-start gap-3">
            <span className="rounded-xl bg-blue-50 p-3 text-blue-700"><SlidersHorizontal size={22} aria-hidden="true" /></span>
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-700">Card Room operations</p>
              <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">Card Room Settings</h1>
              <p className="mt-1 text-sm text-slate-500">Configure folder numbering, handover rules, print headers and live operations.</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold ${
              socketConnected ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'
            }`}>
              {socketConnected ? <Wifi size={14} /> : <WifiOff size={14} />}
              {socketConnected ? 'Live sync connected' : 'Live sync offline'}
            </span>
            <button type="button" onClick={refresh} disabled={loading || saving} className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
              <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
              Refresh
            </button>
            <button type="button" onClick={reset} disabled={loading || saving} className="inline-flex items-center gap-2 rounded-xl border border-rose-200 bg-white px-3.5 py-2.5 text-sm font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50">
              <RotateCcw size={16} />
              Reset Defaults
            </button>
            <button type="submit" form="card-room-settings-form" disabled={!dirty || saving || loading} className="inline-flex items-center gap-2 rounded-xl bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50">
              {saving ? <LoaderCircle size={16} className="animate-spin" /> : <Save size={16} />}
              {saving ? 'Saving…' : 'Save Settings'}
            </button>
          </div>
        </header>

        {dirty && (
          <div className="mb-4 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-900">
            <AlertCircle size={17} /> You have unsaved changes.
          </div>
        )}
        {remoteChange && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900">
            <span>Another Card Room user updated the settings. Reload to review the latest values.</span>
            <button type="button" onClick={refresh} className="font-bold underline underline-offset-2">Reload settings</button>
          </div>
        )}
        {error && (
          <div role="alert" className="mb-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
            <AlertCircle size={17} className="mt-0.5 shrink-0" /> {error}
          </div>
        )}

        {loading ? (
          <SettingsSkeleton />
        ) : (
          <form id="card-room-settings-form" onSubmit={save} className="grid gap-5 lg:grid-cols-2">
            <SettingsCard
              icon={FolderCog}
              title="MRN & Queue Prefix Rules"
              description="Control how new student folders and room queue tickets are numbered."
            >
              <div className="grid gap-4 sm:grid-cols-3">
                <TextField label="MRN Prefix" value={values.mrnPrefix} maxLength={30} error={validationErrors.mrnPrefix} onChange={(event) => update('mrnPrefix', event.target.value)} />
                <TextField label="Examination Room Prefix" value={values.examQueuePrefix} maxLength={20} error={validationErrors.examQueuePrefix} onChange={(event) => update('examQueuePrefix', event.target.value)} />
                <TextField label="Emergency Room Prefix" value={values.emergencyQueuePrefix} maxLength={20} error={validationErrors.emergencyQueuePrefix} onChange={(event) => update('emergencyQueuePrefix', event.target.value)} />
              </div>
              <Toggle label="Reset queue numbers daily" description="Start a fresh queue sequence each clinic day." checked={values.resetQueueDaily} onChange={(value) => update('resetQueueDaily', value)} />
              <div className="rounded-xl bg-slate-50 px-4 py-3">
                <p className="text-xs font-bold uppercase tracking-wide text-slate-500">Live number preview</p>
                <p className="mt-1 font-mono text-sm font-semibold text-slate-800">{values.mrnPrefix}000001 <span className="px-2 text-slate-400">/</span> {values.examQueuePrefix}001 <span className="px-2 text-slate-400">/</span> {values.emergencyQueuePrefix}001</p>
              </div>
            </SettingsCard>

            <SettingsCard
              icon={Check}
              title="Folder & Patient Card Handover Rules"
              description="Set the default destination and archival checks for returned clinic folders."
            >
              <label className="block">
                <span className="mb-1.5 block text-sm font-semibold text-slate-700">Default Routing Room</span>
                <select value={values.defaultRoutingRoom} onChange={(event) => update('defaultRoutingRoom', event.target.value)} className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-100">
                  <option>Examination Room</option>
                  <option>Emergency Room</option>
                </select>
              </label>
              <Toggle label="Require Main Dx & HMIS Dx before archiving" description="Block folder receipt confirmation until both diagnoses are recorded." checked={values.requireDxBeforeArchive} onChange={(value) => update('requireDxBeforeArchive', value)} />
              <Toggle label="Enforce CAPITAL LETTERS for HMIS Dx" description="Keep HMIS diagnosis labels in uppercase in clinical card records." checked={values.enforceUppercaseHmisDx} onChange={(value) => update('enforceUppercaseHmisDx', value)} />
            </SettingsCard>

            <SettingsCard
              icon={Printer}
              title="FMOH Print & Header Configuration"
              description="Customize the clinic identity and print arrangement shown on folder and card output."
            >
              <TextField label="Clinic / Campus Print Header" value={values.clinicHeaderTitle} maxLength={180} error={validationErrors.clinicHeaderTitle} onChange={(event) => update('clinicHeaderTitle', event.target.value)} />
              <TextField label="Unit Name" value={values.unitDisplayName} maxLength={80} error={validationErrors.unitDisplayName} onChange={(event) => update('unitDisplayName', event.target.value)} />
              <label className="block">
                <span className="mb-1.5 block text-sm font-semibold text-slate-700">Folder & Card Print Layout</span>
                <select value={values.printLayoutMode} onChange={(event) => update('printLayoutMode', event.target.value)} className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-100">
                  <option value="combined">Combined — folder and patient card</option>
                  <option value="separate">Separate — print folder or card individually</option>
                </select>
              </label>
              <div className="flex items-start gap-2 rounded-xl bg-blue-50 px-3.5 py-3 text-xs leading-5 text-blue-800">
                <FileText size={16} className="mt-0.5 shrink-0" />
                <span>Print views use the official FMOH Ver 02/02 patient-card structure and the configured clinic header.</span>
              </div>
            </SettingsCard>

            <SettingsCard
              icon={Clock3}
              title="Real-Time Sync & Delayed Folder Alerts"
              description="Tune live operational updates and warnings for folders still out with clinic rooms."
            >
              <TextField
                label="Delayed Folder Alert Threshold (Hours)"
                type="number"
                value={values.delayedFolderAlertHours}
                min={1}
                max={2147483647}
                step={1}
                error={validationErrors.delayedFolderAlertHours}
                onChange={(event) => update('delayedFolderAlertHours', event.target.value === '' ? '' : Number(event.target.value))}
              />
              <Toggle label="Enable live Socket.io sync" description="Keep Card Room pages updated as queues and handovers change." checked={values.enableRealtimeSync} onChange={(value) => update('enableRealtimeSync', value)} />
              <Toggle label="Compact table density" description="Use a tighter row layout in supported Card Room operational tables." checked={values.compactTableMode} onChange={(value) => update('compactTableMode', value)} />
              <div className="flex items-center gap-2 rounded-xl bg-slate-50 px-3.5 py-3 text-xs text-slate-600">
                <Clock3 size={15} /> Folder return warning threshold: <strong>{values.delayedFolderAlertHours || '—'} hour(s)</strong>
              </div>
            </SettingsCard>
          </form>
        )}

        {savedValues?.updatedAt && (
          <p className="mt-4 text-right text-xs text-slate-500">
            Last saved {new Date(savedValues.updatedAt).toLocaleString()}
            {savedValues.updatedBy ? ` by ${savedValues.updatedBy}` : ''}
          </p>
        )}
      </div>
      {toast && <div role="status" className="fixed bottom-5 right-5 z-40 rounded-xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white shadow-xl">{toast}</div>}
    </main>
  );
}

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import {
  AlertCircle,
  CheckCircle2,
  Info,
  LoaderCircle,
  MessageSquareText,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  Settings,
} from 'lucide-react';
import { useAuth } from '../../components/context/AuthContext.jsx';
import {
  fetchCardRoomSettings,
  resetCardRoomSettings,
  saveCardRoomSettings,
} from '../../services/cardRoomSettingsApi.js';
import { createCardRoomFeedbackItem } from '../../services/cardRoomFeedbackApi.js';

const initialFeedback = {
  target_unit: 'Clinic Head',
  category: 'General / Operational',
  subject: '',
  message: '',
};

const defaults = {
  mrnPrefix: 'MAU-2026-',
  examQueuePrefix: 'EXAM-',
  emergencyQueuePrefix: 'EMER-',
  resetQueueDaily: true,
  defaultRoutingRoom: 'Examination Room',
  requireDxBeforeArchive: false,
  enforceUppercaseHmisDx: true,
  clinicHeaderTitle: 'MAU Campus Student Clinic',
  unitDisplayName: 'Mekdela Amba University',
  individualFolderFormLabel: 'FMOH ver 02/02',
  patientCardFormLabel: 'PATIENT CARD FMOH Ver 02/02 Federal',
  printLayoutMode: 'combined',
  enableRealtimeSync: true,
  delayedFolderAlertHours: 4,
  enablePendingFolderReturnAlerts: true,
  compactTableMode: false,
  notifyExamIncomingFolders: true,
  notifyEmergencyIncomingFolders: true,
  enableIncomingFolderNotifications: true,
  incomingFolderReceiptMode: 'exam-er',
  includeNewRegistrations: true,
  includeReturningVisits: true,
  reportExportPdfEnabled: true,
  reportExportCsvEnabled: true,
  defaultReportPeriod: 'month',
  defaultReportExportFormat: 'csv',
};

const errorMessage = (error) =>
  error.response?.data?.message || error.message || 'Unable to load Card Room settings.';

const feedbackErrorMessage = (error) =>
  error.response?.data?.message || error.message || 'Unable to send Card Room feedback.';

function SettingsCard({ step, title, children }) {
  return (
    <section className="overflow-hidden rounded-xl border border-blue-200 bg-white shadow-sm">
      <header className="flex items-center gap-3 border-b border-blue-100 bg-blue-50 px-4 py-2.5">
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-blue-700 text-xs font-bold text-white">{step}</span>
        <h2 className="text-sm font-bold text-slate-900">{title}</h2>
      </header>
      <div className="p-4">{children}</div>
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

function Checkbox({ label, checked, onChange }) {
  return (
    <label className="flex items-center gap-2 text-sm text-slate-800">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-500"
      />
      {label}
    </label>
  );
}

function SettingsSkeleton() {
  return (
    <div className="space-y-3" aria-label="Loading settings">
      {[1, 2, 3].map((item) => (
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
    issues.clinicHeaderTitle = 'Enter a facility name up to 180 characters.';
  }
  if (!values.unitDisplayName.trim() || values.unitDisplayName.length > 80) {
    issues.unitDisplayName = 'Enter a university name up to 80 characters.';
  }
  if (!values.individualFolderFormLabel.trim() || values.individualFolderFormLabel.length > 120) {
    issues.individualFolderFormLabel = 'Enter an Individual Folder form label up to 120 characters.';
  }
  if (!values.patientCardFormLabel.trim() || values.patientCardFormLabel.length > 150) {
    issues.patientCardFormLabel = 'Enter a Patient Card form label up to 150 characters.';
  }
  if (
    !Number.isInteger(Number(values.delayedFolderAlertHours))
    || Number(values.delayedFolderAlertHours) < 1
    || Number(values.delayedFolderAlertHours) > 2147483647
  ) {
    issues.delayedFolderAlertHours = 'Enter a whole number greater than or equal to 1.';
  }
  if (!['exam-er', 'exam-only'].includes(values.incomingFolderReceiptMode)) {
    issues.incomingFolderReceiptMode = 'Choose a supported incoming folder preference.';
  }
  if (!['today', 'week', 'month', 'three-months', 'six-months', 'year'].includes(values.defaultReportPeriod)) {
    issues.defaultReportPeriod = 'Choose a supported default report period.';
  }
  if (!['csv', 'print'].includes(values.defaultReportExportFormat)) {
    issues.defaultReportExportFormat = 'Choose CSV or Print as the default export format.';
  }
  if (typeof values.requireDxBeforeArchive !== 'boolean' || values.requireDxBeforeArchive) {
    issues.requireDxBeforeArchive = 'Incoming folders must remain receivable without Main Dx or HMIS Dx.';
  }
  const booleanFields = [
    'enablePendingFolderReturnAlerts',
    'enableIncomingFolderNotifications',
    'notifyExamIncomingFolders',
    'notifyEmergencyIncomingFolders',
    'includeNewRegistrations',
    'includeReturningVisits',
    'reportExportPdfEnabled',
    'reportExportCsvEnabled',
  ];
  booleanFields.forEach((field) => {
    if (typeof values[field] !== 'boolean') issues[field] = 'Choose an enabled or disabled value.';
  });
  if (!values.includeNewRegistrations && !values.includeReturningVisits) {
    issues.reportScope = 'Select at least one report scope.';
  }
  if (!values.reportExportPdfEnabled && !values.reportExportCsvEnabled) {
    issues.reportExportOptions = 'Select at least one export option.';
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
  const [feedback, setFeedback] = useState(initialFeedback);
  const [feedbackSubmitting, setFeedbackSubmitting] = useState(false);
  const [feedbackError, setFeedbackError] = useState('');
  const [feedbackConfirmation, setFeedbackConfirmation] = useState('');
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
    const changed = () => {
      if (dirtyRef.current && !savingRef.current) {
        setRemoteChange(true);
        setToast('Settings changed elsewhere. Reload before saving your edits.');
        return;
      }
      if (!savingRef.current) void loadSettings();
    };
    socket.on('settings:updated', changed);
    return () => {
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

  const submitFeedback = async (event) => {
    event.preventDefault();
    setFeedbackError('');
    setFeedbackConfirmation('');
    const subject = feedback.subject.trim();
    const message = feedback.message.trim();
    const combinedMessage = `Subject: ${subject}\n\n${message}`;
    if (!subject || !message) {
      setFeedbackError('Enter both a subject and feedback message.');
      return;
    }
    if (combinedMessage.length > 5000) {
      setFeedbackError('Subject and message must be 5,000 characters or fewer combined.');
      return;
    }

    setFeedbackSubmitting(true);
    try {
      const created = await createCardRoomFeedbackItem(token, {
        sender_unit: 'Card Room',
        target_unit: feedback.target_unit,
        category: feedback.category,
        priority: 'Normal',
        message: combinedMessage,
      });
      setFeedback(initialFeedback);
      setFeedbackConfirmation(
        created?.id
          ? `Feedback submitted successfully. Reference #${created.id}.`
          : 'Feedback submitted successfully.'
      );
      setToast('Card Room feedback submitted.');
    } catch (submitError) {
      setFeedbackError(feedbackErrorMessage(submitError));
    } finally {
      setFeedbackSubmitting(false);
    }
  };

  const setIncomingNotifications = (enabled) => {
    setValues((current) => ({
      ...current,
      enableIncomingFolderNotifications: enabled,
      notifyExamIncomingFolders: enabled,
      notifyEmergencyIncomingFolders: enabled,
    }));
    setValidationErrors((current) => ({
      ...current,
      enableIncomingFolderNotifications: '',
      notifyExamIncomingFolders: '',
      notifyEmergencyIncomingFolders: '',
    }));
  };

  const isCustomFolderFormLabel = values.individualFolderFormLabel !== defaults.individualFolderFormLabel;

  return (
    <main className="min-h-full bg-slate-50 px-3 py-5 sm:px-5 lg:px-7">
      <div className="mx-auto max-w-6xl">
        <header className="mb-4 flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <span className="rounded-xl bg-blue-50 p-2.5 text-blue-700"><Settings size={22} aria-hidden="true" /></span>
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-slate-900">Card Room Settings</h1>
              <p className="mt-1 text-sm text-slate-500">Configure MRN rules, routing preferences and report options for the Card Room.</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={refresh} disabled={loading || saving} className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
              <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
              Refresh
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
          <form id="card-room-settings-form" onSubmit={save} className="space-y-3">
            <SettingsCard step="1" title="MRN & Folder/Card Rules">
              <div className="grid gap-4 xl:grid-cols-[0.9fr_1.25fr_1.2fr_160px]">
                <div>
                  <TextField label="MRN Format / Prefix" value={values.mrnPrefix} maxLength={30} error={validationErrors.mrnPrefix} onChange={(event) => update('mrnPrefix', event.target.value)} />
                  <p className="mt-1 text-xs text-slate-500">Example: {values.mrnPrefix}000001</p>
                </div>
                <div className="space-y-2">
                  <p className="text-sm font-semibold text-slate-700">Facility / Form Labels</p>
                  <TextField label="Facility Name" value={values.clinicHeaderTitle} maxLength={180} error={validationErrors.clinicHeaderTitle} onChange={(event) => update('clinicHeaderTitle', event.target.value)} />
                  <TextField label="University Name" value={values.unitDisplayName} maxLength={80} error={validationErrors.unitDisplayName} onChange={(event) => update('unitDisplayName', event.target.value)} />
                </div>
                <div className="space-y-2">
                  <label className="block">
                    <span className="mb-1.5 block text-sm font-semibold text-slate-700">Folder Form Version</span>
                    <select
                      value={isCustomFolderFormLabel ? 'custom' : defaults.individualFolderFormLabel}
                      onChange={(event) => update(
                        'individualFolderFormLabel',
                        event.target.value === 'custom'
                          ? (isCustomFolderFormLabel ? values.individualFolderFormLabel : '')
                          : defaults.individualFolderFormLabel
                      )}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-100"
                    >
                      <option value={defaults.individualFolderFormLabel}>FMOH ver 02/02</option>
                      <option value="custom">Custom label</option>
                    </select>
                  </label>
                  {isCustomFolderFormLabel && (
                    <TextField label="Custom Folder Form Label" value={values.individualFolderFormLabel} maxLength={120} error={validationErrors.individualFolderFormLabel} onChange={(event) => update('individualFolderFormLabel', event.target.value)} />
                  )}
                  <label className="flex items-center gap-1 text-xs text-slate-500">
                    <span aria-hidden="true">(</span>
                    <input
                      aria-label="Patient Card Form Label"
                      value={values.patientCardFormLabel}
                      maxLength={150}
                      onChange={(event) => update('patientCardFormLabel', event.target.value)}
                      className="min-w-0 flex-1 border-0 bg-transparent p-0 text-xs text-slate-600 outline-none focus:ring-1 focus:ring-blue-300"
                    />
                    <span aria-hidden="true">)</span>
                  </label>
                  {validationErrors.patientCardFormLabel && <p className="text-xs text-rose-600">{validationErrors.patientCardFormLabel}</p>}
                </div>
                <div className="flex flex-col justify-center gap-2 border-t border-slate-200 pt-3 xl:border-l xl:border-t-0 xl:pl-4 xl:pt-0">
                  <button type="submit" disabled={!dirty || saving || loading} className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-700 px-3 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50">
                    {saving ? <LoaderCircle size={16} className="animate-spin" /> : <Save size={16} />}
                    {saving ? 'Saving…' : 'Save Settings'}
                  </button>
                  <button type="button" onClick={reset} disabled={loading || saving} className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
                    <RotateCcw size={16} /> Reset to Default
                  </button>
                </div>
              </div>
            </SettingsCard>

            <SettingsCard step="2" title="Routing & Return Preferences">
              <div className="grid gap-4 lg:grid-cols-3">
                <label className="block">
                  <span className="mb-1.5 block text-sm font-semibold text-slate-700">Default Routing Option</span>
                  <select value={values.defaultRoutingRoom} onChange={(event) => update('defaultRoutingRoom', event.target.value)} className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-100">
                    <option>Examination Room</option>
                    <option>Emergency Room</option>
                  </select>
                </label>
                <fieldset className="space-y-2">
                  <legend className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-slate-700">
                    Incoming Folder Receipt <Info size={14} className="text-slate-400" aria-hidden="true" />
                  </legend>
                  {[
                    ['exam-er', 'Incoming (Exam & ER)'],
                    ['exam-only', 'Incoming (Exam Only)'],
                  ].map(([value, label]) => (
                    <label key={value} className="flex items-center gap-2 text-sm text-slate-800">
                      <input type="radio" name="incomingFolderReceiptMode" value={value} checked={values.incomingFolderReceiptMode === value} onChange={() => update('incomingFolderReceiptMode', value)} className="h-4 w-4 border-slate-300 text-blue-700 focus:ring-blue-500" />
                      {label}
                    </label>
                  ))}
                  {validationErrors.incomingFolderReceiptMode && <p className="text-xs text-rose-600">{validationErrors.incomingFolderReceiptMode}</p>}
                  <p className="text-xs text-emerald-700">✓ Keep Main Dx unblocked. This preference never prevents folder receipt.</p>
                </fieldset>
                <div className="space-y-2">
                  <Toggle label="Enable Alert" description="Notify when a folder is pending return from Examination Room or Emergency Room." checked={values.enablePendingFolderReturnAlerts} onChange={(value) => update('enablePendingFolderReturnAlerts', value)} />
                </div>
              </div>
            </SettingsCard>

            <SettingsCard step="3" title="Report & Notification Preferences">
              <div className="grid gap-4 lg:grid-cols-4">
                <label className="block">
                  <span className="mb-1.5 block text-sm font-semibold text-slate-700">Card Room Report — Default Period</span>
                  <select value={values.defaultReportPeriod} onChange={(event) => update('defaultReportPeriod', event.target.value)} className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-100">
                    <option value="today">Daily</option>
                    <option value="week">Weekly</option>
                    <option value="month">Monthly</option>
                    <option value="three-months">Last 3 Months</option>
                    <option value="six-months">Last 6 Months</option>
                    <option value="year">Last 1 Year</option>
                  </select>
                </label>
                <fieldset className="space-y-2">
                  <legend className="mb-2 text-sm font-semibold text-slate-700">Report Scope (for Clinic Student Head)</legend>
                  <Checkbox label="New Registrations" checked={values.includeNewRegistrations} onChange={(value) => update('includeNewRegistrations', value)} />
                  <Checkbox label="Returning Visits" checked={values.includeReturningVisits} onChange={(value) => update('includeReturningVisits', value)} />
                  {validationErrors.reportScope && <p className="text-xs text-rose-600">{validationErrors.reportScope}</p>}
                </fieldset>
                <fieldset className="space-y-2">
                  <legend className="mb-2 text-sm font-semibold text-slate-700">Export Options</legend>
                  <Checkbox label="PDF" checked={values.reportExportPdfEnabled} onChange={(value) => update('reportExportPdfEnabled', value)} />
                  <Checkbox label="CSV" checked={values.reportExportCsvEnabled} onChange={(value) => update('reportExportCsvEnabled', value)} />
                  {validationErrors.reportExportOptions && <p className="text-xs text-rose-600">{validationErrors.reportExportOptions}</p>}
                </fieldset>
                <div>
                  <Toggle label="Enable Notifications" description="Get notified about new and returned folders." checked={values.enableIncomingFolderNotifications} onChange={setIncomingNotifications} />
                </div>
              </div>
              <p className="mt-3 text-xs text-slate-500">Clinic Student Head reports use New Registrations and Returning Visits.</p>
            </SettingsCard>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
              <p className="text-xs text-slate-500">Save All Settings applies every section above.</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={reset} disabled={loading || saving} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
                  <RotateCcw size={16} /> Reset All
                </button>
                <button type="submit" disabled={!dirty || saving || loading} className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50">
                  {saving ? <LoaderCircle size={16} className="animate-spin" /> : <Save size={16} />}
                  {saving ? 'Saving…' : 'Save All Settings'}
                </button>
              </div>
            </div>

            <details className="rounded-xl border border-slate-200 bg-white px-4 py-3">
              <summary className="cursor-pointer text-sm font-semibold text-slate-700">Additional Card Room controls</summary>
              <div className="mt-4 grid gap-4 md:grid-cols-2">
                <TextField label="Examination Room Queue Prefix" value={values.examQueuePrefix} maxLength={20} error={validationErrors.examQueuePrefix} onChange={(event) => update('examQueuePrefix', event.target.value)} />
                <TextField label="Emergency Room Queue Prefix" value={values.emergencyQueuePrefix} maxLength={20} error={validationErrors.emergencyQueuePrefix} onChange={(event) => update('emergencyQueuePrefix', event.target.value)} />
                <TextField label="Pending Folder Alert Threshold (Hours)" type="number" value={values.delayedFolderAlertHours} min={1} max={2147483647} step={1} error={validationErrors.delayedFolderAlertHours} onChange={(event) => update('delayedFolderAlertHours', event.target.value === '' ? '' : Number(event.target.value))} />
                <label className="block">
                  <span className="mb-1.5 block text-sm font-semibold text-slate-700">Folder & Card Print Layout</span>
                  <select value={values.printLayoutMode} onChange={(event) => update('printLayoutMode', event.target.value)} className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-100">
                    <option value="combined">Combined folder & patient card</option>
                    <option value="separate">Separate folder or card</option>
                  </select>
                </label>
                <Toggle label="Reset queue numbers daily" checked={values.resetQueueDaily} onChange={(value) => update('resetQueueDaily', value)} />
                <Toggle label="Enforce CAPITAL LETTERS for HMIS Dx" description="Formatting preference only; receipt remains unblocked." checked={values.enforceUppercaseHmisDx} onChange={(value) => update('enforceUppercaseHmisDx', value)} />
                <Toggle label="Enable live Socket.io sync" description="Keep Card Room pages updated as queues and handovers change." checked={values.enableRealtimeSync} onChange={(value) => update('enableRealtimeSync', value)} />
                <Toggle label="Compact table density" description="Use tighter rows in supported Card Room tables." checked={values.compactTableMode} onChange={(value) => update('compactTableMode', value)} />
              </div>
            </details>
          </form>
        )}

        <section className="mt-5 overflow-hidden rounded-xl border border-blue-200 bg-white shadow-sm">
          <header className="flex items-center gap-3 border-b border-blue-100 bg-blue-50 px-4 py-3">
            <span className="rounded-lg bg-blue-100 p-2 text-blue-700">
              <MessageSquareText size={18} aria-hidden="true" />
            </span>
            <div>
              <h2 className="text-sm font-bold text-slate-900">Card Room Feedback</h2>
              <p className="mt-0.5 text-xs text-slate-600">Send folder, MRN, or workflow feedback to a clinic unit.</p>
            </div>
          </header>
          <form onSubmit={submitFeedback} className="space-y-4 p-4">
            <div className="grid gap-4 md:grid-cols-2">
              <label className="block">
                <span className="mb-1.5 block text-sm font-semibold text-slate-700">Send to</span>
                <select
                  required
                  value={feedback.target_unit}
                  onChange={(event) => setFeedback((current) => ({ ...current, target_unit: event.target.value }))}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-100"
                >
                  {['Clinic Head', 'Examination Room', 'Emergency Room', 'Laboratory', 'Dispensary', 'Other'].map((unit) => (
                    <option key={unit} value={unit}>{unit}</option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="mb-1.5 block text-sm font-semibold text-slate-700">Category</span>
                <select
                  required
                  value={feedback.category}
                  onChange={(event) => setFeedback((current) => ({ ...current, category: event.target.value }))}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-100"
                >
                  {[
                    'Missing / Delayed Folder',
                    'Patient Card / Diagnosis',
                    'Queue / Routing',
                    'General / Operational',
                  ].map((category) => <option key={category} value={category}>{category}</option>)}
                </select>
              </label>
            </div>
            <label className="block">
              <span className="mb-1.5 block text-sm font-semibold text-slate-700">Subject</span>
              <input
                required
                maxLength={160}
                value={feedback.subject}
                onChange={(event) => setFeedback((current) => ({ ...current, subject: event.target.value }))}
                placeholder="Briefly describe your feedback"
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-100"
              />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-sm font-semibold text-slate-700">Feedback message</span>
              <textarea
                required
                rows={4}
                maxLength={5000}
                value={feedback.message}
                onChange={(event) => setFeedback((current) => ({ ...current, message: event.target.value }))}
                placeholder="Describe the issue or suggestion."
                className="w-full resize-y rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-100"
              />
              <span className="mt-1 block text-right text-xs text-slate-500">{feedback.message.length}/5000</span>
            </label>
            {feedbackError && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{feedbackError}</p>}
            {feedbackConfirmation && (
              <p role="status" className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-800">
                <CheckCircle2 size={16} aria-hidden="true" />
                {feedbackConfirmation}
              </p>
            )}
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={feedbackSubmitting}
                className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {feedbackSubmitting ? <LoaderCircle size={16} className="animate-spin" /> : <Send size={16} aria-hidden="true" />}
                {feedbackSubmitting ? 'Sending…' : 'Send Feedback'}
              </button>
            </div>
          </form>
        </section>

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

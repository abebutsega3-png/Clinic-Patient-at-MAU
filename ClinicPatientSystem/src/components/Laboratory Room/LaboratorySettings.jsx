import { useEffect, useState } from 'react';
import { KeyRound, Mail, RotateCcw, Save, UserRound } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import LaboratoryNavbar from './laboratorynavbar.jsx';
import LaboratorySidebar from './laboratorysidbar.jsx';
import { loadLaboratorySettings, saveLaboratorySettings } from './laboratorySettingsApi.js';
import {
  DEFAULT_LABORATORY_SETTINGS,
  readLaboratorySettings,
} from './laboratorySettingsStorage.js';

const navigationPaths = {
  Dashboard: '/laboratory-room',
  'Lab Requests': '/laboratory-room/requests',
  'In Progress': '/laboratory-room/in-progress',
  'Completed Results': '/laboratory-room/logbook',
  'Lab Report': '/laboratory-room/report',
  Settings: '/laboratory-room/settings',
};

const operationalToggles = [
  {
    key: 'allowResendingCompletedResults',
    label: 'Allow Resending Completed Results',
    description: 'When enabled, resend only notifies the requesting room to refresh the existing completed record. It never edits or recreates results.',
  },
  {
    key: 'requireConfirmationBeforeSending',
    label: 'Require Confirmation Before Sending Results',
    description: 'Ask for confirmation before submitting new laboratory results.',
  },
  {
    key: 'showBlankManualFields',
    label: 'Show Blank Fields for Manual Entry',
    description: 'Show empty registration-book fields for manual register entry.',
  },
  {
    key: 'allowManualRegisterSave',
    label: 'Enable Manual Register Save',
    description: 'Allow saving the separate registration-book copy; submitted results remain read-only.',
  },
  {
    key: 'allowReportPrinting',
    label: 'Allow Print Report',
    description: 'Enable report printing in the Lab Report page.',
  },
  {
    key: 'allowCsvExport',
    label: 'Allow Export CSV',
    description: 'Enable CSV export in the Lab Report page.',
  },
];

function ToggleSetting({ label, description, checked, onChange }) {
  return (
    <label className="flex items-start justify-between gap-4 rounded-lg border border-slate-200 p-3">
      <span className="min-w-0">
        <span className="block text-sm font-semibold text-slate-800">{label}</span>
        <span className="mt-1 block text-xs leading-5 text-slate-500">{description}</span>
      </span>
      <input
        type="checkbox"
        role="switch"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="mt-0.5 h-5 w-9 shrink-0 cursor-pointer accent-blue-700"
        aria-label={label}
      />
    </label>
  );
}

export default function LaboratorySettings() {
  const { user, token } = useAuth();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [settings, setSettings] = useState(readLaboratorySettings);
  const [settingsLoading, setSettingsLoading] = useState(true);
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [settingsNotice, setSettingsNotice] = useState('');
  const [settingsError, setSettingsError] = useState('');
  const [settingsWarning, setSettingsWarning] = useState('');

  useEffect(() => {
    let active = true;
    void loadLaboratorySettings(token).then((result) => {
      if (!active) return;
      setSettings(result.settings);
      setSettingsWarning(result.warning);
      setSettingsLoading(false);
    });
    return () => {
      active = false;
    };
  }, [token]);

  const navigateTo = (page) => {
    setSidebarOpen(false);
    navigate(navigationPaths[page] || navigationPaths.Dashboard);
  };

  const accountDetails = [
    { label: 'Name', value: user?.name || user?.username || 'Not provided', icon: UserRound },
    { label: 'Email', value: user?.email || 'Not provided', icon: Mail },
    { label: 'Role', value: user?.activeRole || user?.role || 'Laboratory Staff', icon: KeyRound },
  ];

  const updateSetting = (key, value) => {
    setSettings((current) => ({ ...current, [key]: value }));
    setSettingsNotice('');
    setSettingsError('');
  };

  const saveSettings = async (value = settings, successMessage = 'Settings saved.') => {
    setSettingsSaving(true);
    setSettingsError('');
    setSettingsNotice('');
    try {
      const result = await saveLaboratorySettings(token, value);
      setSettings(result.settings);
      setSettingsWarning(result.warning);
      setSettingsNotice(
        result.source === 'server'
          ? `${successMessage} Saved to the server and this browser.`
          : `${successMessage} Saved in this browser only.`,
      );
    } catch (error) {
      setSettingsError(error instanceof Error ? error.message : 'Unable to save laboratory settings.');
    } finally {
      setSettingsSaving(false);
    }
  };

  const resetSettings = () => {
    void saveSettings(
      DEFAULT_LABORATORY_SETTINGS,
      'Settings were reset to defaults.',
    );
  };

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
        activePage="Settings"
        isOpen={sidebarOpen}
        onNavigate={navigateTo}
      />
      <div className="min-h-screen lg:pl-64">
        <LaboratoryNavbar
          onToggleSidebar={() => setSidebarOpen((open) => !open)}
          onNavigate={navigateTo}
        />
        <main className="mx-auto max-w-[1200px] space-y-5 p-4 sm:p-6 lg:p-8">
          <header>
            <h1 className="text-2xl font-extrabold text-slate-900">Laboratory Settings</h1>
            <p className="mt-1 text-sm text-slate-500">Manage laboratory controls and optional defaults without changing submitted work.</p>
          </header>

          <section className="space-y-4">
            <div className="grid gap-4 lg:grid-cols-2">
              <article className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                <h2 className="text-base font-bold text-slate-900">Operational controls</h2>
                <p className="mt-1 text-xs leading-5 text-slate-500">
                  Resending is off by default. Resending only refreshes the requesting room with the existing result; it cannot edit or duplicate the saved logbook record.
                </p>
                <fieldset disabled={settingsLoading || settingsSaving} className="mt-4 space-y-3 disabled:opacity-70">
                  {operationalToggles.map(({ key, ...control }) => (
                    <ToggleSetting
                      key={key}
                      {...control}
                      checked={settings[key]}
                      onChange={(checked) => updateSetting(key, checked)}
                    />
                  ))}
                </fieldset>
              </article>

              <div className="space-y-4">
                <article className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                  <h2 className="text-base font-bold text-slate-900">Technician and report defaults</h2>
                    <p className="mt-1 text-xs leading-5 text-slate-500">
                      Tested By is only a starting value for new editable samples. The saved technician signature is a reference and is never applied to a submitted result automatically.
                    </p>
                  <fieldset disabled={settingsLoading || settingsSaving} className="mt-4 grid gap-4 disabled:opacity-70">
                    <label className="block text-xs font-semibold text-slate-700">
                      Default Tested By
                      <input
                        type="text"
                        maxLength={160}
                        value={settings.defaultTestedBy}
                        onChange={(event) => updateSetting('defaultTestedBy', event.target.value)}
                        className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal text-slate-800 outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100"
                      />
                    </label>
                    <label className="block text-xs font-semibold text-slate-700">
                      Approved By label
                      <input
                        type="text"
                        maxLength={160}
                        value={settings.approvedByLabel}
                        onChange={(event) => updateSetting('approvedByLabel', event.target.value)}
                        className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal text-slate-800 outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100"
                      />
                    </label>
                    <label className="block text-xs font-semibold text-slate-700">
                      Signature of Lab. Tech. (optional)
                      <input
                        type="text"
                        maxLength={200}
                        value={settings.labTechSignature}
                        onChange={(event) => updateSetting('labTechSignature', event.target.value)}
                        className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal text-slate-800 outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100"
                      />
                    </label>
                    <label className="block text-xs font-semibold text-slate-700">
                      Default Report Period
                      <select
                        value={settings.defaultReportPeriod}
                        onChange={(event) => updateSetting('defaultReportPeriod', event.target.value)}
                        className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal text-slate-800 outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100"
                      >
                        <option>Today</option>
                        <option>This Week</option>
                        <option>This Month</option>
                      </select>
                    </label>
                    <label className="block text-xs font-semibold text-slate-700">
                      Register Typography
                      <select
                        value={settings.registerTypography}
                        onChange={(event) => updateSetting('registerTypography', event.target.value)}
                        className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal text-slate-800 outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100"
                      >
                        <option>Times New Roman, 12pt</option>
                        <option>Handwriting (Caveat, 12pt)</option>
                      </select>
                    </label>
                  </fieldset>
                </article>
                <article className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                  <h2 className="text-base font-bold text-slate-900">Account details</h2>
                  <dl className="mt-4 divide-y divide-slate-100">
                    {accountDetails.map(({ label, value, icon: Icon }) => (
                      <div key={label} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
                        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-blue-50 text-blue-700">
                          <Icon size={17} aria-hidden="true" />
                        </span>
                        <div className="min-w-0">
                          <dt className="text-xs font-medium text-slate-500">{label}</dt>
                          <dd className="truncate text-sm font-semibold text-slate-800">{value}</dd>
                        </div>
                      </div>
                    ))}
                  </dl>
                </article>

                <article className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                  <h2 className="text-base font-bold text-slate-900">Account security</h2>
                  <p className="mt-2 text-sm leading-6 text-slate-600">
                    Change your password to keep your laboratory account secure.
                  </p>
                  <button
                    type="button"
                    onClick={() => navigate('/change-password')}
                    className="mt-4 inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-800"
                  >
                    <KeyRound size={16} aria-hidden="true" />
                    Change Password
                  </button>
                </article>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void saveSettings()}
                disabled={settingsLoading || settingsSaving}
                className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-800 disabled:cursor-wait disabled:opacity-60"
              >
                <Save size={16} aria-hidden="true" />
                {settingsSaving ? 'Saving…' : 'Save Settings'}
              </button>
              <button
                type="button"
                onClick={resetSettings}
                disabled={settingsLoading || settingsSaving}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-wait disabled:opacity-60"
              >
                <RotateCcw size={16} aria-hidden="true" />
                Reset to Default
              </button>
              {settingsLoading && <span role="status" className="text-xs text-slate-500">Loading saved settings…</span>}
            </div>
            {settingsError && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm font-medium text-rose-700">{settingsError}</p>}
            {settingsWarning && <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{settingsWarning}</p>}
            {settingsNotice && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm font-medium text-emerald-700">{settingsNotice}</p>}

            <p className="rounded-lg border border-blue-100 bg-blue-50 p-3 text-xs leading-5 text-blue-900">
              Settings are stored in the dedicated laboratory settings record and cached under <code>mau_lab_room_settings</code>. Preferences are not applied retroactively to submitted results, signatures, Individual Folder notes, or Patient Card notes.
            </p>
          </section>
        </main>
      </div>
    </div>
  );
}

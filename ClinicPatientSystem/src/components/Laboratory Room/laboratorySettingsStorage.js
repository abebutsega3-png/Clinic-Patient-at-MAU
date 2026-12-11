export const LABORATORY_SETTINGS_STORAGE_KEY = 'mau_lab_room_settings';

export const DEFAULT_LABORATORY_SETTINGS = Object.freeze({
  allowResendingCompletedResults: false,
  requireConfirmationBeforeSending: true,
  showBlankManualFields: true,
  allowManualRegisterSave: true,
  allowReportPrinting: true,
  allowCsvExport: true,
  defaultTestedBy: '',
  approvedByLabel: 'Approved By',
  labTechSignature: '',
  defaultReportPeriod: 'This Month',
  registerTypography: 'Times New Roman, 12pt',
  referenceRangeNotes: Object.freeze({
    general: '',
    hematology: '',
    parasitology: '',
    urinalysis: '',
    bloodGlucose: '',
    serology: '',
    bloodBank: '',
    microbiology: '',
  }),
});

const reportPeriods = new Set(['Today', 'This Week', 'This Month']);
const registerTypographies = new Set([
  'Times New Roman, 12pt',
  'Handwriting (Caveat, 12pt)',
]);

const booleanFields = [
  'allowResendingCompletedResults',
  'requireConfirmationBeforeSending',
  'showBlankManualFields',
  'allowManualRegisterSave',
  'allowReportPrinting',
  'allowCsvExport',
];

const referenceSections = Object.keys(DEFAULT_LABORATORY_SETTINGS.referenceRangeNotes);

const getBrowserStorage = () => {
  try {
    return globalThis.localStorage;
  } catch {
    return null;
  }
};

const safeText = (value, fallback, maxLength) => (
  typeof value === 'string' ? value.slice(0, maxLength) : fallback
);

export const normalizeLaboratorySettings = (value) => {
  const source = value && typeof value === 'object' && !Array.isArray(value)
    ? value
    : {};
  const sourceNotes = source.referenceRangeNotes
    && typeof source.referenceRangeNotes === 'object'
    && !Array.isArray(source.referenceRangeNotes)
    ? source.referenceRangeNotes
    : {};

  return {
    ...Object.fromEntries(booleanFields.map((field) => [
      field,
      typeof source[field] === 'boolean'
        ? source[field]
        : DEFAULT_LABORATORY_SETTINGS[field],
    ])),
    defaultTestedBy: safeText(source.defaultTestedBy, DEFAULT_LABORATORY_SETTINGS.defaultTestedBy, 160),
    approvedByLabel: safeText(source.approvedByLabel, DEFAULT_LABORATORY_SETTINGS.approvedByLabel, 160),
    labTechSignature: safeText(source.labTechSignature, DEFAULT_LABORATORY_SETTINGS.labTechSignature, 200),
    defaultReportPeriod: reportPeriods.has(source.defaultReportPeriod)
      ? source.defaultReportPeriod
      : DEFAULT_LABORATORY_SETTINGS.defaultReportPeriod,
    registerTypography: registerTypographies.has(source.registerTypography)
      ? source.registerTypography
      : DEFAULT_LABORATORY_SETTINGS.registerTypography,
    referenceRangeNotes: Object.fromEntries(referenceSections.map((section) => [
      section,
      safeText(
        sourceNotes[section] ?? (section === 'general' ? source.referenceRangeNotes : undefined),
        DEFAULT_LABORATORY_SETTINGS.referenceRangeNotes[section],
        1000,
      ),
    ])),
  };
};

export const readLaboratorySettings = (storage) => {
  try {
    const targetStorage = storage === undefined ? getBrowserStorage() : storage;
    if (!targetStorage) return { ...DEFAULT_LABORATORY_SETTINGS };

    const serialized = targetStorage.getItem(LABORATORY_SETTINGS_STORAGE_KEY);
    if (!serialized) return { ...DEFAULT_LABORATORY_SETTINGS };

    return normalizeLaboratorySettings(JSON.parse(serialized));
  } catch {
    return { ...DEFAULT_LABORATORY_SETTINGS };
  }
};

export const writeLaboratorySettings = (settings, storage) => {
  const targetStorage = storage === undefined ? getBrowserStorage() : storage;
  if (!targetStorage) throw new Error('Browser storage is unavailable.');

  const normalized = normalizeLaboratorySettings(settings);
  targetStorage.setItem(
    LABORATORY_SETTINGS_STORAGE_KEY,
    JSON.stringify(normalized),
  );
  return normalized;
};

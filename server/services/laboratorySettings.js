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

const booleanFields = [
  'allowResendingCompletedResults',
  'requireConfirmationBeforeSending',
  'showBlankManualFields',
  'allowManualRegisterSave',
  'allowReportPrinting',
  'allowCsvExport',
];

const textLimits = {
  defaultTestedBy: 160,
  approvedByLabel: 160,
  labTechSignature: 200,
};

const reportPeriods = new Set(['Today', 'This Week', 'This Month']);
const registerTypographies = new Set([
  'Times New Roman, 12pt',
  'Handwriting (Caveat, 12pt)',
]);
const referenceSections = Object.keys(DEFAULT_LABORATORY_SETTINGS.referenceRangeNotes);
const settingFields = new Set([
  ...booleanFields,
  ...Object.keys(textLimits),
  'defaultReportPeriod',
  'registerTypography',
  'referenceRangeNotes',
]);

const settingsError = (message) => {
  const error = new Error(message);
  error.statusCode = 400;
  return error;
};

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
    ...Object.fromEntries(Object.entries(textLimits).map(([field, limit]) => [
      field,
      typeof source[field] === 'string'
        ? source[field].slice(0, limit)
        : DEFAULT_LABORATORY_SETTINGS[field],
    ])),
    defaultReportPeriod: reportPeriods.has(source.defaultReportPeriod)
      ? source.defaultReportPeriod
      : DEFAULT_LABORATORY_SETTINGS.defaultReportPeriod,
    registerTypography: registerTypographies.has(source.registerTypography)
      ? source.registerTypography
      : DEFAULT_LABORATORY_SETTINGS.registerTypography,
    referenceRangeNotes: Object.fromEntries(referenceSections.map((section) => [
      section,
      typeof sourceNotes[section] === 'string'
        ? sourceNotes[section].slice(0, 1000)
        : '',
    ])),
  };
};

export const validateLaboratorySettings = (value) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw settingsError('Provide laboratory settings.');
  }

  const unknownFields = Object.keys(value).filter((field) => !settingFields.has(field));
  if (unknownFields.length) {
    throw settingsError(`Unsupported laboratory setting: ${unknownFields[0]}.`);
  }

  booleanFields.forEach((field) => {
    if (value[field] !== undefined && typeof value[field] !== 'boolean') {
      throw settingsError(`${field} must be true or false.`);
    }
  });

  Object.entries(textLimits).forEach(([field, limit]) => {
    if (value[field] !== undefined && (typeof value[field] !== 'string' || value[field].length > limit)) {
      throw settingsError(`${field} must be text no longer than ${limit} characters.`);
    }
  });

  if (value.defaultReportPeriod !== undefined && !reportPeriods.has(value.defaultReportPeriod)) {
    throw settingsError('Choose a supported default report period.');
  }
  if (value.registerTypography !== undefined && !registerTypographies.has(value.registerTypography)) {
    throw settingsError('Choose a supported register typography.');
  }
  if (value.referenceRangeNotes !== undefined) {
    const notes = value.referenceRangeNotes;
    if (!notes || typeof notes !== 'object' || Array.isArray(notes)) {
      throw settingsError('Reference range notes must be grouped by laboratory section.');
    }
    const unknownSections = Object.keys(notes).filter((section) => !referenceSections.includes(section));
    if (unknownSections.length) {
      throw settingsError(`Unsupported reference range section: ${unknownSections[0]}.`);
    }
    Object.entries(notes).forEach(([section, note]) => {
      if (typeof note !== 'string' || note.length > 1000) {
        throw settingsError(`The ${section} reference note must be text no longer than 1,000 characters.`);
      }
    });
  }

  return normalizeLaboratorySettings(value);
};

export const getPersistedLaboratorySettings = async (database) => {
  const row = await database.laboratoryRoomSettings.findUnique({ where: { id: 1 } });
  return normalizeLaboratorySettings(row?.settings);
};

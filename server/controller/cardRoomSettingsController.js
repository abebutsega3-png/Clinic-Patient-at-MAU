import prisma from '../db/db.js';

const defaultSettings = {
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

const reportPreferenceKeys = [
  'defaultReportPeriod',
  'defaultReportExportFormat',
  'includeNewRegistrations',
  'includeReturningVisits',
  'reportExportPdfEnabled',
  'reportExportCsvEnabled',
  'enableRealtimeSync',
  'compactTableMode',
  'enablePendingFolderReturnAlerts',
  'delayedFolderAlertHours',
  'enableIncomingFolderNotifications',
  'notifyExamIncomingFolders',
  'notifyEmergencyIncomingFolders',
  'incomingFolderReceiptMode',
  'clinicHeaderTitle',
  'unitDisplayName',
  'individualFolderFormLabel',
  'patientCardFormLabel',
  'printLayoutMode',
];

const trim = (value, limit) => (typeof value === 'string' ? value.trim().slice(0, limit) : '');

const toApiSettings = (row) => {
  const mappedSettings = {
    mrnPrefix: row.mrn_prefix,
    examQueuePrefix: row.exam_queue_prefix,
    emergencyQueuePrefix: row.emergency_queue_prefix,
    resetQueueDaily: row.reset_queue_daily,
    defaultRoutingRoom: row.default_routing_room,
    requireDxBeforeArchive: row.require_dx_before_archive,
    enforceUppercaseHmisDx: row.enforce_uppercase_hmis_dx,
    clinicHeaderTitle: row.clinic_header_title,
    unitDisplayName: row.unit_display_name,
    individualFolderFormLabel: row.individual_folder_form_label,
    patientCardFormLabel: row.patient_card_form_label,
    printLayoutMode: row.print_layout_mode,
    enableRealtimeSync: row.enable_realtime_sync,
    delayedFolderAlertHours: row.delayed_folder_alert_hours,
    enablePendingFolderReturnAlerts: row.enable_pending_folder_return_alerts,
    compactTableMode: row.compact_table_mode,
    notifyExamIncomingFolders: row.notify_exam_incoming_folders,
    notifyEmergencyIncomingFolders: row.notify_emergency_incoming_folders,
    enableIncomingFolderNotifications: row.enable_incoming_folder_notifications,
    incomingFolderReceiptMode: row.incoming_folder_receipt_mode,
    includeNewRegistrations: row.include_new_registrations,
    includeReturningVisits: row.include_returning_visits,
    reportExportPdfEnabled: row.report_export_pdf_enabled,
    reportExportCsvEnabled: row.report_export_csv_enabled,
    defaultReportPeriod: row.default_report_period,
    defaultReportExportFormat: row.default_report_export_format,
  };
  return {
    ...defaultSettings,
    ...Object.fromEntries(Object.entries(mappedSettings).filter(([, value]) => value !== undefined)),
    id: Number(row.id),
    updatedBy: row.updated_by || '',
    updatedAt: row.updated_at,
  };
};

const ensureSettingsRow = async () => {
  await prisma.$executeRaw`
    INSERT INTO "card_room_settings" ("id")
    VALUES (1)
    ON CONFLICT ("id") DO NOTHING
  `;
  const rows = await prisma.$queryRaw`
    SELECT *
    FROM "card_room_settings"
    WHERE "id" = 1
  `;
  if (!rows[0]) throw new Error('Card Room settings row could not be initialized.');
  return rows[0];
};

export const loadCardRoomSettings = async () => toApiSettings(await ensureSettingsRow());

export const getDefaultCardRoomReportPreferences = () => Object.fromEntries(
  reportPreferenceKeys.map((key) => [key, defaultSettings[key]])
);

export const loadCardRoomReportPreferences = async () => {
  const settings = await loadCardRoomSettings();
  return Object.fromEntries(reportPreferenceKeys.map((key) => [key, settings[key]]));
};

const validateSettings = (input) => {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return 'Provide a complete Card Room settings object.';
  }

  const prefixes = [
    ['mrnPrefix', 30, 'MRN prefix'],
    ['examQueuePrefix', 20, 'Examination Room queue prefix'],
    ['emergencyQueuePrefix', 20, 'Emergency Room queue prefix'],
  ];
  for (const [field, maxLength, label] of prefixes) {
    const rawValue = input[field];
    if (typeof rawValue !== 'string') {
      return `${label} is required and must contain only letters, numbers, dots, underscores, or hyphens (maximum ${maxLength} characters).`;
    }
    const value = rawValue.trim();
    if (!value || value.length > maxLength || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(value)) {
      return `${label} is required and must contain only letters, numbers, dots, underscores, or hyphens (maximum ${maxLength} characters).`;
    }
  }

  if (
    typeof input.clinicHeaderTitle !== 'string'
    || !input.clinicHeaderTitle.trim()
    || input.clinicHeaderTitle.trim().length > 180
  ) return 'Clinic / campus print header is required and must be 180 characters or fewer.';
  if (
    typeof input.unitDisplayName !== 'string'
    || !input.unitDisplayName.trim()
    || input.unitDisplayName.trim().length > 80
  ) return 'Unit display name is required and must be 80 characters or fewer.';
  if (
    typeof input.individualFolderFormLabel !== 'string'
    || !input.individualFolderFormLabel.trim()
    || input.individualFolderFormLabel.trim().length > 120
  ) return 'Individual Folder form label is required and must be 120 characters or fewer.';
  if (
    typeof input.patientCardFormLabel !== 'string'
    || !input.patientCardFormLabel.trim()
    || input.patientCardFormLabel.trim().length > 150
  ) return 'Patient Card form label is required and must be 150 characters or fewer.';
  if (!['Examination Room', 'Emergency Room'].includes(input.defaultRoutingRoom)) {
    return 'Choose Examination Room or Emergency Room as the default routing room.';
  }
  if (!['exam-er', 'exam-only'].includes(input.incomingFolderReceiptMode)) {
    return 'Choose Incoming (Exam & ER) or Incoming (Exam Only).';
  }
  if (!['combined', 'separate'].includes(input.printLayoutMode)) {
    return 'Choose a supported folder and card print layout.';
  }
  if (
    !Number.isInteger(input.delayedFolderAlertHours)
    || input.delayedFolderAlertHours < 1
    || input.delayedFolderAlertHours > 2147483647
  ) return 'Delayed folder alert threshold must be a whole number greater than or equal to 1.';
  if (!['today', 'week', 'month', 'three-months', 'six-months', 'year'].includes(input.defaultReportPeriod)) {
    return 'Choose a supported default Card Room Report period.';
  }
  if (!['csv', 'print'].includes(input.defaultReportExportFormat)) {
    return 'Choose CSV or Print as the default Card Room Report export format.';
  }

  const booleanFields = [
    'resetQueueDaily',
    'requireDxBeforeArchive',
    'enforceUppercaseHmisDx',
    'enableRealtimeSync',
    'compactTableMode',
    'enablePendingFolderReturnAlerts',
    'notifyExamIncomingFolders',
    'notifyEmergencyIncomingFolders',
    'enableIncomingFolderNotifications',
    'includeNewRegistrations',
    'includeReturningVisits',
    'reportExportPdfEnabled',
    'reportExportCsvEnabled',
  ];
  if (booleanFields.some((field) => typeof input[field] !== 'boolean')) {
    return 'All Card Room rule toggles must be enabled or disabled.';
  }
  if (!input.includeNewRegistrations && !input.includeReturningVisits) {
    return 'Select at least one Card Room Report scope.';
  }
  if (!input.reportExportPdfEnabled && !input.reportExportCsvEnabled) {
    return 'Select at least one Card Room Report export option.';
  }
  if (input.requireDxBeforeArchive !== false) {
    return 'Incoming folder receipt must remain available without Main Dx or HMIS Dx.';
  }
  return '';
};

const persistSettings = async (settings, updatedBy) => {
  const rows = await prisma.$queryRaw`
    INSERT INTO "card_room_settings" (
      "id", "mrn_prefix", "exam_queue_prefix", "emergency_queue_prefix",
      "reset_queue_daily", "default_routing_room", "require_dx_before_archive",
      "enforce_uppercase_hmis_dx", "clinic_header_title", "unit_display_name",
      "individual_folder_form_label", "patient_card_form_label",
      "print_layout_mode", "enable_realtime_sync", "delayed_folder_alert_hours",
      "enable_pending_folder_return_alerts", "compact_table_mode",
      "notify_exam_incoming_folders", "notify_emergency_incoming_folders",
      "enable_incoming_folder_notifications", "incoming_folder_receipt_mode",
      "include_new_registrations", "include_returning_visits",
      "report_export_pdf_enabled", "report_export_csv_enabled",
      "default_report_period", "default_report_export_format", "updated_by", "updated_at"
    )
    VALUES (
      1, ${settings.mrnPrefix}, ${settings.examQueuePrefix}, ${settings.emergencyQueuePrefix},
      ${settings.resetQueueDaily}, ${settings.defaultRoutingRoom}, ${settings.requireDxBeforeArchive},
      ${settings.enforceUppercaseHmisDx}, ${settings.clinicHeaderTitle}, ${settings.unitDisplayName},
      ${settings.individualFolderFormLabel}, ${settings.patientCardFormLabel},
      ${settings.printLayoutMode}, ${settings.enableRealtimeSync}, ${settings.delayedFolderAlertHours},
      ${settings.enablePendingFolderReturnAlerts}, ${settings.compactTableMode},
      ${settings.notifyExamIncomingFolders}, ${settings.notifyEmergencyIncomingFolders},
      ${settings.enableIncomingFolderNotifications}, ${settings.incomingFolderReceiptMode},
      ${settings.includeNewRegistrations}, ${settings.includeReturningVisits},
      ${settings.reportExportPdfEnabled}, ${settings.reportExportCsvEnabled},
      ${settings.defaultReportPeriod}, ${settings.defaultReportExportFormat}, ${updatedBy}, NOW()
    )
    ON CONFLICT ("id") DO UPDATE SET
      "mrn_prefix" = EXCLUDED."mrn_prefix",
      "exam_queue_prefix" = EXCLUDED."exam_queue_prefix",
      "emergency_queue_prefix" = EXCLUDED."emergency_queue_prefix",
      "reset_queue_daily" = EXCLUDED."reset_queue_daily",
      "default_routing_room" = EXCLUDED."default_routing_room",
      "require_dx_before_archive" = EXCLUDED."require_dx_before_archive",
      "enforce_uppercase_hmis_dx" = EXCLUDED."enforce_uppercase_hmis_dx",
      "clinic_header_title" = EXCLUDED."clinic_header_title",
      "unit_display_name" = EXCLUDED."unit_display_name",
      "individual_folder_form_label" = EXCLUDED."individual_folder_form_label",
      "patient_card_form_label" = EXCLUDED."patient_card_form_label",
      "print_layout_mode" = EXCLUDED."print_layout_mode",
      "enable_realtime_sync" = EXCLUDED."enable_realtime_sync",
      "delayed_folder_alert_hours" = EXCLUDED."delayed_folder_alert_hours",
      "enable_pending_folder_return_alerts" = EXCLUDED."enable_pending_folder_return_alerts",
      "compact_table_mode" = EXCLUDED."compact_table_mode",
      "notify_exam_incoming_folders" = EXCLUDED."notify_exam_incoming_folders",
      "notify_emergency_incoming_folders" = EXCLUDED."notify_emergency_incoming_folders",
      "enable_incoming_folder_notifications" = EXCLUDED."enable_incoming_folder_notifications",
      "incoming_folder_receipt_mode" = EXCLUDED."incoming_folder_receipt_mode",
      "include_new_registrations" = EXCLUDED."include_new_registrations",
      "include_returning_visits" = EXCLUDED."include_returning_visits",
      "report_export_pdf_enabled" = EXCLUDED."report_export_pdf_enabled",
      "report_export_csv_enabled" = EXCLUDED."report_export_csv_enabled",
      "default_report_period" = EXCLUDED."default_report_period",
      "default_report_export_format" = EXCLUDED."default_report_export_format",
      "updated_by" = EXCLUDED."updated_by",
      "updated_at" = NOW()
    RETURNING *
  `;
  if (!rows[0]) throw new Error('Card Room settings were not saved.');
  return rows[0];
};

const getUpdatedBy = (user) =>
  trim(user?.staffName || user?.fullName || user?.name || user?.username || user?.email, 120)
  || 'Card Room Staff';

const emitSettingsUpdated = (req, row) => {
  req.app?.get?.('io')?.emit('settings:updated', {
    updatedAt: row.updated_at,
  });
};

export const getCardRoomSettings = async (req, res) => {
  try {
    const settings = await loadCardRoomSettings();
    return res.status(200).json({ success: true, data: settings });
  } catch (error) {
    console.error('Failed to load Card Room settings:', error);
    return res.status(500).json({ success: false, message: 'Unable to load Card Room settings.' });
  }
};

export const updateCardRoomSettings = async (req, res) => {
  const validationMessage = validateSettings(req.body);
  if (validationMessage) {
    return res.status(400).json({ success: false, message: validationMessage });
  }

  const settings = {
    mrnPrefix: req.body.mrnPrefix.trim(),
    examQueuePrefix: req.body.examQueuePrefix.trim(),
    emergencyQueuePrefix: req.body.emergencyQueuePrefix.trim(),
    resetQueueDaily: req.body.resetQueueDaily,
    defaultRoutingRoom: req.body.defaultRoutingRoom,
    requireDxBeforeArchive: req.body.requireDxBeforeArchive,
    enforceUppercaseHmisDx: req.body.enforceUppercaseHmisDx,
    clinicHeaderTitle: req.body.clinicHeaderTitle.trim(),
    unitDisplayName: req.body.unitDisplayName.trim(),
    individualFolderFormLabel: req.body.individualFolderFormLabel.trim(),
    patientCardFormLabel: req.body.patientCardFormLabel.trim(),
    printLayoutMode: req.body.printLayoutMode,
    enableRealtimeSync: req.body.enableRealtimeSync,
    delayedFolderAlertHours: req.body.delayedFolderAlertHours,
    enablePendingFolderReturnAlerts: req.body.enablePendingFolderReturnAlerts,
    compactTableMode: req.body.compactTableMode,
    notifyExamIncomingFolders: req.body.notifyExamIncomingFolders,
    notifyEmergencyIncomingFolders: req.body.notifyEmergencyIncomingFolders,
    enableIncomingFolderNotifications: req.body.enableIncomingFolderNotifications,
    incomingFolderReceiptMode: req.body.incomingFolderReceiptMode,
    includeNewRegistrations: req.body.includeNewRegistrations,
    includeReturningVisits: req.body.includeReturningVisits,
    reportExportPdfEnabled: req.body.reportExportPdfEnabled,
    reportExportCsvEnabled: req.body.reportExportCsvEnabled,
    defaultReportPeriod: req.body.defaultReportPeriod,
    defaultReportExportFormat: req.body.defaultReportExportFormat,
  };

  try {
    const row = await persistSettings(settings, getUpdatedBy(req.user));
    emitSettingsUpdated(req, row);
    return res.status(200).json({
      success: true,
      data: toApiSettings(row),
      message: 'Card Room settings saved.',
    });
  } catch (error) {
    console.error('Failed to save Card Room settings:', error);
    return res.status(500).json({ success: false, message: 'Unable to save Card Room settings.' });
  }
};

export const resetCardRoomSettingsToDefault = async (req, res) => {
  try {
    const row = await persistSettings(defaultSettings, getUpdatedBy(req.user));
    emitSettingsUpdated(req, row);
    return res.status(200).json({
      success: true,
      data: toApiSettings(row),
      message: 'Card Room settings restored to recommended defaults.',
    });
  } catch (error) {
    console.error('Failed to reset Card Room settings:', error);
    return res.status(500).json({ success: false, message: 'Unable to reset Card Room settings.' });
  }
};

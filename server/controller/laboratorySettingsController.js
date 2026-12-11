import prisma from '../db/db.js';
import {
  DEFAULT_LABORATORY_SETTINGS,
  getPersistedLaboratorySettings,
  normalizeLaboratorySettings,
  validateLaboratorySettings,
} from '../services/laboratorySettings.js';

const sendSettingsError = (res, error, fallbackMessage) => {
  if (error?.statusCode) {
    return res.status(error.statusCode).json({ success: false, message: error.message });
  }
  console.error(fallbackMessage, error);
  return res.status(500).json({ success: false, message: fallbackMessage });
};

export const getLaboratorySettings = async (_req, res) => {
  try {
    const settings = await getPersistedLaboratorySettings(prisma);
    return res.status(200).json({ success: true, data: settings });
  } catch (error) {
    return sendSettingsError(res, error, 'Unable to load laboratory settings.');
  }
};

export const saveLaboratorySettings = async (req, res) => {
  try {
    const incoming = req.body?.settings ?? req.body;
    if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) {
      const error = new Error('Provide laboratory settings.');
      error.statusCode = 400;
      throw error;
    }

    const current = await getPersistedLaboratorySettings(prisma);
    const merged = {
      ...current,
      ...incoming,
      referenceRangeNotes: {
        ...current.referenceRangeNotes,
        ...(incoming.referenceRangeNotes || {}),
      },
    };
    const settings = validateLaboratorySettings(merged);
    const updatedBy = String(req.user?.name || req.user?.username || req.user?.id || '')
      .trim()
      .slice(0, 120) || null;

    await prisma.laboratoryRoomSettings.upsert({
      where: { id: 1 },
      create: {
        id: 1,
        settings,
        updatedBy,
      },
      update: {
        settings,
        updatedBy,
      },
    });

    return res.status(200).json({
      success: true,
      message: 'Laboratory settings saved.',
      data: normalizeLaboratorySettings(settings || DEFAULT_LABORATORY_SETTINGS),
    });
  } catch (error) {
    return sendSettingsError(res, error, 'Unable to save laboratory settings.');
  }
};

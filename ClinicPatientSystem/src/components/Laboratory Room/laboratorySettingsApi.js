import {
  normalizeLaboratorySettings,
  readLaboratorySettings,
  writeLaboratorySettings,
} from './laboratorySettingsStorage.js';

const settingsUrl = '/api/laboratory/settings';

const requestSettings = async (token, method, settings) => {
  const response = await fetch(settingsUrl, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(settings ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(settings ? { body: JSON.stringify({ settings }) } : {}),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.success) {
    throw new Error(result?.message || `Settings request failed (${response.status}).`);
  }
  return normalizeLaboratorySettings(result.data);
};

export const loadLaboratorySettings = async (token) => {
  try {
    const settings = await requestSettings(token, 'GET');
    let warning = '';
    try {
      writeLaboratorySettings(settings);
    } catch (error) {
      warning = `Settings loaded from the server, but this browser cache could not be updated: ${error.message}`;
    }
    return { settings, source: 'server', warning };
  } catch (error) {
    return {
      settings: readLaboratorySettings(),
      source: 'local',
      warning: `Using this browser's saved settings because server settings could not be loaded: ${error.message}`,
    };
  }
};

export const saveLaboratorySettings = async (token, value) => {
  const settings = normalizeLaboratorySettings(value);
  let localError = null;
  try {
    writeLaboratorySettings(settings);
  } catch (error) {
    localError = error;
  }

  try {
    const savedSettings = await requestSettings(token, 'PUT', settings);
    let warning = '';
    try {
      writeLaboratorySettings(savedSettings);
    } catch (error) {
      warning = `Saved on the server, but the browser fallback could not be updated: ${error.message}`;
    }
    return { settings: savedSettings, source: 'server', warning };
  } catch (serverError) {
    if (!localError) {
      return {
        settings,
        source: 'local',
        warning: `Saved in this browser only because server persistence failed: ${serverError.message}`,
      };
    }
    throw new Error(`Could not save laboratory settings on the server or in this browser. ${serverError.message}`);
  }
};

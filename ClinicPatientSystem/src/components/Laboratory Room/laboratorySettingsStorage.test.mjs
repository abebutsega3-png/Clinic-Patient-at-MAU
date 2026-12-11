import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_LABORATORY_SETTINGS,
  LABORATORY_SETTINGS_STORAGE_KEY,
  readLaboratorySettings,
  writeLaboratorySettings,
} from './laboratorySettingsStorage.js';

class MemoryStorage {
  values = new Map();

  getItem(key) {
    return this.values.get(key) ?? null;
  }

  setItem(key, value) {
    this.values.set(key, String(value));
  }
}

test('missing, malformed, and incompatible saved settings use safe defaults', () => {
  const storage = new MemoryStorage();
  assert.deepEqual(readLaboratorySettings(storage), DEFAULT_LABORATORY_SETTINGS);

  storage.setItem(LABORATORY_SETTINGS_STORAGE_KEY, '{bad json');
  assert.deepEqual(readLaboratorySettings(storage), DEFAULT_LABORATORY_SETTINGS);

  storage.setItem(LABORATORY_SETTINGS_STORAGE_KEY, JSON.stringify({
    defaultTestedBy: 42,
    defaultReportPeriod: 'Forever',
    registerTypography: ['invalid'],
  }));
  assert.deepEqual(readLaboratorySettings(storage), DEFAULT_LABORATORY_SETTINGS);
});

test('settings save only under the laboratory settings namespace', () => {
  const storage = new MemoryStorage();
  storage.setItem('labRequests', JSON.stringify([{ id: 'existing-request' }]));

  const saved = writeLaboratorySettings({
    ...DEFAULT_LABORATORY_SETTINGS,
    defaultTestedBy: 'Laboratory Technician',
    defaultReportPeriod: 'Today',
    unrelatedWorkflowField: 'must not be saved',
  }, storage);

  assert.equal(saved.defaultTestedBy, 'Laboratory Technician');
  assert.equal(storage.getItem('labRequests'), JSON.stringify([{ id: 'existing-request' }]));
  assert.deepEqual([...storage.values.keys()], ['labRequests', LABORATORY_SETTINGS_STORAGE_KEY]);
  assert.equal(
    Object.hasOwn(JSON.parse(storage.getItem(LABORATORY_SETTINGS_STORAGE_KEY)), 'unrelatedWorkflowField'),
    false,
  );
});

test('storage read errors fall back, while storage write errors remain explicit', () => {
  const brokenStorage = {
    getItem() {
      throw new Error('read failed');
    },
    setItem() {
      throw new Error('write failed');
    },
  };

  assert.deepEqual(readLaboratorySettings(brokenStorage), DEFAULT_LABORATORY_SETTINGS);
  assert.throws(
    () => writeLaboratorySettings(DEFAULT_LABORATORY_SETTINGS, brokenStorage),
    /write failed/,
  );
});

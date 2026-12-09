import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  EXPEDITION_COLUMNS_LEGACY_STORAGE,
  EXPEDITION_DISPLAY_STORAGE,
  TASK_DISPLAY_STORAGE,
  defaultExpeditionDisplayPreferences,
  parseExpeditionDisplayPreferences,
  parseTaskDisplayPreferences,
  readExpeditionDisplayPreferences,
  readTaskDisplayPreferences,
  writeExpeditionDisplayPreferences,
  writeTaskDisplayPreferences,
} from './list-display-preferences';

const allowed = ['title', 'origin', 'priority', 'stage', 'open'] as const;

function installMemoryStorage() {
  const store = new Map<string, string>();
  const localStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => { store.set(key, String(value)); },
    removeItem: (key: string) => { store.delete(key); },
    clear: () => { store.clear(); },
  };
  vi.stubGlobal('window', { localStorage });
  return localStorage;
}

beforeEach(() => {
  installMemoryStorage();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('parseExpeditionDisplayPreferences', () => {
  it('keeps compact density and standard width by default', () => {
    expect(parseExpeditionDisplayPreferences(null, allowed)).toEqual(defaultExpeditionDisplayPreferences());
  });

  it('accepts the current local shape and drops unknown columns', () => {
    expect(parseExpeditionDisplayPreferences({
      columns: { origin: false, mystery: true, title: false },
      density: 'comfortable',
      width: 'wide',
      filters: { q: 'should-not-persist' },
    }, allowed)).toEqual({
      columns: { origin: false, title: false },
      density: 'comfortable',
      width: 'wide',
    });
  });

  it('migrates the legacy column-only payload', () => {
    expect(parseExpeditionDisplayPreferences({ origin: false, pending: true }, allowed)).toEqual({
      columns: { origin: false },
      density: 'compact',
      width: 'standard',
    });
  });

  it('ignores invalid density and width values', () => {
    expect(parseExpeditionDisplayPreferences({
      columns: { stage: false },
      density: 'dense',
      width: 'full',
    }, allowed)).toEqual({
      columns: { stage: false },
      density: 'compact',
      width: 'standard',
    });
  });
});

describe('parseTaskDisplayPreferences', () => {
  it('defaults to standard width and accepts wide', () => {
    expect(parseTaskDisplayPreferences(null)).toEqual({ width: 'standard' });
    expect(parseTaskDisplayPreferences({ width: 'wide' })).toEqual({ width: 'wide' });
    expect(parseTaskDisplayPreferences({ width: 'full', density: 'comfortable' })).toEqual({ width: 'standard' });
  });
});

describe('localStorage read/write', () => {
  it('restores expedition prefs from the current key', () => {
    writeExpeditionDisplayPreferences({
      columns: { origin: false },
      density: 'comfortable',
      width: 'wide',
    });
    expect(JSON.parse(window.localStorage.getItem(EXPEDITION_DISPLAY_STORAGE)!)).toMatchObject({
      density: 'comfortable',
      width: 'wide',
    });
    expect(readExpeditionDisplayPreferences(allowed)).toEqual({
      columns: { origin: false },
      density: 'comfortable',
      width: 'wide',
    });
  });

  it('falls back to the legacy expedition columns key', () => {
    window.localStorage.setItem(EXPEDITION_COLUMNS_LEGACY_STORAGE, JSON.stringify({ origin: false }));
    expect(readExpeditionDisplayPreferences(allowed)).toEqual({
      columns: { origin: false },
      density: 'compact',
      width: 'standard',
    });
  });

  it('keeps task width local and does not invent filter storage', () => {
    writeTaskDisplayPreferences({ width: 'wide' });
    expect(window.localStorage.getItem(TASK_DISPLAY_STORAGE)).toBe(JSON.stringify({ width: 'wide' }));
    expect(readTaskDisplayPreferences()).toEqual({ width: 'wide' });
    expect(window.localStorage.getItem('law.task-filters')).toBeNull();
  });
});

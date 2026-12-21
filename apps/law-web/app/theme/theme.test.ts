import { describe, expect, it } from 'vitest';
import { resolveTheme, themeBootScript, THEME_STORAGE_KEY } from './theme';

describe('theme', () => {
  it('follows the system only when the choice is system', () => {
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
  });

  it('marks the document before paint from the stored choice, and falls back to light (the default) when there is no choice or storage fails', () => {
    const run = (stored: string | null | Error, systemDark: boolean) => {
      const dataset: Record<string, string> = {};
      const localStorage = { getItem: (key: string) => { if (stored instanceof Error) throw stored; return key === THEME_STORAGE_KEY ? stored : null; } };
      const window = { matchMedia: () => ({ matches: systemDark }) };
      new Function('localStorage', 'window', 'matchMedia', 'document', themeBootScript)(localStorage, window, window.matchMedia, { documentElement: { dataset } });
      return dataset;
    };
    expect(run('dark', false)).toEqual({ lawTheme: 'dark', fsTheme: 'dark', themeChoice: 'dark' });
    expect(run(null, true)).toEqual({ lawTheme: 'light', fsTheme: 'light', themeChoice: 'light' });
    expect(run('system', true)).toEqual({ lawTheme: 'dark', fsTheme: 'dark', themeChoice: 'system' });
    expect(run('light', true)).toMatchObject({ lawTheme: 'light', themeChoice: 'light' });
    expect(run('rosa', true)).toMatchObject({ lawTheme: 'light', themeChoice: 'light' });
    expect(run(new Error('blocked'), true)).toMatchObject({ lawTheme: 'light', themeChoice: 'light' });
  });

  it('keeps following the system and the other tabs after the first paint', () => {
    const dataset: Record<string, string> = {};
    const media = { matches: false, change: () => {}, addEventListener: (_: string, fn: () => void) => { media.change = fn; } };
    let storage: (event: { key: string }) => void = () => {};
    let stored = 'system';
    const window = { matchMedia: () => media, addEventListener: (_: string, fn: typeof storage) => { storage = fn; } };
    new Function('localStorage', 'window', 'matchMedia', 'document', themeBootScript)({ getItem: () => stored }, window, window.matchMedia, { documentElement: { dataset } });
    expect(dataset.lawTheme).toBe('light');
    media.matches = true;
    media.change();
    expect(dataset.lawTheme).toBe('dark');
    stored = 'light';
    storage({ key: 'outra-chave' });
    expect(dataset.lawTheme).toBe('dark');
    storage({ key: THEME_STORAGE_KEY });
    expect(dataset).toMatchObject({ lawTheme: 'light', themeChoice: 'light' });
  });
});

import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SETTINGS, GAME_SPEEDS, SETTINGS_KEY, SETTINGS_VERSION, type SettingsStore, loadSettings, saveSettings,
} from '../src/settings';

/** A Storage-shaped map, so the tests run in node. */
function memory(initial: Record<string, string> = {}): SettingsStore & { data: Record<string, string> } {
  const data = { ...initial };
  return {
    data,
    getItem: (k) => (k in data ? data[k]! : null),
    setItem: (k, v) => { data[k] = v; },
  };
}

describe('settings', () => {
  it('saves master volume, mute and game speed under one versioned key, and loads them back', () => {
    const store = memory();
    saveSettings({ volume: 0.35, muted: true, gameSpeed: 2 }, store);
    expect(Object.keys(store.data)).toEqual([SETTINGS_KEY]);
    expect(JSON.parse(store.data[SETTINGS_KEY]!)).toEqual({ version: SETTINGS_VERSION, volume: 0.35, muted: true, gameSpeed: 2 });
    expect(loadSettings(store)).toEqual({ volume: 0.35, muted: true, gameSpeed: 2 });
  });

  it('falls back to the defaults on missing, corrupt or unknown data', () => {
    expect(loadSettings(memory())).toEqual(DEFAULT_SETTINGS);
    expect(loadSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(loadSettings(memory({ [SETTINGS_KEY]: '{not json' }))).toEqual(DEFAULT_SETTINGS);
    expect(loadSettings(memory({ [SETTINGS_KEY]: '"text"' }))).toEqual(DEFAULT_SETTINGS);
    expect(loadSettings(memory({ [SETTINGS_KEY]: JSON.stringify({ version: 99, volume: 0.1 }) }))).toEqual(DEFAULT_SETTINGS);
    // Values out of range or of the wrong type are mended one by one.
    const odd = { version: SETTINGS_VERSION, volume: 7, muted: 'yes', gameSpeed: 3 };
    expect(loadSettings(memory({ [SETTINGS_KEY]: JSON.stringify(odd) }))).toEqual({ volume: 1, muted: false, gameSpeed: 1 });
    // A storage that throws (private mode, blocked cookies) is no worse than none.
    const broken: SettingsStore = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); } };
    expect(loadSettings(broken)).toEqual(DEFAULT_SETTINGS);
    expect(() => saveSettings(DEFAULT_SETTINGS, broken)).not.toThrow();
  });

  it('offers the four game speeds', () => {
    expect(GAME_SPEEDS).toEqual([0.5, 1, 2, 4]);
    expect(DEFAULT_SETTINGS.gameSpeed).toBe(1);
  });
});

// The player's settings (Godot Settings.cs): master volume, mute and game speed. They are kept in the browser's
// localStorage under one key, as versioned JSON. Missing, corrupt or unknown data falls back to the defaults, value by
// value, and a storage that refuses (private browsing) is treated as none.

/** The game speeds the Settings panel offers. Pacing, the dice and playback all scale by it. */
export const GAME_SPEEDS = [0.5, 1, 2, 4] as const;

export type Settings = {
  /** 0..1, applied to every sound. */
  readonly volume: number;
  readonly muted: boolean;
  /** One of GAME_SPEEDS. */
  readonly gameSpeed: number;
};

/** Settings.cs defaults: volume 0.8, speed 1. */
export const DEFAULT_SETTINGS: Settings = { volume: 0.8, muted: false, gameSpeed: 1 };

export const SETTINGS_KEY = 'shackle.settings';
export const SETTINGS_VERSION = 1;

/** The part of `Storage` the settings use (tests pass a map). */
export type SettingsStore = Pick<Storage, 'getItem' | 'setItem'>;

/** The browser's localStorage, or null where it can't be reached. */
export function browserStore(): SettingsStore | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function loadSettings(store: SettingsStore | null = browserStore()): Settings {
  let raw: string | null = null;
  try {
    raw = store?.getItem(SETTINGS_KEY) ?? null;
  } catch {
    return DEFAULT_SETTINGS;
  }
  if (raw === null) return DEFAULT_SETTINGS;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return DEFAULT_SETTINGS;
  }
  if (typeof data !== 'object' || data === null) return DEFAULT_SETTINGS;
  const d = data as Record<string, unknown>;
  if (d.version !== SETTINGS_VERSION) return DEFAULT_SETTINGS;
  const volume = typeof d.volume === 'number' && Number.isFinite(d.volume)
    ? Math.min(1, Math.max(0, d.volume)) : DEFAULT_SETTINGS.volume;
  const muted = typeof d.muted === 'boolean' ? d.muted : DEFAULT_SETTINGS.muted;
  const gameSpeed = (GAME_SPEEDS as readonly unknown[]).includes(d.gameSpeed) ? (d.gameSpeed as number) : DEFAULT_SETTINGS.gameSpeed;
  return { volume, muted, gameSpeed };
}

export function saveSettings(settings: Settings, store: SettingsStore | null = browserStore()): void {
  try {
    store?.setItem(SETTINGS_KEY, JSON.stringify({ version: SETTINGS_VERSION, ...settings }));
  } catch {
    // Full or refused: the settings still hold for this visit.
  }
}

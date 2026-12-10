import { restoreGame } from './game.js';

export const GAME_KEY = 'nem:game:v1';
export const AUTH_KEY = 'nem:auth:v1';
export const SETTINGS_KEY = 'nem:settings:v1';
export const DEFAULT_SETTINGS = Object.freeze({ wake: false, theme: 'original' });

const THEMES = new Set(['original', 'dnd', 'dark', 'pastel']);

// Resolve localStorage inside each call because accessing it can throw.
export const browserStorage = {
  getItem: (key) => localStorage.getItem(key),
  setItem: (key, value) => localStorage.setItem(key, value),
  removeItem: (key) => localStorage.removeItem(key),
};

function storageError(code, cause) {
  return Object.assign(new Error(code, { cause }), { code });
}

export function saveGame(storage, current, game, { reset = false } = {}) {
  let latest;
  try {
    latest = storage.getItem(GAME_KEY);
  } catch (cause) {
    // Only a directly confirmed reset of an already unreadable record may attempt a blind write.
    if (!reset || current.raw !== undefined) throw storageError('read', cause);
  }
  if (latest !== current.raw) throw storageError('conflict');

  const raw = JSON.stringify(game.record);
  try {
    storage.setItem(GAME_KEY, raw);
  } catch (cause) {
    const quota = cause?.name === 'QuotaExceededError' || cause?.name === 'NS_ERROR_DOM_QUOTA_REACHED';
    throw storageError(quota ? 'quota' : 'write', cause);
  }
  return { raw, game, error: null };
}

export function loadGame(storage, createGame) {
  let raw;
  try {
    raw = storage.getItem(GAME_KEY);
  } catch (cause) {
    return { raw, game: null, error: storageError('read', cause) };
  }

  if (raw === null) {
    try {
      return saveGame(storage, { raw }, createGame());
    } catch (error) {
      return { raw, game: null, error };
    }
  }
  try {
    return { raw, game: restoreGame(JSON.parse(raw)), error: null };
  } catch (cause) {
    return { raw, game: null, error: storageError('corrupt', cause) };
  }
}

function normalizeSettings(settings) {
  return {
    wake: settings?.wake === true,
    theme: THEMES.has(settings?.theme) ? settings.theme : DEFAULT_SETTINGS.theme,
  };
}

export function readSettings(storage) {
  const raw = storage.getItem(SETTINGS_KEY);
  if (raw === 'wake-on') return { ...DEFAULT_SETTINGS, wake: true };
  if (raw === null || raw === 'wake-off') return DEFAULT_SETTINGS;

  try {
    return normalizeSettings(JSON.parse(raw));
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(storage, changes) {
  const next = normalizeSettings({ ...readSettings(storage), ...changes });
  storage.setItem(SETTINGS_KEY, JSON.stringify(next));
  return next;
}

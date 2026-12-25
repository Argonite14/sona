import type { RepeatMode } from '../types';

const KEYS = {
  favorites: 'sona:favorites',
  hiddenDemos: 'sona:hidden-demos',
  recent: 'sona:recent',
  player: 'sona:player',
} as const;

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage can be unavailable (private mode) — the app still works in memory.
  }
}

export function loadFavorites(): string[] {
  const value = readJson<unknown>(KEYS.favorites, []);
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

export function saveFavorites(ids: string[]): void {
  writeJson(KEYS.favorites, ids);
}

export function loadHiddenDemoIds(): string[] {
  const value = readJson<unknown>(KEYS.hiddenDemos, []);
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

export function saveHiddenDemoIds(ids: string[]): void {
  writeJson(KEYS.hiddenDemos, ids);
}

export function loadRecentIds(): string[] {
  const value = readJson<unknown>(KEYS.recent, []);
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

export function saveRecentIds(ids: string[]): void {
  writeJson(KEYS.recent, ids);
}

export interface PersistedPlayerState {
  trackId: string | null;
  time: number;
  volume: number;
  muted: boolean;
  shuffle: boolean;
  repeat: RepeatMode;
  queue: string[];
  queueIndex: number;
  baseQueue: string[];
}

const REPEAT_MODES: RepeatMode[] = ['off', 'all', 'one'];

export function loadPlayerState(): Partial<PersistedPlayerState> | null {
  const raw = readJson<Partial<PersistedPlayerState> | null>(KEYS.player, null);
  if (!raw || typeof raw !== 'object') return null;
  return {
    trackId: typeof raw.trackId === 'string' ? raw.trackId : null,
    time: typeof raw.time === 'number' && Number.isFinite(raw.time) ? Math.max(0, raw.time) : 0,
    volume: typeof raw.volume === 'number' && Number.isFinite(raw.volume) ? Math.min(1, Math.max(0, raw.volume)) : 0.8,
    muted: Boolean(raw.muted),
    shuffle: Boolean(raw.shuffle),
    repeat: REPEAT_MODES.includes(raw.repeat as RepeatMode) ? (raw.repeat as RepeatMode) : 'off',
    queue: Array.isArray(raw.queue) ? raw.queue.filter((id): id is string => typeof id === 'string') : [],
    queueIndex: typeof raw.queueIndex === 'number' ? raw.queueIndex : 0,
    baseQueue: Array.isArray(raw.baseQueue) ? raw.baseQueue.filter((id): id is string => typeof id === 'string') : [],
  };
}

export function savePlayerState(state: PersistedPlayerState): void {
  writeJson(KEYS.player, state);
}

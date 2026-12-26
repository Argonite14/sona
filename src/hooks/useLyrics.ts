import { useCallback, useEffect, useRef, useState } from 'react';
import {
  lookupLrclib,
  lyricsCacheKey,
  type LyricsLookupInput,
  type LyricsPayload,
} from '../lib/lrclib';
import { DEMO_LYRICS, lyricsFromPayload, parseLrc, type LyricsLookup } from '../lib/lyrics';
import type { Track } from '../types';

/**
 * Loads lyrics for a track:
 *   1. Built-in synced lyrics for the sample songs.
 *   2. Lyrics embedded in an imported audio file.
 *   3. `/api/local-library/lyrics/:id` for folder tracks (sidecar .lrc → embedded tag → LRCLIB).
 *   4. `/api/lyrics` (LRCLIB via the local bridge) for imported and sample tracks.
 *   5. A direct LRCLIB lookup from the browser when the local bridge isn't there (GitHub Pages
 *      and other static hosts) or when the bridge couldn't reach LRCLIB.
 *
 * Results are cached in memory for the session (and direct LRCLIB answers in localStorage);
 * offline failures are not cached so Retry works.
 */

export type LyricsState = { status: 'idle' } | { status: 'loading' } | LyricsLookup;

const cache = new Map<string, LyricsLookup>();
const inflight = new Map<string, Promise<LyricsLookup>>();

// Direct (browser-side) LRCLIB answers are remembered across visits; the local bridge
// keeps its own disk cache, so only the browser fallback uses this store.
const BROWSER_CACHE_KEY = 'sona:lyrics';
const BROWSER_CACHE_LIMIT = 200;
const NOT_FOUND_TTL_MS = 7 * 24 * 60 * 60 * 1000;

interface BrowserCacheEntry {
  fetchedAt: number;
  payload: LyricsPayload;
}

type BrowserCache = Record<string, BrowserCacheEntry>;

function readBrowserCache(): BrowserCache {
  try {
    const raw = localStorage.getItem(BROWSER_CACHE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as BrowserCache;
  } catch {
    return {};
  }
}

function readBrowserCacheEntry(key: string): LyricsLookup | null {
  const entry = readBrowserCache()[key];
  if (!entry || typeof entry !== 'object' || !entry.payload) return null;
  // Never trust a stale miss or an offline result from an earlier visit.
  if (entry.payload.source === 'none') {
    if (entry.payload.reason !== 'not-found') return null;
    if (!(typeof entry.fetchedAt === 'number') || Date.now() - entry.fetchedAt > NOT_FOUND_TTL_MS) return null;
  }
  const result = lyricsFromPayload(entry.payload);
  return result.status === 'unavailable' && result.reason === 'offline' ? null : result;
}

function writeBrowserCache(key: string, payload: LyricsPayload): void {
  try {
    const store = readBrowserCache();
    store[key] = { fetchedAt: Date.now(), payload };
    const keys = Object.keys(store);
    if (keys.length > BROWSER_CACHE_LIMIT) {
      keys.sort((a, b) => (store[a]?.fetchedAt ?? 0) - (store[b]?.fetchedAt ?? 0));
      for (const old of keys.slice(0, keys.length - BROWSER_CACHE_LIMIT)) delete store[old];
    }
    localStorage.setItem(BROWSER_CACHE_KEY, JSON.stringify(store));
  } catch {
    /* storage full or unavailable — the in-memory cache still works */
  }
}

async function lookupInBrowser(input: LyricsLookupInput): Promise<LyricsLookup> {
  const key = lyricsCacheKey(input);
  const cached = readBrowserCacheEntry(key);
  if (cached) return cached;

  const payload = await lookupLrclib(input, { userAgent: false });
  // Only keep conclusive answers so a throttled or unreachable lookup can be retried.
  if (payload.source !== 'none' || payload.reason !== 'offline') {
    writeBrowserCache(key, payload);
  }
  return lyricsFromPayload(payload);
}

function apiBase(): string {
  return (import.meta.env.BASE_URL || '/').replace(/\/+$/, '');
}

async function fetchJson(url: string, signal: AbortSignal): Promise<unknown | null> {
  try {
    const response = await fetch(url, {
      signal,
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) return null;
    const contentType = response.headers.get('content-type') ?? '';
    if (!contentType.includes('application/json')) return null;
    return (await response.json()) as unknown;
  } catch {
    return null;
  }
}

async function lookupTrackLyrics(track: Track): Promise<LyricsLookup> {
  const demoLrc = DEMO_LYRICS[track.id];
  if (track.source === 'demo' && demoLrc) {
    const parsed = parseLrc(demoLrc);
    if (parsed.lines.some((line) => line.text)) {
      return { status: 'ready', lyrics: { ...parsed, source: 'demo', provider: null } };
    }
  }

  if (track.lyrics && track.lyrics.trim()) {
    const parsed = parseLrc(track.lyrics);
    if (parsed.lines.some((line) => line.text)) {
      return { status: 'ready', lyrics: { ...parsed, source: 'embedded', provider: null } };
    }
  }

  const base = apiBase();
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 20000);
  try {
    let local: LyricsLookup | null = null;
    if (track.source === 'folder') {
      const entryId = track.id.startsWith('folder:') ? track.id.slice('folder:'.length) : track.id;
      const data = await fetchJson(
        `${base}/api/local-library/lyrics/${encodeURIComponent(entryId)}`,
        controller.signal,
      );
      if (data !== null) local = lyricsFromPayload(data);
    } else {
      const params = new URLSearchParams({ title: track.title, artist: track.artist });
      if (track.album) params.set('album', track.album);
      if (track.duration > 0) params.set('duration', String(Math.round(track.duration)));
      const data = await fetchJson(`${base}/api/lyrics?${params.toString()}`, controller.signal);
      if (data !== null) local = lyricsFromPayload(data);
    }

    // The local bridge gave a definitive answer (lyrics, instrumental, or a real miss).
    if (local && !(local.status === 'unavailable' && local.reason === 'offline')) return local;

    // No bridge (static hosting) or the bridge couldn't reach LRCLIB: ask LRCLIB straight
    // from the browser. It is a separate network client, so it often succeeds anyway.
    return await lookupInBrowser({
      title: track.title,
      artist: track.artist,
      album: track.album,
      duration: track.duration,
    });
  } finally {
    window.clearTimeout(timer);
  }
}

function loadLyrics(track: Track, force: boolean): Promise<LyricsLookup> {
  if (!force) {
    const cached = cache.get(track.id);
    if (cached) return Promise.resolve(cached);
    const running = inflight.get(track.id);
    if (running) return running;
  }

  const promise = lookupTrackLyrics(track)
    .catch((): LyricsLookup => ({ status: 'unavailable', reason: 'offline' }))
    .then((result) => {
      const transient = result.status === 'unavailable' && result.reason === 'offline';
      if (!transient) cache.set(track.id, result);
      return result;
    })
    .finally(() => {
      if (inflight.get(track.id) === promise) inflight.delete(track.id);
    });

  inflight.set(track.id, promise);
  return promise;
}

interface LyricsEntry {
  trackId: string | null;
  state: LyricsState;
}

function initialEntry(track: Track | null, enabled: boolean): LyricsEntry {
  if (!enabled || !track) return { trackId: null, state: { status: 'idle' } };
  return { trackId: track.id, state: cache.get(track.id) ?? { status: 'loading' } };
}

export function useLyrics(track: Track | null, enabled: boolean): { state: LyricsState; retry: () => void } {
  const [entry, setEntry] = useState<LyricsEntry>(() => initialEntry(track, enabled));
  const [retryTick, setRetryTick] = useState(0);
  const lastTickRef = useRef(retryTick);

  useEffect(() => {
    if (!enabled || !track) {
      lastTickRef.current = retryTick;
      setEntry({ trackId: null, state: { status: 'idle' } });
      return;
    }

    const force = retryTick !== lastTickRef.current;
    lastTickRef.current = retryTick;

    if (!force) {
      const cached = cache.get(track.id);
      if (cached) {
        setEntry({ trackId: track.id, state: cached });
        return;
      }
    }

    let alive = true;
    setEntry({ trackId: track.id, state: { status: 'loading' } });
    void loadLyrics(track, force).then((result) => {
      if (alive) setEntry({ trackId: track.id, state: result });
    });
    return () => {
      alive = false;
    };
  }, [enabled, retryTick, track]);

  const retry = useCallback(() => setRetryTick((tick) => tick + 1), []);

  // Never show the previous track's lyrics while the new track is loading.
  if (!enabled || !track) return { state: { status: 'idle' }, retry };
  if (entry.trackId !== track.id) {
    return { state: cache.get(track.id) ?? { status: 'loading' }, retry };
  }
  return { state: entry.state, retry };
}

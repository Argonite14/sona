import { useCallback, useEffect, useRef, useState } from 'react';
import { DEMO_LYRICS, lyricsFromPayload, parseLrc, type LyricsLookup } from '../lib/lyrics';
import type { Track } from '../types';

/**
 * Loads lyrics for a track:
 *   1. Built-in synced lyrics for the sample songs.
 *   2. Lyrics embedded in an imported audio file.
 *   3. `/api/local-library/lyrics/:id` for folder tracks (sidecar .lrc → embedded tag → LRCLIB).
 *   4. `/api/lyrics` (LRCLIB) for anything else.
 *
 * Results are cached in memory for the session; offline failures are not cached so Retry works.
 */

export type LyricsState = { status: 'idle' } | { status: 'loading' } | LyricsLookup;

const cache = new Map<string, LyricsLookup>();
const inflight = new Map<string, Promise<LyricsLookup>>();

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
    if (track.source === 'folder') {
      const entryId = track.id.startsWith('folder:') ? track.id.slice('folder:'.length) : track.id;
      const data = await fetchJson(
        `${base}/api/local-library/lyrics/${encodeURIComponent(entryId)}`,
        controller.signal,
      );
      if (data === null) return { status: 'unavailable', reason: 'offline' };
      return lyricsFromPayload(data);
    }

    const params = new URLSearchParams({ title: track.title, artist: track.artist });
    if (track.album) params.set('album', track.album);
    if (track.duration > 0) params.set('duration', String(Math.round(track.duration)));
    const data = await fetchJson(`${base}/api/lyrics?${params.toString()}`, controller.signal);
    if (data === null) return { status: 'unavailable', reason: 'offline' };
    return lyricsFromPayload(data);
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

/**
 * Lyrics helpers for the local server:
 *   - reads embedded FLAC/ID3 lyrics and converts synced tags to LRC
 *   - looks up lyrics on LRCLIB by title / artist / album / length (and caches them)
 *
 * The LRCLIB lookup and rate limiting live in `src/lib/lrclib.ts` so the browser
 * fallback (static hosting) and the local bridge share the same matching rules.
 *
 * LRCLIB is a free, community-contributed lyrics database: https://lrclib.net
 */
import { promises as fsp } from 'node:fs';
import path from 'node:path';
import {
  LYRICS_CACHE_VERSION,
  lookupLrclib,
  lyricsCacheKey,
  type LyricsLookupInput,
  type LyricsPayload,
} from '../src/lib/lrclib';

export type { LyricsLookupInput, LyricsPayload } from '../src/lib/lrclib';

interface EmbeddedLyricsTag {
  text?: string;
  syncText?: Array<{ text?: string; timestamp?: number }>;
}

/** How long a definitive "not found" is trusted before asking LRCLIB again. */
const NOT_FOUND_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function cleanInline(value: string): string {
  return value.replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim();
}

function lrcTimestamp(ms: number): string {
  const total = Math.max(0, Math.round(ms));
  const minutes = Math.floor(total / 60000);
  const seconds = Math.floor((total % 60000) / 1000);
  const millis = total % 1000;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(millis).padStart(3, '0')}`;
}

/** Turns `common.lyrics` from music-metadata into LRC (timed) and/or plain text. */
export function extractEmbeddedLyrics(common: { lyrics?: unknown }): { lrc: string | null; plain: string | null } {
  const tags = Array.isArray(common.lyrics) ? (common.lyrics as EmbeddedLyricsTag[]) : [];
  let bestLrc: string | null = null;
  let bestLines = 0;
  let plain: string | null = null;

  for (const tag of tags) {
    if (!tag || typeof tag !== 'object') continue;

    if (Array.isArray(tag.syncText)) {
      const synced = tag.syncText
        .filter(
          (item): item is { text: string; timestamp: number } =>
            Boolean(item) &&
            typeof item.text === 'string' &&
            typeof item.timestamp === 'number' &&
            Number.isFinite(item.timestamp) &&
            item.timestamp >= 0,
        )
        .map((item) => ({ text: cleanInline(item.text), timestamp: item.timestamp }))
        .sort((a, b) => a.timestamp - b.timestamp);

      const sung = synced.filter((item) => item.text).length;
      if (sung > 0 && sung >= bestLines) {
        bestLines = sung;
        bestLrc = synced.map((item) => `[${lrcTimestamp(item.timestamp)}] ${item.text}`).join('\n');
      }
    }

    if (typeof tag.text === 'string' && tag.text.trim() && !plain) {
      plain = tag.text.replace(/\r\n?/g, '\n').trim();
    }
  }

  return { lrc: bestLrc, plain };
}

export function hasLrcTimestamps(text: string): boolean {
  return /\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\]/.test(text);
}

interface CachedLyricsFile {
  version: number;
  key: string;
  fetchedAt: number;
  payload: LyricsPayload;
}

function isPayload(value: unknown): value is LyricsPayload {
  if (!value || typeof value !== 'object') return false;
  const payload = value as Partial<LyricsPayload>;
  return (
    (payload.source === 'embedded' ||
      payload.source === 'sidecar' ||
      payload.source === 'lrclib' ||
      payload.source === 'none') &&
    (payload.lrc === null || typeof payload.lrc === 'string') &&
    (payload.plain === null || typeof payload.plain === 'string')
  );
}

const inflight = new Map<string, Promise<LyricsPayload>>();

/**
 * Looks up synced lyrics on LRCLIB, caching hits and definitive misses in `cacheDir`.
 * Offline / throttled lookups are never written to the cache, so retrying works.
 * Cache files from older versions are ignored (the key and version both changed),
 * which also clears false misses stored before request throttling existed.
 */
export async function lookupLyrics(cacheDir: string, input: LyricsLookupInput): Promise<LyricsPayload> {
  const key = lyricsCacheKey(input);
  const cacheFile = path.join(cacheDir, `${key}.json`);

  try {
    const raw = await fsp.readFile(cacheFile, 'utf8');
    const cached: unknown = JSON.parse(raw);
    if (cached && typeof cached === 'object') {
      const file = cached as Partial<CachedLyricsFile>;
      const fresh =
        file.payload && typeof file.fetchedAt === 'number'
          ? file.payload.source !== 'none' || Date.now() - file.fetchedAt < NOT_FOUND_TTL_MS
          : false;
      if (file.version === LYRICS_CACHE_VERSION && file.key === key && isPayload(file.payload) && fresh) {
        return file.payload;
      }
    }
  } catch {
    /* no cache yet */
  }

  const existing = inflight.get(key);
  if (existing) return existing;

  const promise = (async (): Promise<LyricsPayload> => {
    const payload = await lookupLrclib(input);
    // Never cache a throttled or unreachable lookup, so "Try again" works once it clears.
    if (payload.source !== 'none' || payload.reason !== 'offline') {
      try {
        await fsp.mkdir(cacheDir, { recursive: true });
        const file: CachedLyricsFile = { version: LYRICS_CACHE_VERSION, key, fetchedAt: Date.now(), payload };
        await fsp.writeFile(cacheFile, JSON.stringify(file), 'utf8');
      } catch (error) {
        console.warn('[sona-lyrics] Could not write the lyrics cache:', error);
      }
    }
    return payload;
  })().finally(() => {
    inflight.delete(key);
  });

  inflight.set(key, promise);
  return promise;
}

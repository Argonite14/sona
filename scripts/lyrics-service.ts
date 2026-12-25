/**
 * Lyrics helpers for the local server:
 *   - reads embedded FLAC/ID3 lyrics and converts synced tags to LRC
 *   - looks up lyrics on LRCLIB by title / artist / album / length (and caches them)
 *
 * LRCLIB is a free, community-contributed lyrics database: https://lrclib.net
 */
import { createHash } from 'node:crypto';
import { promises as fsp } from 'node:fs';
import path from 'node:path';

export interface LyricsPayload {
  source: 'embedded' | 'sidecar' | 'lrclib' | 'none';
  synced: boolean;
  lrc: string | null;
  plain: string | null;
  instrumental: boolean;
  provider: string | null;
  reason?: 'offline' | 'not-found';
  trackName?: string | null;
  artistName?: string | null;
  albumName?: string | null;
}

export interface LyricsLookupInput {
  title: string;
  artist: string;
  album?: string | null;
  duration?: number | null;
}

interface EmbeddedLyricsTag {
  text?: string;
  syncText?: Array<{ text?: string; timestamp?: number }>;
}

interface LrclibRecord {
  id?: number;
  trackName?: string;
  artistName?: string;
  albumName?: string;
  duration?: number;
  instrumental?: boolean;
  plainLyrics?: string | null;
  syncedLyrics?: string | null;
}

const LRCLIB_BASE = 'https://lrclib.net/api';
const USER_AGENT = 'Sona/1.0 (local music player)';
const CACHE_VERSION = 1;
const NOT_FOUND_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 7000;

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

function nonePayload(reason: 'offline' | 'not-found'): LyricsPayload {
  return {
    source: 'none',
    synced: false,
    lrc: null,
    plain: null,
    instrumental: false,
    provider: null,
    reason,
  };
}

function normalize(value: string | null | undefined): string {
  return (value ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\b(feat\.?|ft\.?|featuring)\b.*$/, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Strips "(Remastered 2011)", "[Live]", " - Radio Edit" and similar edition suffixes for searching. */
function cleanTitle(title: string): string {
  const original = title.trim();
  let cleaned = original
    .replace(/\s*[([][^)\]]*[)\]]/g, ' ')
    .replace(
      /\s+[-–—]\s+(?=[^-–—]*(?:remaster|live|radio|version|edit|mono|stereo|acoustic|instrumental|karaoke|demo|remix|mix)\b).*$/i,
      ' ',
    )
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) cleaned = original;
  return cleaned;
}

function cleanArtist(artist: string): string {
  const original = artist.trim();
  const cleaned = original
    .replace(/\s+(?:feat\.?|ft\.?|featuring|with)\s+.*$/i, '')
    .replace(/\s*&\s*.*$/, '')
    .trim();
  return cleaned || original;
}

function variants(...values: string[]): string[] {
  const out = new Set<string>();
  for (const value of values) {
    const normalized = normalize(value);
    if (normalized) out.add(normalized);
    const cleaned = normalize(cleanTitle(value));
    if (cleaned) out.add(cleaned);
  }
  return Array.from(out);
}

function similarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.includes(b) || b.includes(a)) return 0.8;
  const aTokens = a.split(' ');
  const bTokens = b.split(' ');
  const bSet = new Set(bTokens);
  let shared = 0;
  for (const token of aTokens) if (bSet.has(token)) shared += 1;
  const union = new Set([...aTokens, ...bTokens]).size;
  return union > 0 ? (shared / union) * 0.75 : 0;
}

function bestSimilarity(left: string[], right: string[]): number {
  let best = 0;
  for (const a of left) {
    for (const b of right) {
      const score = similarity(a, b);
      if (score > best) best = score;
    }
  }
  return best;
}

function cacheKeyFor(input: LyricsLookupInput): string {
  const duration = input.duration && Number.isFinite(input.duration) && input.duration > 0 ? Math.round(input.duration) : 0;
  const raw = ['v1', normalize(input.title), normalize(cleanTitle(input.title)), normalize(input.artist), normalize(input.album), duration].join('|');
  return createHash('sha1').update(raw).digest('hex');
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

type FetchResult =
  | { ok: true; data: unknown }
  | { ok: false; network: true }
  | { ok: false; network: false; status: number };

async function requestJson(url: string): Promise<FetchResult> {
  try {
    const response = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) return { ok: false, network: false, status: response.status };
    const data: unknown = await response.json();
    return { ok: true, data };
  } catch {
    return { ok: false, network: true };
  }
}

function isRecord(value: unknown): value is LrclibRecord {
  return Boolean(value) && typeof value === 'object';
}

function payloadFromRecord(record: LrclibRecord): LyricsPayload | null {
  const synced = typeof record.syncedLyrics === 'string' && record.syncedLyrics.trim() ? record.syncedLyrics : null;
  const plain = typeof record.plainLyrics === 'string' && record.plainLyrics.trim() ? record.plainLyrics : null;
  const instrumental = Boolean(record.instrumental);
  if (!synced && !plain && !instrumental) return null;
  return {
    source: 'lrclib',
    synced: Boolean(synced),
    lrc: synced,
    plain,
    instrumental: !synced && !plain && instrumental,
    provider: 'LRCLIB',
    trackName: typeof record.trackName === 'string' ? record.trackName : null,
    artistName: typeof record.artistName === 'string' ? record.artistName : null,
    albumName: typeof record.albumName === 'string' ? record.albumName : null,
  };
}

interface ScoredCandidate {
  record: LrclibRecord;
  payload: LyricsPayload;
  score: number;
  titleSim: number;
  artistSim: number;
  durationDiff: number | null;
}

function scoreCandidate(record: LrclibRecord, input: LyricsLookupInput, relaxed: boolean): ScoredCandidate | null {
  const payload = payloadFromRecord(record);
  if (!payload) return null;

  const trackName = typeof record.trackName === 'string' ? record.trackName : '';
  const artistName = typeof record.artistName === 'string' ? record.artistName : '';
  const albumName = typeof record.albumName === 'string' ? record.albumName : '';
  if (!trackName) return null;

  const titleSim = bestSimilarity(variants(input.title), variants(trackName));
  const artistSim = bestSimilarity(
    variants(cleanArtist(input.artist), input.artist),
    variants(cleanArtist(artistName), artistName),
  );

  const rawDuration = typeof record.duration === 'number' && Number.isFinite(record.duration) ? record.duration : 0;
  const durationDiff =
    input.duration && input.duration > 0 && rawDuration > 0 ? Math.abs(rawDuration - input.duration) : null;

  if (titleSim < (relaxed ? 0.82 : 0.55)) return null;
  if (!relaxed && artistSim < 0.4 && (durationDiff == null || durationDiff > 3)) return null;
  if (durationDiff != null && durationDiff > 25) return null;
  if (relaxed && durationDiff != null && durationDiff > 6) return null;

  let score = 0;
  score += titleSim >= 0.999 ? 48 : titleSim * 34;
  score += artistSim >= 0.999 ? 30 : artistSim * 22;
  score += similarity(normalize(input.album), normalize(albumName)) * 6;

  if (durationDiff != null) {
    if (durationDiff <= 1.5) score += 38;
    else if (durationDiff <= 3) score += 30;
    else if (durationDiff <= 5) score += 22;
    else if (durationDiff <= 10) score += 10;
    else if (durationDiff <= 18) score += 0;
    else score -= 12;
  } else {
    score += 10;
  }

  // Strongly prefer line-synced lyrics over plain ones.
  score += payload.synced ? 28 : payload.plain ? 4 : 0;

  return { record, payload, score, titleSim, artistSim, durationDiff };
}

function pickBest(candidates: ScoredCandidate[]): ScoredCandidate | null {
  let best: ScoredCandidate | null = null;
  for (const candidate of candidates) {
    if (!best || candidate.score > best.score) best = candidate;
  }
  return best && best.score >= 55 ? best : null;
}

async function lookupLrclib(input: LyricsLookupInput): Promise<LyricsPayload> {
  const title = input.title.trim();
  const artist = input.artist.trim();
  if (!title) return nonePayload('not-found');

  const cleanedTitle = cleanTitle(title);
  const cleanedArtist = cleanArtist(artist);
  const duration = input.duration && Number.isFinite(input.duration) && input.duration > 0 ? input.duration : 0;
  const album = (input.album ?? '').trim();

  const searchUrl = (params: Record<string, string>) => `${LRCLIB_BASE}/search?${new URLSearchParams(params).toString()}`;

  const initialRequests: Array<Promise<FetchResult>> = [];
  const pushRequest = (promise: Promise<FetchResult>) => initialRequests.push(promise);

  const rawKey = `${normalize(title)}|${normalize(artist)}`;
  const cleanKey = `${normalize(cleanedTitle)}|${normalize(cleanedArtist)}`;

  if (duration >= 10) {
    const params = new URLSearchParams({
      track_name: title,
      artist_name: artist,
      duration: String(Math.round(duration)),
    });
    if (album) params.set('album_name', album);
    pushRequest(requestJson(`${LRCLIB_BASE}/get?${params.toString()}`));
  }
  pushRequest(requestJson(searchUrl({ track_name: title, artist_name: cleanedArtist })));
  if (cleanKey !== rawKey) {
    pushRequest(requestJson(searchUrl({ track_name: cleanedTitle, artist_name: cleanedArtist })));
  }

  let networkFailures = 0;
  let successes = 0;
  const candidates: ScoredCandidate[] = [];

  const collect = (result: FetchResult) => {
    if (!result.ok) {
      if (!result.network) successes += 1; // an HTTP error (e.g. 404) still means LRCLIB is reachable
      else networkFailures += 1;
      return;
    }
    successes += 1;
    const list = Array.isArray(result.data) ? result.data : [result.data];
    for (const item of list) {
      if (!isRecord(item)) continue;
      const scored = scoreCandidate(item, input, false);
      if (scored) candidates.push(scored);
    }
  };

  for (const result of await Promise.all(initialRequests)) collect(result);

  let best = pickBest(candidates);

  // Fallback: search by title alone (helps when the file's artist tag is wrong).
  if (!best && successes > 0) {
    const fallbackQueries = [cleanedTitle, title].filter((value, index, list) => value && list.indexOf(value) === index);
    const fallbackResults = await Promise.all(
      fallbackQueries.map((query) => requestJson(searchUrl({ track_name: query }))),
    );
    for (const result of fallbackResults) {
      if (result.ok) {
        successes += 1;
        const list = Array.isArray(result.data) ? result.data : [result.data];
        for (const item of list) {
          if (!isRecord(item)) continue;
          const scored = scoreCandidate(item, input, true);
          if (scored) candidates.push(scored);
        }
      } else if (result.network) {
        networkFailures += 1;
      }
    }
    best = pickBest(candidates);
  }

  if (best) return best.payload;
  if (successes === 0 && networkFailures > 0) return nonePayload('offline');
  return nonePayload('not-found');
}

const inflight = new Map<string, Promise<LyricsPayload>>();

/** Looks up synced lyrics on LRCLIB, caching both hits and misses in `cacheDir`. */
export async function lookupLyrics(cacheDir: string, input: LyricsLookupInput): Promise<LyricsPayload> {
  const key = cacheKeyFor(input);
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
      if (file.version === CACHE_VERSION && file.key === key && isPayload(file.payload) && fresh) {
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
    // Never cache a network failure, so "Try again" works once the connection is back.
    if (payload.source !== 'none' || payload.reason !== 'offline') {
      try {
        await fsp.mkdir(cacheDir, { recursive: true });
        const file: CachedLyricsFile = { version: CACHE_VERSION, key, fetchedAt: Date.now(), payload };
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

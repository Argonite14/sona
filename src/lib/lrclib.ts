/**
 * LRCLIB lookup shared by the local lyrics service (Node) and the browser.
 *
 * LRCLIB is a free, community-contributed lyrics database: https://lrclib.net
 *
 * Two things matter for reliability:
 *   1. LRCLIB rate-limits bursts (HTTP 429). Every request therefore goes through one
 *      serial queue with a minimum gap, so the server and each browser tab each stay
 *      well under the limit.
 *   2. A 429 / 5xx / network failure is *inconclusive*, not "no lyrics". Such results
 *      are retried and then reported as `reason: 'offline'` so callers never cache a
 *      busy API as a permanent miss. Only real answers like 404 count as "not found".
 */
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

export interface LrclibRecord {
  id?: number;
  trackName?: string;
  artistName?: string;
  albumName?: string;
  duration?: number;
  instrumental?: boolean;
  plainLyrics?: string | null;
  syncedLyrics?: string | null;
}

export interface LrclibLookupOptions {
  /** Send a descriptive User-Agent (allowed in Node; browsers forbid setting it). */
  userAgent?: boolean;
}

export const LRCLIB_BASE = 'https://lrclib.net/api';
export const LYRICS_CACHE_VERSION = 2;

const USER_AGENT = 'Sona/1.0 (local music player)';
const REQUEST_TIMEOUT_MS = 7000;
/** Minimum gap between two LRCLIB requests from this process/tab. */
const MIN_REQUEST_GAP_MS = 500;
const MAX_ATTEMPTS = 3;
const DEFAULT_RETRY_MS = 1200;
const MAX_RETRY_WAIT_MS = 8000;

// ---------------------------------------------------------------------------
// Text helpers
// ---------------------------------------------------------------------------

export function normalizeLyricsText(value: string | null | undefined): string {
  return (value ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\b(feat\.?|ft\.?|featuring)\b.*$/, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Strips "(Remastered 2011)", "[Live]", " - Radio Edit" and similar edition suffixes for searching. */
export function cleanLyricsTitle(title: string): string {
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

export function cleanLyricsArtist(artist: string): string {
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
    const normalized = normalizeLyricsText(value);
    if (normalized) out.add(normalized);
    const cleaned = normalizeLyricsText(cleanLyricsTitle(value));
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

/** Stable, short key for caching a lookup (in Node files or browser localStorage). */
export function lyricsCacheKey(input: LyricsLookupInput): string {
  const duration =
    input.duration && Number.isFinite(input.duration) && input.duration > 0 ? Math.round(input.duration) : 0;
  const raw = [
    `v${LYRICS_CACHE_VERSION}`,
    normalizeLyricsText(input.title),
    normalizeLyricsText(cleanLyricsTitle(input.title)),
    normalizeLyricsText(input.artist),
    normalizeLyricsText(input.album),
    duration,
  ].join('|');
  // Two independent 32-bit FNV-1a passes give a 64-bit key without Node's crypto module.
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let index = 0; index < raw.length; index += 1) {
    const code = raw.charCodeAt(index);
    h1 = Math.imul(h1 ^ code, 0x01000193);
    h2 = Math.imul(h2 ^ code, 0x85ebca6b);
    h2 ^= h2 >>> 13;
  }
  const hex = (value: number) => (value >>> 0).toString(16).padStart(8, '0');
  return hex(h1) + hex(h2);
}

// ---------------------------------------------------------------------------
// Transport: one serial queue with retries
// ---------------------------------------------------------------------------

type JsonResult =
  | { ok: true; data: unknown }
  | { ok: false; network: true }
  | { ok: false; network: false; status: number; retryAfterMs: number | null };

type FetchOutcome =
  | { ok: true; data: unknown }
  | { ok: false; transient: boolean; status: number };

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseRetryAfter(value: string | null): number | null {
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - Date.now()) : null;
}

async function requestJson(url: string, sendUserAgent: boolean): Promise<JsonResult> {
  try {
    const headers: Record<string, string> = {};
    if (sendUserAgent) {
      headers['User-Agent'] = USER_AGENT;
      headers.Accept = 'application/json';
    }
    const response = await fetch(url, { headers, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    if (!response.ok) {
      return {
        ok: false,
        network: false,
        status: response.status,
        retryAfterMs: parseRetryAfter(response.headers.get('retry-after')),
      };
    }
    return { ok: true, data: (await response.json()) as unknown };
  } catch {
    return { ok: false, network: true };
  }
}

let queueTail: Promise<unknown> = Promise.resolve();
let lastRequestAt = 0;

function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const run = queueTail.then(async () => {
    const wait = lastRequestAt + MIN_REQUEST_GAP_MS - Date.now();
    if (wait > 0) await sleep(wait);
    try {
      return await task();
    } finally {
      lastRequestAt = Date.now();
    }
  });
  queueTail = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

async function fetchLrclib(url: string, sendUserAgent: boolean): Promise<FetchOutcome> {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    const result = await enqueue(() => requestJson(url, sendUserAgent));
    if (result.ok) return { ok: true, data: result.data };

    if (result.network) {
      if (attempt < MAX_ATTEMPTS - 1) await sleep(400 * 2 ** attempt);
      continue;
    }

    const throttled = result.status === 429 || result.status >= 500;
    if (!throttled) return { ok: false, transient: false, status: result.status };

    if (attempt < MAX_ATTEMPTS - 1) {
      const backoff = DEFAULT_RETRY_MS * 2 ** attempt;
      const wait = Math.min(Math.max(result.retryAfterMs ?? 0, backoff), MAX_RETRY_WAIT_MS);
      await sleep(wait);
    }
  }
  // Still throttled or unreachable: the answer is unknown, not "no lyrics".
  return { ok: false, transient: true, status: 0 };
}

// ---------------------------------------------------------------------------
// Matching
// ---------------------------------------------------------------------------

function isRecord(value: unknown): value is LrclibRecord {
  return Boolean(value) && typeof value === 'object';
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

  const hasArtist = Boolean(normalizeLyricsText(cleanLyricsArtist(input.artist)) || normalizeLyricsText(input.artist));
  const titleSim = bestSimilarity(variants(input.title), variants(trackName));
  const artistSim = bestSimilarity(
    variants(cleanLyricsArtist(input.artist), input.artist),
    variants(cleanLyricsArtist(artistName), artistName),
  );

  const rawDuration = typeof record.duration === 'number' && Number.isFinite(record.duration) ? record.duration : 0;
  const durationDiff =
    input.duration && input.duration > 0 && rawDuration > 0 ? Math.abs(rawDuration - input.duration) : null;

  if (titleSim < (relaxed ? 0.82 : 0.55)) return null;
  // A completely different artist almost always means a different song that happens to
  // share a title ("Home" by one artist vs another). Only accept a shared artist token.
  if (hasArtist && artistSim < (relaxed ? 0.2 : 0.35)) return null;
  if (durationDiff != null && durationDiff > (relaxed ? 6 : 25)) return null;

  let score = 0;
  score += titleSim >= 0.999 ? 48 : titleSim * 34;
  if (hasArtist) score += artistSim >= 0.999 ? 30 : artistSim * 22;
  score += similarity(normalizeLyricsText(input.album), normalizeLyricsText(albumName)) * 6;
  // Prefer the right artist over a near-identical duration from someone else.
  if (hasArtist && artistSim < 0.6) score -= 18;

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

/**
 * Looks up a song on LRCLIB: exact `/get` first, then title+artist searches, then a
 * title-only search as a last resort. Returns `none` + `offline` when the result is
 * inconclusive because of throttling or connectivity, so callers can retry.
 */
export async function lookupLrclib(
  input: LyricsLookupInput,
  options: LrclibLookupOptions = {},
): Promise<LyricsPayload> {
  const sendUserAgent = options.userAgent ?? true;
  const title = input.title.trim();
  const artist = input.artist.trim();
  if (!title) return nonePayload('not-found');

  const cleanedTitle = cleanLyricsTitle(title);
  const cleanedArtist = cleanLyricsArtist(artist);
  const duration = input.duration && Number.isFinite(input.duration) && input.duration > 0 ? input.duration : 0;
  const album = (input.album ?? '').trim();

  const searchUrl = (params: Record<string, string>) =>
    `${LRCLIB_BASE}/search?${new URLSearchParams(params).toString()}`;

  const candidates: ScoredCandidate[] = [];
  let anyAnswer = false;
  let transient = false;

  const ask = async (url: string, relaxed: boolean) => {
    const result = await fetchLrclib(url, sendUserAgent);
    if (!result.ok) {
      if (result.transient) transient = true;
      return;
    }
    anyAnswer = true;
    const list = Array.isArray(result.data) ? result.data : [result.data];
    for (const item of list) {
      if (!isRecord(item)) continue;
      const scored = scoreCandidate(item, input, relaxed);
      if (scored) candidates.push(scored);
    }
  };

  // 1. Exact lookup (title + artist + duration + album) — one request in the common case.
  if (duration >= 10) {
    const params = new URLSearchParams({
      track_name: title,
      artist_name: artist,
      duration: String(Math.round(duration)),
    });
    if (album) params.set('album_name', album);
    await ask(`${LRCLIB_BASE}/get?${params.toString()}`, false);
  }

  let best = pickBest(candidates);

  // 2. Search by title + artist.
  if (!best) {
    await ask(searchUrl({ track_name: title, artist_name: cleanedArtist || artist }), false);
    best = pickBest(candidates);
  }

  // 3. The same search with edition suffixes stripped from the title.
  const rawKey = `${normalizeLyricsText(title)}|${normalizeLyricsText(artist)}`;
  const cleanKey = `${normalizeLyricsText(cleanedTitle)}|${normalizeLyricsText(cleanedArtist)}`;
  if (!best && cleanKey !== rawKey) {
    await ask(searchUrl({ track_name: cleanedTitle, artist_name: cleanedArtist || artist }), false);
    best = pickBest(candidates);
  }

  // 4. Last resort: search by title alone with a tighter duration window. The artist
  //    guard in scoreCandidate still requires a matching artist token, so this only
  //    forgives slightly different artist tags, not a different song with the same name.
  if (!best && anyAnswer) {
    const fallbackQueries = [cleanedTitle, title].filter((value, index, list) => value && list.indexOf(value) === index);
    for (const query of fallbackQueries) {
      await ask(searchUrl({ track_name: query }), true);
      best = pickBest(candidates);
      if (best) break;
    }
  }

  if (best) return best.payload;
  // Any transient failure makes the "not found" uncertain, so report offline instead;
  // callers skip caching offline results and the user can retry.
  if (transient || !anyAnswer) return nonePayload('offline');
  return nonePayload('not-found');
}

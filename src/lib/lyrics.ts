import glasshouse from '../data/lyrics/glasshouse.lrc?raw';
import lowTide from '../data/lyrics/low-tide.lrc?raw';
import nightOrchard from '../data/lyrics/night-orchard.lrc?raw';
import northWindow from '../data/lyrics/north-window.lrc?raw';
import paperMoons from '../data/lyrics/paper-moons.lrc?raw';
import saltAndStatic from '../data/lyrics/salt-and-static.lrc?raw';
import slowLight from '../data/lyrics/slow-light.lrc?raw';

/** LRC parsing, line timing and the built-in synced lyrics for the sample songs. */

export type LyricsSource = 'embedded' | 'sidecar' | 'lrclib' | 'demo';

export interface LyricLine {
  /** Seconds from the start of the track. `null` for unsynced (plain) lyrics. */
  time: number | null;
  text: string;
}

export interface Lyrics {
  lines: LyricLine[];
  synced: boolean;
  source: LyricsSource;
  provider: string | null;
  instrumental: boolean;
}

/** Shape returned by `/api/lyrics` and `/api/local-library/lyrics/:id`. */
export interface LyricsPayload {
  source: 'embedded' | 'sidecar' | 'lrclib' | 'none';
  synced?: boolean;
  lrc?: string | null;
  plain?: string | null;
  instrumental?: boolean;
  provider?: string | null;
  reason?: 'offline' | 'not-found';
  trackName?: string | null;
  artistName?: string | null;
  albumName?: string | null;
}

export type LyricsLookup =
  | { status: 'ready'; lyrics: Lyrics }
  | { status: 'instrumental' }
  | { status: 'unavailable'; reason: 'offline' | 'not-found' };

export const DEMO_LYRICS: Record<string, string> = {
  'demo:slow-light': slowLight,
  'demo:paper-moons': paperMoons,
  'demo:north-window': northWindow,
  'demo:salt-and-static': saltAndStatic,
  'demo:glasshouse': glasshouse,
  'demo:night-orchard': nightOrchard,
  'demo:low-tide': lowTide,
};

const TIMESTAMP_TAG = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
const ENHANCED_TAG = /<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>/g;
const META_TAG = /^\[([a-zA-Z#]+):(.*)\]$/;

function fractionToMs(fraction: string | undefined): number {
  if (!fraction) return 0;
  // `.5` → 500 ms, `.50` → 500 ms, `.500` → 500 ms
  return Number(fraction.padEnd(3, '0').slice(0, 3));
}

function cleanLineText(text: string): string {
  return text.replace(ENHANCED_TAG, '').replace(/\s+/g, ' ').trim();
}

interface TimedText {
  time: number;
  order: number;
  text: string;
}

/**
 * Parses standard LRC (multiple timestamps per line, `[offset:…]` metadata,
 * `[mm:ss.xx]` or `[mm:ss:xx]`) or falls back to plain, unsynced lyrics.
 */
export function parseLrc(raw: string): Lyrics {
  const empty: Lyrics = { lines: [], synced: false, source: 'lrclib', provider: null, instrumental: false };
  if (typeof raw !== 'string' || !raw.trim()) return empty;

  const text = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const rows = text.split('\n');

  let offsetSeconds = 0;
  for (const row of rows) {
    const match = /^\s*\[offset:\s*([+-]?\d+)\s*\]\s*$/i.exec(row);
    if (match) offsetSeconds = Number(match[1]) / 1000;
  }

  const timed: TimedText[] = [];
  let order = 0;

  for (const row of rows) {
    const trimmed = row.trim();
    if (!trimmed) continue;
    if (/^\[offset:/i.test(trimmed)) continue;

    TIMESTAMP_TAG.lastIndex = 0;
    const stamps: number[] = [];
    let stampMatch: RegExpExecArray | null;
    while ((stampMatch = TIMESTAMP_TAG.exec(trimmed)) !== null) {
      const minutes = Number(stampMatch[1]);
      const seconds = Number(stampMatch[2]);
      const ms = minutes * 60000 + seconds * 1000 + fractionToMs(stampMatch[3]);
      stamps.push(Math.max(0, ms - offsetSeconds * 1000));
    }

    if (stamps.length === 0) {
      // Skip metadata such as [ar:…], [ti:…], [by:…] unless it was mixed with a timestamp.
      if (META_TAG.test(trimmed)) continue;
      continue;
    }

    const lineText = cleanLineText(trimmed.replace(TIMESTAMP_TAG, ''));
    for (const ms of stamps) {
      timed.push({ time: ms / 1000, order: order++, text: lineText });
    }
  }

  if (timed.length > 0 && timed.some((item) => item.text)) {
    timed.sort((a, b) => a.time - b.time || a.order - b.order);

    // Merge identical timestamps (bilingual lines, repeated timestamps) into one entry.
    const merged: TimedText[] = [];
    for (const item of timed) {
      const last = merged[merged.length - 1];
      if (last && Math.abs(last.time - item.time) < 0.004) {
        if (item.text) last.text = last.text ? `${last.text}\n${item.text}` : item.text;
      } else {
        merged.push({ ...item });
      }
    }

    // Trim blank lead-in / trailing timestamps; keep single blank lines between stanzas as spacing.
    let start = 0;
    let end = merged.length - 1;
    while (start <= end && !merged[start].text) start += 1;
    while (end >= start && !merged[end].text) end -= 1;
    const trimmed = merged.slice(start, end + 1);

    const lines: LyricLine[] = [];
    let previousBlank = false;
    for (const item of trimmed) {
      const blank = !item.text;
      if (blank && previousBlank) continue;
      lines.push({ time: item.time, text: item.text });
      previousBlank = blank;
    }

    return {
      lines,
      synced: true,
      source: 'lrclib',
      provider: null,
      instrumental: false,
    };
  }

  // No timestamps: treat as plain lyrics.
  const plainRows = rows
    .map((row) => row.replace(ENHANCED_TAG, '').trimEnd())
    .filter((row) => !META_TAG.test(row.trim()) && !/^\s*\[offset:/i.test(row));
  const lines: LyricLine[] = [];
  let previousBlank = false;
  for (const row of plainRows) {
    const blank = !row.trim();
    if (blank) {
      if (lines.length === 0 || previousBlank) continue;
      previousBlank = true;
      lines.push({ time: null, text: '' });
    } else {
      previousBlank = false;
      lines.push({ time: null, text: row.trim() });
    }
  }
  while (lines.length > 0 && !lines[lines.length - 1].text) lines.pop();

  return { lines, synced: false, source: 'lrclib', provider: null, instrumental: false };
}

/** Index of the last sung lyric at `time` (blank spacer lines are skipped). -1 before the first line. */
export function activeLyricIndex(lines: LyricLine[], time: number): number {
  if (lines.length === 0 || lines[0].time == null) return -1;
  let low = 0;
  let high = lines.length - 1;
  let found = -1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    const lineTime = lines[mid].time;
    if (lineTime != null && lineTime <= time + 0.06) {
      found = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  while (found >= 0 && !lines[found].text) found -= 1;
  return found;
}

/** The line to keep in focus: active line, or the first lyric before the singing starts. */
export function focusLyricIndex(lines: LyricLine[], activeIndex: number): number {
  if (activeIndex >= 0) return activeIndex;
  const first = lines.findIndex((line) => Boolean(line.text));
  return first >= 0 ? first : 0;
}

/** Converts an API response into displayable lyrics. Returns null when nothing usable was found. */
export function lyricsFromPayload(payload: unknown): LyricsLookup {
  if (!payload || typeof payload !== 'object') return { status: 'unavailable', reason: 'not-found' };
  const data = payload as Partial<LyricsPayload>;

  if (data.source === 'none' || (!data.lrc && !data.plain && !data.instrumental)) {
    if (data.instrumental) return { status: 'instrumental' };
    return { status: 'unavailable', reason: data.reason === 'offline' ? 'offline' : 'not-found' };
  }

  const source: LyricsSource =
    data.source === 'embedded' || data.source === 'sidecar' || data.source === 'lrclib' ? data.source : 'lrclib';
  const provider = typeof data.provider === 'string' ? data.provider : null;

  if (typeof data.lrc === 'string' && data.lrc.trim()) {
    const parsed = parseLrc(data.lrc);
    if (parsed.lines.some((line) => line.text)) {
      return {
        status: 'ready',
        lyrics: { ...parsed, source, provider: provider ?? parsed.provider, instrumental: false },
      };
    }
  }

  if (typeof data.plain === 'string' && data.plain.trim()) {
    const parsed = parseLrc(data.plain);
    if (parsed.lines.some((line) => line.text)) {
      return {
        status: 'ready',
        lyrics: { ...parsed, source, provider: provider ?? parsed.provider, instrumental: false },
      };
    }
  }

  if (data.instrumental) return { status: 'instrumental' };
  return { status: 'unavailable', reason: data.reason === 'offline' ? 'offline' : 'not-found' };
}

export function lyricsSourceLabel(lyrics: Lyrics): string {
  switch (lyrics.source) {
    case 'demo':
      return lyrics.synced ? 'Synced lyrics · written for Sona' : 'Lyrics · written for Sona';
    case 'embedded':
      return lyrics.synced ? 'Synced lyrics · embedded in this file' : 'Lyrics · embedded in this file';
    case 'sidecar':
      return lyrics.synced ? 'Synced lyrics · .lrc file' : 'Lyrics · .lrc file';
    case 'lrclib':
    default:
      return `${lyrics.synced ? 'Synced lyrics' : 'Lyrics'} · ${lyrics.provider || 'LRCLIB'}`;
  }
}

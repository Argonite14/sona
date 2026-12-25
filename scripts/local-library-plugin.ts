/**
 * Local-folder bridge for Sona (dev + preview servers).
 *
 * Reads a folder of music straight from disk and exposes it to the app:
 *   GET /api/local-library                 → JSON manifest (tags, quality, cover flags)
 *   GET /api/local-library/audio/:id       → the original file, with HTTP Range support
 *   GET /api/local-library/cover/:id       → extracted embedded cover art
 *   GET /api/local-library/lyrics/:id      → embedded/sidecar lyrics, or an LRCLIB lookup
 *   GET /api/lyrics?title=…&artist=…       → LRCLIB lookup for imported or sample tracks
 *
 * Files are never copied into the browser or bundled into the app. Metadata and
 * covers are cached under scripts/.cache/sona-local-library (gitignored) so
 * later scans are instant; audio is always streamed from its original location.
 *
 * The folder defaults to E:/music/Hi-lossless and can be changed with the
 * SONA_LOCAL_MUSIC environment variable (set it to "off" to disable).
 */
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, promises as fsp } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { parseFile } from 'music-metadata';
import type { Plugin } from 'vite';
import {
  extractEmbeddedLyrics,
  hasLrcTimestamps,
  lookupLyrics,
  type LyricsLookupInput,
  type LyricsPayload,
} from './lyrics-service';

const DEFAULT_MUSIC_DIR = 'E:/music/Hi-lossless';
const API_PREFIX = '/api/local-library';
const GENERIC_LYRICS_PATH = '/api/lyrics';
const CACHE_VERSION = 2;
const PARSE_CONCURRENCY = 8;
const CACHE_DIR_NAME = 'sona-local-library';
const LYRICS_CACHE_DIR_NAME = 'sona-lyrics';
// Track ids are "lib-<12 hex>"; cached cover files use the id as their stem.
const ENTRY_STEM_PREFIX = 'lib-';

const AUDIO_EXTENSIONS = new Set([
  'flac',
  'mp3',
  'm4a',
  'm4b',
  'aac',
  'wav',
  'wave',
  'ogg',
  'oga',
  'opus',
  'aif',
  'aiff',
  'weba',
]);

const MIME_BY_EXT: Record<string, string> = {
  flac: 'audio/flac',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  m4b: 'audio/mp4',
  aac: 'audio/aac',
  wav: 'audio/wav',
  wave: 'audio/wav',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  opus: 'audio/ogg',
  aif: 'audio/aiff',
  aiff: 'audio/aiff',
  weba: 'audio/webm',
};

const COVER_EXT_BY_FORMAT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/bmp': 'bmp',
};

const COVER_MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  bmp: 'image/bmp',
};

interface CachedEntry {
  id: string;
  file: string;
  mtimeMs: number;
  size: number;
  title: string;
  artist: string;
  album: string;
  albumArtist: string;
  genre: string | null;
  year: number | null;
  trackNo: number | null;
  discNo: number | null;
  duration: number;
  sampleRate: number | null;
  bitDepth: number | null;
  bitrate: number | null;
  codec: string | null;
  lossless: boolean;
  coverExt: string | null;
  /** Synced lyrics found in the file's tags, converted to LRC. */
  lyricsLrc: string | null;
  /** Unsynced lyrics found in the file's tags. */
  lyricsPlain: string | null;
}

interface CacheFile {
  version: number;
  dir: string;
  entries: CachedEntry[];
}

interface ManifestTrack {
  id: string;
  file: string;
  fileSize: number;
  mtimeMs: number;
  title: string;
  artist: string;
  album: string;
  albumArtist: string;
  genre: string | null;
  year: number | null;
  trackNo: number | null;
  discNo: number | null;
  duration: number;
  sampleRate: number | null;
  bitDepth: number | null;
  bitrate: number | null;
  codec: string | null;
  lossless: boolean;
  hasCover: boolean;
}

interface Manifest {
  folder: string | null;
  scannedAt: number;
  count: number;
  tracks: ManifestTrack[];
}

interface RuntimeEntry {
  abs: string;
  coverFile: string | null;
  coverExt: string | null;
  title: string;
  artist: string;
  album: string;
  duration: number;
  lyricsLrc: string | null;
  lyricsPlain: string | null;
}

interface ScannedFile {
  abs: string;
  file: string;
  mtimeMs: number;
  size: number;
}

export interface LocalLibraryHandler {
  (req: IncomingMessage, res: ServerResponse, next: () => void): void;
  warmUp: () => void;
}

function isDisabledValue(value: string): boolean {
  return ['off', 'none', 'false', '0', 'disabled'].includes(value.trim().toLowerCase());
}

function resolveMusicDir(override?: string): string | null {
  const raw = (override ?? process.env.SONA_LOCAL_MUSIC ?? '').trim();
  if (raw && isDisabledValue(raw)) return null;
  return raw || DEFAULT_MUSIC_DIR;
}

function extensionOf(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  if (dot < 0 || dot === fileName.length - 1) return '';
  return fileName.slice(dot + 1).toLowerCase();
}

function cleanText(value: string | null | undefined): string {
  return (value ?? '').replace(/\u0000/g, '').trim();
}

/** Mirrors the client's filename fallback (`Artist - Title.flac`). */
function fallbackFromFileName(fileName: string): {
  title: string;
  artist: string;
  album: string;
  trackNo: number | null;
} {
  const ext = extensionOf(fileName);
  let base = ext ? fileName.slice(0, -(ext.length + 1)) : fileName;
  base = base.replace(/_/g, ' ').replace(/\s+/g, ' ').trim();

  let trackNo: number | null = null;
  const numbered = base.match(/^(\d{1,3})\s*[-–—.)]\s*(.+)$/);
  if (numbered) {
    trackNo = Number(numbered[1]);
    base = numbered[2].trim();
  }

  let artist = 'Unknown artist';
  let title = base || 'Untitled';
  const split = base.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  if (split) {
    artist = split[1].trim() || artist;
    title = split[2].trim() || artist;
  }
  return { title, artist, album: 'Singles', trackNo };
}

function idFor(relPath: string): string {
  return `lib-${createHash('sha1').update(relPath).digest('hex').slice(0, 12)}`;
}

/** Looks for `Song.lrc` (or `.LRC`) next to an audio file. */
async function readSidecarLyrics(absPath: string): Promise<string | null> {
  const ext = path.extname(absPath);
  const base = ext ? absPath.slice(0, -ext.length) : absPath;
  for (const candidate of [`${base}.lrc`, `${base}.LRC`]) {
    try {
      const stat = await fsp.stat(candidate);
      if (!stat.isFile() || stat.size === 0 || stat.size > 1_500_000) continue;
      const text = (await fsp.readFile(candidate, 'utf8')).replace(/^\uFEFF/, '').trim();
      if (text) return text;
    } catch {
      /* try the next spelling */
    }
  }
  return null;
}

async function mapLimit<T, R>(items: T[], limit: number, worker: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await worker(items[index], index);
    }
  });
  await Promise.all(runners);
  return results;
}

async function walkAudioFiles(dir: string, relDir = '', out: string[] = []): Promise<string[]> {
  const absDir = relDir ? path.join(dir, ...relDir.split('/')) : dir;
  let entries;
  try {
    entries = await fsp.readdir(absDir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const rel = relDir ? `${relDir}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      await walkAudioFiles(dir, rel, out);
    } else if (entry.isFile() && AUDIO_EXTENSIONS.has(extensionOf(entry.name))) {
      out.push(rel);
    }
  }
  return out;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object';
}

function isCachedEntry(value: unknown): value is CachedEntry {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === 'string' &&
    typeof value.file === 'string' &&
    typeof value.mtimeMs === 'number' &&
    typeof value.size === 'number' &&
    typeof value.title === 'string' &&
    typeof value.artist === 'string' &&
    typeof value.album === 'string' &&
    typeof value.albumArtist === 'string' &&
    (value.coverExt === null || typeof value.coverExt === 'string') &&
    (value.lyricsLrc === null || typeof value.lyricsLrc === 'string') &&
    (value.lyricsPlain === null || typeof value.lyricsPlain === 'string')
  );
}

interface LocalLibraryApi {
  handle: (req: IncomingMessage, res: ServerResponse, url: URL) => Promise<void>;
  handleGenericLyrics: (req: IncomingMessage, res: ServerResponse, url: URL) => Promise<void>;
  warmUp: () => Promise<void>;
}

function createApi(root: string, musicDirOverride?: string): LocalLibraryApi {
  const cacheRoot = path.join(root, 'scripts', '.cache', CACHE_DIR_NAME);
  const coversDir = path.join(cacheRoot, 'covers');
  const cacheFile = path.join(cacheRoot, 'library.json');
  const lyricsCacheDir = path.join(root, 'scripts', '.cache', LYRICS_CACHE_DIR_NAME);

  let pending: Promise<Manifest> | null = null;
  let runtimeEntries = new Map<string, RuntimeEntry>();
  let loggedWarmUp = false;

  function sendJson(res: ServerResponse, status: number, payload: unknown): void {
    const body = JSON.stringify(payload);
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': Buffer.byteLength(body),
      'Cache-Control': 'no-store',
    });
    res.end(body);
  }

  async function loadCache(dirKey: string): Promise<Map<string, CachedEntry>> {
    const map = new Map<string, CachedEntry>();
    try {
      const raw = await fsp.readFile(cacheFile, 'utf8');
      const parsed: unknown = JSON.parse(raw);
      if (isRecord(parsed) && parsed.version === CACHE_VERSION && parsed.dir === dirKey && Array.isArray(parsed.entries)) {
        for (const entry of parsed.entries) {
          if (isCachedEntry(entry)) map.set(entry.file, entry);
        }
      }
    } catch {
      /* no usable cache yet */
    }
    return map;
  }

  async function extractCover(data: Uint8Array, format: string | undefined, id: string): Promise<string | null> {
    const rawFormat = String(format || 'image/jpeg').toLowerCase();
    let ext = COVER_EXT_BY_FORMAT[rawFormat] ?? null;
    if (!ext) {
      if (rawFormat.includes('png')) ext = 'png';
      else if (rawFormat.includes('webp')) ext = 'webp';
      else if (rawFormat.includes('gif')) ext = 'gif';
      else if (rawFormat.includes('bmp')) ext = 'bmp';
      else ext = 'jpg';
    }
    if (!COVER_MIME[ext]) return null;
    try {
      await fsp.writeFile(path.join(coversDir, `${id}.${ext}`), Buffer.from(data));
      return ext;
    } catch (error) {
      console.warn(`[sona-local-library] Could not cache cover for ${id}:`, error);
      return null;
    }
  }

  async function parseEntry(item: ScannedFile, previous: CachedEntry | undefined): Promise<CachedEntry> {
    const id = previous?.id ?? idFor(item.file);
    const baseName = item.file.split('/').pop() ?? item.file;
    const fallback = fallbackFromFileName(baseName);
    const ext = extensionOf(baseName);

    const entry: CachedEntry = {
      id,
      file: item.file,
      mtimeMs: item.mtimeMs,
      size: item.size,
      title: fallback.title,
      artist: fallback.artist,
      album: fallback.album,
      albumArtist: fallback.artist,
      genre: null,
      year: null,
      trackNo: fallback.trackNo,
      discNo: null,
      duration: 0,
      sampleRate: null,
      bitDepth: null,
      bitrate: null,
      codec: ext ? ext.toUpperCase() : null,
      lossless: ['flac', 'wav', 'wave', 'aiff', 'aif'].includes(ext),
      coverExt: null,
      lyricsLrc: null,
      lyricsPlain: null,
    };

    try {
      const metadata = await parseFile(item.abs, { duration: true, skipCovers: false });
      const common = metadata.common;
      const format = metadata.format;
      const title = cleanText(common.title) || fallback.title;
      const artist = cleanText(common.artist) || cleanText(common.artists?.[0]) || fallback.artist;
      const album = cleanText(common.album) || fallback.album;
      entry.title = title;
      entry.artist = artist;
      entry.album = album;
      entry.albumArtist = cleanText(common.albumartist) || artist;
      entry.genre = cleanText(common.genre?.[0]) || null;
      entry.year =
        typeof common.year === 'number' && Number.isFinite(common.year) && common.year > 0 ? Math.round(common.year) : null;
      entry.trackNo = typeof common.track?.no === 'number' ? common.track.no : fallback.trackNo;
      entry.discNo = typeof common.disk?.no === 'number' ? common.disk.no : null;
      entry.duration =
        typeof format.duration === 'number' && Number.isFinite(format.duration) && format.duration > 0
          ? format.duration
          : 0;
      entry.sampleRate = typeof format.sampleRate === 'number' ? format.sampleRate : null;
      entry.bitDepth = typeof format.bitsPerSample === 'number' ? format.bitsPerSample : null;
      entry.bitrate = typeof format.bitrate === 'number' ? Math.round(format.bitrate) : null;
      entry.codec = format.codec ? String(format.codec) : entry.codec;
      entry.lossless = Boolean(format.lossless);

      const embeddedLyrics = extractEmbeddedLyrics(common);
      entry.lyricsLrc = embeddedLyrics.lrc;
      entry.lyricsPlain = embeddedLyrics.plain;

      const pictures = common.picture ?? [];
      const front = pictures.find((picture) => /front/i.test(picture.type ?? '')) ?? pictures[0];
      if (front?.data && front.data.byteLength > 0) {
        const rawData: unknown = front.data;
        const data =
          rawData instanceof Uint8Array
            ? rawData
            : rawData instanceof ArrayBuffer
              ? new Uint8Array(rawData)
              : null;
        if (data) entry.coverExt = await extractCover(data, front.format, id);
      }
    } catch (error) {
      console.warn(`[sona-local-library] Could not read tags from ${item.file}; using the file name instead.`, error);
    }

    return entry;
  }

  async function scan(): Promise<Manifest> {
    const musicDir = resolveMusicDir(musicDirOverride);
    const resolvedDir = musicDir ? path.resolve(musicDir) : null;
    const empty: Manifest = { folder: null, scannedAt: Date.now(), count: 0, tracks: [] };
    if (!resolvedDir || !existsSync(resolvedDir)) {
      runtimeEntries = new Map();
      return empty;
    }

    const dirKey = process.platform === 'win32' ? resolvedDir.toLowerCase() : resolvedDir;
    await fsp.mkdir(coversDir, { recursive: true });

    const relFiles = await walkAudioFiles(resolvedDir);
    const scanned = (
      await Promise.all(
        relFiles.map(async (file): Promise<ScannedFile | null> => {
          try {
            const abs = path.join(resolvedDir, ...file.split('/'));
            const stat = await fsp.stat(abs);
            if (!stat.isFile()) return null;
            return { abs, file, mtimeMs: stat.mtimeMs, size: stat.size };
          } catch {
            return null;
          }
        }),
      )
    ).filter((item): item is ScannedFile => item !== null);

    scanned.sort((a, b) => a.file.localeCompare(b.file));

    const cached = await loadCache(dirKey);
    const nextEntries = new Map<string, CachedEntry>();
    const toParse: ScannedFile[] = [];
    for (const item of scanned) {
      const previous = cached.get(item.file);
      const coverReady = !previous?.coverExt || existsSync(path.join(coversDir, `${previous.id}.${previous.coverExt}`));
      if (previous && Math.abs(previous.mtimeMs - item.mtimeMs) < 1 && previous.size === item.size && coverReady) {
        nextEntries.set(item.file, previous);
      } else {
        toParse.push(item);
      }
    }

    const parsed = await mapLimit(toParse, PARSE_CONCURRENCY, (item) => parseEntry(item, cached.get(item.file)));
    for (const entry of parsed) nextEntries.set(entry.file, entry);

    const entries = scanned
      .map((item) => nextEntries.get(item.file))
      .filter((entry): entry is CachedEntry => Boolean(entry));

    // Drop cached covers that no longer belong to any file on disk.
    const liveCoverStems = new Set(entries.filter((entry) => entry.coverExt).map((entry) => entry.id));
    try {
      const coverFiles = await fsp.readdir(coversDir);
      for (const cover of coverFiles) {
        const stem = cover.replace(/\.[^.]+$/, '');
        if (cover.startsWith(ENTRY_STEM_PREFIX) && !liveCoverStems.has(stem)) {
          await fsp.rm(path.join(coversDir, cover), { force: true });
        }
      }
    } catch {
      /* best effort */
    }

    try {
      const payload: CacheFile = { version: CACHE_VERSION, dir: dirKey, entries };
      await fsp.writeFile(cacheFile, JSON.stringify(payload), 'utf8');
    } catch (error) {
      console.warn('[sona-local-library] Could not write the metadata cache:', error);
    }

    runtimeEntries = new Map(
      entries.map((entry) => [
        entry.id,
        {
          abs: path.join(resolvedDir, ...entry.file.split('/')),
          coverFile: entry.coverExt ? path.join(coversDir, `${entry.id}.${entry.coverExt}`) : null,
          coverExt: entry.coverExt,
          title: entry.title,
          artist: entry.artist,
          album: entry.album,
          duration: entry.duration,
          lyricsLrc: entry.lyricsLrc ?? null,
          lyricsPlain: entry.lyricsPlain ?? null,
        },
      ]),
    );

    return {
      folder: path.basename(resolvedDir),
      scannedAt: Date.now(),
      count: entries.length,
      tracks: entries.map((entry) => ({
        id: entry.id,
        file: entry.file,
        fileSize: entry.size,
        mtimeMs: entry.mtimeMs,
        title: entry.title,
        artist: entry.artist,
        album: entry.album,
        albumArtist: entry.albumArtist,
        genre: entry.genre,
        year: entry.year,
        trackNo: entry.trackNo,
        discNo: entry.discNo,
        duration: entry.duration,
        sampleRate: entry.sampleRate,
        bitDepth: entry.bitDepth,
        bitrate: entry.bitrate,
        codec: entry.codec,
        lossless: entry.lossless,
        hasCover: Boolean(entry.coverExt),
      })),
    };
  }

  function ensureManifest(): Promise<Manifest> {
    if (!pending) {
      pending = scan().finally(() => {
        pending = null;
      });
    }
    return pending;
  }

  async function handleAudio(req: IncomingMessage, res: ServerResponse, id: string): Promise<void> {
    let runtime = runtimeEntries.get(id);
    if (!runtime) {
      await ensureManifest();
      runtime = runtimeEntries.get(id);
    }
    if (!runtime) {
      sendJson(res, 404, { error: 'Track not found.' });
      return;
    }

    let stat;
    try {
      stat = await fsp.stat(runtime.abs);
    } catch {
      sendJson(res, 404, { error: 'The audio file is no longer available on disk.' });
      return;
    }

    const total = stat.size;
    const ext = extensionOf(runtime.abs);
    const headers: Record<string, string | number> = {
      'Content-Type': MIME_BY_EXT[ext] ?? 'application/octet-stream',
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-store',
    };

    let start = 0;
    let end = total - 1;
    let status = 200;
    const range = req.headers.range;
    if (typeof range === 'string' && range.trim()) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
      if (match) {
        const [, rawStart, rawEnd] = match;
        if (rawStart === '' && rawEnd === '') {
          res.writeHead(416, { 'Content-Range': `bytes */${total}` });
          res.end();
          return;
        }
        if (rawStart === '') {
          const suffix = Number(rawEnd);
          start = Number.isFinite(suffix) && suffix > 0 ? Math.max(0, total - suffix) : 0;
          end = total - 1;
        } else {
          start = Number(rawStart);
          end = rawEnd === '' ? total - 1 : Number(rawEnd);
        }
        if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start > end || start >= total) {
          res.writeHead(416, { 'Content-Range': `bytes */${total}` });
          res.end();
          return;
        }
        end = Math.min(end, total - 1);
        status = 206;
        headers['Content-Range'] = `bytes ${start}-${end}/${total}`;
      }
    }

    headers['Content-Length'] = total === 0 ? 0 : end - start + 1;
    res.writeHead(status, headers);
    if (req.method === 'HEAD' || total === 0) {
      res.end();
      return;
    }

    const stream = createReadStream(runtime.abs, { start, end });
    stream.on('error', () => {
      if (!res.headersSent) res.writeHead(500);
      res.destroy();
    });
    res.on('close', () => stream.destroy());
    stream.pipe(res);
  }

  async function handleCover(req: IncomingMessage, res: ServerResponse, id: string): Promise<void> {
    let runtime = runtimeEntries.get(id);
    if (!runtime) {
      await ensureManifest();
      runtime = runtimeEntries.get(id);
    }
    if (!runtime?.coverFile || !runtime.coverExt) {
      sendJson(res, 404, { error: 'No cover art for this track.' });
      return;
    }
    try {
      const data = await fsp.readFile(runtime.coverFile);
      res.writeHead(200, {
        'Content-Type': COVER_MIME[runtime.coverExt] ?? 'image/jpeg',
        'Content-Length': data.byteLength,
        'Cache-Control': 'public, max-age=86400',
      });
      res.end(req.method === 'HEAD' ? undefined : data);
    } catch {
      sendJson(res, 404, { error: 'No cover art for this track.' });
    }
  }

  function sendLyrics(res: ServerResponse, req: IncomingMessage, payload: LyricsPayload): void {
    const body = JSON.stringify(payload);
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': Buffer.byteLength(body),
      'Cache-Control': 'no-store',
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  }

  async function handleLyrics(req: IncomingMessage, res: ServerResponse, id: string): Promise<void> {
    let runtime = runtimeEntries.get(id);
    if (!runtime) {
      await ensureManifest();
      runtime = runtimeEntries.get(id);
    }
    if (!runtime) {
      sendJson(res, 404, { error: 'Track not found.' });
      return;
    }

    // 1. A hand-written .lrc file beside the song always wins.
    const sidecar = await readSidecarLyrics(runtime.abs);
    if (sidecar) {
      const synced = hasLrcTimestamps(sidecar);
      sendLyrics(res, req, {
        source: 'sidecar',
        synced,
        lrc: synced ? sidecar : null,
        plain: synced ? null : sidecar,
        instrumental: false,
        provider: null,
      });
      return;
    }

    // 2. Synced or plain lyrics embedded in the file's tags.
    if (runtime.lyricsLrc) {
      sendLyrics(res, req, {
        source: 'embedded',
        synced: true,
        lrc: runtime.lyricsLrc,
        plain: runtime.lyricsPlain,
        instrumental: false,
        provider: null,
      });
      return;
    }
    if (runtime.lyricsPlain) {
      sendLyrics(res, req, {
        source: 'embedded',
        synced: false,
        lrc: null,
        plain: runtime.lyricsPlain,
        instrumental: false,
        provider: null,
      });
      return;
    }

    // 3. Ask LRCLIB (cached under scripts/.cache/sona-lyrics).
    const payload = await lookupLyrics(lyricsCacheDir, {
      title: runtime.title,
      artist: runtime.artist,
      album: runtime.album,
      duration: runtime.duration,
    });
    sendLyrics(res, req, payload);
  }

  async function handleGenericLyrics(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD', 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'Method not allowed.' }));
      return;
    }
    const title = (url.searchParams.get('title') ?? '').trim().slice(0, 240);
    const artist = (url.searchParams.get('artist') ?? '').trim().slice(0, 240);
    const album = (url.searchParams.get('album') ?? '').trim().slice(0, 240);
    const rawDuration = Number(url.searchParams.get('duration') ?? '');
    const duration = Number.isFinite(rawDuration) && rawDuration > 0 ? rawDuration : 0;
    if (!title) {
      sendJson(res, 400, { error: 'A song title is required.' });
      return;
    }
    const input: LyricsLookupInput = { title, artist, album, duration };
    const payload = await lookupLyrics(lyricsCacheDir, input);
    sendLyrics(res, req, payload);
  }

  async function handle(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD', 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'Method not allowed.' }));
      return;
    }

    const rest = url.pathname.slice(API_PREFIX.length).replace(/^\/+|\/+$/g, '');
    const [kind, rawId, ...extra] = rest.split('/');
    if (extra.length > 0) {
      sendJson(res, 404, { error: 'Not found.' });
      return;
    }

    if (!kind) {
      const manifest = await ensureManifest();
      const body = JSON.stringify(manifest);
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': Buffer.byteLength(body),
        'Cache-Control': 'no-store',
      });
      res.end(req.method === 'HEAD' ? undefined : body);
      return;
    }

    let id: string;
    try {
      id = decodeURIComponent(rawId ?? '');
    } catch {
      sendJson(res, 400, { error: 'Invalid track id.' });
      return;
    }
    if (!id) {
      sendJson(res, 404, { error: 'Not found.' });
      return;
    }

    if (kind === 'audio') {
      await handleAudio(req, res, id);
    } else if (kind === 'cover') {
      await handleCover(req, res, id);
    } else if (kind === 'lyrics') {
      await handleLyrics(req, res, id);
    } else {
      sendJson(res, 404, { error: 'Not found.' });
    }
  }

  async function warmUp(): Promise<void> {
    const started = Date.now();
    try {
      const manifest = await ensureManifest();
      if (!loggedWarmUp) {
        loggedWarmUp = true;
        const target = resolveMusicDir(musicDirOverride);
        if (manifest.folder) {
          console.log(
            `  Local music: ${target} → ${manifest.count} tracks ready in ${((Date.now() - started) / 1000).toFixed(1)}s`,
          );
        } else {
          console.log(`  Local music: no folder found at ${target ?? '(disabled)'} — set SONA_LOCAL_MUSIC to change it.`);
        }
      }
    } catch (error) {
      console.warn('  Local music: scan failed —', error);
    }
  }

  return { handle, handleGenericLyrics, warmUp };
}

export function createLocalLibraryMiddleware(root: string, musicDirOverride?: string): LocalLibraryHandler {
  const api = createApi(root, musicDirOverride);

  const fail = (error: unknown, res: ServerResponse) => {
    console.error('[sona-local-library] Request failed:', error);
    if (!res.headersSent) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'Local library request failed.' }));
    } else {
      res.end();
    }
  };

  const handler = ((req: IncomingMessage, res: ServerResponse, next: () => void) => {
    let url: URL;
    try {
      url = new URL(req.url ?? '/', 'http://sona.local');
    } catch {
      next();
      return;
    }
    if (url.pathname === GENERIC_LYRICS_PATH) {
      void api.handleGenericLyrics(req, res, url).catch((error) => fail(error, res));
      return;
    }
    if (url.pathname !== API_PREFIX && !url.pathname.startsWith(`${API_PREFIX}/`)) {
      next();
      return;
    }
    void api.handle(req, res, url).catch((error) => fail(error, res));
  }) as LocalLibraryHandler;

  handler.warmUp = () => {
    void api.warmUp();
  };
  return handler;
}

/** Vite plugin: serves the local folder API from both `vite` (dev) and `vite preview`. */
export function localLibraryPlugin(options?: { musicDir?: string }): Plugin {
  let root = process.cwd();
  let handler: LocalLibraryHandler | null = null;

  const ensureHandler = () => {
    if (!handler) handler = createLocalLibraryMiddleware(root, options?.musicDir);
    return handler;
  };

  return {
    name: 'sona-local-library',
    configResolved(config) {
      root = config.root;
    },
    configureServer(server) {
      const middleware = ensureHandler();
      middleware.warmUp();
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      const middleware = ensureHandler();
      middleware.warmUp();
      server.middlewares.use(middleware);
    },
  };
}

import type { Track } from '../types';

/**
 * Client for the local-folder bridge (`scripts/local-library-plugin.ts`).
 *
 * When Sona is served by `npm run dev` or `npm run preview` on a computer that
 * has a music folder configured, `/api/local-library` lists the songs on disk.
 * On a static host that endpoint does not exist, so this quietly returns null
 * and the app falls back to the bundled samples and imported files.
 */

export interface FolderLibraryEntry {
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

export interface FolderLibraryResult {
  folder: string;
  tracks: Track[];
}

function apiUrl(pathname: string): string {
  const base = (import.meta.env.BASE_URL || '/').replace(/\/+$/, '');
  return `${base}/api/local-library${pathname}`;
}

function isEntry(value: unknown): value is FolderLibraryEntry {
  if (!value || typeof value !== 'object') return false;
  const item = value as Record<string, unknown>;
  return typeof item.id === 'string' && typeof item.file === 'string' && typeof item.title === 'string';
}

function text(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim() ? value.trim() : fallback;
}

function numberOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export async function fetchFolderLibrary(): Promise<FolderLibraryResult | null> {
  if (typeof fetch !== 'function') return null;

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 45000);
  try {
    const response = await fetch(apiUrl(''), {
      signal: controller.signal,
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) return null;
    const contentType = response.headers.get('content-type') ?? '';
    if (!contentType.includes('application/json')) return null;

    const data: unknown = await response.json();
    if (!data || typeof data !== 'object') return null;
    const payload = data as { folder?: unknown; tracks?: unknown };
    if (typeof payload.folder !== 'string' || !Array.isArray(payload.tracks)) return null;

    const entries = payload.tracks.filter(isEntry);
    if (entries.length === 0) return { folder: payload.folder, tracks: [] };

    const newest = Math.max(...entries.map((entry) => (Number.isFinite(entry.mtimeMs) ? entry.mtimeMs : 0)), 0);
    const baseTime = newest || Date.now();

    const tracks: Track[] = entries.map((entry, index) => {
      const fileName = text(entry.file, 'audio');
      const fallbackTitle = fileName.replace(/\.[^.]+$/, '') || 'Untitled';
      const artist = text(entry.artist, 'Unknown artist');
      const mtime = numberOrNull(entry.mtimeMs) ?? baseTime;
      const duration = numberOrNull(entry.duration) ?? 0;
      const fileSize = numberOrNull(entry.fileSize) ?? 0;
      return {
        id: `folder:${entry.id}`,
        title: text(entry.title, fallbackTitle),
        artist,
        album: text(entry.album, 'Singles'),
        albumArtist: text(entry.albumArtist, artist),
        genre: typeof entry.genre === 'string' && entry.genre.trim() ? entry.genre.trim() : null,
        year: numberOrNull(entry.year),
        trackNo: numberOrNull(entry.trackNo),
        discNo: numberOrNull(entry.discNo),
        duration,
        src: apiUrl(`/audio/${encodeURIComponent(entry.id)}`),
        cover: entry.hasCover
          ? apiUrl(`/cover/${encodeURIComponent(entry.id)}?v=${Math.round(mtime)}`)
          : null,
        source: 'folder',
        fileName,
        fingerprint: `folder:${entry.id}`,
        // Break identical copy timestamps in a stable, alphabetical order.
        addedAt: mtime - index,
        sampleRate: numberOrNull(entry.sampleRate),
        bitDepth: numberOrNull(entry.bitDepth),
        bitrate: numberOrNull(entry.bitrate),
        codec: typeof entry.codec === 'string' ? entry.codec : null,
        lossless: Boolean(entry.lossless),
        fileSize: fileSize > 0 ? fileSize : null,
      };
    });

    return { folder: payload.folder, tracks };
  } catch {
    // Static hosting, offline use or a disabled folder: simply no folder tracks.
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

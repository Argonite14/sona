export interface ParsedAudio {
  title: string;
  artist: string;
  album: string;
  albumArtist: string;
  genre: string | null;
  year: number | null;
  trackNo: number | null;
  discNo: number | null;
  duration: number;
  coverBlob: Blob | null;
  codec: string | null;
  sampleRate: number | null;
  bitDepth: number | null;
  bitrate: number | null;
  lossless: boolean;
  lyrics: string | null;
}

interface LyricsTagLike {
  text?: string;
  syncText?: Array<{ text?: string; timestamp?: number }>;
}

function lrcTimestamp(ms: number): string {
  const total = Math.max(0, Math.round(ms));
  const minutes = Math.floor(total / 60000);
  const seconds = Math.floor((total % 60000) / 1000);
  const millis = total % 1000;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(millis).padStart(3, '0')}`;
}

/** Converts embedded lyrics (synchronised or plain) into LRC text for the client parser. */
function embeddedLyricsFromCommon(common: { lyrics?: unknown }): string | null {
  const tags = Array.isArray(common.lyrics) ? (common.lyrics as LyricsTagLike[]) : [];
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
        .map((item) => ({ text: item.text.replace(/\r?\n/g, ' ').trim(), timestamp: item.timestamp }))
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
  return bestLrc ?? plain;
}

export const AUDIO_EXTENSIONS = [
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
] as const;

const AUDIO_ACCEPT = [
  'audio/*',
  ...AUDIO_EXTENSIONS.map((ext) => `.${ext}`),
  'audio/flac',
  'audio/x-flac',
].join(',');

export const AUDIO_INPUT_ACCEPT = AUDIO_ACCEPT;

export function fileExtension(name: string): string {
  const dot = name.lastIndexOf('.');
  if (dot < 0 || dot === name.length - 1) return '';
  return name.slice(dot + 1).toLowerCase();
}

export function isSupportedAudioFile(file: Pick<File, 'name' | 'type'>): boolean {
  const ext = fileExtension(file.name);
  if ((AUDIO_EXTENSIONS as readonly string[]).includes(ext)) return true;
  return file.type.startsWith('audio/');
}

function cleanText(value: string | undefined | null): string {
  return (value ?? '').replace(/\u0000/g, '').trim();
}

function fallbackFromFileName(fileName: string): {
  title: string;
  artist: string;
  trackNo: number | null;
  album: string;
} {
  const ext = fileExtension(fileName);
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
    title = split[2].trim() || title;
  }

  return { title, artist, trackNo, album: 'Singles' };
}

function toBlob(data: Uint8Array, format: string | undefined): Blob | null {
  try {
    let type = (format || 'image/jpeg').toLowerCase().trim();
    if (!type.startsWith('image/')) {
      if (type === 'jpg' || type === 'jpeg') type = 'image/jpeg';
      else if (type === 'png') type = 'image/png';
      else if (type === 'webp') type = 'image/webp';
      else if (type === 'gif') type = 'image/gif';
      else if (type === 'bmp') type = 'image/bmp';
      else return null;
    }
    const copy = new Uint8Array(data.byteLength);
    copy.set(data);
    return new Blob([copy.buffer], { type });
  } catch {
    return null;
  }
}

/**
 * Reads Vorbis comments / ID3 tags, embedded artwork and stream properties.
 * Falls back to a tidy filename-derived title when a file is untagged.
 */
export async function parseAudioFile(file: File): Promise<ParsedAudio> {
  const fallback = fallbackFromFileName(file.name);
  const fallbackDuration = 0;

  try {
    const { parseBlob } = await import('music-metadata');
    const metadata = await parseBlob(file, { duration: true, skipCovers: false });
    const common = metadata.common;
    const format = metadata.format;

    const title = cleanText(common.title) || fallback.title;
    const artist = cleanText(common.artist) || cleanText(common.artists?.[0]) || fallback.artist;
    const album = cleanText(common.album) || fallback.album;
    const albumArtist = cleanText(common.albumartist) || artist;

    let pictureBlob: Blob | null = null;
    const pictures = common.picture ?? [];
    if (pictures.length > 0) {
      // Prefer the front cover when several pictures are embedded.
      const front = pictures.find((pic) => /front/i.test(pic.type ?? '')) ?? pictures[0];
      const raw = front.data as unknown;
      let bytes: Uint8Array | null = null;
      if (raw instanceof Uint8Array) bytes = raw;
      else if (ArrayBuffer.isView(raw)) bytes = new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);
      else if (raw instanceof ArrayBuffer) bytes = new Uint8Array(raw);
      if (bytes) pictureBlob = toBlob(bytes, front.format);
    }

    const duration = Number.isFinite(format.duration) && (format.duration ?? 0) > 0 ? Number(format.duration) : fallbackDuration;
    const yearValue = common.year;
    const year = typeof yearValue === 'number' && Number.isFinite(yearValue) && yearValue > 0 ? Math.round(yearValue) : null;
    const genre = cleanText(common.genre?.[0]) || null;

    return {
      title,
      artist,
      album,
      albumArtist,
      genre,
      year,
      trackNo: typeof common.track?.no === 'number' ? common.track.no : fallback.trackNo,
      discNo: typeof common.disk?.no === 'number' ? common.disk.no : null,
      duration,
      coverBlob: pictureBlob,
      codec: format.codec ? String(format.codec) : null,
      sampleRate: typeof format.sampleRate === 'number' ? format.sampleRate : null,
      bitDepth: typeof format.bitsPerSample === 'number' ? format.bitsPerSample : null,
      bitrate: typeof format.bitrate === 'number' ? Math.round(format.bitrate) : null,
      lossless: Boolean(format.lossless),
      lyrics: embeddedLyricsFromCommon(common),
    };
  } catch (error) {
    console.warn(`[Sona] Could not read tags from ${file.name}; using the file name instead.`, error);
    const ext = fileExtension(file.name);
    const lossless = ext === 'flac' || ext === 'wav' || ext === 'wave' || ext === 'aiff' || ext === 'aif';
    return {
      title: fallback.title,
      artist: fallback.artist,
      album: fallback.album,
      albumArtist: fallback.artist,
      genre: null,
      year: null,
      trackNo: fallback.trackNo,
      discNo: null,
      duration: 0,
      coverBlob: null,
      codec: ext ? ext.toUpperCase() : null,
      sampleRate: null,
      bitDepth: null,
      bitrate: null,
      lossless,
      lyrics: null,
    };
  }
}

export type TrackSource = 'demo' | 'local' | 'folder';

export interface Track {
  id: string;
  title: string;
  artist: string;
  album: string;
  albumArtist: string;
  genre: string | null;
  year: number | null;
  trackNo: number | null;
  discNo: number | null;
  duration: number;
  src: string;
  cover: string | null;
  source: TrackSource;
  fileName: string;
  fingerprint: string;
  addedAt: number;
  sampleRate: number | null;
  bitDepth: number | null;
  bitrate: number | null;
  codec: string | null;
  lossless: boolean;
  fileSize: number | null;
  /** Lyrics embedded in an imported file (LRC or plain text), when present. */
  lyrics?: string | null;
}

export interface Album {
  id: string;
  title: string;
  artist: string;
  year: number | null;
  genre: string | null;
  cover: string | null;
  tracks: Track[];
  duration: number;
  addedAt: number;
  source: TrackSource;
}

export interface Artist {
  name: string;
  trackCount: number;
  albumCount: number;
  cover: string | null;
  tracks: Track[];
}

export type RepeatMode = 'off' | 'all' | 'one';

export type MainTab = 'home' | 'search' | 'library' | 'loved' | 'settings';
export type Theme = 'light' | 'dark' | 'system';
export type ResolvedTheme = 'light' | 'dark';

export type Route =
  | { name: MainTab; q?: string }
  | { name: 'album'; albumId: string };

export type ToastKind = 'info' | 'success' | 'error';

export interface ToastMessage {
  id: number;
  message: string;
  kind: ToastKind;
}

export interface ImportProgress {
  current: number;
  total: number;
  label: string;
}

export interface ImportResult {
  added: number;
  skipped: number;
  unsupported: number;
  sessionOnly: number;
}

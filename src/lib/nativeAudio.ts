import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import type { RepeatMode, Track } from '../types';
import { getStoredTrackRecord } from './db';

/**
 * True inside the Capacitor shell (Android / iOS), false in the browser PWA.
 * The native shell delegates audio to Media3 (Android) or AVPlayer (iOS) so
 * playback, lock-screen controls and track changes survive backgrounding.
 */
export const IS_NATIVE = Capacitor.isNativePlatform();

export interface NativeQueueItem {
  id: string;
  src: string;
  title: string;
  artist: string;
  album: string;
  artwork: string | null;
  duration: number;
}

export interface NativePlaybackState {
  currentId: string | null;
  currentIndex: number;
  position: number;
  duration: number;
  buffered: number;
  isPlaying: boolean;
  ended: boolean;
}

export interface NativeTimePayload {
  position: number;
  duration: number;
  buffered: number;
}

export interface NativeStatePayload {
  isPlaying: boolean;
  ended?: boolean;
  position?: number;
  currentId?: string | null;
  currentIndex?: number;
}

export interface NativeSyncOptions {
  items: NativeQueueItem[];
  currentIndex: number;
  repeat: RepeatMode;
  isPlaying: boolean;
  volume: number;
  startPosition: number;
  reload?: boolean;
}

interface SonaAudioPlugin {
  syncQueue(options: NativeSyncOptions): Promise<NativePlaybackState>;
  play(): Promise<NativePlaybackState>;
  pause(): Promise<NativePlaybackState>;
  seek(options: { time: number }): Promise<NativePlaybackState>;
  setVolume(options: { volume: number }): Promise<void>;
  stop(): Promise<NativePlaybackState>;
  getState(): Promise<NativePlaybackState>;
  addListener(eventName: string, listener: (data: never) => void): Promise<PluginListenerHandle>;
}

const SonaAudio = registerPlugin<SonaAudioPlugin>('SonaAudio');

const AUDIO_DIR = 'sona-audio';
const ART_DIR = 'sona-art';
const CACHE_PREFIX = 'sona-cache:';
// Base64 chunks written through the Capacitor bridge: large enough that
// multi-minute FLAC files only take a handful of calls, small enough to keep
// memory flat on low-end phones.
const AUDIO_CHUNK = 2 * 1024 * 1024;
const ART_CHUNK = 1024 * 1024;

function hashString(input: string): string {
  let hash = 5381;
  for (let i = 0; i < input.length; i += 1) {
    hash = ((hash << 5) + hash + input.charCodeAt(i)) >>> 0;
  }
  return hash.toString(36);
}

function safeStem(track: Track): string {
  const base = track.id.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'track';
  return `${base}_${hashString(`${track.id}|${track.fileSize ?? ''}`)}`;
}

function extensionFromName(name: string, fallback: string): string {
  const match = /\.([a-zA-Z0-9]{1,5})$/.exec(name);
  return match ? match[1].toLowerCase() : fallback;
}

function extensionForImage(type: string, url: string): string {
  const normalized = type.toLowerCase();
  if (normalized.includes('png')) return 'png';
  if (normalized.includes('jpeg') || normalized.includes('jpg')) return 'jpg';
  if (normalized.includes('webp')) return 'webp';
  if (normalized.includes('gif')) return 'gif';
  const match = /\.([a-zA-Z0-9]{2,5})(?:[?#]|$)/.exec(url);
  return match ? match[1].toLowerCase() : 'img';
}

function audioPathFor(track: Track): string {
  const ext = extensionFromName(track.fileName || track.src, 'audio');
  return `${AUDIO_DIR}/${safeStem(track)}.${ext}`;
}

function artworkKey(track: Track): string {
  return `${track.id}|${track.cover ?? ''}`;
}

/** Source URI handed to the native queue for a track whose file already exists (or is bundled). */
function readySourceFor(track: Track): string {
  if (track.source === 'local') {
    return `${CACHE_PREFIX}${audioPathFor(track)}`;
  }
  if (track.source === 'demo') {
    const marker = track.src.indexOf('/demo/');
    if (marker >= 0) return track.src.slice(marker);
    return track.src;
  }
  return track.src;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error ?? new Error('Could not read audio data.'));
    reader.onload = () => {
      const result = String(reader.result ?? '');
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.readAsDataURL(blob);
  });
}

async function statCacheFile(path: string): Promise<number | null> {
  try {
    const stat = await Filesystem.stat({ path, directory: Directory.Cache });
    return typeof stat.size === 'number' ? stat.size : -1;
  } catch {
    return null;
  }
}

async function deleteCacheFile(path: string): Promise<void> {
  try {
    await Filesystem.deleteFile({ path, directory: Directory.Cache });
  } catch {
    /* already gone */
  }
}

async function writeBlobToCache(path: string, blob: Blob, chunkSize: number): Promise<void> {
  const tempPath = `${path}.part`;
  // `writeFile` overwrites an existing file, so a stale partial copy (from an
  // interrupted earlier attempt) is replaced without a separate delete.
  const chunks = Math.max(1, Math.ceil(blob.size / chunkSize));
  for (let index = 0; index < chunks; index += 1) {
    const slice = blob.slice(index * chunkSize, Math.min(blob.size, (index + 1) * chunkSize));
    const base64 = await blobToBase64(slice);
    if (index === 0) {
      await Filesystem.writeFile({
        path: tempPath,
        data: base64,
        directory: Directory.Cache,
        recursive: true,
      });
    } else {
      await Filesystem.appendFile({
        path: tempPath,
        data: base64,
        directory: Directory.Cache,
      });
    }
  }
  // Swap the finished file into place so a half-written copy can never be
  // picked up by the native player.
  await deleteCacheFile(path);
  await Filesystem.rename({
    from: tempPath,
    to: path,
    directory: Directory.Cache,
    toDirectory: Directory.Cache,
  });
}

const audioJobs = new Map<string, Promise<string>>();
const artworkJobs = new Map<string, Promise<string | null>>();
const resolvedArtwork = new Map<string, string | null>();

async function readTrackBlob(track: Track): Promise<Blob> {
  const record = await getStoredTrackRecord(track.id);
  if (record?.audioBlob) return record.audioBlob;
  if (track.src.startsWith('blob:') || track.src.startsWith('data:')) {
    const response = await fetch(track.src);
    if (response.ok) return response.blob();
  }
  throw new Error(`The saved audio for “${track.title}” could not be found.`);
}

/**
 * Ensures a locally imported track has a file copy the native player can
 * open, and returns its `sona-cache:` URI. Demo and folder tracks are already
 * addressable natively, so they resolve immediately.
 */
export function materializeTrackAudio(track: Track): Promise<string> {
  if (track.source !== 'local') return Promise.resolve(readySourceFor(track));
  const path = audioPathFor(track);
  const existing = audioJobs.get(path);
  if (existing) return existing;
  const job = (async () => {
    const blob = await readTrackBlob(track);
    const size = await statCacheFile(path);
    if (size !== blob.size) {
      await writeBlobToCache(path, blob, AUDIO_CHUNK);
    }
    return `${CACHE_PREFIX}${path}`;
  })();
  audioJobs.set(path, job);
  job.catch(() => {
    audioJobs.delete(path);
  });
  return job;
}

/**
 * Makes artwork readable by the native player (notification / lock screen).
 * Artwork is optional: failures resolve to null instead of blocking playback.
 */
export function materializeTrackArtwork(track: Track): Promise<string | null> {
  const cover = track.cover;
  if (!cover || cover.startsWith('data:image/svg')) return Promise.resolve(null);
  const key = artworkKey(track);
  if (resolvedArtwork.has(key)) return Promise.resolve(resolvedArtwork.get(key) ?? null);
  const existing = artworkJobs.get(key);
  if (existing) return existing;
  const job = (async () => {
    let result: string | null = null;
    try {
      const response = await fetch(cover);
      if (response.ok) {
        const blob = await response.blob();
        const ext = extensionForImage(blob.type, cover);
        const path = `${ART_DIR}/${safeStem(track)}.${ext}`;
        const size = await statCacheFile(path);
        if (size !== blob.size) {
          await writeBlobToCache(path, blob, ART_CHUNK);
        }
        result = `${CACHE_PREFIX}${path}`;
      }
    } catch {
      result = null;
    }
    resolvedArtwork.set(key, result);
    return result;
  })();
  artworkJobs.set(key, job);
  return job;
}

/** Rewrites a cached local track from scratch (used to recover from a missing or evicted cache file). */
export async function rematerializeTrackAudio(track: Track): Promise<string> {
  if (track.source !== 'local') return readySourceFor(track);
  const path = audioPathFor(track);
  await deleteCacheFile(path);
  audioJobs.delete(path);
  return materializeTrackAudio(track);
}

/** Audio first (so it can start playing), then artwork; used for the current track. */
export async function prepareTrackForNative(track: Track): Promise<string> {
  const src = await materializeTrackAudio(track);
  await materializeTrackArtwork(track);
  return src;
}

export function queueItemFor(track: Track): NativeQueueItem {
  return {
    id: track.id,
    src: readySourceFor(track),
    title: track.title,
    artist: track.artist,
    album: track.album,
    artwork: resolvedArtwork.get(artworkKey(track)) ?? null,
    duration: track.duration || 0,
  };
}

/**
 * Builds the native queue for the JS queue. Local tracks point at their
 * deterministic cache path; `prepareTrackForNative` fills those files in
 * (current first, then upcoming tracks in the background).
 */
export function buildNativeQueue(queue: string[], byId: Map<string, Track>): NativeQueueItem[] {
  const items: NativeQueueItem[] = [];
  for (const id of queue) {
    const track = byId.get(id);
    if (track) items.push(queueItemFor(track));
  }
  return items;
}

export function refreshNativeArtwork(track: Track): string | null {
  return resolvedArtwork.get(artworkKey(track)) ?? null;
}

/** Removes cached audio/artwork for a track the user deleted from the library. */
export async function removeCachedTrackFiles(track: Track): Promise<void> {
  if (!IS_NATIVE) return;
  const paths = new Set<string>();
  if (track.source === 'local') {
    const audioPath = audioPathFor(track);
    paths.add(audioPath);
    paths.add(`${audioPath}.part`);
  }
  const stem = safeStem(track);
  for (const ext of ['png', 'jpg', 'jpeg', 'webp', 'gif', 'img']) {
    paths.add(`${ART_DIR}/${stem}.${ext}`);
  }
  await Promise.all(Array.from(paths).map((path) => deleteCacheFile(path)));
}

// MARK: - Capacitor bridge wrappers

export function getNativeState(): Promise<NativePlaybackState> {
  return SonaAudio.getState();
}

export function syncNativeQueue(options: NativeSyncOptions): Promise<NativePlaybackState> {
  return SonaAudio.syncQueue(options);
}

export function playNative(): Promise<NativePlaybackState> {
  return SonaAudio.play();
}

export function pauseNative(): Promise<NativePlaybackState> {
  return SonaAudio.pause();
}

export function seekNative(time: number): Promise<NativePlaybackState> {
  return SonaAudio.seek({ time });
}

export function setNativeVolume(volume: number): Promise<void> {
  return SonaAudio.setVolume({ volume });
}

export function stopNative(): Promise<NativePlaybackState> {
  return SonaAudio.stop();
}

export function onNativeTrack(listener: (state: NativePlaybackState) => void): Promise<PluginListenerHandle> {
  return SonaAudio.addListener('track', listener as (data: never) => void);
}

export function onNativeState(listener: (state: NativeStatePayload) => void): Promise<PluginListenerHandle> {
  return SonaAudio.addListener('state', listener as (data: never) => void);
}

export function onNativeTime(listener: (time: NativeTimePayload) => void): Promise<PluginListenerHandle> {
  return SonaAudio.addListener('time', listener as (data: never) => void);
}

export function onNativeError(listener: (error: { message: string }) => void): Promise<PluginListenerHandle> {
  return SonaAudio.addListener('error', listener as (data: never) => void);
}

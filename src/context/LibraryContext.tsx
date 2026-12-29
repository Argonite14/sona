import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { demoLibrary } from '../data/demo';
import { loadStoredTracks, removeStoredTrack, saveStoredTrack, type StoredTrackRecord } from '../lib/db';
import { pluralize } from '../lib/format';
import { fetchFolderLibrary } from '../lib/folderLibrary';
import { albumIdFor, buildAlbums, buildArtists } from '../lib/library';
import { isSupportedAudioFile, parseAudioFile } from '../lib/metadata';
import { removeCachedTrackFiles } from '../lib/nativeAudio';
import {
  loadFavorites,
  loadHiddenDemoIds,
  saveFavorites,
  saveHiddenDemoIds,
} from '../lib/storage';
import type { Album, Artist, ImportProgress, ImportResult, Track } from '../types';
import { useToast } from './ToastContext';

interface LibraryContextValue {
  tracks: Track[];
  /** Songs imported into the browser (IndexedDB). */
  localTracks: Track[];
  /** Songs streamed straight from a local PC folder (dev / preview server only). */
  folderTracks: Track[];
  /** Display name of the connected local folder, e.g. "Hi-lossless". */
  folderName: string | null;
  albums: Album[];
  artists: Artist[];
  tracksById: Map<string, Track>;
  albumIdByTrack: Map<string, string>;
  loading: boolean;
  importing: boolean;
  importProgress: ImportProgress | null;
  favorites: string[];
  favoriteSet: Set<string>;
  hiddenDemoCount: number;
  localBytes: number;
  folderBytes: number;
  addFiles: (files: File[]) => Promise<ImportResult>;
  removeTrack: (id: string) => Promise<void>;
  restoreDemoTracks: () => void;
  toggleFavorite: (id: string) => void;
  setLoved: (ids: string[], loved: boolean) => void;
  updateTrackDuration: (id: string, duration: number) => void;
}

const LibraryContext = createContext<LibraryContextValue | null>(null);

function baseName(fileName: string): string {
  return fileName.split(/[\\/]/).pop() ?? fileName;
}

function recordToTrack(record: StoredTrackRecord): { track: Track; audioUrl: string; coverUrl: string | null } {
  const audioUrl = URL.createObjectURL(record.audioBlob);
  const coverUrl = record.coverBlob ? URL.createObjectURL(record.coverBlob) : null;
  const track: Track = {
    id: record.id,
    title: record.title,
    artist: record.artist,
    album: record.album,
    albumArtist: record.albumArtist,
    genre: record.genre ?? null,
    year: record.year ?? null,
    trackNo: record.trackNo ?? null,
    discNo: record.discNo ?? null,
    duration: record.duration ?? 0,
    src: audioUrl,
    cover: coverUrl,
    source: 'local',
    fileName: record.fileName,
    fingerprint: record.fingerprint,
    addedAt: record.addedAt,
    sampleRate: record.sampleRate ?? null,
    bitDepth: record.bitDepth ?? null,
    bitrate: record.bitrate ?? null,
    codec: record.codec ?? null,
    lossless: Boolean(record.lossless),
    fileSize: record.fileSize ?? null,
    lyrics: record.lyrics ?? null,
  };
  return { track, audioUrl, coverUrl };
}

export function LibraryProvider({ children }: { children: ReactNode }) {
  const { showToast } = useToast();
  const [localTracks, setLocalTracks] = useState<Track[]>([]);
  const [folderTracks, setFolderTracks] = useState<Track[]>([]);
  const [folderName, setFolderName] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [favorites, setFavorites] = useState<string[]>(() => loadFavorites());
  const [hiddenDemoIds, setHiddenDemoIds] = useState<string[]>(() => loadHiddenDemoIds());
  const [importProgress, setImportProgress] = useState<ImportProgress | null>(null);
  const [importing, setImporting] = useState(false);

  const localTracksRef = useRef<Track[]>([]);
  localTracksRef.current = localTracks;
  const folderTracksRef = useRef<Track[]>([]);
  folderTracksRef.current = folderTracks;
  const importingRef = useRef(false);
  // Track object URLs so they can be revoked when tracks are removed/unmounted.
  const urlsRef = useRef(new Map<string, { audioUrl: string; coverUrl: string | null }>());

  useEffect(() => {
    let cancelled = false;
    (async () => {
      // Ask the local dev/preview bridge for the PC music folder in parallel with IndexedDB.
      const folderPromise = fetchFolderLibrary();

      try {
        const stored = await loadStoredTracks();
        if (!cancelled) {
          const existingFingerprints = new Set(localTracksRef.current.map((track) => track.fingerprint));
          const restored: Track[] = [];
          for (const record of stored) {
            if (existingFingerprints.has(record.fingerprint)) continue;
            const { track, audioUrl, coverUrl } = recordToTrack(record);
            urlsRef.current.set(track.id, { audioUrl, coverUrl });
            restored.push(track);
            existingFingerprints.add(track.fingerprint);
          }
          if (restored.length > 0) {
            setLocalTracks((prev) => {
              const ids = new Set(prev.map((track) => track.id));
              return [...prev, ...restored.filter((track) => !ids.has(track.id))];
            });
          }
        }
      } catch (error) {
        console.warn('[Sona] Stored library could not be restored.', error);
      }

      try {
        const folder = await folderPromise;
        if (!cancelled && folder) {
          folderTracksRef.current = folder.tracks;
          setFolderName(folder.folder);
          setFolderTracks(folder.tracks);
        }
      } catch (error) {
        console.warn('[Sona] Local folder could not be loaded.', error);
      }

      if (!cancelled) setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    return () => {
      for (const { audioUrl, coverUrl } of urlsRef.current.values()) {
        URL.revokeObjectURL(audioUrl);
        if (coverUrl) URL.revokeObjectURL(coverUrl);
      }
      urlsRef.current.clear();
    };
  }, []);

  useEffect(() => {
    saveFavorites(favorites);
  }, [favorites]);

  useEffect(() => {
    saveHiddenDemoIds(hiddenDemoIds);
  }, [hiddenDemoIds]);

  const tracks = useMemo(() => {
    const hidden = new Set(hiddenDemoIds);
    const visibleDemos = demoLibrary.filter((track) => !hidden.has(track.id));
    return [...visibleDemos, ...folderTracks, ...localTracks];
  }, [folderTracks, hiddenDemoIds, localTracks]);

  const tracksById = useMemo(() => new Map(tracks.map((track) => [track.id, track])), [tracks]);

  const albums = useMemo(() => buildAlbums(tracks), [tracks]);
  const artists = useMemo(() => buildArtists(tracks), [tracks]);

  const albumIdByTrack = useMemo(() => {
    const map = new Map<string, string>();
    for (const track of tracks) map.set(track.id, albumIdFor(track));
    return map;
  }, [tracks]);

  const favoriteSet = useMemo(() => new Set(favorites), [favorites]);
  const hiddenDemoCount = hiddenDemoIds.length;
  const localBytes = useMemo(() => localTracks.reduce((sum, track) => sum + (track.fileSize ?? 0), 0), [localTracks]);
  const folderBytes = useMemo(
    () => folderTracks.reduce((sum, track) => sum + (track.fileSize ?? 0), 0),
    [folderTracks],
  );

  const addFiles = useCallback(
    async (incoming: File[]): Promise<ImportResult> => {
      const result: ImportResult = { added: 0, skipped: 0, unsupported: 0, sessionOnly: 0 };
      if (!incoming.length) return result;
      if (importingRef.current) {
        showToast('An import is already running — hang tight.', 'info');
        return result;
      }

      const supported = incoming.filter((file) => isSupportedAudioFile(file));
      result.unsupported = incoming.length - supported.length;
      if (supported.length === 0) {
        showToast('No supported audio files found. Try FLAC, MP3, WAV, OGG or M4A.', 'info');
        return result;
      }

      importingRef.current = true;
      setImporting(true);
      setImportProgress({ current: 0, total: supported.length, label: supported[0].name });

      const known = new Set(localTracksRef.current.map((track) => track.fingerprint));
      // Files already streamed from the local PC folder should not be copied into IndexedDB again.
      const onDrive = new Set(
        folderTracksRef.current.map(
          (track) => `${baseName(track.fileName).toLowerCase()}:${track.fileSize ?? ''}`,
        ),
      );
      const batchStart = Date.now();

      try {
        for (let index = 0; index < supported.length; index += 1) {
          const file = supported[index];
          setImportProgress({ current: index + 1, total: supported.length, label: file.name });
          const fingerprint = `${file.name}:${file.size}`;
          if (known.has(fingerprint) || onDrive.has(`${file.name.toLowerCase()}:${file.size}`)) {
            result.skipped += 1;
            continue;
          }

          let parsed;
          try {
            parsed = await parseAudioFile(file);
          } catch (error) {
            console.warn('[Sona] Failed to read file', file.name, error);
            result.unsupported += 1;
            continue;
          }

          const id = `local:${crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${index}-${Math.random().toString(36).slice(2)}`}`;
          const addedAt = batchStart + index;
          const audioUrl = URL.createObjectURL(file);
          const coverUrl = parsed.coverBlob ? URL.createObjectURL(parsed.coverBlob) : null;
          const track: Track = {
            id,
            title: parsed.title,
            artist: parsed.artist,
            album: parsed.album,
            albumArtist: parsed.albumArtist,
            genre: parsed.genre,
            year: parsed.year,
            trackNo: parsed.trackNo,
            discNo: parsed.discNo,
            duration: parsed.duration,
            src: audioUrl,
            cover: coverUrl,
            source: 'local',
            fileName: file.name,
            fingerprint,
            addedAt,
            sampleRate: parsed.sampleRate,
            bitDepth: parsed.bitDepth,
            bitrate: parsed.bitrate,
            codec: parsed.codec,
            lossless: parsed.lossless,
            fileSize: file.size,
            lyrics: parsed.lyrics,
          };

          const record: StoredTrackRecord = {
            id: track.id,
            title: track.title,
            artist: track.artist,
            album: track.album,
            albumArtist: track.albumArtist,
            genre: track.genre,
            year: track.year,
            trackNo: track.trackNo,
            discNo: track.discNo,
            duration: track.duration,
            source: 'local',
            fileName: track.fileName,
            fingerprint: track.fingerprint,
            addedAt: track.addedAt,
            sampleRate: track.sampleRate,
            bitDepth: track.bitDepth,
            bitrate: track.bitrate,
            codec: track.codec,
            lossless: track.lossless,
            fileSize: track.fileSize,
            lyrics: parsed.lyrics,
            audioBlob: file,
            coverBlob: parsed.coverBlob,
          };
          const persisted = await saveStoredTrack(record);
          if (!persisted) result.sessionOnly += 1;

          urlsRef.current.set(id, { audioUrl, coverUrl });
          known.add(fingerprint);
          result.added += 1;
          setLocalTracks((prev) => [...prev, track]);

          // Let the browser paint the progress indicator between large files.
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
      } finally {
        importingRef.current = false;
        setImporting(false);
        setImportProgress(null);
      }

      if (result.added === 0) {
        if (result.skipped > 0) {
          showToast('Those songs are already in your library.', 'info');
        } else {
          showToast('Nothing new was added. Those files could not be read.', 'error');
        }
      } else {
        const parts = [`Added ${pluralize(result.added, 'song')} to your library.`];
        if (result.skipped > 0) parts.push(`${result.skipped} already here, skipped.`);
        if (result.sessionOnly > 0) {
          parts.push(`${result.sessionOnly} could not be saved for next time — browser storage is full.`);
        }
        showToast(parts.join(' '), result.sessionOnly > 0 ? 'info' : 'success');
      }

      return result;
    },
    [showToast],
  );

  const removeTrack = useCallback(
    async (id: string) => {
      const track = tracksById.get(id);
      if (!track) return;

      if (track.source === 'folder') {
        showToast(`“${track.title}” is streamed from your local folder, so it stays on your drive.`, 'info');
        return;
      }
      if (track.source === 'demo') {
        setHiddenDemoIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
      } else {
        const urls = urlsRef.current.get(id);
        setLocalTracks((prev) => prev.filter((item) => item.id !== id));
        urlsRef.current.delete(id);
        if (urls) {
          // Give the player a beat to release the source before revoking it.
          window.setTimeout(() => {
            URL.revokeObjectURL(urls.audioUrl);
            if (urls.coverUrl) URL.revokeObjectURL(urls.coverUrl);
          }, 250);
        }
        await removeStoredTrack(id);
        void removeCachedTrackFiles(track);
      }
      setFavorites((prev) => prev.filter((favId) => favId !== id));
      showToast(`Removed “${track.title}” from your library.`, 'info');
    },
    [showToast, tracksById],
  );

  const restoreDemoTracks = useCallback(() => {
    if (hiddenDemoIds.length === 0) return;
    setHiddenDemoIds([]);
    showToast('Sample tracks restored.', 'success');
  }, [hiddenDemoIds.length, showToast]);

  const toggleFavorite = useCallback((id: string) => {
    setFavorites((prev) => (prev.includes(id) ? prev.filter((favId) => favId !== id) : [...prev, id]));
  }, []);

  const setLoved = useCallback((ids: string[], loved: boolean) => {
    setFavorites((prev) => {
      const next = new Set(prev);
      for (const id of ids) {
        if (loved) next.add(id);
        else next.delete(id);
      }
      return Array.from(next);
    });
  }, []);

  const updateTrackDuration = useCallback((id: string, duration: number) => {
    if (!Number.isFinite(duration) || duration <= 0) return;
    setLocalTracks((prev) => {
      let changed = false;
      const next = prev.map((track) => {
        if (track.id !== id) return track;
        if (Math.abs(track.duration - duration) < 0.75) return track;
        changed = true;
        return { ...track, duration };
      });
      return changed ? next : prev;
    });
  }, []);

  const value = useMemo<LibraryContextValue>(
    () => ({
      tracks,
      localTracks,
      folderTracks,
      folderName,
      albums,
      artists,
      tracksById,
      albumIdByTrack,
      loading,
      importing,
      importProgress,
      favorites,
      favoriteSet,
      hiddenDemoCount,
      localBytes,
      folderBytes,
      addFiles,
      removeTrack,
      restoreDemoTracks,
      toggleFavorite,
      setLoved,
      updateTrackDuration,
    }),
    [
      tracks,
      localTracks,
      folderTracks,
      folderName,
      albums,
      artists,
      tracksById,
      albumIdByTrack,
      loading,
      importing,
      importProgress,
      favorites,
      favoriteSet,
      hiddenDemoCount,
      localBytes,
      folderBytes,
      addFiles,
      removeTrack,
      restoreDemoTracks,
      toggleFavorite,
      setLoved,
      updateTrackDuration,
    ],
  );

  return <LibraryContext.Provider value={value}>{children}</LibraryContext.Provider>;
}

export function useLibrary(): LibraryContextValue {
  const context = useContext(LibraryContext);
  if (!context) throw new Error('useLibrary must be used inside LibraryProvider');
  return context;
}

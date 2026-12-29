export interface StoredTrackRecord {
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
  source: 'local';
  fileName: string;
  fingerprint: string;
  addedAt: number;
  sampleRate: number | null;
  bitDepth: number | null;
  bitrate: number | null;
  codec: string | null;
  lossless: boolean;
  fileSize: number | null;
  /** Lyrics embedded in the audio file, when present (optional for older records). */
  lyrics?: string | null;
  audioBlob: Blob;
  coverBlob: Blob | null;
}

const DB_NAME = 'sona-library';
const DB_VERSION = 1;
const STORE_NAME = 'tracks';

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDatabase(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(DB_NAME, DB_VERSION);
    } catch {
      resolve(null);
      return;
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('fingerprint', 'fingerprint', { unique: false });
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    request.onerror = () => resolve(null);
    request.onblocked = () => resolve(null);
  });
  return dbPromise;
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
  });
}

export async function loadStoredTracks(): Promise<StoredTrackRecord[]> {
  const db = await openDatabase();
  if (!db) return [];
  try {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const records = await requestToPromise(store.getAll() as IDBRequest<StoredTrackRecord[]>);
    return records
      .filter((record) => record && record.audioBlob instanceof Blob)
      .sort((a, b) => a.addedAt - b.addedAt);
  } catch (error) {
    console.warn('[Sona] Could not load the saved library.', error);
    return [];
  }
}

/** Returns false when the browser refuses to persist (private mode, quota, no IndexedDB). */
export async function saveStoredTrack(record: StoredTrackRecord): Promise<boolean> {
  const db = await openDatabase();
  if (!db) return false;
  try {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(record);
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('IndexedDB write failed'));
      tx.onabort = () => reject(tx.error ?? new Error('IndexedDB write aborted'));
    });
    return true;
  } catch (error) {
    console.warn('[Sona] Could not save a track to browser storage.', error);
    return false;
  }
}

/** Looks up one saved track (used to copy imported audio to the native player's cache). */
export async function getStoredTrackRecord(id: string): Promise<StoredTrackRecord | null> {
  const db = await openDatabase();
  if (!db) return null;
  try {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const record = await requestToPromise(
      tx.objectStore(STORE_NAME).get(id) as IDBRequest<StoredTrackRecord | undefined>,
    );
    return record && record.audioBlob instanceof Blob ? record : null;
  } catch (error) {
    console.warn('[Sona] Could not read a saved track from browser storage.', error);
    return null;
  }
}

export async function removeStoredTrack(id: string): Promise<void> {
  const db = await openDatabase();
  if (!db) return;
  try {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    await new Promise<void>((resolve) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
  } catch (error) {
    console.warn('[Sona] Could not remove a track from browser storage.', error);
  }
}

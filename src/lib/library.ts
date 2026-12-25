import type { Album, Artist, Track } from '../types';
import { hashString, normalizeText } from './format';

function albumKey(track: Track): string {
  return [
    normalizeText(track.albumArtist || track.artist || 'Unknown artist'),
    normalizeText(track.album || 'Unknown album'),
    track.year ?? '',
  ].join('\u0000');
}

export function albumIdFor(track: Track): string {
  return `album-${hashString(albumKey(track)).toString(36)}`;
}

function compareAlbumTracks(a: Track, b: Track): number {
  const discA = a.discNo ?? 1;
  const discB = b.discNo ?? 1;
  if (discA !== discB) return discA - discB;
  const noA = a.trackNo ?? Number.MAX_SAFE_INTEGER;
  const noB = b.trackNo ?? Number.MAX_SAFE_INTEGER;
  if (noA !== noB) return noA - noB;
  return a.title.localeCompare(b.title, undefined, { sensitivity: 'base' });
}

export function buildAlbums(tracks: Track[]): Album[] {
  const groups = new Map<string, Track[]>();
  for (const track of tracks) {
    const id = albumIdFor(track);
    const list = groups.get(id);
    if (list) list.push(track);
    else groups.set(id, [track]);
  }

  const albums: Album[] = [];
  for (const [id, list] of groups) {
    const sorted = [...list].sort(compareAlbumTracks);
    const first = sorted[0];
    const cover = sorted.find((track) => track.cover)?.cover ?? null;
    albums.push({
      id,
      title: first.album || 'Unknown album',
      artist: first.albumArtist || first.artist || 'Unknown artist',
      year: sorted.find((track) => track.year != null)?.year ?? null,
      genre: sorted.find((track) => track.genre)?.genre ?? null,
      cover,
      tracks: sorted,
      duration: sorted.reduce((sum, track) => sum + (track.duration || 0), 0),
      addedAt: Math.max(...sorted.map((track) => track.addedAt)),
      source: sorted.some((track) => track.source === 'folder')
        ? 'folder'
        : sorted.some((track) => track.source === 'local')
          ? 'local'
          : 'demo',
    });
  }

  return albums.sort((a, b) => b.addedAt - a.addedAt || a.title.localeCompare(b.title));
}

export function buildArtists(tracks: Track[]): Artist[] {
  const groups = new Map<string, { name: string; tracks: Track[]; albums: Set<string> }>();
  for (const track of tracks) {
    const name = track.albumArtist || track.artist || 'Unknown artist';
    const key = normalizeText(name);
    const existing = groups.get(key);
    if (existing) {
      existing.tracks.push(track);
      existing.albums.add(albumIdFor(track));
    } else {
      groups.set(key, { name, tracks: [track], albums: new Set([albumIdFor(track)]) });
    }
  }

  return Array.from(groups.values())
    .map(({ name, tracks: artistTracks, albums }) => ({
      name,
      trackCount: artistTracks.length,
      albumCount: albums.size,
      cover: artistTracks.find((track) => track.cover)?.cover ?? null,
      tracks: artistTracks,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

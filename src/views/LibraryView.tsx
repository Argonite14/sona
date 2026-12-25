import { useMemo, useState } from 'react';
import {
  ArrowDownUp,
  Disc3,
  FileUp,
  FolderOpen,
  HardDrive,
  Music2,
  Play,
  RotateCcw,
  Shuffle,
  User,
  X,
} from 'lucide-react';
import { AlbumCard } from '../components/AlbumCard';
import { CoverArt } from '../components/CoverArt';
import { EmptyState } from '../components/EmptyState';
import { TrackRow } from '../components/TrackRow';
import { useLibrary } from '../context/LibraryContext';
import { usePlayer } from '../context/PlayerContext';
import { formatBytes, pluralize } from '../lib/format';
import type { Artist } from '../types';

interface LibraryViewProps {
  onOpenAlbum: (albumId: string) => void;
  onImportFiles: () => void;
  onImportFolder: () => void;
}

type LibraryTab = 'albums' | 'songs' | 'artists';
type SortMode = 'recent' | 'title' | 'artist' | 'album';

const SORT_LABELS: Record<SortMode, string> = {
  recent: 'Recently added',
  title: 'Title A–Z',
  artist: 'Artist A–Z',
  album: 'Album A–Z',
};

export function LibraryView({ onOpenAlbum, onImportFiles, onImportFolder }: LibraryViewProps) {
  const {
    tracks,
    localTracks,
    folderTracks,
    folderName,
    albums,
    artists,
    localBytes,
    folderBytes,
    hiddenDemoCount,
    restoreDemoTracks,
  } = useLibrary();
  const player = usePlayer();
  const [tab, setTab] = useState<LibraryTab>('albums');
  const [sort, setSort] = useState<SortMode>('recent');
  const [artistFilter, setArtistFilter] = useState<string | null>(null);

  const sortedTracks = useMemo(() => {
    let list = [...tracks];
    if (artistFilter) {
      list = list.filter((track) => (track.albumArtist || track.artist) === artistFilter);
    }
    const byTitle = (a: (typeof list)[number], b: (typeof list)[number]) =>
      a.title.localeCompare(b.title, undefined, { sensitivity: 'base' });
    switch (sort) {
      case 'title':
        list.sort(byTitle);
        break;
      case 'artist':
        list.sort(
          (a, b) =>
            a.artist.localeCompare(b.artist, undefined, { sensitivity: 'base' }) || byTitle(a, b),
        );
        break;
      case 'album':
        list.sort(
          (a, b) =>
            a.album.localeCompare(b.album, undefined, { sensitivity: 'base' }) ||
            (a.discNo ?? 1) - (b.discNo ?? 1) ||
            (a.trackNo ?? 0) - (b.trackNo ?? 0) ||
            byTitle(a, b),
        );
        break;
      default:
        list.sort((a, b) => b.addedAt - a.addedAt);
        break;
    }
    return list;
  }, [artistFilter, sort, tracks]);

  const songQueueIds = sortedTracks.map((track) => track.id);

  const playAll = () => {
    if (tracks.length > 0) player.playCollection(tracks.map((track) => track.id), { shuffle: false });
  };

  const shuffleAll = () => {
    if (tracks.length > 0) player.playCollection(tracks.map((track) => track.id), { shuffle: true });
  };

  const chooseArtist = (artist: Artist) => {
    setArtistFilter(artist.name);
    setSort('album');
    setTab('songs');
  };

  const tabs: { key: LibraryTab; label: string; icon: typeof Disc3; count: number }[] = [
    { key: 'albums', label: 'Albums', icon: Disc3, count: albums.length },
    { key: 'songs', label: 'Songs', icon: Music2, count: tracks.length },
    { key: 'artists', label: 'Artists', icon: User, count: artists.length },
  ];

  return (
    <div className="view library-view">
      <header className="page-head page-head--actions">
        <div>
          <p className="eyebrow">Your collection</p>
          <h1 className="page-title">Library</h1>
          <p className="page-sub">
            {tracks.length > 0
              ? `${pluralize(tracks.length, 'song')} · ${pluralize(albums.length, 'album')} · ${pluralize(artists.length, 'artist')}`
              : 'Albums, songs and artists, all in one calm place.'}
          </p>
        </div>
        {tracks.length > 0 && (
          <div className="page-actions">
            <button type="button" className="btn btn--primary" onClick={playAll}>
              <Play size={15} strokeWidth={1.9} fill="currentColor" aria-hidden="true" />
              Play all
            </button>
            <button type="button" className="btn btn--soft" onClick={shuffleAll}>
              <Shuffle size={15} strokeWidth={2} aria-hidden="true" />
              Shuffle
            </button>
          </div>
        )}
      </header>

      {(localTracks.length > 0 || folderTracks.length > 0) && (
        <div className="library-source-notes">
          {folderTracks.length > 0 && (
            <p className="library-storage-note library-storage-note--folder">
              <HardDrive size={14} strokeWidth={1.9} aria-hidden="true" />
              <span>
                {pluralize(folderTracks.length, 'song')} streamed from “{folderName ?? 'local folder'}”
                {folderBytes > 0 ? ` · ${formatBytes(folderBytes)}` : ''} — nothing copied
              </span>
            </p>
          )}
          {localTracks.length > 0 && (
            <p className="library-storage-note">
              <HardDrive size={14} strokeWidth={1.9} aria-hidden="true" />
              <span>
                {pluralize(localTracks.length, 'imported song')} saved on this device
                {localBytes > 0 ? ` · ${formatBytes(localBytes)}` : ''}
              </span>
            </p>
          )}
        </div>
      )}

      {tracks.length === 0 ? (
        <EmptyState
          icon={<Music2 size={30} strokeWidth={1.6} />}
          title="Nothing here yet"
          text="Add FLAC files or a whole folder and Sona will read the tags, pull out the cover art and keep everything on this device."
        >
          <button type="button" className="btn btn--primary" onClick={onImportFiles}>
            <FileUp size={16} strokeWidth={1.9} aria-hidden="true" />
            Import files
          </button>
          <button type="button" className="btn btn--soft" onClick={onImportFolder}>
            <FolderOpen size={16} strokeWidth={1.9} aria-hidden="true" />
            Import folder
          </button>
          {hiddenDemoCount > 0 && (
            <button type="button" className="btn btn--ghost" onClick={restoreDemoTracks}>
              <RotateCcw size={15} strokeWidth={2} aria-hidden="true" />
              Restore sample tracks
            </button>
          )}
        </EmptyState>
      ) : (
        <>
          <div className="segmented" role="tablist" aria-label="Browse your library">
            {tabs.map(({ key, label, icon: Icon, count }) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={tab === key}
                className={`segmented__item ${tab === key ? 'is-active' : ''}`}
                onClick={() => setTab(key)}
              >
                <Icon size={16} strokeWidth={1.9} aria-hidden="true" />
                <span>{label}</span>
                <span className="segmented__count">{count}</span>
              </button>
            ))}
          </div>

          {tab === 'albums' && (
            <section className="library-panel" role="tabpanel" aria-label="Albums">
              <div className="album-grid">
                {albums.map((album) => (
                  <AlbumCard key={album.id} album={album} onOpen={onOpenAlbum} />
                ))}
              </div>
            </section>
          )}

          {tab === 'songs' && (
            <section className="library-panel" role="tabpanel" aria-label="Songs">
              <div className="list-toolbar">
                <div className="list-toolbar__left">
                  <span className="list-toolbar__count">
                    {artistFilter
                      ? `${pluralize(sortedTracks.length, 'song')} by ${artistFilter}`
                      : pluralize(sortedTracks.length, 'song')}
                  </span>
                  {artistFilter && (
                    <button
                      type="button"
                      className="filter-pill"
                      onClick={() => setArtistFilter(null)}
                      aria-label={`Clear artist filter ${artistFilter}`}
                    >
                      {artistFilter}
                      <X size={13} strokeWidth={2.2} aria-hidden="true" />
                    </button>
                  )}
                </div>
                <label className="sort-select">
                  <ArrowDownUp size={14} strokeWidth={2} aria-hidden="true" />
                  <span className="sr-only">Sort songs</span>
                  <select value={sort} onChange={(event) => setSort(event.target.value as SortMode)} aria-label="Sort songs">
                    {(Object.keys(SORT_LABELS) as SortMode[]).map((mode) => (
                      <option key={mode} value={mode}>
                        {SORT_LABELS[mode]}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {sortedTracks.length === 0 ? (
                <EmptyState
                  icon={<User size={28} strokeWidth={1.6} />}
                  title="No songs here"
                  text="Nothing matches this filter right now."
                  compact
                >
                  <button type="button" className="btn btn--soft" onClick={() => setArtistFilter(null)}>
                    Clear filter
                  </button>
                </EmptyState>
              ) : (
                <div className="track-list">
                  {sortedTracks.map((track, index) => (
                    <TrackRow
                      key={track.id}
                      track={track}
                      queueIds={songQueueIds}
                      index={index}
                      variant="list"
                      showAlbum
                      onOpenAlbum={onOpenAlbum}
                    />
                  ))}
                </div>
              )}
            </section>
          )}

          {tab === 'artists' && (
            <section className="library-panel" role="tabpanel" aria-label="Artists">
              <div className="artist-grid artist-grid--wide">
                {artists.map((artist) => (
                  <article key={artist.name} className="artist-card">
                    <button
                      type="button"
                      className="artist-card__main"
                      onClick={() => chooseArtist(artist)}
                      aria-label={`Show songs by ${artist.name}`}
                    >
                      <CoverArt src={artist.cover} title={artist.name} artist="Artist" className="artist-card__art" />
                      <span className="artist-card__text">
                        <strong>{artist.name}</strong>
                        <span>
                          {pluralize(artist.trackCount, 'song')} · {pluralize(artist.albumCount, 'album')}
                        </span>
                      </span>
                    </button>
                    <button
                      type="button"
                      className="artist-card__play"
                      onClick={() =>
                        player.playCollection(
                          artist.tracks.map((track) => track.id),
                          { shuffle: false },
                        )
                      }
                      aria-label={`Play songs by ${artist.name}`}
                      title="Play artist"
                    >
                      <Play size={15} strokeWidth={1.9} fill="currentColor" aria-hidden="true" />
                    </button>
                  </article>
                ))}
              </div>
            </section>
          )}

          {hiddenDemoCount > 0 && (
            <div className="notice">
              <div className="notice__text">
                <RotateCcw size={16} strokeWidth={1.9} aria-hidden="true" />
                <span>
                  {pluralize(hiddenDemoCount, 'sample track')} hidden from your library.
                </span>
              </div>
              <button type="button" className="text-btn" onClick={restoreDemoTracks}>
                Restore
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

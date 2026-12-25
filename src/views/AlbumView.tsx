import { useState } from 'react';
import {
  ChevronLeft,
  Disc3,
  Heart,
  ListPlus,
  LoaderCircle,
  MoreHorizontal,
  Pause,
  Play,
  Search,
  Shuffle,
} from 'lucide-react';
import { CoverArt } from '../components/CoverArt';
import { EmptyState } from '../components/EmptyState';
import { TrackRow } from '../components/TrackRow';
import { useLibrary } from '../context/LibraryContext';
import { usePlayer } from '../context/PlayerContext';
import { useToast } from '../context/ToastContext';
import { formatLongTime, formatQuality, pluralize } from '../lib/format';

interface AlbumViewProps {
  albumId: string;
  onNavigate: (path: string) => void;
}

export function AlbumView({ albumId, onNavigate }: AlbumViewProps) {
  const { albums, favoriteSet, setLoved, loading } = useLibrary();
  const player = usePlayer();
  const { showToast } = useToast();
  const [detailsOpen, setDetailsOpen] = useState(false);

  const album = albums.find((item) => item.id === albumId);

  if (!album) {
    return (
      <div className="view album-view">
        <div className="album-topbar">
          <button
            type="button"
            className="icon-btn album-topbar__btn"
            onClick={() => onNavigate('/library')}
            aria-label="Back to library"
          >
            <ChevronLeft size={24} strokeWidth={1.9} aria-hidden="true" />
          </button>
          <span className="album-topbar__label">Album</span>
          <span className="album-topbar__spacer" aria-hidden="true" />
        </div>
        {loading ? (
          <div className="album-loading" role="status">
            <LoaderCircle size={24} strokeWidth={2} className="spin" aria-hidden="true" />
            <span>Opening album…</span>
          </div>
        ) : (
          <EmptyState
            icon={<Disc3 size={30} strokeWidth={1.6} />}
            title="Album not found"
            text="It may have been removed from your library, or the link might be out of date."
          >
            <button type="button" className="btn btn--primary" onClick={() => onNavigate('/library')}>
              Back to library
            </button>
          </EmptyState>
        )}
      </div>
    );
  }

  const albumIds = album.tracks.map((track) => track.id);
  const albumActive = Boolean(player.currentTrack && albumIds.includes(player.currentTrack.id));
  const albumIsPlaying = albumActive && player.isPlaying;
  const allLoved = album.tracks.length > 0 && album.tracks.every((track) => favoriteSet.has(track.id));
  const lossless = album.tracks.every((track) => track.lossless);
  const firstTrack = album.tracks[0];

  const handlePrimary = () => {
    if (albumActive) {
      player.togglePlay();
      return;
    }
    player.playCollection(albumIds, { shuffle: false });
  };

  const handleShuffle = () => {
    player.playCollection(albumIds, { shuffle: true });
  };

  const handleLoveAll = () => {
    setLoved(albumIds, !allLoved);
    showToast(
      allLoved
        ? `Removed ${pluralize(album.tracks.length, 'song')} from Loved.`
        : `Added all ${pluralize(album.tracks.length, 'song')} to Loved.`,
      'success',
    );
  };

  const handlePlayNext = () => {
    player.playNext(albumIds);
  };

  const openSearch = (query: string) => {
    onNavigate(`/search?q=${encodeURIComponent(query)}`);
  };

  return (
    <div className="view album-view">
      <div className="album-topbar">
        <button
          type="button"
          className="icon-btn album-topbar__btn"
          onClick={() => onNavigate('/library')}
          aria-label="Back to library"
          title="Back to library"
        >
          <ChevronLeft size={24} strokeWidth={1.9} aria-hidden="true" />
        </button>
        <span className="album-topbar__label">Album</span>
        <button
          type="button"
          className="icon-btn album-topbar__btn"
          onClick={() => openSearch(album.title)}
          aria-label={`Search for ${album.title}`}
          title="Search"
        >
          <Search size={20} strokeWidth={1.9} aria-hidden="true" />
        </button>
      </div>

      <header className="album-hero">
        <div className="album-hero__art-wrap">
          <CoverArt
            src={album.cover}
            title={album.title}
            artist={album.artist}
            className="album-hero__art"
            eager
          />
        </div>

        <div className="album-hero__info">
          <p className="album-hero__eyebrow">
            Album · {pluralize(album.tracks.length, 'song')}
            {album.year ? ` · ${album.year}` : ''}
          </p>
          <h1 className="album-hero__title">{album.title}</h1>
          <div className="album-hero__byline">
            <button
              type="button"
              className="album-hero__artist"
              onClick={() => openSearch(album.artist)}
              title={`Find more from ${album.artist}`}
            >
              {album.artist}
            </button>
            {album.genre && <span className="album-hero__genre">{album.genre}</span>}
          </div>

          <div className="album-hero__rounds" role="group" aria-label="Album actions">
            <button
              type="button"
              className={`round-btn ${allLoved ? 'is-loved' : ''}`}
              onClick={handleLoveAll}
              aria-pressed={allLoved}
              aria-label={allLoved ? 'Remove all songs from Loved' : 'Love all songs'}
              title={allLoved ? 'Remove album from Loved' : 'Love all songs'}
            >
              <Heart size={18} strokeWidth={1.9} fill={allLoved ? 'currentColor' : 'none'} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="round-btn"
              onClick={handlePlayNext}
              aria-label="Play album next"
              title="Play next"
            >
              <ListPlus size={19} strokeWidth={1.9} aria-hidden="true" />
            </button>
            <button
              type="button"
              className={`round-btn ${detailsOpen ? 'is-active' : ''}`}
              onClick={() => setDetailsOpen((open) => !open)}
              aria-expanded={detailsOpen}
              aria-controls="album-details"
              aria-label="Album details"
              title="Album details"
            >
              <MoreHorizontal size={20} strokeWidth={1.9} aria-hidden="true" />
            </button>
          </div>

          <div className="album-hero__actions">
            <button type="button" className="btn btn--primary btn--pill" onClick={handlePrimary}>
              {albumIsPlaying ? (
                <Pause size={16} strokeWidth={1.7} fill="currentColor" aria-hidden="true" />
              ) : (
                <Play size={16} strokeWidth={1.7} fill="currentColor" aria-hidden="true" />
              )}
              {albumIsPlaying ? 'Pause' : 'Play'}
            </button>
            <button type="button" className="btn btn--soft btn--pill" onClick={handleShuffle}>
              <Shuffle size={16} strokeWidth={2} aria-hidden="true" />
              Shuffle
            </button>
          </div>

          {detailsOpen && (
            <dl className="album-details" id="album-details">
              <div>
                <dt>Length</dt>
                <dd>{formatLongTime(album.duration)}</dd>
              </div>
              {album.genre && (
                <div>
                  <dt>Genre</dt>
                  <dd>{album.genre}</dd>
                </div>
              )}
              {firstTrack && (
                <div>
                  <dt>Format</dt>
                  <dd>{formatQuality(firstTrack).split(' · ')[0]}</dd>
                </div>
              )}
              <div>
                <dt>Source</dt>
                <dd>
                  {album.source === 'folder'
                    ? 'Streamed from your local folder'
                    : album.source === 'local'
                      ? 'Stored on this device'
                      : 'Sample album, made for Sona'}
                </dd>
              </div>
            </dl>
          )}
        </div>
      </header>

      <section className="album-tracks" aria-label={`Songs on ${album.title}`}>
        <div className="track-list track-list--album">
          {album.tracks.map((track, index) => (
            <TrackRow
              key={track.id}
              track={track}
              queueIds={albumIds}
              index={index}
              variant="album"
            />
          ))}
        </div>
      </section>

      <footer className="album-foot">
        <span>
          {pluralize(album.tracks.length, 'song')}
          {album.duration > 0 ? ` · ${formatLongTime(album.duration)}` : ''}
        </span>
        <span className="album-foot__quality">
          <Disc3 size={13} strokeWidth={1.9} aria-hidden="true" />
          {lossless ? 'Lossless audio' : 'High quality audio'}
          {' · '}
          {album.source === 'folder' ? 'Local folder' : album.source === 'local' ? 'On this device' : 'Sample album'}
        </span>
      </footer>
    </div>
  );
}

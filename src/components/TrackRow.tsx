import { Heart, MoreHorizontal } from 'lucide-react';
import type { MouseEvent } from 'react';
import { useLibrary } from '../context/LibraryContext';
import { usePlayer } from '../context/PlayerContext';
import { useTrackMenu } from '../context/TrackMenuContext';
import { formatTime } from '../lib/format';
import type { Track } from '../types';
import { CoverArt } from './CoverArt';
import { Equalizer } from './Equalizer';

interface TrackRowProps {
  track: Track;
  queueIds: string[];
  index: number;
  variant?: 'album' | 'list';
  showAlbum?: boolean;
  onOpenAlbum?: (albumId: string) => void;
}

/**
 * A song row used in album track lists and in list contexts (Library, Home,
 * Search, Loved). The main click target plays the song within the given queue.
 */
export function TrackRow({
  track,
  queueIds,
  index,
  variant = 'list',
  showAlbum = false,
  onOpenAlbum,
}: TrackRowProps) {
  const { currentTrack, isPlaying, playTrack } = usePlayer();
  const { favoriteSet, toggleFavorite, albumIdByTrack } = useLibrary();
  const { openTrackMenu } = useTrackMenu();

  const active = currentTrack?.id === track.id;
  const playing = active && isPlaying;
  const loved = favoriteSet.has(track.id);
  const albumId = albumIdByTrack.get(track.id);

  const displayNumber = String(track.trackNo ?? index + 1).padStart(2, '0');
  const handlePlay = () => {
    playTrack(track.id, queueIds);
  };

  const handleMenu = (event: MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    openTrackMenu(track.id, event.currentTarget);
  };

  const handleAlbumClick = (event: MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    if (albumId && onOpenAlbum) onOpenAlbum(albumId);
  };

  return (
    <div
      className={[
        'track-row',
        `track-row--${variant}`,
        active ? 'is-active' : '',
        variant === 'list' && showAlbum ? 'has-album' : '',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <button
        type="button"
        className="track-row__main"
        onClick={handlePlay}
        aria-label={`${playing ? 'Pause' : 'Play'} ${track.title} by ${track.artist}`}
      >
        {variant === 'album' ? (
          <span className="track-row__index">{active ? <Equalizer playing={playing} /> : displayNumber}</span>
        ) : (
          <CoverArt
            src={track.cover}
            title={track.album || track.title}
            artist={track.artist}
            className="track-row__art"
          />
        )}
        <span className="track-row__text">
          <span className="track-row__title-line">
            <span className="track-row__title">{track.title}</span>
            {active && variant === 'list' && <Equalizer playing={playing} />}
          </span>
          <span className="track-row__sub">
            {track.artist}
            {variant === 'album' ? ` · ${formatTime(track.duration)}` : ''}
          </span>
        </span>
      </button>

      {variant === 'list' && showAlbum && (
        <button
          type="button"
          className="track-row__album"
          onClick={handleAlbumClick}
          title={onOpenAlbum && albumId ? `Open ${track.album}` : track.album}
        >
          {track.album}
        </button>
      )}

      <button
        type="button"
        className={`track-row__icon track-row__heart ${loved ? 'is-loved' : ''}`}
        onClick={() => toggleFavorite(track.id)}
        aria-label={loved ? `Remove ${track.title} from Loved` : `Love ${track.title}`}
        aria-pressed={loved}
        title={loved ? 'Remove from Loved' : 'Love this song'}
      >
        <Heart size={17} strokeWidth={1.9} fill={loved ? 'currentColor' : 'none'} aria-hidden="true" />
      </button>

      <span className="track-row__duration">{formatTime(track.duration)}</span>

      <button
        type="button"
        className="track-row__icon track-row__more"
        onClick={handleMenu}
        aria-label={`More options for ${track.title}`}
        aria-haspopup="menu"
        title="More options"
      >
        <MoreHorizontal size={19} aria-hidden="true" />
      </button>
    </div>
  );
}

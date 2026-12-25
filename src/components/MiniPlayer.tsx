import { Heart, LoaderCircle, Pause, Play } from 'lucide-react';
import type { CSSProperties } from 'react';
import { useLibrary } from '../context/LibraryContext';
import { usePlayer } from '../context/PlayerContext';
import { clamp } from '../lib/format';
import { CoverArt } from './CoverArt';

/** Dark floating mini player that sits directly above the mobile tab bar. */
export function MiniPlayer({ onOpen }: { onOpen: () => void }) {
  const player = usePlayer();
  const { favoriteSet, toggleFavorite, albums, albumIdByTrack } = useLibrary();
  const track = player.currentTrack;
  if (!track) return null;

  const loved = favoriteSet.has(track.id);
  const albumId = albumIdByTrack.get(track.id);
  const album = albums.find((item) => item.id === albumId);
  const duration = player.duration > 0 ? player.duration : track.duration;
  const progress = duration > 0 ? clamp(player.currentTime / duration, 0, 1) : 0;

  return (
    <div className="mini-player" role="region" aria-label="Now playing">
      <button
        type="button"
        className="mini-player__main"
        onClick={onOpen}
        aria-label={`Open now playing: ${track.title} by ${track.artist}`}
      >
        <CoverArt
          src={track.cover ?? album?.cover ?? null}
          title={track.album || track.title}
          artist={track.albumArtist || track.artist}
          className="mini-player__art"
        />
        <span className="mini-player__text">
          <strong className="mini-player__title">{track.title}</strong>
          <span className="mini-player__artist">{track.artist}</span>
        </span>
      </button>
      <button
        type="button"
        className={`mini-player__heart ${loved ? 'is-loved' : ''}`}
        onClick={() => toggleFavorite(track.id)}
        aria-label={loved ? `Remove ${track.title} from Loved` : `Love ${track.title}`}
        aria-pressed={loved}
        title={loved ? 'Remove from Loved' : 'Love this song'}
      >
        <Heart size={19} strokeWidth={1.9} fill={loved ? 'currentColor' : 'none'} aria-hidden="true" />
      </button>
      <button
        type="button"
        className="mini-player__play"
        onClick={(event) => {
          event.stopPropagation();
          player.togglePlay();
        }}
        aria-label={player.isPlaying ? 'Pause' : 'Play'}
        title={player.isPlaying ? 'Pause' : 'Play'}
      >
        {player.loading && player.isPlaying ? (
          <LoaderCircle size={18} strokeWidth={2.2} className="spin" aria-hidden="true" />
        ) : player.isPlaying ? (
          <Pause size={18} strokeWidth={1.7} fill="currentColor" aria-hidden="true" />
        ) : (
          <Play size={18} strokeWidth={1.7} fill="currentColor" aria-hidden="true" />
        )}
      </button>
      <span className="mini-player__progress" aria-hidden="true">
        <span style={{ width: `${progress * 100}%` } as CSSProperties} />
      </span>
    </div>
  );
}

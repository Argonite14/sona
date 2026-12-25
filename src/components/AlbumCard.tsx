import { Pause, Play } from 'lucide-react';
import { usePlayer } from '../context/PlayerContext';
import type { Album } from '../types';
import { CoverArt } from './CoverArt';

interface AlbumCardProps {
  album: Album;
  onOpen: (albumId: string) => void;
}

export function AlbumCard({ album, onOpen }: AlbumCardProps) {
  const { currentTrack, isPlaying, playCollection, togglePlay } = usePlayer();
  const activeInAlbum = Boolean(currentTrack && album.tracks.some((track) => track.id === currentTrack.id));
  const albumIsPlaying = activeInAlbum && isPlaying;
  const isLossless = album.tracks.every((track) => track.lossless);

  const handlePlay = () => {
    if (albumIsPlaying) {
      togglePlay();
      return;
    }
    playCollection(
      album.tracks.map((track) => track.id),
      { shuffle: false },
    );
  };

  return (
    <article className="album-card">
      <div className="album-card__art">
        <button
          type="button"
          className="album-card__open"
          onClick={() => onOpen(album.id)}
          aria-label={`Open album ${album.title} by ${album.artist}`}
        >
          <CoverArt src={album.cover} title={album.title} artist={album.artist} className="album-card__img" />
        </button>
        <button
          type="button"
          className={`album-card__play ${albumIsPlaying ? 'is-playing' : ''}`}
          onClick={handlePlay}
          aria-label={albumIsPlaying ? `Pause ${album.title}` : `Play ${album.title}`}
          title={albumIsPlaying ? 'Pause' : 'Play album'}
        >
          {albumIsPlaying ? (
            <Pause size={17} strokeWidth={1.8} fill="currentColor" aria-hidden="true" />
          ) : (
            <Play size={17} strokeWidth={1.8} fill="currentColor" aria-hidden="true" />
          )}
        </button>
        {isLossless && <span className="album-card__badge">FLAC</span>}
      </div>
      <button type="button" className="album-card__title" onClick={() => onOpen(album.id)}>
        {album.title}
      </button>
      <p className="album-card__meta">
        {album.artist}
        {album.year ? ` · ${album.year}` : ''}
      </p>
    </article>
  );
}

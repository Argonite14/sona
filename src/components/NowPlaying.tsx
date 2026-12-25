import { useEffect, useRef, useState, type CSSProperties } from 'react';
import {
  AudioLines,
  Headphones,
  Heart,
  ListMusic,
  MicVocal,
  MoreHorizontal,
  Play,
  Volume1,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useLibrary } from '../context/LibraryContext';
import { usePlayer } from '../context/PlayerContext';
import { useTrackMenu } from '../context/TrackMenuContext';
import { clamp, formatQuality, formatTime } from '../lib/format';
import { CoverArt } from './CoverArt';
import { LyricsPanel } from './LyricsPanel';
import { TransportControls } from './TransportControls';
import { Waveform } from './Waveform';
import { buildQueueEntries, QueueList } from './QueueList';

interface NowPlayingBodyProps {
  variant: 'rail' | 'sheet';
  onOpenAlbum?: (albumId: string) => void;
  /** When true, the artwork and title are replaced by a lyrics view. */
  lyricsOpen?: boolean;
}

/** Artwork, title, scrubbable waveform, transport and quality info for the active track. */
export function NowPlayingBody({ variant, onOpenAlbum, lyricsOpen = false }: NowPlayingBodyProps) {
  const player = usePlayer();
  const { favoriteSet, toggleFavorite, albums, albumIdByTrack } = useLibrary();
  const { openTrackMenu } = useTrackMenu();
  const track = player.currentTrack;
  if (!track) return null;

  const albumId = albumIdByTrack.get(track.id);
  const album = albums.find((item) => item.id === albumId);
  const artwork = track.cover ?? album?.cover ?? null;
  const duration = player.duration > 0 ? player.duration : track.duration;
  const progress = duration > 0 ? clamp(player.currentTime / duration, 0, 1) : 0;
  const buffered = clamp(player.buffered, 0, 1);
  const loved = favoriteSet.has(track.id);
  const volume = player.muted ? 0 : player.volume;
  const VolumeIcon = volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2;

  const openMenu = (element: HTMLElement) => {
    openTrackMenu(track.id, element);
  };

  const loveButton = (size: number) => (
    <button
      type="button"
      className={`icon-btn np__heart ${loved ? 'is-loved' : ''}`}
      onClick={() => toggleFavorite(track.id)}
      aria-label={loved ? `Remove ${track.title} from Loved` : `Love ${track.title}`}
      aria-pressed={loved}
      title={loved ? 'Remove from Loved' : 'Love this song'}
    >
      <Heart size={size} strokeWidth={1.9} fill={loved ? 'currentColor' : 'none'} aria-hidden="true" />
    </button>
  );

  return (
    <div className={`np np--${variant} ${lyricsOpen ? 'np--lyrics' : ''}`}>
      {lyricsOpen ? (
        <>
          <div className="np__compact">
            <div className="np__compact-art">
              <CoverArt
                src={artwork}
                title={track.album || track.title}
                artist={track.albumArtist || track.artist}
                eager
              />
            </div>
            <div className="np__compact-text">
              <span className="np__compact-title" title={track.title}>
                {track.title}
              </span>
              <span className="np__compact-artist" title={track.artist}>
                {track.artist}
              </span>
            </div>
            {loveButton(18)}
          </div>
          <LyricsPanel
            track={track}
            currentTime={player.currentTime}
            isPlaying={player.isPlaying}
            onSeek={player.seek}
            variant={variant}
          />
        </>
      ) : (
        <>
          <div className="np__art-wrap">
            <CoverArt
              src={artwork}
              title={track.album || track.title}
              artist={track.albumArtist || track.artist}
              className="np__art"
              eager
            />
          </div>

          <div className="np__meta">
            {loveButton(20)}
            <div className="np__titles">
              <h2 className="np__title" title={track.title}>
                {track.title}
              </h2>
              <p className="np__artist" title={track.artist}>
                {track.artist}
              </p>
            </div>
            <button
              type="button"
              className="icon-btn np__more"
              onClick={(event) => openMenu(event.currentTarget)}
              aria-label={`More options for ${track.title}`}
              aria-haspopup="menu"
              title="More options"
            >
              <MoreHorizontal size={22} aria-hidden="true" />
            </button>
          </div>
        </>
      )}

      <div className="np__scrub">
        <Waveform
          seed={track.id}
          progress={progress}
          buffered={buffered}
          duration={duration}
          onSeek={player.seek}
          bars={variant === 'rail' ? 54 : 58}
          label={`Seek within ${track.title}`}
        />
        <div className="np__times" aria-hidden="true">
          <span>{formatTime(player.currentTime)}</span>
          <span>{formatTime(duration)}</span>
        </div>
      </div>

      <TransportControls variant={variant} />

      <div className="np__quality">
        <span className="quality-pill">
          <AudioLines size={12} strokeWidth={2.2} aria-hidden="true" />
          {formatQuality(track)}
        </span>
        {album && (
          <button
            type="button"
            className="np__album-link"
            onClick={() => onOpenAlbum?.(album.id)}
            title={`Open ${album.title}`}
          >
            {album.title}
          </button>
        )}
      </div>

      {variant === 'rail' && (
        <div className="np__volume">
          <button
            type="button"
            className="icon-btn np__volume-btn"
            onClick={player.toggleMute}
            aria-label={player.muted || player.volume === 0 ? 'Unmute' : 'Mute'}
            title={player.muted || player.volume === 0 ? 'Unmute' : 'Mute'}
          >
            <VolumeIcon size={18} strokeWidth={1.9} aria-hidden="true" />
          </button>
          <input
            type="range"
            className="volume-range"
            min={0}
            max={1}
            step={0.01}
            value={volume}
            onChange={(event) => player.setVolume(Number(event.target.value))}
            aria-label="Volume"
            style={{ '--range-value': `${Math.round(volume * 100)}%` } as CSSProperties}
          />
        </div>
      )}
    </div>
  );
}

function EmptyNowPlaying({ compact = false }: { compact?: boolean }) {
  const { tracks, loading } = useLibrary();
  const player = usePlayer();
  const hasTracks = tracks.length > 0;

  return (
    <div className={`np-empty ${compact ? 'np-empty--compact' : ''}`}>
      <div className="np-empty__visual" aria-hidden="true">
        <span className="np-empty__ring np-empty__ring--outer" />
        <span className="np-empty__ring np-empty__ring--inner" />
        <span className="np-empty__disc">
          <Headphones size={34} strokeWidth={1.6} />
        </span>
      </div>
      <h2 className="np-empty__title">Quiet for now</h2>
      <p className="np-empty__text">
        {loading
          ? 'Waking up your library…'
          : hasTracks
            ? 'Pick a song and it will settle in here.'
            : 'Import music to start listening.'}
      </p>
      {hasTracks && (
        <button
          type="button"
          className="btn btn--primary"
          onClick={() => player.playCollection(tracks.map((track) => track.id), { shuffle: false })}
        >
          <Play size={16} strokeWidth={1.9} fill="currentColor" aria-hidden="true" />
          Play something
        </button>
      )}
    </div>
  );
}

/** Persistent "Now Playing" column shown on desktop and large tablets. */
export function NowPlayingPanel({ onOpenAlbum }: { onOpenAlbum: (albumId: string) => void }) {
  const player = usePlayer();
  const { tracksById } = useLibrary();
  const queueRef = useRef<HTMLDivElement | null>(null);
  const [lyricsOpen, setLyricsOpen] = useState(false);
  const upcoming = buildQueueEntries(player.queue, player.queueIndex, tracksById, 'upcoming');
  const hasTrack = Boolean(player.currentTrack);
  const showLyrics = lyricsOpen && hasTrack;

  useEffect(() => {
    if (!hasTrack) setLyricsOpen(false);
  }, [hasTrack]);

  const jumpToQueue = () => {
    if (lyricsOpen) {
      // Leave lyrics mode first so the queue mounts, then scroll it into view.
      setLyricsOpen(false);
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          queueRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        });
      });
      return;
    }
    queueRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  return (
    <aside className={`now-rail ${showLyrics ? 'now-rail--lyrics' : ''}`} aria-label="Now playing">
      <header className="rail-head">
        <span className="rail-head__title">{showLyrics ? 'Lyrics' : 'Now Playing'}</span>
        <div className="rail-head__actions">
          <button
            type="button"
            className={`icon-btn rail-head__btn rail-head__lyrics ${showLyrics ? 'is-active' : ''}`}
            onClick={() => setLyricsOpen((open) => !open)}
            aria-label={showLyrics ? 'Hide lyrics' : 'Show lyrics'}
            aria-pressed={showLyrics}
            title={showLyrics ? 'Hide lyrics' : 'Lyrics'}
            disabled={!hasTrack}
          >
            <MicVocal size={19} strokeWidth={1.9} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="icon-btn rail-head__btn rail-head__queue"
            onClick={jumpToQueue}
            aria-label="Jump to up next"
            title="Up next"
            disabled={!hasTrack}
          >
            <ListMusic size={20} strokeWidth={1.9} aria-hidden="true" />
          </button>
        </div>
      </header>

      {player.currentTrack ? (
        <>
          <NowPlayingBody variant="rail" onOpenAlbum={onOpenAlbum} lyricsOpen={showLyrics} />
          {!showLyrics && (
            <section className="rail-queue" ref={queueRef} aria-label="Up next">
              <div className="rail-queue__head">
                <h3>Up next</h3>
                {upcoming.length > 0 && <span>{upcoming.length} in queue</span>}
              </div>
              <QueueList
                entries={upcoming}
                onSelect={(entry) => player.playQueueIndex(entry.queueIndex)}
                emptyText="Nothing queued after this. Add songs from any list or turn on shuffle."
                variant="rail"
              />
            </section>
          )}
        </>
      ) : (
        <EmptyNowPlaying />
      )}
    </aside>
  );
}

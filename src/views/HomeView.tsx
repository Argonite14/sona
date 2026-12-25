import { useMemo } from 'react';
import {
  ArrowRight,
  FileUp,
  FolderOpen,
  Heart,
  Music2,
  Pause,
  Play,
  Shuffle,
  Sparkles,
} from 'lucide-react';
import { AlbumCard } from '../components/AlbumCard';
import { CoverArt } from '../components/CoverArt';
import { EmptyState, SectionHeader } from '../components/EmptyState';
import { MixCard } from '../components/MixCard';
import { TrackRow } from '../components/TrackRow';
import { useLibrary } from '../context/LibraryContext';
import { usePlayer } from '../context/PlayerContext';
import { useToast } from '../context/ToastContext';
import { formatDateEyebrow, formatLongTime, greetingFor, pluralize } from '../lib/format';

interface HomeViewProps {
  onNavigate: (path: string) => void;
  onOpenAlbum: (albumId: string) => void;
  onImportFiles: () => void;
  onImportFolder: () => void;
}

const HERO_NOTES: Record<string, string> = {
  'Paper Moons': 'Slow piano, paper-soft pads and a little midnight air.',
  Glasshouse: 'Shimmering dream-pop sketches, glowing like afternoon light through glass.',
  'Night Orchard': 'Brushed drums, warm keys and a quiet stroll through a moonlit orchard.',
};

export function HomeView({ onNavigate, onOpenAlbum, onImportFiles, onImportFolder }: HomeViewProps) {
  const {
    tracks,
    localTracks,
    folderTracks,
    albums,
    favoriteSet,
    hiddenDemoCount,
    restoreDemoTracks,
  } = useLibrary();
  const player = usePlayer();
  const { showToast } = useToast();

  const heroAlbum = useMemo(() => {
    const currentAlbumId = player.currentTrack ? player.recentlyPlayed[0] : undefined;
    const current = player.currentTrack;
    if (current) {
      // Prefer the album of the track that's loaded right now, if it still exists.
      const match = albums.find((album) => album.tracks.some((track) => track.id === current.id));
      if (match) return match;
    }
    for (const id of player.recentlyPlayed) {
      const match = albums.find((album) => album.tracks.some((track) => track.id === id));
      if (match) return match;
    }
    void currentAlbumId;
    return albums.find((album) => album.title === 'Paper Moons') ?? albums[0] ?? null;
  }, [albums, player.currentTrack, player.recentlyPlayed]);

  const recentTracks = useMemo(
    () => [...tracks].sort((a, b) => b.addedAt - a.addedAt).slice(0, 5),
    [tracks],
  );

  const lovedTracks = useMemo(() => tracks.filter((track) => favoriteSet.has(track.id)), [tracks, favoriteSet]);
  const freshTracks = useMemo(() => [...tracks].sort((a, b) => b.addedAt - a.addedAt).slice(0, 8), [tracks]);

  if (tracks.length === 0 || !heroAlbum) {
    return (
      <div className="view home-view">
        <header className="page-head">
          <p className="eyebrow">{formatDateEyebrow()}</p>
          <h1 className="page-title">{greetingFor()}</h1>
          <p className="page-sub">Your music, in quiet focus.</p>
        </header>
        <EmptyState
          icon={<Music2 size={30} strokeWidth={1.6} />}
          title="Your library is waiting"
          text="Import FLAC files or a whole folder to start listening. Everything stays on this device — and the sample tracks are here if you'd like a taste first."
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
              Restore sample tracks
            </button>
          )}
        </EmptyState>
      </div>
    );
  }

  const currentInHero = Boolean(player.currentTrack && heroAlbum.tracks.some((track) => track.id === player.currentTrack?.id));
  const heroTrack = currentInHero && player.currentTrack ? player.currentTrack : heroAlbum.tracks[0];
  const hasProgress = currentInHero && (player.isPlaying || player.currentTime > 0.5);
  const heroAlbumIds = heroAlbum.tracks.map((track) => track.id);
  const heroNote = HERO_NOTES[heroAlbum.title] ?? 'A recent addition to your library. Press play and settle in.';
  const heroEyebrow = hasProgress
    ? player.isPlaying
      ? 'Now playing'
      : 'Continue listening'
    : 'Featured album';
  const primaryLabel = hasProgress ? (player.isPlaying ? 'Pause' : 'Resume') : 'Play';

  const handleHeroPrimary = () => {
    if (hasProgress && heroTrack) {
      player.playTrack(heroTrack.id, heroAlbumIds, { resumeAt: player.currentTime });
    } else {
      player.playCollection(heroAlbumIds, { shuffle: false });
    }
  };

  const handleLovedMix = () => {
    if (lovedTracks.length === 0) {
      showToast('Love a few songs first and they will gather here.', 'info');
      onNavigate('/loved');
      return;
    }
    player.playCollection(lovedTracks.map((track) => track.id), { shuffle: true });
  };

  const recentQueueIds = recentTracks.map((track) => track.id);
  const heroArt = heroAlbum.cover;

  return (
    <div className="view home-view">
      <header className="page-head home-head">
        <div>
          <p className="eyebrow">{formatDateEyebrow()}</p>
          <h1 className="page-title">{greetingFor()}</h1>
          <p className="page-sub">Your music, in quiet focus.</p>
        </div>
      </header>

      <section className={`hero ${heroAlbum.cover ? '' : 'hero--generated'}`} aria-label={`Featured album: ${heroAlbum.title}`}>
        <span className="hero__orb hero__orb--one" aria-hidden="true" />
        <span className="hero__orb hero__orb--two" aria-hidden="true" />
        <span className="hero__ring" aria-hidden="true" />

        <div className="hero__content">
          <p className="hero__eyebrow">
            <span className="hero__eyebrow-dot" aria-hidden="true" />
            {heroEyebrow}
          </p>
          <h2 className="hero__title">{heroAlbum.title}</h2>
          <p className="hero__artist">{heroAlbum.artist}</p>
          <p className="hero__meta">
            Album · {pluralize(heroAlbum.tracks.length, 'song')}
            {heroAlbum.year ? ` · ${heroAlbum.year}` : ''}
            {heroAlbum.duration > 0 ? ` · ${formatLongTime(heroAlbum.duration)}` : ''}
          </p>
          <p className="hero__note">{heroNote}</p>
          <div className="hero__actions">
            <button type="button" className="btn btn--light" onClick={handleHeroPrimary}>
              {hasProgress && player.isPlaying ? (
                <Pause size={15} strokeWidth={1.8} fill="currentColor" aria-hidden="true" />
              ) : (
                <Play size={15} strokeWidth={1.8} fill="currentColor" aria-hidden="true" />
              )}
              {primaryLabel}
            </button>
            <button
              type="button"
              className="btn btn--glass"
              onClick={() => player.playCollection(heroAlbumIds, { shuffle: true })}
            >
              <Shuffle size={15} strokeWidth={1.9} aria-hidden="true" />
              Shuffle
            </button>
          </div>
        </div>

        <button
          type="button"
          className="hero__art-wrap"
          onClick={() => onOpenAlbum(heroAlbum.id)}
          aria-label={`Open album ${heroAlbum.title} by ${heroAlbum.artist}`}
          title="View album"
        >
          <span className="hero__art-sheet hero__art-sheet--back" aria-hidden="true" />
          <span className="hero__art-sheet hero__art-sheet--mid" aria-hidden="true" />
          <CoverArt src={heroArt} title={heroAlbum.title} artist={heroAlbum.artist} className="hero__art" eager />
        </button>
      </section>

      <section className="home-section" aria-labelledby="home-albums-title">
        <SectionHeader
          title="Your albums"
          subtitle="Full records, ready when you are."
          actionLabel="See all"
          onAction={() => onNavigate('/library')}
        />
        <h2 id="home-albums-title" className="sr-only">
          Your albums
        </h2>
        <div className="album-grid album-grid--home">
          {albums.slice(0, 6).map((album) => (
            <AlbumCard key={album.id} album={album} onOpen={onOpenAlbum} />
          ))}
        </div>
      </section>

      <section className="home-section" aria-labelledby="home-mixes-title">
        <SectionHeader title="Made for this moment" subtitle="Little shortcuts into your collection." />
        <h2 id="home-mixes-title" className="sr-only">
          Made for this moment
        </h2>
        <div className="mix-grid">
          <MixCard
            tone="ink"
            icon={<Heart size={19} strokeWidth={1.9} aria-hidden="true" />}
            title="Loved songs"
            subtitle={lovedTracks.length > 0 ? 'The ones you keep coming back to' : 'Heart songs to fill this mix'}
            meta={pluralize(lovedTracks.length, 'song')}
            onClick={handleLovedMix}
          />
          <MixCard
            tone="fog"
            icon={<Shuffle size={19} strokeWidth={1.9} aria-hidden="true" />}
            title="Shuffle everything"
            subtitle="Let Sona choose the next track"
            meta={pluralize(tracks.length, 'song')}
            onClick={() => player.playCollection(tracks.map((track) => track.id), { shuffle: true })}
          />
          <MixCard
            tone="paper"
            icon={<Sparkles size={19} strokeWidth={1.9} aria-hidden="true" />}
            title="Fresh additions"
            subtitle="The newest arrivals in your library"
            meta={pluralize(freshTracks.length, 'song')}
            onClick={() => player.playCollection(freshTracks.map((track) => track.id), { shuffle: false })}
          />
        </div>
      </section>

      <section className="home-section" aria-labelledby="home-recent-title">
        <SectionHeader
          title="Recently added"
          subtitle="Pick up a thread and press play."
          actionLabel="View library"
          onAction={() => onNavigate('/library')}
        />
        <h2 id="home-recent-title" className="sr-only">
          Recently added
        </h2>
        <div className="track-list">
          {recentTracks.map((track, index) => (
            <TrackRow
              key={track.id}
              track={track}
              queueIds={recentQueueIds}
              index={index}
              variant="list"
              showAlbum
              onOpenAlbum={onOpenAlbum}
            />
          ))}
        </div>
      </section>

      {localTracks.length === 0 && folderTracks.length === 0 && (
        <section className="import-cta" aria-label="Import your own music">
          <div className="import-cta__copy">
            <span className="import-cta__icon" aria-hidden="true">
              <FileUp size={20} strokeWidth={1.9} />
            </span>
            <div>
              <h3>Bring your own FLACs</h3>
              <p>
                Add songs or an entire folder. Sona reads the tags and cover art, and keeps every file on this device.
              </p>
            </div>
          </div>
          <div className="import-cta__actions">
            <button type="button" className="btn btn--primary" onClick={onImportFiles}>
              Import files
              <ArrowRight size={15} strokeWidth={2} aria-hidden="true" />
            </button>
            <button type="button" className="btn btn--soft" onClick={onImportFolder}>
              <FolderOpen size={16} strokeWidth={1.9} aria-hidden="true" />
              Import folder
            </button>
          </div>
        </section>
      )}
    </div>
  );
}

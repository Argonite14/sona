import { useMemo } from 'react';
import { Heart, LibraryBig, Play, Shuffle } from 'lucide-react';
import { CoverArt } from '../components/CoverArt';
import { EmptyState } from '../components/EmptyState';
import { TrackRow } from '../components/TrackRow';
import { useLibrary } from '../context/LibraryContext';
import { usePlayer } from '../context/PlayerContext';
import { formatLongTime, pluralize } from '../lib/format';

interface LovedViewProps {
  onNavigate: (path: string) => void;
  onOpenAlbum: (albumId: string) => void;
}

export function LovedView({ onNavigate, onOpenAlbum }: LovedViewProps) {
  const { tracks, favoriteSet } = useLibrary();
  const player = usePlayer();

  const lovedTracks = useMemo(
    () =>
      tracks
        .filter((track) => favoriteSet.has(track.id))
        .sort((a, b) => b.addedAt - a.addedAt),
    [favoriteSet, tracks],
  );

  const lovedIds = lovedTracks.map((track) => track.id);
  const totalDuration = lovedTracks.reduce((sum, track) => sum + (track.duration || 0), 0);
  const heroTrack = lovedTracks[0];

  return (
    <div className="view loved-view">
      <header className="page-head page-head--actions">
        <div>
          <p className="eyebrow">Your favourites</p>
          <h1 className="page-title">Loved</h1>
          <p className="page-sub">Songs you keep close, gathered in one quiet corner.</p>
        </div>
        {lovedTracks.length > 0 && (
          <div className="page-actions">
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => player.playCollection(lovedIds, { shuffle: false })}
            >
              <Play size={15} strokeWidth={1.9} fill="currentColor" aria-hidden="true" />
              Play all
            </button>
            <button
              type="button"
              className="btn btn--soft"
              onClick={() => player.playCollection(lovedIds, { shuffle: true })}
            >
              <Shuffle size={15} strokeWidth={2} aria-hidden="true" />
              Shuffle
            </button>
          </div>
        )}
      </header>

      {lovedTracks.length === 0 ? (
        <EmptyState
          icon={<Heart size={30} strokeWidth={1.6} />}
          title="No loved songs yet"
          text="Tap the heart beside any song — here or while it is playing — and it will find a home in this list."
        >
          <button type="button" className="btn btn--primary" onClick={() => onNavigate('/library')}>
            <LibraryBig size={16} strokeWidth={1.9} aria-hidden="true" />
            Browse library
          </button>
          <button type="button" className="btn btn--soft" onClick={() => onNavigate('/home')}>
            Discover music
          </button>
        </EmptyState>
      ) : (
        <>
          <section className="loved-banner" aria-label="Loved songs summary">
            <div className="loved-banner__art" aria-hidden="true">
              {lovedTracks.slice(0, 3).map((track, index) => (
                <span key={track.id} className={`loved-banner__stack loved-banner__stack--${index + 1}`}>
                  <CoverArt
                    src={track.cover}
                    title={track.album || track.title}
                    artist={track.artist}
                    className="loved-banner__img"
                    eager
                  />
                </span>
              ))}
              {lovedTracks.length === 1 && heroTrack && (
                <span className="loved-banner__heart" aria-hidden="true">
                  <Heart size={17} strokeWidth={2} fill="currentColor" />
                </span>
              )}
            </div>
            <div className="loved-banner__copy">
              <span className="loved-banner__eyebrow">
                <Heart size={13} strokeWidth={2.1} fill="currentColor" aria-hidden="true" />
                Loved collection
              </span>
              <h2 className="loved-banner__title">
                {pluralize(lovedTracks.length, 'song')}, all your favourites.
              </h2>
              <p className="loved-banner__meta">
                {totalDuration > 0 ? `${formatLongTime(totalDuration)} of music you keep coming back to.` : 'A growing collection of your favourites.'}
              </p>
            </div>
          </section>

          <div className="track-list loved-list">
            {lovedTracks.map((track, index) => (
              <TrackRow
                key={track.id}
                track={track}
                queueIds={lovedIds}
                index={index}
                variant="list"
                showAlbum
                onOpenAlbum={onOpenAlbum}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

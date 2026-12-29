import { Heart, ListEnd, ListPlus, MoreHorizontal } from 'lucide-react';
import { useRef, useState, type MouseEvent, type PointerEvent } from 'react';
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

type SwipeDirection = 'queue' | 'next';

interface SwipeGesture {
  pointerId: number;
  startX: number;
  startY: number;
  axis: 'x' | 'y' | null;
}

/** How far a finger has to travel before we decide the gesture is horizontal. */
const SWIPE_SLOP = 8;
/** Reveal distance at which releasing commits the action. */
const SWIPE_COMMIT = 72;
/** Normal maximum travel; wide enough to show the whole action label. */
const SWIPE_MAX = 136;
const SWIPE_OVERDRAG = 24;

/**
 * A song row used in album track lists and in list contexts (Library, Home,
 * Search, Loved). The main click target plays the song within the given queue.
 *
 * On touch screens the row can be swiped horizontally: swipe right to add the
 * song to the queue, swipe left to play it next. Vertical swipes keep scrolling
 * the page (`touch-action: pan-y`), and the ••• menu keeps both actions
 * available to mouse, keyboard and screen-reader users.
 */
export function TrackRow({
  track,
  queueIds,
  index,
  variant = 'list',
  showAlbum = false,
  onOpenAlbum,
}: TrackRowProps) {
  const { currentTrack, isPlaying, playTrack, addToQueue, playNext } = usePlayer();
  const { favoriteSet, toggleFavorite, albumIdByTrack } = useLibrary();
  const { openTrackMenu } = useTrackMenu();

  const [swipeOffset, setSwipeOffset] = useState(0);
  const [swiping, setSwiping] = useState(false);
  const [swipeArmed, setSwipeArmed] = useState<SwipeDirection | null>(null);
  const swipeOffsetRef = useRef(0);
  const armedRef = useRef<SwipeDirection | null>(null);
  const gestureRef = useRef<SwipeGesture | null>(null);
  const suppressClickRef = useRef(false);
  const suppressTimerRef = useRef<number | null>(null);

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

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    // Only fingers and pens: never hijack mouse dragging on desktop.
    if (event.pointerType === 'mouse' || !event.isPrimary) return;
    gestureRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      axis: null,
    };
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const gesture = gestureRef.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    const dx = event.clientX - gesture.startX;
    const dy = event.clientY - gesture.startY;

    if (!gesture.axis) {
      if (Math.abs(dx) < SWIPE_SLOP && Math.abs(dy) < SWIPE_SLOP) return;
      if (Math.abs(dx) <= Math.abs(dy)) {
        gesture.axis = 'y';
        return;
      }
      gesture.axis = 'x';
      setSwiping(true);
    }
    if (gesture.axis !== 'x') return;

    const sign = dx < 0 ? -1 : 1;
    const distance = Math.abs(dx);
    const resisted = distance <= SWIPE_MAX ? distance : SWIPE_MAX + (distance - SWIPE_MAX) * 0.2;
    const offset = sign * Math.min(resisted, SWIPE_MAX + SWIPE_OVERDRAG);
    swipeOffsetRef.current = offset;
    setSwipeOffset(offset);

    const armed: SwipeDirection | null = Math.abs(offset) >= SWIPE_COMMIT ? (offset > 0 ? 'queue' : 'next') : null;
    if (armed !== armedRef.current) {
      armedRef.current = armed;
      setSwipeArmed(armed);
      if (armed && typeof navigator.vibrate === 'function') navigator.vibrate(8);
    }
  };

  const finishSwipe = (event: PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const gesture = gestureRef.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    gestureRef.current = null;
    if (gesture.axis !== 'x') return;

    // A tap after a drag should not also fire the row's play button.
    suppressClickRef.current = true;
    if (suppressTimerRef.current !== null) window.clearTimeout(suppressTimerRef.current);
    suppressTimerRef.current = window.setTimeout(() => {
      suppressClickRef.current = false;
    }, 120);

    const offset = swipeOffsetRef.current;
    const direction: SwipeDirection = offset > 0 ? 'queue' : 'next';
    const commit = !cancelled && Math.abs(offset) >= SWIPE_COMMIT;

    swipeOffsetRef.current = 0;
    armedRef.current = null;
    setSwipeOffset(0);
    setSwipeArmed(null);
    setSwiping(false);

    if (!commit) return;
    if (direction === 'queue') addToQueue([track.id]);
    else playNext([track.id]);
  };

  const handleClickCapture = (event: MouseEvent<HTMLDivElement>) => {
    if (!suppressClickRef.current) return;
    suppressClickRef.current = false;
    event.preventDefault();
    event.stopPropagation();
  };

  const revealQueue = Math.max(0, Math.min(1, swipeOffset / SWIPE_COMMIT));
  const revealNext = Math.max(0, Math.min(1, -swipeOffset / SWIPE_COMMIT));

  return (
    <div
      className={[
        'track-row-swipe',
        `track-row-swipe--${variant}`,
        swiping ? 'is-swiping' : '',
        swipeArmed ? `is-armed-${swipeArmed}` : '',
      ]
        .filter(Boolean)
        .join(' ')}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={(event) => finishSwipe(event, false)}
      onPointerCancel={(event) => finishSwipe(event, true)}
      onClickCapture={handleClickCapture}
    >
      <div
        className="track-row-swipe__actions track-row-swipe__actions--queue"
        style={{ opacity: revealQueue, visibility: swipeOffset > 0 ? 'visible' : 'hidden' }}
        aria-hidden="true"
      >
        <span className="track-row-swipe__icon">
          <ListEnd size={17} strokeWidth={2} aria-hidden="true" />
        </span>
        <span className="track-row-swipe__label">Add to queue</span>
      </div>
      <div
        className="track-row-swipe__actions track-row-swipe__actions--next"
        style={{ opacity: revealNext, visibility: swipeOffset < 0 ? 'visible' : 'hidden' }}
        aria-hidden="true"
      >
        <span className="track-row-swipe__label">Play next</span>
        <span className="track-row-swipe__icon">
          <ListPlus size={17} strokeWidth={2} aria-hidden="true" />
        </span>
      </div>

      <div
        className={[
          'track-row',
          `track-row--${variant}`,
          active ? 'is-active' : '',
          variant === 'list' && showAlbum ? 'has-album' : '',
        ]
          .filter(Boolean)
          .join(' ')}
        style={{ transform: `translate3d(${swipeOffset}px, 0, 0)` }}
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
    </div>
  );
}

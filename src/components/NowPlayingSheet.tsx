import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ListMusic, MicVocal, X } from 'lucide-react';
import { useLibrary } from '../context/LibraryContext';
import { usePlayer } from '../context/PlayerContext';
import { buildQueueEntries, QueueList } from './QueueList';
import { NowPlayingBody } from './NowPlaying';

interface NowPlayingSheetProps {
  onClose: () => void;
  onOpenAlbum: (albumId: string) => void;
}

/**
 * Full-screen Now Playing view for phones and narrow windows. Mirrors the
 * layout of the reference: down-chevron, centered title, lyrics + queue
 * buttons, large artwork, waveform and transport controls, with the app's tab
 * bar below. The lyrics button swaps the artwork for synced lyrics.
 */
export function NowPlayingSheet({ onClose, onOpenAlbum }: NowPlayingSheetProps) {
  const player = usePlayer();
  const { tracksById } = useLibrary();
  const [queueOpen, setQueueOpen] = useState(false);
  const [lyricsOpen, setLyricsOpen] = useState(false);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<Element | null>(null);
  const hasTrack = Boolean(player.currentTrack);
  const showLyrics = lyricsOpen && hasTrack;

  useEffect(() => {
    previousFocusRef.current = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeButtonRef.current?.focus({ preventScroll: true });
    return () => {
      document.body.style.overflow = previousOverflow;
      const previous = previousFocusRef.current as HTMLElement | null;
      previous?.focus?.({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    if (hasTrack) return;
    setLyricsOpen(false);
    setQueueOpen(false);
  }, [hasTrack]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      if (queueOpen) setQueueOpen(false);
      else if (showLyrics) setLyricsOpen(false);
      else onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, queueOpen, showLyrics]);

  const entries = buildQueueEntries(player.queue, player.queueIndex, tracksById, 'from-current');

  const handleSelect = (queueIndex: number, isCurrent: boolean) => {
    if (!isCurrent) player.playQueueIndex(queueIndex);
    setQueueOpen(false);
  };

  return (
    <section className="np-sheet" role="dialog" aria-modal="true" aria-label="Now playing">
      <header className="np-sheet__head">
        <button
          ref={closeButtonRef}
          type="button"
          className="icon-btn np-sheet__btn"
          onClick={onClose}
          aria-label="Close now playing"
          title="Close"
        >
          <ChevronDown size={25} strokeWidth={1.9} aria-hidden="true" />
        </button>
        <span className="np-sheet__title">{showLyrics ? 'Lyrics' : 'Now Playing'}</span>
        <div className="np-sheet__actions">
          <button
            type="button"
            className={`icon-btn np-sheet__btn np-sheet__lyrics-btn ${showLyrics ? 'is-active' : ''}`}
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
            className="icon-btn np-sheet__btn np-sheet__queue-btn"
            onClick={() => setQueueOpen(true)}
            aria-label="Open queue"
            title="Queue"
            disabled={!hasTrack}
          >
            <ListMusic size={20} strokeWidth={1.9} aria-hidden="true" />
          </button>
        </div>
      </header>

      {hasTrack ? (
        <div className={`np-sheet__scroll ${showLyrics ? 'np-sheet__scroll--lyrics' : ''}`}>
          <NowPlayingBody variant="sheet" onOpenAlbum={onOpenAlbum} lyricsOpen={showLyrics} />
        </div>
      ) : (
        <div className="np-sheet__scroll np-sheet__scroll--empty">
          <div className="np-empty np-empty--compact">
            <div className="np-empty__visual" aria-hidden="true">
              <span className="np-empty__ring np-empty__ring--outer" />
              <span className="np-empty__ring np-empty__ring--inner" />
              <span className="np-empty__disc">
                <ListMusic size={32} strokeWidth={1.6} />
              </span>
            </div>
            <h2 className="np-empty__title">Nothing playing</h2>
            <p className="np-empty__text">Pick a song from your library and it will start here.</p>
            <button type="button" className="btn btn--primary" onClick={onClose}>
              Back to your music
            </button>
          </div>
        </div>
      )}

      {queueOpen && hasTrack && (
        <div className="queue-drawer" role="dialog" aria-modal="true" aria-label="Up next queue">
          <header className="queue-drawer__head">
            <button
              type="button"
              className="icon-btn queue-drawer__btn"
              onClick={() => setQueueOpen(false)}
              aria-label="Close queue"
              title="Close queue"
            >
              <X size={22} strokeWidth={1.9} aria-hidden="true" />
            </button>
            <span className="queue-drawer__title">Up next</span>
            <span className="queue-drawer__count" aria-hidden="true">
              {Math.max(0, entries.length - 1)}
            </span>
          </header>
          <div className="queue-drawer__body">
            <QueueList
              entries={entries}
              onSelect={(entry) => handleSelect(entry.queueIndex, entry.isCurrent)}
              emptyText="Nothing queued. Add songs from any list to keep the music going."
              variant="drawer"
            />
            {entries.length <= 1 && (
              <p className="queue-drawer__hint">
                Nothing else is queued right now. Swipe a song right to add it to the queue, swipe it left to
                play it next, or use the ••• menu.
              </p>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

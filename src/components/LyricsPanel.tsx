import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, Disc3, MicVocal, RefreshCw, WifiOff } from 'lucide-react';
import { useLyrics } from '../hooks/useLyrics';
import { formatTime } from '../lib/format';
import {
  activeLyricIndex,
  focusLyricIndex,
  lyricsSourceLabel,
  type Lyrics,
  type LyricLine,
} from '../lib/lyrics';
import type { Track } from '../types';

interface LyricsPanelProps {
  track: Track;
  currentTime: number;
  isPlaying: boolean;
  onSeek: (seconds: number) => void;
  variant: 'rail' | 'sheet';
}

/** Position of the active lyric within the viewport, as a fraction of its height. */
const FOCUS_RATIO = 0.42;
/** Exponential easing rate for the glide between lines; higher is snappier. */
const SCROLL_EASE = 4.6;
/** How long after the user stops scrolling before lyrics follow the song again. */
const RESUME_DELAY_MS = 6500;

/**
 * Apple Music–style lyrics: the active line is dark and bold while lines around
 * it fade, and the column glides smoothly to keep the current line in focus.
 * Scroll manually to browse and Sona pauses following; tap any line to seek.
 */
export function LyricsPanel({ track, currentTime, isPlaying, onSeek, variant }: LyricsPanelProps) {
  const { state, retry } = useLyrics(track, true);
  const lyrics = state.status === 'ready' ? state.lyrics : null;

  let body;
  if (state.status === 'loading' || state.status === 'idle') {
    body = <LyricsLoading variant={variant} />;
  } else if (state.status === 'unavailable') {
    body = <LyricsUnavailable reason={state.reason} onRetry={retry} />;
  } else if (state.status === 'instrumental') {
    body = <LyricsInstrumental />;
  } else if (lyrics && !lyrics.synced) {
    body = <PlainLyrics lyrics={lyrics} />;
  } else if (lyrics) {
    body = (
      <SyncedLyrics
        key={track.id}
        lyrics={lyrics}
        currentTime={currentTime}
        isPlaying={isPlaying}
        onSeek={onSeek}
      />
    );
  } else {
    body = <LyricsUnavailable reason="not-found" onRetry={retry} />;
  }

  return (
    <div className={`lyrics-panel lyrics-panel--${variant}`}>
      {body}
      {lyrics && <LyricsCredit lyrics={lyrics} />}
    </div>
  );
}

function LyricsCredit({ lyrics }: { lyrics: Lyrics }) {
  if (lyrics.source === 'lrclib') {
    return (
      <div className="lyrics-panel__credit">
        <MicVocal size={11} strokeWidth={2.1} aria-hidden="true" />
        <span>{lyrics.synced ? 'Synced lyrics' : 'Lyrics'} from</span>
        <a href="https://lrclib.net" target="_blank" rel="noreferrer">
          LRCLIB
        </a>
      </div>
    );
  }
  return (
    <div className="lyrics-panel__credit">
      <MicVocal size={11} strokeWidth={2.1} aria-hidden="true" />
      <span>{lyricsSourceLabel(lyrics)}</span>
    </div>
  );
}

function LyricsLoading({ variant }: { variant: 'rail' | 'sheet' }) {
  const widths = variant === 'sheet' ? [72, 90, 58, 84, 66, 46] : [78, 92, 60, 84, 54];
  return (
    <div className="lyrics__state lyrics__state--loading" role="status" aria-live="polite">
      <div className="lyrics__skeleton" aria-hidden="true">
        {widths.map((width, index) => (
          <span key={index} style={{ width: `${width}%`, animationDelay: `${index * 0.09}s` }} />
        ))}
      </div>
      <p className="lyrics__state-text">
        <span className="lyrics__spinner" aria-hidden="true" />
        Finding lyrics…
      </p>
    </div>
  );
}

function LyricsUnavailable({
  reason,
  onRetry,
}: {
  reason: 'offline' | 'not-found';
  onRetry: () => void;
}) {
  const offline = reason === 'offline';
  return (
    <div className="lyrics__state" role="status">
      <span className="lyrics__state-icon" aria-hidden="true">
        {offline ? <WifiOff size={22} strokeWidth={1.8} /> : <MicVocal size={23} strokeWidth={1.8} />}
      </span>
      <h3 className="lyrics__state-title">{offline ? 'Lyrics are out of reach' : 'No lyrics for this song'}</h3>
      <p className="lyrics__state-copy">
        {offline
          ? "Sona couldn't reach the lyrics service. Check your connection and try again."
          : "We couldn't find lyrics for this track — it may be an instrumental or a rare recording."}
      </p>
      <button type="button" className="lyrics__retry" onClick={onRetry}>
        <RefreshCw size={14} strokeWidth={2} aria-hidden="true" />
        Try again
      </button>
    </div>
  );
}

function LyricsInstrumental() {
  return (
    <div className="lyrics__state" role="status">
      <span className="lyrics__state-icon" aria-hidden="true">
        <Disc3 size={23} strokeWidth={1.8} />
      </span>
      <h3 className="lyrics__state-title">Instrumental</h3>
      <p className="lyrics__state-copy">No words for this one — just settle in and listen.</p>
    </div>
  );
}

function PlainLyrics({ lyrics }: { lyrics: Lyrics }) {
  return (
    <div className="lyrics__stage">
      <div className="lyrics__viewport" tabIndex={0} role="region" aria-label="Lyrics">
        <div className="lyrics__inner lyrics__inner--plain">
          {lyrics.lines.map((line, index) =>
            line.text ? (
              <p key={index} className="lyrics__plain-line">
                {line.text}
              </p>
            ) : (
              <div key={index} className="lyrics__gap" aria-hidden="true" />
            ),
          )}
        </div>
      </div>
    </div>
  );
}

interface SyncedLyricsProps {
  lyrics: Lyrics;
  currentTime: number;
  isPlaying: boolean;
  onSeek: (seconds: number) => void;
}

function SyncedLyrics({ lyrics, currentTime, isPlaying, onSeek }: SyncedLyricsProps) {
  const { lines } = lyrics;
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const lineRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [viewportHeight, setViewportHeight] = useState(0);
  const [userScrolling, setUserScrolling] = useState(false);

  const userScrollingRef = useRef(false);
  const targetScrollRef = useRef(0);
  const currentScrollRef = useRef(0);
  const expectedScrollRef = useRef(0);
  const rafRef = useRef<number | null>(null);
  const lastFrameRef = useRef(0);
  const lastResizeRef = useRef(0);
  const positionedRef = useRef(false);
  const reducedMotionRef = useRef(false);

  const activeIndex = useMemo(() => activeLyricIndex(lines, currentTime), [lines, currentTime]);
  const focusIndex = focusLyricIndex(lines, activeIndex);

  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    reducedMotionRef.current = query.matches;
    const onChange = () => {
      reducedMotionRef.current = query.matches;
    };
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);

  // Track the viewport height so the first and last lyrics can sit mid-panel.
  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return;
    const update = () => {
      // A resize can shift scrollTop on its own (padding and clamping change);
      // remember when it happened so the scroll listener doesn't treat that as manual browsing.
      lastResizeRef.current = performance.now();
      setViewportHeight(vp.clientHeight);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(vp);
    return () => observer.disconnect();
  }, []);

  const cancelRaf = useCallback(() => {
    if (rafRef.current != null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  const measureTarget = useCallback(() => {
    const vp = viewportRef.current;
    const line = lineRefs.current[focusIndex];
    if (!vp || !line) return;
    const vpRect = vp.getBoundingClientRect();
    const lineRect = line.getBoundingClientRect();
    const centerInContent = lineRect.top - vpRect.top + vp.scrollTop + lineRect.height / 2;
    const desired = centerInContent - vp.clientHeight * FOCUS_RATIO;
    const max = Math.max(0, vp.scrollHeight - vp.clientHeight);
    targetScrollRef.current = Math.max(0, Math.min(max, desired));
  }, [focusIndex]);

  const applyInstant = useCallback((value: number) => {
    const vp = viewportRef.current;
    if (!vp) return;
    currentScrollRef.current = value;
    expectedScrollRef.current = value;
    vp.scrollTop = value;
  }, []);

  // Smoothly ease scrollTop toward the target with requestAnimationFrame.
  const startAnimation = useCallback(() => {
    const vp = viewportRef.current;
    if (!vp || userScrollingRef.current) return;

    if (reducedMotionRef.current) {
      cancelRaf();
      applyInstant(targetScrollRef.current);
      return;
    }

    if (rafRef.current == null) {
      lastFrameRef.current = performance.now();
      currentScrollRef.current = vp.scrollTop;
      expectedScrollRef.current = vp.scrollTop;

      const step = (now: number) => {
        const el = viewportRef.current;
        if (!el) {
          rafRef.current = null;
          return;
        }
        if (userScrollingRef.current) {
          rafRef.current = null;
          return;
        }
        if (reducedMotionRef.current) {
          applyInstant(targetScrollRef.current);
          rafRef.current = null;
          return;
        }

        const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameRef.current) / 1000));
        lastFrameRef.current = now;
        const difference = targetScrollRef.current - currentScrollRef.current;
        const next = Math.abs(difference) < 0.6 ? targetScrollRef.current : currentScrollRef.current + difference * (1 - Math.exp(-SCROLL_EASE * dt));

        currentScrollRef.current = next;
        expectedScrollRef.current = next;
        el.scrollTop = next;

        if (Math.abs(targetScrollRef.current - next) < 0.05) {
          el.scrollTop = targetScrollRef.current;
          expectedScrollRef.current = targetScrollRef.current;
          currentScrollRef.current = targetScrollRef.current;
          rafRef.current = null;
          return;
        }
        rafRef.current = requestAnimationFrame(step);
      };

      rafRef.current = requestAnimationFrame(step);
    }
  }, [applyInstant, cancelRaf]);

  // Center the active line instantly on first layout, then glide on every change.
  useLayoutEffect(() => {
    const vp = viewportRef.current;
    if (!vp || viewportHeight <= 0 || vp.clientHeight <= 0) return;
    measureTarget();
    if (!positionedRef.current) {
      applyInstant(targetScrollRef.current);
      positionedRef.current = true;
      return;
    }
    if (userScrollingRef.current) return;
    startAnimation();
  }, [applyInstant, focusIndex, lines, measureTarget, startAnimation, viewportHeight]);

  const resumeSync = useCallback(() => {
    const vp = viewportRef.current;
    if (vp) {
      currentScrollRef.current = vp.scrollTop;
      expectedScrollRef.current = vp.scrollTop;
    }
    userScrollingRef.current = false;
    setUserScrolling(false);
    measureTarget();
    startAnimation();
  }, [measureTarget, startAnimation]);

  useEffect(() => {
    if (!userScrolling || !isPlaying) return;
    const timer = window.setTimeout(() => {
      resumeSync();
    }, RESUME_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [isPlaying, resumeSync, userScrolling]);

  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return;

    const beginUserScroll = () => {
      if (!userScrollingRef.current) {
        userScrollingRef.current = true;
        cancelRaf();
        setUserScrolling(true);
      }
      currentScrollRef.current = vp.scrollTop;
    };

    const onWheel = () => beginUserScroll();
    const onTouchStart = () => beginUserScroll();
    const onPointerDown = (event: PointerEvent) => {
      // Taps on a lyric line seek the song; they are not a scroll gesture.
      if ((event.target as HTMLElement | null)?.closest('.lyrics__line')) return;
      beginUserScroll();
    };
    const onScroll = () => {
      if (Math.abs(vp.scrollTop - expectedScrollRef.current) <= 2.5) return;
      if (performance.now() - lastResizeRef.current < 300) {
        // Scroll position moved because the viewport was resized, not because of a gesture.
        currentScrollRef.current = vp.scrollTop;
        expectedScrollRef.current = vp.scrollTop;
        return;
      }
      if (!userScrollingRef.current) {
        userScrollingRef.current = true;
        cancelRaf();
        setUserScrolling(true);
      }
      currentScrollRef.current = vp.scrollTop;
    };

    // Window resize events fire before the scroll events they cause, so noting
    // them here keeps a resize from being mistaken for a manual scroll.
    const onWindowResize = () => {
      lastResizeRef.current = performance.now();
    };

    vp.addEventListener('wheel', onWheel, { passive: true });
    vp.addEventListener('touchstart', onTouchStart, { passive: true });
    vp.addEventListener('pointerdown', onPointerDown);
    vp.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onWindowResize);
    return () => {
      vp.removeEventListener('wheel', onWheel);
      vp.removeEventListener('touchstart', onTouchStart);
      vp.removeEventListener('pointerdown', onPointerDown);
      vp.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onWindowResize);
      cancelRaf();
    };
  }, [cancelRaf]);

  const handleLineClick = (line: LyricLine) => {
    if (line.time == null) return;
    onSeek(line.time);
    // Stop treating the tap as manual scrolling; the next time update retargets the scroll.
    cancelRaf();
    userScrollingRef.current = false;
    setUserScrolling(false);
  };

  const padTop = Math.max(18, Math.round(viewportHeight * 0.36));
  const padBottom = Math.max(48, Math.round(viewportHeight * 0.55));

  return (
    <div className="lyrics__stage">
      <div
        ref={viewportRef}
        className="lyrics__viewport lyrics__viewport--synced"
        tabIndex={0}
        role="region"
        aria-label="Synced lyrics. Scroll to browse, or tap a line to jump there."
      >
        <div className="lyrics__inner">
          {/* Spacers let the first and last lines reach the focus point. */}
          <div aria-hidden="true" style={{ height: padTop }} />
          {lines.map((line, index) => {
            if (!line.text) {
              return <div key={index} className="lyrics__gap" aria-hidden="true" />;
            }
            const isActive = index === activeIndex;
            const anchor = activeIndex >= 0 ? activeIndex : focusIndex;
            const away = Math.min(4, Math.abs(index - anchor));
            const past = activeIndex >= 0 && index < activeIndex;
            return (
              <button
                key={index}
                ref={(node) => {
                  lineRefs.current[index] = node;
                }}
                type="button"
                className={`lyrics__line ${isActive ? 'is-active' : past ? 'is-past' : 'is-upcoming'}`}
                data-away={away}
                aria-current={isActive ? 'true' : undefined}
                aria-label={`Jump to ${formatTime(line.time)}: ${line.text.replace(/\n/g, ' ')}`}
                title={`Jump to ${formatTime(line.time)}`}
                onClick={() => handleLineClick(line)}
              >
                {line.text}
              </button>
            );
          })}
          <div aria-hidden="true" style={{ height: padBottom }} />
        </div>
      </div>

      <div className={`lyrics__resume ${userScrolling ? 'is-visible' : ''}`} aria-hidden={!userScrolling}>
        <button
          type="button"
          className="lyrics__resume-btn"
          onClick={resumeSync}
          tabIndex={userScrolling ? 0 : -1}
        >
          <ArrowDown size={14} strokeWidth={2.3} aria-hidden="true" />
          Back to current line
        </button>
      </div>
    </div>
  );
}

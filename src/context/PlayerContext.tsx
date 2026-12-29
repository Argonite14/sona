import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { clamp, pluralize, shuffleArray } from '../lib/format';
import { fallbackCover } from '../lib/covers';
import {
  IS_NATIVE,
  buildNativeQueue,
  getNativeState,
  materializeTrackArtwork,
  onNativeError,
  onNativeState,
  onNativeTime,
  onNativeTrack,
  prepareTrackForNative,
  rematerializeTrackAudio,
  seekNative,
  stopNative,
  syncNativeQueue,
  type NativePlaybackState,
} from '../lib/nativeAudio';
import { App } from '@capacitor/app';
import type { PluginListenerHandle } from '@capacitor/core';
import {
  loadPlayerState,
  loadRecentIds,
  savePlayerState,
  saveRecentIds,
} from '../lib/storage';
import type { RepeatMode, Track } from '../types';
import { useLibrary } from './LibraryContext';
import { useToast } from './ToastContext';

interface PlayerState {
  currentId: string | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  muted: boolean;
  shuffle: boolean;
  repeat: RepeatMode;
  queue: string[];
  queueIndex: number;
  buffered: number;
  loading: boolean;
  playRequestId: number;
}

type PlayerAction =
  | { type: 'PLAY_TRACK'; trackId: string; queue: string[]; queueIndex: number; shuffle?: boolean }
  | { type: 'RESTORE'; trackId: string; queue: string[]; queueIndex: number; volume: number; muted: boolean; shuffle: boolean; repeat: RepeatMode }
  | { type: 'SET_PLAYING'; value: boolean }
  | { type: 'SET_TIME'; value: number }
  | { type: 'SET_DURATION'; value: number }
  | { type: 'SET_BUFFERED'; value: number }
  | { type: 'SET_LOADING'; value: boolean }
  | { type: 'SET_VOLUME'; value: number }
  | { type: 'SET_MUTED'; value: boolean }
  | { type: 'SET_SHUFFLE'; value: boolean; queue?: string[]; queueIndex?: number }
  | { type: 'SET_REPEAT'; value: RepeatMode }
  | { type: 'SET_QUEUE'; queue: string[]; queueIndex: number }
  | {
      type: 'NATIVE_TRACK';
      trackId: string;
      queueIndex: number;
      isPlaying: boolean;
      currentTime: number;
      duration: number;
      ended: boolean;
    }
  | { type: 'NATIVE_STATE'; isPlaying: boolean; ended: boolean; position?: number }
  | { type: 'NATIVE_TIME'; position: number; duration: number; buffered: number }
  | { type: 'CLEAR' };

function createInitialState(): PlayerState {
  const saved = loadPlayerState();
  return {
    currentId: null,
    isPlaying: false,
    currentTime: 0,
    duration: 0,
    volume: saved?.volume ?? 0.8,
    muted: saved?.muted ?? false,
    shuffle: saved?.shuffle ?? false,
    repeat: saved?.repeat ?? 'off',
    queue: [],
    queueIndex: 0,
    buffered: 0,
    loading: false,
    playRequestId: 0,
  };
}

function reducer(state: PlayerState, action: PlayerAction): PlayerState {
  switch (action.type) {
    case 'PLAY_TRACK': {
      const sameTrack = state.currentId === action.trackId;
      return {
        ...state,
        currentId: action.trackId,
        isPlaying: true,
        currentTime: 0,
        duration: sameTrack ? state.duration : 0,
        buffered: sameTrack ? state.buffered : 0,
        loading: sameTrack ? state.loading : true,
        queue: action.queue,
        queueIndex: action.queueIndex,
        shuffle: action.shuffle ?? state.shuffle,
        playRequestId: state.playRequestId + 1,
      };
    }
    case 'RESTORE':
      return {
        ...state,
        currentId: action.trackId,
        isPlaying: false,
        currentTime: 0,
        duration: 0,
        buffered: 0,
        loading: false,
        volume: action.volume,
        muted: action.muted,
        shuffle: action.shuffle,
        repeat: action.repeat,
        queue: action.queue,
        queueIndex: action.queueIndex,
      };
    case 'SET_PLAYING':
      return {
        ...state,
        isPlaying: action.value,
        loading: action.value ? state.loading : false,
      };
    case 'SET_TIME':
      return { ...state, currentTime: Math.max(0, action.value) };
    case 'SET_DURATION':
      return { ...state, duration: Math.max(0, action.value) };
    case 'SET_BUFFERED':
      return { ...state, buffered: clamp(action.value, 0, 1) };
    case 'SET_LOADING':
      return { ...state, loading: action.value };
    case 'SET_VOLUME': {
      const volume = clamp(action.value, 0, 1);
      return { ...state, volume, muted: volume > 0 ? false : state.muted };
    }
    case 'SET_MUTED':
      return { ...state, muted: action.value };
    case 'SET_SHUFFLE':
      return {
        ...state,
        shuffle: action.value,
        queue: action.queue ?? state.queue,
        queueIndex: action.queueIndex ?? state.queueIndex,
      };
    case 'SET_REPEAT':
      return { ...state, repeat: action.value };
    case 'SET_QUEUE':
      return { ...state, queue: action.queue, queueIndex: action.queueIndex };
    case 'NATIVE_TRACK': {
      const sameTrack = state.currentId === action.trackId;
      return {
        ...state,
        currentId: action.trackId,
        queueIndex: action.queueIndex,
        isPlaying: action.isPlaying && !action.ended,
        currentTime: action.ended ? 0 : Math.max(0, action.currentTime),
        duration: action.duration > 0 ? action.duration : sameTrack ? state.duration : 0,
        buffered: sameTrack ? state.buffered : 0,
        loading: false,
      };
    }
    case 'NATIVE_STATE':
      return {
        ...state,
        isPlaying: action.isPlaying && !action.ended,
        currentTime: action.ended ? 0 : action.position != null ? Math.max(0, action.position) : state.currentTime,
        loading: false,
      };
    case 'NATIVE_TIME':
      return {
        ...state,
        currentTime: Math.max(0, action.position),
        duration: action.duration > 0 ? action.duration : state.duration,
        buffered:
          action.duration > 0 ? clamp(action.buffered / action.duration, 0, 1) : state.buffered,
      };
    case 'CLEAR':
      return {
        ...state,
        currentId: null,
        isPlaying: false,
        currentTime: 0,
        duration: 0,
        buffered: 0,
        loading: false,
        queue: [],
        queueIndex: 0,
      };
    default:
      return state;
  }
}

export interface PlayTrackOptions {
  resumeAt?: number;
  forceRestart?: boolean;
}

interface PlayerContextValue {
  currentTrack: Track | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  muted: boolean;
  shuffle: boolean;
  repeat: RepeatMode;
  queue: string[];
  queueIndex: number;
  buffered: number;
  loading: boolean;
  recentlyPlayed: string[];
  flacSupported: boolean;
  playTrack: (trackId: string, contextIds?: string[], options?: PlayTrackOptions) => void;
  playCollection: (trackIds: string[], options?: { shuffle?: boolean }) => void;
  togglePlay: () => void;
  next: () => void;
  previous: () => void;
  seek: (seconds: number) => void;
  seekBy: (delta: number) => void;
  setVolume: (value: number) => void;
  toggleMute: () => void;
  toggleShuffle: () => void;
  cycleRepeat: () => void;
  playQueueIndex: (index: number) => void;
  addToQueue: (trackIds: string[]) => void;
  playNext: (trackIds: string[]) => void;
}

const PlayerContext = createContext<PlayerContextValue | null>(null);

function toAbsoluteUrl(url: string): string {
  if (!url) return url;
  if (url.startsWith('data:') || url.startsWith('blob:')) return url;
  try {
    return new URL(url, window.location.href).href;
  } catch {
    return url;
  }
}

/**
 * Delays (ms) before each attempt to resume playback after the platform paused
 * the audio element on its own. The first entry is the initial delay after the
 * pause, later entries are the backoff after a failed attempt. After the last
 * attempt we wait for the app to return to the foreground and try again.
 */
const AUTO_RESUME_DELAYS = [600, 1500, 3000, 6000, 12000, 20000];

/**
 * How many upcoming local tracks are copied to the native player's cache
 * ahead of the current song. This lets the OS continue through the queue
 * while the WebView is suspended, without mirroring the whole library.
 */
const NATIVE_LOOKAHEAD = 12;
const NATIVE_ART_LOOKAHEAD = 3;

export function PlayerProvider({ children }: { children: ReactNode }) {
  const { tracks, tracksById, loading: libraryLoading, updateTrackDuration } = useLibrary();
  const { showToast } = useToast();

  const [state, dispatch] = useReducer(reducer, undefined, createInitialState);
  const [storageReady, setStorageReady] = useState(false);
  const [recentlyPlayed, setRecentlyPlayed] = useState<string[]>(() => loadRecentIds());
  const [audio] = useState<HTMLAudioElement>(() => {
    const element = new Audio();
    element.preload = 'metadata';
    return element;
  });

  const stateRef = useRef(state);
  stateRef.current = state;
  const tracksRef = useRef(tracks);
  tracksRef.current = tracks;
  const tracksByIdRef = useRef(tracksById);
  tracksByIdRef.current = tracksById;

  const baseQueueRef = useRef<string[]>([]);
  const pendingRestoreRef = useRef<number | null>(null);
  const loadedSrcRef = useRef<string | null>(null);
  const restoredRef = useRef(false);
  const actionsRef = useRef<{
    play: () => void;
    pause: () => void;
    next: () => void;
    previous: () => void;
    seek: (time: number) => void;
  }>({ play: () => {}, pause: () => {}, next: () => {}, previous: () => {}, seek: () => {} });
  const advanceRef = useRef<(auto: boolean, direction: 1 | -1) => void>(() => {});
  // Set when the platform pauses the element on its own (audio focus change,
  // phone call, notification, OEM background limits) while we still intend
  // to play. Cleared as soon as playback actually resumes.
  const externalPauseRef = useRef(false);
  const resumeAttemptsRef = useRef(0);
  const resumeTimerRef = useRef<number | null>(null);
  const attemptResumeRef = useRef<() => void>(() => {});
  // Native playback (Capacitor shell) mirrors the JS queue onto Media3/AVPlayer.
  const nativeStateRef = useRef<NativePlaybackState | null>(null);
  const nativeRunRef = useRef(0);
  const nativeReconciledRef = useRef(false);
  const nativeForceReloadRef = useRef(false);
  const nativeErrorRetriesRef = useRef(new Map<string, number>());
  const [nativeSyncNonce, setNativeSyncNonce] = useState(0);

  const currentTrack = state.currentId ? tracksById.get(state.currentId) ?? null : null;

  const cleaned = useCallback((ids: string[]): string[] => {
    const byId = tracksByIdRef.current;
    const seen = new Set<string>();
    const out: string[] = [];
    for (const id of ids) {
      if (byId.has(id) && !seen.has(id)) {
        seen.add(id);
        out.push(id);
      }
    }
    return out;
  }, []);

  const recordRecent = useCallback((trackId: string) => {
    setRecentlyPlayed((prev) => {
      const next = [trackId, ...prev.filter((id) => id !== trackId)].slice(0, 24);
      saveRecentIds(next);
      return next;
    });
  }, []);

  const safePlay = useCallback(() => {
    const promise = audio.play();
    if (promise) {
      promise.catch((error: unknown) => {
        const err = error as DOMException | undefined;
        if (err?.name === 'AbortError') return;
        dispatch({ type: 'SET_PLAYING', value: false });
        dispatch({ type: 'SET_LOADING', value: false });
        if (err?.name === 'NotAllowedError') {
          showToast('Tap play once more to start audio in this browser.', 'info');
        }
      });
    }
  }, [audio, showToast]);

  // Auto-resume support: when the phone pauses playback behind our back, keep
  // asking the element to play again with a short backoff. On Android this
  // recovers from transient audio-focus interruptions (notifications, calls)
  // without the listener having to unlock the phone and open the app. User
  // pauses go through our own controls (UI or Media Session), which set
  // isPlaying to false before the element pauses, so they never reach here.
  const clearResumeRetry = useCallback(() => {
    if (resumeTimerRef.current !== null) {
      window.clearTimeout(resumeTimerRef.current);
      resumeTimerRef.current = null;
    }
  }, []);

  const attemptAutoResume = useCallback(() => {
    clearResumeRetry();
    if (!externalPauseRef.current) return;
    const current = stateRef.current;
    if (!current.currentId || audio.ended || audio.error) return;
    const promise = audio.play();
    if (!promise) return;
    promise
      .then(() => {
        externalPauseRef.current = false;
        resumeAttemptsRef.current = 0;
        clearResumeRetry();
      })
      .catch((error: unknown) => {
        const err = error as DOMException | undefined;
        if (err?.name === 'AbortError') return;
        if (resumeAttemptsRef.current + 1 >= AUTO_RESUME_DELAYS.length) {
          resumeAttemptsRef.current = AUTO_RESUME_DELAYS.length;
          return;
        }
        resumeAttemptsRef.current += 1;
        resumeTimerRef.current = window.setTimeout(
          () => attemptResumeRef.current(),
          AUTO_RESUME_DELAYS[resumeAttemptsRef.current],
        );
      });
  }, [audio, clearResumeRetry]);
  attemptResumeRef.current = attemptAutoResume;

  const startAutoResume = useCallback(
    (immediate: boolean) => {
      resumeAttemptsRef.current = 0;
      clearResumeRetry();
      if (immediate) {
        attemptResumeRef.current();
      } else {
        resumeTimerRef.current = window.setTimeout(
          () => attemptResumeRef.current(),
          AUTO_RESUME_DELAYS[0],
        );
      }
    },
    [clearResumeRetry],
  );

  // Keep the audio element mounted in the document. Mobile browsers (iOS
  // Safari in particular) keep attached media elements alive more reliably
  // when the screen locks or the app moves to the background.
  useEffect(() => {
    if (IS_NATIVE) return;
    audio.hidden = true;
    audio.setAttribute('playsinline', '');
    audio.setAttribute('aria-hidden', 'true');
    audio.setAttribute('data-sona-audio', '');
    document.body.appendChild(audio);
    return () => {
      audio.remove();
    };
  }, [audio]);

  // Tell platforms that can distinguish audio roles (AudioSession API, iOS /
  // Safari 17+) that this is primary playback audio: keep it going while the
  // screen is locked and when the ring/silent switch is set to silent.
  useEffect(() => {
    if (IS_NATIVE) return;
    const nav = navigator as Navigator & { audioSession?: { type?: string } };
    const session = nav.audioSession;
    if (!session) return;
    const previous = session.type;
    try {
      session.type = 'playback';
    } catch {
      /* Unsupported session type on this browser — ignore. */
    }
    return () => {
      try {
        if (previous) session.type = previous;
      } catch {
        /* noop */
      }
    };
  }, []);

  // Keep the audio element volume/mute in sync with state.
  useEffect(() => {
    if (IS_NATIVE) return;
    audio.volume = state.volume;
    audio.muted = state.muted;
  }, [audio, state.volume, state.muted]);

  // Load a newly selected source.
  useEffect(() => {
    if (IS_NATIVE) return;
    const track = state.currentId ? tracksById.get(state.currentId) : undefined;
    if (!track) {
      externalPauseRef.current = false;
      clearResumeRetry();
      if (loadedSrcRef.current !== null || audio.getAttribute('src')) {
        audio.pause();
        loadedSrcRef.current = null;
        audio.removeAttribute('src');
        audio.load();
      }
      return;
    }
    if (loadedSrcRef.current !== track.src) {
      loadedSrcRef.current = track.src;
      audio.src = track.src;
      audio.load();
      dispatch({ type: 'SET_DURATION', value: track.duration || 0 });
      dispatch({ type: 'SET_TIME', value: 0 });
      dispatch({ type: 'SET_BUFFERED', value: 0 });
    }
  }, [audio, clearResumeRetry, state.currentId, tracksById]);

  // Start / pause playback in response to play intent.
  useEffect(() => {
    if (IS_NATIVE) return;
    if (!state.currentId) return;
    if (!state.isPlaying) {
      audio.pause();
      return;
    }
    // If we need to resume at a saved position, wait for metadata before playing.
    if (pendingRestoreRef.current != null && audio.readyState < 1) return;
    if (audio.ended) {
      try {
        audio.currentTime = 0;
      } catch {
        /* noop */
      }
    }
    safePlay();
  }, [audio, safePlay, state.currentId, state.isPlaying, state.playRequestId]);

  // Audio element events (registered once).
  useEffect(() => {
    if (IS_NATIVE) return;
    const onTimeUpdate = () => {
      dispatch({ type: 'SET_TIME', value: audio.currentTime || 0 });
    };
    const onDurationChange = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        dispatch({ type: 'SET_DURATION', value: audio.duration });
      }
    };
    const onLoadedMetadata = () => {
      const duration = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
      dispatch({ type: 'SET_DURATION', value: duration });
      const currentId = stateRef.current.currentId;
      const track = currentId ? tracksByIdRef.current.get(currentId) : undefined;
      if (track && duration > 0 && track.source === 'local') {
        updateTrackDuration(track.id, duration);
      }
      const pending = pendingRestoreRef.current;
      if (pending != null) {
        pendingRestoreRef.current = null;
        if (duration > 0) {
          try {
            audio.currentTime = clamp(pending, 0, Math.max(0, duration - 0.2));
          } catch {
            /* noop */
          }
        }
        dispatch({ type: 'SET_TIME', value: audio.currentTime || 0 });
        if (stateRef.current.isPlaying) safePlay();
      }
    };
    const onProgress = () => {
      const duration = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : stateRef.current.duration;
      if (!duration || audio.buffered.length === 0) return;
      let end = 0;
      for (let i = 0; i < audio.buffered.length; i += 1) {
        end = Math.max(end, audio.buffered.end(i));
      }
      dispatch({ type: 'SET_BUFFERED', value: end / duration });
    };
    const onWaiting = () => {
      if (stateRef.current.isPlaying) dispatch({ type: 'SET_LOADING', value: true });
    };
    const onPlaying = () => dispatch({ type: 'SET_LOADING', value: false });
    const onCanPlay = () => dispatch({ type: 'SET_LOADING', value: false });
    // Keep React state in sync when the platform pauses or resumes the media
    // element outside our controls (phone call, audio-focus change, headphone
    // unplug, lock-screen / OS media controls). A pause that arrives while we
    // still intend to play is treated as an interruption: the UI shows paused
    // for the moment, and we ask to resume shortly (see attemptAutoResume).
    const onPause = () => {
      if (!stateRef.current.isPlaying) return;
      if (audio.ended || audio.readyState === 0) return;
      // With Media Session available, intentional pauses (UI, lock screen,
      // headset buttons) have already flipped state before the element pauses,
      // so this path is a system interruption. Without it we cannot tell the
      // two apart reliably, so only sync the UI.
      if ('mediaSession' in navigator) {
        externalPauseRef.current = true;
        startAutoResume(false);
      }
      dispatch({ type: 'SET_PLAYING', value: false });
    };
    const onPlay = () => {
      externalPauseRef.current = false;
      resumeAttemptsRef.current = 0;
      clearResumeRetry();
      if (stateRef.current.isPlaying) return;
      dispatch({ type: 'SET_PLAYING', value: true });
    };
    const onEnded = () => advanceRef.current(true, 1);
    const onError = () => {
      if (!loadedSrcRef.current) return;
      const track = stateRef.current.currentId ? tracksByIdRef.current.get(stateRef.current.currentId) : null;
      const code = audio.error?.code;
      let message = track ? `Couldn't play “${track.title}”.` : "Couldn't play this track.";
      if (code === 4) message += ' This browser may not support this file’s codec.';
      else if (code === 2) message += ' The file may be unavailable.';
      else message += ' Something interrupted playback.';
      externalPauseRef.current = false;
      clearResumeRetry();
      dispatch({ type: 'SET_PLAYING', value: false });
      dispatch({ type: 'SET_LOADING', value: false });
      showToast(message, 'error');
    };

    audio.addEventListener('timeupdate', onTimeUpdate);
    audio.addEventListener('durationchange', onDurationChange);
    audio.addEventListener('loadedmetadata', onLoadedMetadata);
    audio.addEventListener('progress', onProgress);
    audio.addEventListener('waiting', onWaiting);
    audio.addEventListener('playing', onPlaying);
    audio.addEventListener('canplay', onCanPlay);
    audio.addEventListener('pause', onPause);
    audio.addEventListener('play', onPlay);
    audio.addEventListener('ended', onEnded);
    audio.addEventListener('error', onError);
    return () => {
      audio.removeEventListener('timeupdate', onTimeUpdate);
      audio.removeEventListener('durationchange', onDurationChange);
      audio.removeEventListener('loadedmetadata', onLoadedMetadata);
      audio.removeEventListener('progress', onProgress);
      audio.removeEventListener('waiting', onWaiting);
      audio.removeEventListener('playing', onPlaying);
      audio.removeEventListener('canplay', onCanPlay);
      audio.removeEventListener('pause', onPause);
      audio.removeEventListener('play', onPlay);
      audio.removeEventListener('ended', onEnded);
      audio.removeEventListener('error', onError);
    };
  }, [audio, attemptAutoResume, clearResumeRetry, safePlay, showToast, startAutoResume, updateTrackDuration]);

  // Playback watchdog: while there is a current song, nudge the element back
  // into playing if a platform pause, a missed "ended" event or a stuck
  // play() call left it stopped while the phone was locked. Running this from
  // an interval also covers pauses that never fired a pause event at all.
  useEffect(() => {
    if (IS_NATIVE) return;
    if (!state.currentId) return;
    const timer = window.setInterval(() => {
      const current = stateRef.current;
      if (!current.currentId || audio.error) return;
      const playingIntent = current.isPlaying || externalPauseRef.current;
      if (audio.ended) {
        if (playingIntent) advanceRef.current(true, 1);
        return;
      }
      if (!audio.paused) return;
      if (externalPauseRef.current) {
        // The retry chain stops after its last attempt; the watchdog keeps a
        // slow nudge going while the app is alive so long interruptions
        // (calls, long focus loss) recover too.
        if (resumeTimerRef.current === null) {
          if (resumeAttemptsRef.current >= AUTO_RESUME_DELAYS.length) {
            resumeAttemptsRef.current = AUTO_RESUME_DELAYS.length - 1;
          }
          attemptResumeRef.current();
        }
        return;
      }
      if (!current.isPlaying) return;
      const nearEnd =
        current.duration > 0 && current.currentTime > 0 && current.currentTime >= current.duration - 0.2;
      if (nearEnd) {
        advanceRef.current(true, 1);
        return;
      }
      if (audio.readyState > 0) {
        const promise = audio.play();
        promise?.catch(() => {
          /* the next watchdog tick or visibility change will try again */
        });
      }
    }, 2500);
    return () => window.clearInterval(timer);
  }, [audio, state.currentId]);

  // When the app returns to the foreground, pick playback back up if the
  // platform paused it while locked or frozen.
  useEffect(() => {
    if (IS_NATIVE) return;
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      if (externalPauseRef.current) {
        startAutoResume(true);
        return;
      }
      const current = stateRef.current;
      if (current.currentId && current.isPlaying && audio.paused && !audio.ended && !audio.error) {
        const promise = audio.play();
        promise?.catch(() => {
          /* user can still tap play if the browser needs a gesture */
        });
      }
    };
    const onFocus = () => {
      if (externalPauseRef.current) startAutoResume(true);
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onFocus);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onFocus);
    };
  }, [audio, startAutoResume]);

  // Restore the last session once the library has loaded.
  useEffect(() => {
    if (restoredRef.current || libraryLoading) return;
    restoredRef.current = true;
    const saved = loadPlayerState();
    if (!saved) {
      setStorageReady(true);
      return;
    }
    const byId = tracksByIdRef.current;
    const rawQueue = saved.queue && saved.queue.length > 0 ? saved.queue : saved.trackId ? [saved.trackId] : [];
    const seen = new Set<string>();
    const queue: string[] = [];
    for (const id of rawQueue) {
      if (byId.has(id) && !seen.has(id)) {
        seen.add(id);
        queue.push(id);
      }
    }
    let trackId = saved.trackId && byId.has(saved.trackId) ? saved.trackId : queue[0] ?? null;
    if (!trackId) {
      baseQueueRef.current = [];
      setStorageReady(true);
      return;
    }
    if (!queue.includes(trackId)) queue.push(trackId);

    let baseQueue: string[] = [];
    const baseSeen = new Set<string>();
    for (const id of saved.baseQueue && saved.baseQueue.length > 0 ? saved.baseQueue : queue) {
      if (byId.has(id) && !baseSeen.has(id)) {
        baseSeen.add(id);
        baseQueue.push(id);
      }
    }
    if (!baseQueue.includes(trackId)) baseQueue.push(trackId);
    baseQueueRef.current = baseQueue;

    pendingRestoreRef.current = saved.time && saved.time > 0.5 ? saved.time : null;
    trackId = trackId as string;
    dispatch({
      type: 'RESTORE',
      trackId,
      queue,
      queueIndex: Math.max(0, queue.indexOf(trackId)),
      volume: saved.volume ?? 0.8,
      muted: Boolean(saved.muted),
      shuffle: Boolean(saved.shuffle),
      repeat: saved.repeat ?? 'off',
    });
    setStorageReady(true);
  }, [libraryLoading]);

  // Keep the queue valid when tracks are removed or restored.
  useEffect(() => {
    const current = stateRef.current;
    if (!current.currentId) return;
    if (!tracksById.has(current.currentId)) {
      pendingRestoreRef.current = null;
      baseQueueRef.current = [];
      dispatch({ type: 'CLEAR' });
      return;
    }
    const filtered = current.queue.filter((id) => tracksById.has(id));
    if (filtered.length !== current.queue.length) {
      const index = Math.max(0, filtered.indexOf(current.currentId));
      const nextQueue = filtered.length > 0 ? filtered : [current.currentId];
      const base = baseQueueRef.current.filter((id) => tracksById.has(id));
      if (!base.includes(current.currentId)) base.push(current.currentId);
      baseQueueRef.current = base.length > 0 ? base : nextQueue;
      dispatch({ type: 'SET_QUEUE', queue: nextQueue, queueIndex: index });
    } else if (baseQueueRef.current.some((id) => !tracksById.has(id))) {
      const base = baseQueueRef.current.filter((id) => tracksById.has(id));
      baseQueueRef.current = base.includes(current.currentId) ? base : [...base, current.currentId];
    }
  }, [tracksById]);

  // Persist playback session.
  const persistPlayer = useCallback(() => {
    const current = stateRef.current;
    savePlayerState({
      trackId: current.currentId,
      // Keep a restored resume point until the audio element has loaded metadata.
      time: current.currentId ? (pendingRestoreRef.current ?? current.currentTime) : 0,
      volume: current.volume,
      muted: current.muted,
      shuffle: current.shuffle,
      repeat: current.repeat,
      queue: current.queue,
      queueIndex: current.queueIndex,
      baseQueue: baseQueueRef.current,
    });
  }, []);

  useEffect(() => {
    // Never overwrite the saved session before it has been restored.
    if (!storageReady) return;
    persistPlayer();
  }, [persistPlayer, storageReady, state.currentId, state.isPlaying, state.volume, state.muted, state.shuffle, state.repeat]);

  // Save the listening position every few seconds so a sudden close is cheap to recover from.
  useEffect(() => {
    if (!storageReady || !state.isPlaying || !state.currentId) return;
    const timer = window.setInterval(persistPlayer, 5000);
    return () => window.clearInterval(timer);
  }, [persistPlayer, storageReady, state.isPlaying, state.currentId]);

  useEffect(() => {
    if (!storageReady) return;
    const onPageHide = () => persistPlayer();
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') persistPlayer();
    };
    window.addEventListener('pagehide', onPageHide);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [persistPlayer, storageReady]);

  // Media Session: lock-screen / notification controls on mobile.
  useEffect(() => {
    if (IS_NATIVE || !('mediaSession' in navigator)) return;
    const session = navigator.mediaSession;
    if (!currentTrack) {
      session.metadata = null;
      session.playbackState = 'none';
      return;
    }
    const artwork = currentTrack.cover || fallbackCover(currentTrack.album || currentTrack.title, currentTrack.album || currentTrack.title, currentTrack.artist);
    try {
      session.metadata = new MediaMetadata({
        title: currentTrack.title,
        artist: currentTrack.artist,
        album: currentTrack.album,
        artwork: [
          {
            src: toAbsoluteUrl(artwork),
            sizes: artwork.startsWith('data:image/svg') ? 'any' : '512x512',
            type: artwork.startsWith('data:image/svg') ? 'image/svg+xml' : undefined,
          },
        ],
      });
    } catch {
      /* MediaMetadata may be unavailable on older browsers */
    }
    session.playbackState = state.isPlaying ? 'playing' : 'paused';
  }, [currentTrack, state.isPlaying]);

  useEffect(() => {
    if (IS_NATIVE || !('mediaSession' in navigator)) return;
    if (!state.currentId || !state.duration || !Number.isFinite(state.duration)) return;
    try {
      navigator.mediaSession.setPositionState?.({
        duration: state.duration,
        playbackRate: 1,
        position: clamp(state.currentTime, 0, state.duration),
      });
    } catch {
      /* ignore invalid transient states */
    }
  }, [state.currentId, state.duration, state.currentTime]);

  useEffect(() => {
    if (IS_NATIVE || !('mediaSession' in navigator)) return;
    const session = navigator.mediaSession;
    const set = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
      try {
        session.setActionHandler(action, handler);
      } catch {
        /* action may not be supported */
      }
    };
    set('play', () => actionsRef.current.play());
    set('pause', () => actionsRef.current.pause());
    set('previoustrack', () => actionsRef.current.previous());
    set('nexttrack', () => actionsRef.current.next());
    set('seekbackward', (details) => actionsRef.current.seek(stateRef.current.currentTime - (details.seekOffset ?? 10)));
    set('seekforward', (details) => actionsRef.current.seek(stateRef.current.currentTime + (details.seekOffset ?? 10)));
    set('seekto', (details) => {
      if (typeof details.seekTime === 'number') actionsRef.current.seek(details.seekTime);
    });
    set('stop', () => actionsRef.current.pause());
    return () => {
      set('play', null);
      set('pause', null);
      set('previoustrack', null);
      set('nexttrack', null);
      set('seekbackward', null);
      set('seekforward', null);
      set('seekto', null);
      set('stop', null);
    };
  }, []);

  // Native engine events (Capacitor shell only). The native player can change
  // tracks on its own (track finished while locked, lock-screen next/previous)
  // and reports its transport state back here.
  useEffect(() => {
    if (!IS_NATIVE) return;
    let disposed = false;
    const handles: PluginListenerHandle[] = [];
    const keep = (promise: Promise<PluginListenerHandle>) => {
      promise
        .then((handle) => {
          if (disposed) handle.remove().catch(() => {});
          else handles.push(handle);
        })
        .catch((error: unknown) => console.warn('[Sona] Native listener failed', error));
    };
    keep(
      onNativeTrack((payload) => {
        if (disposed || !payload.currentId) return;
        const current = stateRef.current;
        const queueIndex = current.queue.indexOf(payload.currentId);
        if (queueIndex < 0) return;
        pendingRestoreRef.current = null;
        dispatch({
          type: 'NATIVE_TRACK',
          trackId: payload.currentId,
          queueIndex,
          isPlaying: Boolean(payload.isPlaying),
          currentTime: payload.position || 0,
          duration: payload.duration || 0,
          ended: Boolean(payload.ended),
        });
        recordRecent(payload.currentId);
      }),
    );
    keep(
      onNativeState((payload) => {
        if (disposed) return;
        const current = stateRef.current;
        if (payload.currentId && payload.currentId !== current.currentId) {
          const queueIndex = current.queue.indexOf(payload.currentId);
          if (queueIndex >= 0) {
            pendingRestoreRef.current = null;
            dispatch({
              type: 'NATIVE_TRACK',
              trackId: payload.currentId,
              queueIndex,
              isPlaying: Boolean(payload.isPlaying),
              currentTime: payload.position || 0,
              duration: 0,
              ended: Boolean(payload.ended),
            });
            recordRecent(payload.currentId);
            return;
          }
        }
        dispatch({
          type: 'NATIVE_STATE',
          isPlaying: Boolean(payload.isPlaying),
          ended: Boolean(payload.ended),
          position: payload.position,
        });
      }),
    );
    keep(
      onNativeTime((payload) => {
        if (disposed) return;
        dispatch({
          type: 'NATIVE_TIME',
          position: payload.position || 0,
          duration: payload.duration || 0,
          buffered: payload.buffered || 0,
        });
      }),
    );
    keep(
      onNativeError((payload) => {
        if (disposed) return;
        const current = stateRef.current;
        const track = current.currentId ? tracksByIdRef.current.get(current.currentId) : null;
        console.warn('[Sona] Native playback error:', payload.message);
        if (track?.source === 'local') {
          const attempts = nativeErrorRetriesRef.current.get(track.id) ?? 0;
          if (attempts < 2) {
            nativeErrorRetriesRef.current.set(track.id, attempts + 1);
            void rematerializeTrackAudio(track)
              .then(() => {
                if (disposed) return;
                nativeForceReloadRef.current = true;
                setNativeSyncNonce((value) => value + 1);
              })
              .catch(() => {
                if (!disposed) {
                  showToast(
                    `Couldn't play “${track.title}”. The audio file could not be prepared.`,
                    'error',
                  );
                }
              });
            return;
          }
        }
        showToast(
          track ? `Couldn't play “${track.title}”. ${payload.message}` : "Couldn't play this track.",
          'error',
        );
      }),
    );

    // While the WebView was suspended the native player may have moved on to
    // another song or paused without those events reaching JS. Re-read the
    // native state whenever the app comes back to the foreground.
    const adoptSnapshot = (snapshot: NativePlaybackState) => {
      if (disposed || !snapshot?.currentId) return;
      const current = stateRef.current;
      const queueIndex = current.queue.indexOf(snapshot.currentId);
      if (queueIndex < 0) return;
      nativeStateRef.current = snapshot;
      if (snapshot.currentId !== current.currentId) {
        pendingRestoreRef.current = null;
        dispatch({
          type: 'NATIVE_TRACK',
          trackId: snapshot.currentId,
          queueIndex,
          isPlaying: Boolean(snapshot.isPlaying),
          currentTime: snapshot.position || 0,
          duration: snapshot.duration || 0,
          ended: Boolean(snapshot.ended),
        });
        recordRecent(snapshot.currentId);
        return;
      }
      const movedALot = Math.abs((snapshot.position || 0) - current.currentTime) > 2;
      if (Boolean(snapshot.isPlaying) !== current.isPlaying || movedALot || snapshot.ended) {
        dispatch({
          type: 'NATIVE_STATE',
          isPlaying: Boolean(snapshot.isPlaying),
          ended: Boolean(snapshot.ended),
          position: snapshot.position,
        });
      }
    };
    keep(
      App.addListener('appStateChange', ({ isActive }) => {
        if (!isActive || disposed) return;
        getNativeState()
          .then((snapshot) => {
            if (disposed) return;
            if (!snapshot || !snapshot.currentId) return;
            adoptSnapshot(snapshot);
          })
          .catch((error: unknown) => console.warn('[Sona] Could not read the native player state', error));
      }),
    );
    return () => {
      disposed = true;
      for (const handle of handles) handle.remove().catch(() => {});
    };
  }, [recordRecent, showToast]);

  // Mirror the JS queue onto the native player. The JS side stays the source
  // of truth for queue order, shuffle and repeat; the native side owns the
  // actual playback so it keeps running when the WebView is suspended.
  useEffect(() => {
    if (!IS_NATIVE || !storageReady) return;
    const current = stateRef.current;
    const byId = tracksByIdRef.current;
    const queue = current.queue.filter((id) => byId.has(id));
    if (!current.currentId || queue.length === 0) {
      if (nativeStateRef.current?.currentId) {
        nativeStateRef.current = null;
        stopNative().catch((error: unknown) => console.warn('[Sona] Native stop failed', error));
      }
      return;
    }
    const currentTrack = byId.get(current.currentId);
    if (!currentTrack) return;

    const runId = ++nativeRunRef.current;
    let cancelled = false;
    const isCurrentRun = () => !cancelled && runId === nativeRunRef.current;

    const run = async () => {
      // On the very first sync, adopt a native session that is still alive
      // from before the WebView was recreated (Android foreground service).
      if (!nativeReconciledRef.current) {
        nativeReconciledRef.current = true;
        try {
          const snapshot = await getNativeState();
          if (!isCurrentRun()) return;
          if (snapshot && snapshot.currentId && queue.includes(snapshot.currentId)) {
            nativeStateRef.current = snapshot;
            if (snapshot.currentId !== current.currentId) {
              // Native moved on while the WebView was gone (e.g. the last song
              // finished with the app closed). Adopt its track; the next sync
              // keeps playing from where it is.
              pendingRestoreRef.current = null;
              dispatch({
                type: 'NATIVE_TRACK',
                trackId: snapshot.currentId,
                queueIndex: queue.indexOf(snapshot.currentId),
                isPlaying: Boolean(snapshot.isPlaying),
                currentTime: snapshot.position || 0,
                duration: snapshot.duration || 0,
                ended: Boolean(snapshot.ended),
              });
              recordRecent(snapshot.currentId);
              return;
            }
            pendingRestoreRef.current = snapshot.position > 0.5 ? snapshot.position : null;
            if (snapshot.isPlaying && !current.isPlaying) {
              dispatch({
                type: 'NATIVE_STATE',
                isPlaying: true,
                ended: false,
                position: snapshot.position,
              });
              return;
            }
            if (snapshot.position > 0.5 && Math.abs(snapshot.position - current.currentTime) > 1) {
              dispatch({ type: 'SET_TIME', value: snapshot.position });
            }
          }
        } catch (error) {
          console.warn('[Sona] Could not read the native player state', error);
        }
      }

      // Make sure the current track (audio first, then artwork) is on disk.
      await prepareTrackForNative(currentTrack);
      if (!isCurrentRun()) return;

      const index = Math.max(0, queue.indexOf(current.currentId as string));
      const itemCount = queue.length;
      // Warm artwork for the next few songs so lock-screen notifications have
      // covers even if the native player advances before the next sync.
      const artLookahead =
        current.repeat === 'one' ? 0 : Math.min(NATIVE_ART_LOOKAHEAD, itemCount - 1);
      if (artLookahead > 0) {
        await Promise.all(
          Array.from({ length: artLookahead }, (_, offset) => {
            const track = byId.get(queue[(index + offset + 1) % itemCount]);
            return track ? materializeTrackArtwork(track) : null;
          }),
        );
        if (!isCurrentRun()) return;
      }

      const reload = nativeForceReloadRef.current;
      nativeForceReloadRef.current = false;
      const snapshot = await syncNativeQueue({
        items: buildNativeQueue(queue, byId),
        currentIndex: index,
        repeat: current.repeat,
        isPlaying: current.isPlaying,
        volume: current.muted ? 0 : current.volume,
        startPosition: pendingRestoreRef.current ?? 0,
        reload,
      });
      if (!isCurrentRun()) return;
      pendingRestoreRef.current = null;
      nativeStateRef.current = snapshot;

      // Copy upcoming local tracks in the background so the native player can
      // keep advancing through the queue while the WebView is suspended.
      const lookahead =
        current.repeat === 'one' ? 0 : Math.min(NATIVE_LOOKAHEAD, itemCount - 1);
      for (let step = 1; step <= lookahead; step += 1) {
        if (!isCurrentRun()) return;
        const track = byId.get(queue[(index + step) % itemCount]);
        if (!track) continue;
        try {
          await prepareTrackForNative(track);
        } catch (error) {
          console.warn('[Sona] Could not prepare a track for background playback', track.title, error);
        }
      }
    };

    void run().catch((error: unknown) => {
      console.warn('[Sona] Native queue sync failed', error);
      if (!isCurrentRun()) return;
      dispatch({ type: 'SET_PLAYING', value: false });
      dispatch({ type: 'SET_LOADING', value: false });
      showToast("Couldn't start playback on this device.", 'error');
    });

    return () => {
      cancelled = true;
    };
  }, [
    state.currentId,
    state.queue,
    state.queueIndex,
    state.repeat,
    state.isPlaying,
    state.volume,
    state.muted,
    state.playRequestId,
    storageReady,
    nativeSyncNonce,
    recordRecent,
    showToast,
  ]);

  // Clear any saved resume position when a new source loads from a non-restore flow.
  const commitPlay = useCallback(
    (trackId: string, queue: string[], queueIndex: number, shuffle: boolean) => {
      // A fresh play intent supersedes any pending auto-resume.
      externalPauseRef.current = false;
      resumeAttemptsRef.current = 0;
      clearResumeRetry();
      dispatch({ type: 'PLAY_TRACK', trackId, queue, queueIndex, shuffle });
      recordRecent(trackId);
    },
    [clearResumeRetry, recordRecent],
  );

  const playCollection = useCallback(
    (trackIds: string[], options?: { shuffle?: boolean }) => {
      const base = cleaned(trackIds);
      if (base.length === 0) return;
      const shouldShuffle = options?.shuffle ?? stateRef.current.shuffle;
      let queue = base;
      if (shouldShuffle) queue = shuffleArray(base);
      baseQueueRef.current = base;
      pendingRestoreRef.current = null;
      commitPlay(queue[0], queue, 0, shouldShuffle);
      const track = tracksByIdRef.current.get(queue[0]);
      if (track && shouldShuffle) {
        showToast(`Shuffling ${pluralize(base.length, 'song')} from “${track.album}”.`, 'info');
      }
    },
    [cleaned, commitPlay, showToast],
  );

  const togglePlay = useCallback(() => {
    const current = stateRef.current;
    if (!current.currentId) {
      const all = tracksRef.current;
      if (all.length > 0) playCollection(all.map((track) => track.id), { shuffle: current.shuffle });
      return;
    }
    if (!current.isPlaying && current.currentId) recordRecent(current.currentId);
    if (current.isPlaying) {
      // Explicit pause: cancel any auto-resume so it stays paused.
      externalPauseRef.current = false;
      resumeAttemptsRef.current = 0;
      clearResumeRetry();
    }
    dispatch({ type: 'SET_PLAYING', value: !current.isPlaying });
  }, [clearResumeRetry, playCollection, recordRecent]);

  const playTrack = useCallback(
    (trackId: string, contextIds?: string[], options?: PlayTrackOptions) => {
      const byId = tracksByIdRef.current;
      if (!byId.has(trackId)) return;
      const current = stateRef.current;

      // Resume / toggle when interacting with the track that is already loaded.
      if (current.currentId === trackId && options?.resumeAt == null) {
        if (!options?.forceRestart) {
          togglePlay();
          return;
        }
        const base = cleaned(contextIds && contextIds.length > 0 ? contextIds : tracksRef.current.map((t) => t.id));
        if (!base.includes(trackId)) base.push(trackId);
        baseQueueRef.current = base;
        let queue = base;
        let index = base.indexOf(trackId);
        if (current.shuffle) {
          const rest = shuffleArray(base.filter((id) => id !== trackId));
          queue = [trackId, ...rest];
          index = 0;
        }
        pendingRestoreRef.current = null;
        if (IS_NATIVE) {
          if (nativeStateRef.current?.currentId === trackId) {
            seekNative(0).catch((error: unknown) => console.warn('[Sona] Native seek failed', error));
          }
          dispatch({ type: 'SET_TIME', value: 0 });
        } else if (audio.readyState >= 1) {
          try {
            audio.currentTime = 0;
          } catch {
            /* noop */
          }
        }
        commitPlay(trackId, queue, index, current.shuffle);
        return;
      }

      // Resume the current track at an explicit position (hero "Resume").
      if (current.currentId === trackId && options?.resumeAt != null) {
        if (IS_NATIVE) {
          const max = audio.duration || current.duration || options.resumeAt;
          const target = clamp(options.resumeAt, 0, Math.max(0, max - 0.05));
          if (nativeStateRef.current?.currentId === trackId) {
            seekNative(target).catch((error: unknown) => console.warn('[Sona] Native seek failed', error));
          } else {
            pendingRestoreRef.current = target;
          }
          dispatch({ type: 'SET_TIME', value: target });
        } else if (audio.readyState >= 1) {
          try {
            audio.currentTime = clamp(options.resumeAt, 0, Math.max(0, (audio.duration || current.duration) - 0.05));
          } catch {
            /* noop */
          }
          dispatch({ type: 'SET_TIME', value: audio.currentTime || options.resumeAt });
        } else {
          pendingRestoreRef.current = options.resumeAt;
        }
        if (!current.isPlaying) {
          recordRecent(trackId);
          dispatch({ type: 'SET_PLAYING', value: true });
        }
        return;
      }

      const base = cleaned(contextIds && contextIds.length > 0 ? contextIds : tracksRef.current.map((t) => t.id));
      if (!base.includes(trackId)) base.push(trackId);
      baseQueueRef.current = base;
      let queue = base;
      let index = base.indexOf(trackId);
      const shouldShuffle = current.shuffle;
      if (shouldShuffle) {
        const rest = shuffleArray(base.filter((id) => id !== trackId));
        queue = [trackId, ...rest];
        index = 0;
      }
      pendingRestoreRef.current = options?.resumeAt ?? null;
      commitPlay(trackId, queue, index, shouldShuffle);
    },
    [audio, cleaned, commitPlay, recordRecent, togglePlay],
  );

  const seek = useCallback(
    (seconds: number) => {
      const current = stateRef.current;
      if (!current.currentId) return;
      const max = current.duration > 0 ? current.duration : audio.duration;
      const limit = Number.isFinite(max) && max > 0 ? max : Math.max(0, seconds);
      const target = clamp(seconds, 0, limit);
      if (IS_NATIVE) {
        if (nativeStateRef.current?.currentId === current.currentId) {
          seekNative(target).catch((error: unknown) => console.warn('[Sona] Native seek failed', error));
        } else {
          pendingRestoreRef.current = target;
        }
        dispatch({ type: 'SET_TIME', value: target });
        return;
      }
      if (audio.readyState >= 1 && Number.isFinite(audio.duration) && audio.duration > 0) {
        try {
          audio.currentTime = clamp(target, 0, Math.max(0, audio.duration - 0.05));
        } catch {
          pendingRestoreRef.current = target;
        }
      } else {
        pendingRestoreRef.current = target;
      }
      dispatch({ type: 'SET_TIME', value: target });
    },
    [audio],
  );

  const seekBy = useCallback(
    (delta: number) => {
      seek(stateRef.current.currentTime + delta);
    },
    [seek],
  );

  const setVolume = useCallback((value: number) => {
    dispatch({ type: 'SET_VOLUME', value });
  }, []);

  const toggleMute = useCallback(() => {
    dispatch({ type: 'SET_MUTED', value: !stateRef.current.muted });
  }, []);

  const toggleShuffle = useCallback(() => {
    const current = stateRef.current;
    const byId = tracksByIdRef.current;
    const currentId = current.currentId;
    if (!currentId) {
      dispatch({ type: 'SET_SHUFFLE', value: !current.shuffle });
      return;
    }
    const exists = (id: string) => byId.has(id);
    let base = baseQueueRef.current.filter(exists);
    if (!base.includes(currentId)) {
      const fromQueue = current.queue.filter(exists);
      base = fromQueue.includes(currentId) ? fromQueue : [currentId, ...fromQueue];
    }
    baseQueueRef.current = base;

    if (!current.shuffle) {
      const queue = [currentId, ...shuffleArray(base.filter((id) => id !== currentId))];
      dispatch({ type: 'SET_SHUFFLE', value: true, queue, queueIndex: 0 });
    } else {
      dispatch({ type: 'SET_SHUFFLE', value: false, queue: base, queueIndex: Math.max(0, base.indexOf(currentId)) });
    }
  }, []);

  const cycleRepeat = useCallback(() => {
    const order: RepeatMode[] = ['off', 'all', 'one'];
    const nextMode = order[(order.indexOf(stateRef.current.repeat) + 1) % order.length];
    dispatch({ type: 'SET_REPEAT', value: nextMode });
  }, []);

  const advance = useCallback(
    (auto: boolean, direction: 1 | -1) => {
      const current = stateRef.current;
      const byId = tracksByIdRef.current;
      if (!current.currentId || current.queue.length === 0) return;

      const restartAtZero = () => {
        if (IS_NATIVE) {
          if (nativeStateRef.current?.currentId === current.currentId) {
            seekNative(0).catch((error: unknown) => console.warn('[Sona] Native seek failed', error));
          }
          return;
        }
        try {
          audio.currentTime = 0;
        } catch {
          /* noop */
        }
      };

      if (auto && current.repeat === 'one') {
        pendingRestoreRef.current = null;
        restartAtZero();
        dispatch({ type: 'SET_TIME', value: 0 });
        if (!IS_NATIVE) safePlay();
        return;
      }

      const queue = current.queue.filter((id) => byId.has(id));
      if (queue.length === 0) return;
      let index = queue.indexOf(current.currentId);
      if (index < 0) index = 0;
      let nextIndex = index + direction;

      if (nextIndex >= queue.length) {
        if (auto && current.repeat !== 'all') {
          pendingRestoreRef.current = IS_NATIVE ? null : 0;
          if (IS_NATIVE) {
            if (nativeStateRef.current?.currentId === current.currentId) {
              seekNative(0).catch(() => {});
            }
          } else {
            try {
              audio.currentTime = 0;
            } catch {
              /* noop */
            }
          }
          dispatch({ type: 'SET_PLAYING', value: false });
          dispatch({ type: 'SET_TIME', value: 0 });
          return;
        }
        nextIndex = 0;
      } else if (nextIndex < 0) {
        if (current.repeat === 'all') {
          nextIndex = queue.length - 1;
        } else {
          pendingRestoreRef.current = null;
          restartAtZero();
          dispatch({ type: 'SET_TIME', value: 0 });
          return;
        }
      }

      const nextId = queue[nextIndex];
      if (nextId === current.currentId) {
        pendingRestoreRef.current = null;
        restartAtZero();
        dispatch({ type: 'SET_TIME', value: 0 });
        if (!current.isPlaying) dispatch({ type: 'SET_PLAYING', value: true });
        return;
      }

      pendingRestoreRef.current = null;
      // When a track ends on its own, start the next one straight on the audio
      // element instead of waiting for React to re-render and run the effects.
      // On a locked phone the page can be throttled; continuing imperatively
      // keeps the gap between songs short and preserves the element's active
      // playback session with the OS.
      const nextTrack = byId.get(nextId);
      if (!IS_NATIVE && auto && nextTrack && nextTrack.src !== loadedSrcRef.current) {
        loadedSrcRef.current = nextTrack.src;
        audio.src = nextTrack.src;
        audio.load();
        safePlay();
      }
      commitPlay(nextId, queue, nextIndex, current.shuffle);
    },
    [audio, commitPlay, safePlay],
  );

  advanceRef.current = advance;

  const next = useCallback(() => advance(false, 1), [advance]);

  const previous = useCallback(() => {
    if (stateRef.current.currentTime > 3) {
      seek(0);
      return;
    }
    advance(false, -1);
  }, [advance, seek]);

  const playQueueIndex = useCallback(
    (index: number) => {
      const current = stateRef.current;
      const trackId = current.queue[index];
      const byId = tracksByIdRef.current;
      if (!trackId || !byId.has(trackId)) return;
      if (index === current.queueIndex && trackId === current.currentId) {
        if (!current.isPlaying) dispatch({ type: 'SET_PLAYING', value: true });
        return;
      }
      pendingRestoreRef.current = null;
      const validQueue = current.queue.filter((id) => byId.has(id));
      commitPlay(trackId, validQueue, Math.max(0, validQueue.indexOf(trackId)), current.shuffle);
    },
    [commitPlay],
  );

  const addToQueue = useCallback(
    (trackIds: string[]) => {
      const ids = cleaned(trackIds);
      if (ids.length === 0) return;
      const current = stateRef.current;
      if (!current.currentId) {
        playCollection(ids, { shuffle: current.shuffle });
        return;
      }
      const added = ids.filter((id) => !current.queue.includes(id));
      if (added.length === 0) {
        showToast(ids.length === 1 ? 'That song is already in your queue.' : 'Those songs are already in your queue.', 'info');
        return;
      }
      const queue = [...current.queue, ...added];
      const base = [...baseQueueRef.current, ...added.filter((id) => !baseQueueRef.current.includes(id))];
      baseQueueRef.current = base;
      dispatch({ type: 'SET_QUEUE', queue, queueIndex: current.queueIndex });
      showToast(`Added ${pluralize(added.length, 'song')} to your queue.`, 'success');
    },
    [cleaned, playCollection, showToast],
  );

  const playNext = useCallback(
    (trackIds: string[]) => {
      const ids = cleaned(trackIds);
      if (ids.length === 0) return;
      const current = stateRef.current;
      if (!current.currentId) {
        playCollection(ids, { shuffle: false });
        return;
      }
      const idSet = new Set(ids);
      const currentId = current.currentId;
      const queueWithout = current.queue.filter((id) => !idSet.has(id));
      const currentPos = Math.max(0, queueWithout.indexOf(currentId));
      queueWithout.splice(currentPos + 1, 0, ...ids);
      const baseWithout = baseQueueRef.current.filter((id) => !idSet.has(id));
      if (!baseWithout.includes(currentId)) baseWithout.push(currentId);
      const basePos = baseWithout.indexOf(currentId);
      baseWithout.splice(basePos + 1, 0, ...ids);
      baseQueueRef.current = baseWithout;
      dispatch({ type: 'SET_QUEUE', queue: queueWithout, queueIndex: currentPos });
      showToast(ids.length === 1 ? 'Up next.' : `${ids.length} songs up next.`, 'success');
    },
    [cleaned, playCollection, showToast],
  );

  const flacSupported = useMemo(() => {
    if (IS_NATIVE) return true;
    try {
      const probe = document.createElement('audio');
      return Boolean(probe.canPlayType('audio/flac') || probe.canPlayType('audio/x-flac') || probe.canPlayType('audio/flac; codecs="flac"'));
    } catch {
      return true;
    }
  }, []);

  actionsRef.current = {
    play: () => {
      if (!stateRef.current.isPlaying) togglePlay();
    },
    pause: () => {
      if (stateRef.current.isPlaying) togglePlay();
    },
    next,
    previous,
    seek,
  };

  const value = useMemo<PlayerContextValue>(
    () => ({
      currentTrack,
      isPlaying: state.isPlaying,
      currentTime: state.currentTime,
      duration: state.duration,
      volume: state.volume,
      muted: state.muted,
      shuffle: state.shuffle,
      repeat: state.repeat,
      queue: state.queue,
      queueIndex: state.queueIndex,
      buffered: state.buffered,
      loading: state.loading,
      recentlyPlayed,
      flacSupported,
      playTrack,
      playCollection,
      togglePlay,
      next,
      previous,
      seek,
      seekBy,
      setVolume,
      toggleMute,
      toggleShuffle,
      cycleRepeat,
      playQueueIndex,
      addToQueue,
      playNext,
    }),
    [
      currentTrack,
      state.isPlaying,
      state.currentTime,
      state.duration,
      state.volume,
      state.muted,
      state.shuffle,
      state.repeat,
      state.queue,
      state.queueIndex,
      state.buffered,
      state.loading,
      recentlyPlayed,
      flacSupported,
      playTrack,
      playCollection,
      togglePlay,
      next,
      previous,
      seek,
      seekBy,
      setVolume,
      toggleMute,
      toggleShuffle,
      cycleRepeat,
      playQueueIndex,
      addToQueue,
      playNext,
    ],
  );

  return <PlayerContext.Provider value={value}>{children}</PlayerContext.Provider>;
}

export function usePlayer(): PlayerContextValue {
  const context = useContext(PlayerContext);
  if (!context) throw new Error('usePlayer must be used inside PlayerProvider');
  return context;
}

import {
  LoaderCircle,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
} from 'lucide-react';
import { usePlayer } from '../context/PlayerContext';

export function TransportControls({ variant = 'rail' }: { variant?: 'rail' | 'sheet' }) {
  const {
    isPlaying,
    loading,
    shuffle,
    repeat,
    currentTrack,
    togglePlay,
    next,
    previous,
    toggleShuffle,
    cycleRepeat,
  } = usePlayer();

  const repeatLabel = repeat === 'off' ? 'Repeat: off' : repeat === 'all' ? 'Repeat: all songs' : 'Repeat: this song';
  const repeatTitle = repeat === 'off' ? 'Repeat off' : repeat === 'all' ? 'Repeating all songs' : 'Repeating this song';

  return (
    <div className={`transport transport--${variant}`} role="group" aria-label="Playback controls">
      <button
        type="button"
        className={`transport__side ${shuffle ? 'is-active' : ''}`}
        onClick={toggleShuffle}
        aria-pressed={shuffle}
        aria-label={shuffle ? 'Turn shuffle off' : 'Turn shuffle on'}
        title={shuffle ? 'Shuffle on' : 'Shuffle off'}
      >
        <Shuffle size={19} strokeWidth={2} aria-hidden="true" />
      </button>
      <button
        type="button"
        className="transport__skip"
        onClick={previous}
        disabled={!currentTrack}
        aria-label="Previous song"
        title="Previous"
      >
        <SkipBack size={24} strokeWidth={1.8} fill="currentColor" aria-hidden="true" />
      </button>
      <button
        type="button"
        className="transport__play"
        onClick={togglePlay}
        aria-label={isPlaying ? 'Pause' : 'Play'}
        title={isPlaying ? 'Pause' : 'Play'}
      >
        <span className={loading && isPlaying ? 'transport__spin' : undefined}>
          {loading && isPlaying ? (
            <LoaderCircle size={27} strokeWidth={2.2} aria-hidden="true" />
          ) : isPlaying ? (
            <Pause size={26} strokeWidth={1.6} fill="currentColor" aria-hidden="true" />
          ) : (
            <Play size={26} strokeWidth={1.6} fill="currentColor" className="transport__play-icon" aria-hidden="true" />
          )}
        </span>
      </button>
      <button
        type="button"
        className="transport__skip"
        onClick={next}
        disabled={!currentTrack}
        aria-label="Next song"
        title="Next"
      >
        <SkipForward size={24} strokeWidth={1.8} fill="currentColor" aria-hidden="true" />
      </button>
      <button
        type="button"
        className={`transport__side transport__repeat ${repeat !== 'off' ? 'is-active' : ''}`}
        onClick={cycleRepeat}
        aria-label={repeatLabel}
        aria-pressed={repeat !== 'off'}
        title={repeatTitle}
      >
        {repeat === 'one' ? (
          <Repeat1 size={19} strokeWidth={2} aria-hidden="true" />
        ) : (
          <Repeat size={19} strokeWidth={2} aria-hidden="true" />
        )}
        {repeat !== 'off' && <span className="transport__dot" aria-hidden="true" />}
      </button>
    </div>
  );
}

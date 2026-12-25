import { useMemo, useRef, type KeyboardEvent, type PointerEvent } from 'react';
import { clamp, formatTime } from '../lib/format';
import { waveformFor } from '../lib/waveform';

interface WaveformProps {
  seed: string;
  progress: number;
  buffered?: number;
  duration: number;
  onSeek: (seconds: number) => void;
  bars?: number;
  disabled?: boolean;
  label?: string;
}

/** Scrubbable waveform: dark bars are played, soft grey bars are still ahead. */
export function Waveform({
  seed,
  progress,
  buffered = 0,
  duration,
  onSeek,
  bars = 56,
  disabled = false,
  label = 'Seek',
}: WaveformProps) {
  const values = useMemo(() => waveformFor(seed, bars), [seed, bars]);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);
  const latest = useRef({ onSeek, duration, disabled });
  latest.current = { onSeek, duration, disabled };

  const clampedProgress = clamp(progress, 0, 1);
  const current = clampedProgress * duration;

  const seekAt = (clientX: number) => {
    const element = containerRef.current;
    const total = latest.current.duration;
    if (!element || latest.current.disabled || total <= 0) return;
    const rect = element.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = clamp((clientX - rect.left) / rect.width, 0, 1);
    latest.current.onSeek(ratio * total);
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    event.preventDefault();
    draggingRef.current = true;
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      /* pointer capture is best-effort */
    }
    seekAt(event.clientX);
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    seekAt(event.clientX);
  };

  const endDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      /* noop */
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    let handled = true;
    switch (event.key) {
      case 'ArrowLeft':
      case 'ArrowDown':
        onSeek(current - 5);
        break;
      case 'ArrowRight':
      case 'ArrowUp':
        onSeek(current + 5);
        break;
      case 'PageDown':
        onSeek(current - 15);
        break;
      case 'PageUp':
        onSeek(current + 15);
        break;
      case 'Home':
        onSeek(0);
        break;
      case 'End':
        onSeek(duration);
        break;
      default:
        handled = false;
    }
    if (handled) event.preventDefault();
  };

  const bufferedEnd = Math.max(clampedProgress, clamp(buffered, 0, 1));

  return (
    <div
      ref={containerRef}
      className={`waveform ${disabled ? 'is-disabled' : ''}`}
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={Math.max(0, Math.round(duration))}
      aria-valuenow={Math.round(current)}
      aria-valuetext={`${formatTime(current)} of ${formatTime(duration)}`}
      aria-disabled={disabled || undefined}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onKeyDown={onKeyDown}
    >
      {values.map((value, index) => {
        const edge = (index + 0.5) / bars;
        const state = edge <= clampedProgress ? 'played' : edge <= bufferedEnd ? 'buffered' : 'idle';
        return (
          <span
            key={index}
            className={`waveform__bar is-${state}`}
            style={{ height: `${Math.round(value * 100)}%` }}
          />
        );
      })}
    </div>
  );
}

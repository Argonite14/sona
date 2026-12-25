import { formatTime } from '../lib/format';
import type { Track } from '../types';
import { CoverArt } from './CoverArt';
import { Equalizer } from './Equalizer';

export interface QueueEntry {
  track: Track;
  queueIndex: number;
  isCurrent: boolean;
}

export function buildQueueEntries(
  queue: string[],
  queueIndex: number,
  tracksById: Map<string, Track>,
  mode: 'upcoming' | 'from-current',
): QueueEntry[] {
  const entries: QueueEntry[] = [];
  queue.forEach((id, index) => {
    if (mode === 'upcoming' && index <= queueIndex) return;
    if (mode === 'from-current' && index < queueIndex) return;
    const track = tracksById.get(id);
    if (!track) return;
    entries.push({ track, queueIndex: index, isCurrent: index === queueIndex });
  });
  return entries;
}

interface QueueListProps {
  entries: QueueEntry[];
  onSelect: (entry: QueueEntry) => void;
  emptyText: string;
  variant?: 'rail' | 'drawer';
}

export function QueueList({ entries, onSelect, emptyText, variant = 'rail' }: QueueListProps) {
  if (entries.length === 0) {
    return <p className={`queue-empty queue-empty--${variant}`}>{emptyText}</p>;
  }
  return (
    <ul className={`queue-list queue-list--${variant}`}>
      {entries.map((entry) => (
        <li key={`${entry.track.id}-${entry.queueIndex}`}>
          <button
            type="button"
            className={`queue-row ${entry.isCurrent ? 'is-current' : ''}`}
            onClick={() => onSelect(entry)}
            aria-current={entry.isCurrent ? 'true' : undefined}
            aria-label={
              entry.isCurrent
                ? `Now playing: ${entry.track.title} by ${entry.track.artist}`
                : `Play ${entry.track.title} by ${entry.track.artist}`
            }
          >
            <CoverArt
              src={entry.track.cover}
              title={entry.track.album || entry.track.title}
              artist={entry.track.artist}
              className="queue-row__art"
            />
            <span className="queue-row__text">
              <span className="queue-row__title">{entry.track.title}</span>
              <span className="queue-row__sub">{entry.track.artist}</span>
            </span>
            <span className="queue-row__side">
              {entry.isCurrent ? <Equalizer playing /> : formatTime(entry.track.duration)}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

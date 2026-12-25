import { useEffect, useMemo, useState } from 'react';
import { fallbackCover } from '../lib/covers';

interface CoverArtProps {
  src?: string | null;
  title: string;
  artist: string;
  className?: string;
  eager?: boolean;
}

/**
 * Displays embedded / bundled artwork, falling back to deterministic generated
 * artwork when a track has no picture or the image fails to load.
 */
export function CoverArt({ src, title, artist, className = '', eager = false }: CoverArtProps) {
  const fallback = useMemo(
    () => fallbackCover(`${title}|${artist}`, title || 'Untitled', artist || 'Unknown artist'),
    [title, artist],
  );
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const resolved = !src || failed ? fallback : src;

  return (
    <img
      className={`cover-art ${className}`}
      src={resolved}
      alt=""
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      draggable={false}
      onError={() => {
        if (!failed) setFailed(true);
      }}
    />
  );
}

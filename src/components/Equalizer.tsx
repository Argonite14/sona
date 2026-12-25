export function Equalizer({ playing = true }: { playing?: boolean }) {
  return (
    <span className={`eq ${playing ? 'is-playing' : 'is-paused'}`} aria-hidden="true">
      <i />
      <i />
      <i />
      <i />
    </span>
  );
}

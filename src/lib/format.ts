import type { Track } from '../types';

export function formatTime(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds + 0.0001);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function formatLongTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0 min';
  const totalMinutes = Math.round(seconds / 60);
  if (totalMinutes < 60) return `${Math.max(1, totalMinutes)} min`;
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return m > 0 ? `${h} hr ${m} min` : `${h} hr`;
}

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes == null || !Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

export function formatSampleRate(rate: number | null | undefined): string | null {
  if (!rate) return null;
  const khz = rate / 1000;
  return `${Number.isInteger(khz) ? khz.toFixed(1) : khz.toFixed(1)} kHz`;
}

/** Short, human quality label such as "FLAC · 16-bit / 44.1 kHz". */
export function formatQuality(track: Track | null | undefined): string {
  if (!track) return 'Lossless audio';
  const codec = (track.codec || 'Audio').toUpperCase().replace('FREELOSSLESS', 'FLAC');
  const bits = track.bitDepth ? `${track.bitDepth}-bit` : null;
  const rate = formatSampleRate(track.sampleRate);
  const detail = [bits, rate].filter(Boolean).join(' / ');
  if (detail) return `${codec} · ${detail}`;
  if (track.bitrate) return `${codec} · ${Math.round(track.bitrate / 1000)} kbps`;
  return track.lossless ? `${codec} · Lossless` : codec;
}

export function formatCodecShort(track: Track | null | undefined): string {
  if (!track) return 'Audio';
  const codec = (track.codec || '').toUpperCase();
  if (codec.includes('FLAC') || codec === 'FREELOSSLESS') return 'FLAC';
  if (codec === 'MPEG 1 LAYER 3' || codec === 'MP3') return 'MP3';
  if (codec === 'ALAC') return 'ALAC';
  if (codec === 'AAC' || codec.includes('MP4')) return 'AAC';
  if (codec === 'VORBIS') return 'OGG';
  if (codec === 'OPUS') return 'OPUS';
  if (!codec) return track.lossless ? 'FLAC' : 'AUDIO';
  return codec.length > 7 ? codec.slice(0, 7) : codec;
}

export function formatDateEyebrow(date = new Date()): string {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
    }).format(date);
  } catch {
    return '';
  }
}

export function greetingFor(date = new Date()): string {
  const h = date.getHours();
  if (h < 5) return 'Good night';
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function hashString(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** Small deterministic PRNG (mulberry32). */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffleArray<T>(items: T[], random: () => number = Math.random): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function initialsFor(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '♪';
  if (parts.length === 1) return parts[0].slice(0, 1).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

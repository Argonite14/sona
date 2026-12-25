import paperMoonsCover from '../assets/covers/paper-moons.png';
import glasshouseCover from '../assets/covers/glasshouse.png';
import nightOrchardCover from '../assets/covers/night-orchard.png';
import durations from './demoDurations.json';
import type { Track } from '../types';

export const DEMO_COVERS = {
  'paper-moons': paperMoonsCover,
  glasshouse: glasshouseCover,
  'night-orchard': nightOrchardCover,
} as const;

type DemoCoverKey = keyof typeof DEMO_COVERS;

interface DemoSpec {
  id: string;
  title: string;
  artist: string;
  album: string;
  albumArtist: string;
  trackNo: number;
  year: number;
  genre: string;
  cover: DemoCoverKey;
  file: string;
}

const SPECS: DemoSpec[] = [
  {
    id: 'slow-light',
    title: 'Slow Light',
    artist: 'Elias Vane',
    album: 'Paper Moons',
    albumArtist: 'Elias Vane',
    trackNo: 1,
    year: 2026,
    genre: 'Ambient',
    cover: 'paper-moons',
    file: 'slow-light.flac',
  },
  {
    id: 'paper-moons',
    title: 'Paper Moons',
    artist: 'Elias Vane',
    album: 'Paper Moons',
    albumArtist: 'Elias Vane',
    trackNo: 2,
    year: 2026,
    genre: 'Ambient',
    cover: 'paper-moons',
    file: 'paper-moons.flac',
  },
  {
    id: 'north-window',
    title: 'North Window',
    artist: 'Elias Vane',
    album: 'Paper Moons',
    albumArtist: 'Elias Vane',
    trackNo: 3,
    year: 2026,
    genre: 'Ambient',
    cover: 'paper-moons',
    file: 'north-window.flac',
  },
  {
    id: 'salt-and-static',
    title: 'Salt & Static',
    artist: 'Mira Sol',
    album: 'Glasshouse',
    albumArtist: 'Mira Sol',
    trackNo: 1,
    year: 2025,
    genre: 'Dream Pop',
    cover: 'glasshouse',
    file: 'salt-and-static.flac',
  },
  {
    id: 'glasshouse',
    title: 'Glasshouse',
    artist: 'Mira Sol',
    album: 'Glasshouse',
    albumArtist: 'Mira Sol',
    trackNo: 2,
    year: 2025,
    genre: 'Dream Pop',
    cover: 'glasshouse',
    file: 'glasshouse.flac',
  },
  {
    id: 'night-orchard',
    title: 'Night Orchard',
    artist: 'The Quiet Hours',
    album: 'Night Orchard',
    albumArtist: 'The Quiet Hours',
    trackNo: 1,
    year: 2024,
    genre: 'Lo-fi Jazz',
    cover: 'night-orchard',
    file: 'night-orchard.flac',
  },
  {
    id: 'low-tide',
    title: 'Low Tide',
    artist: 'The Quiet Hours',
    album: 'Night Orchard',
    albumArtist: 'The Quiet Hours',
    trackNo: 2,
    year: 2024,
    genre: 'Lo-fi Jazz',
    cover: 'night-orchard',
    file: 'low-tide.flac',
  },
];

const base = import.meta.env.BASE_URL || '/';
const DURATIONS = durations as Record<string, number>;

// A stable timestamp ordering the sample albums from newest to oldest.
const DEMO_EPOCH = Date.UTC(2026, 11, 18, 9, 0, 0);

export const demoLibrary: Track[] = SPECS.map((spec, index) => ({
  id: `demo:${spec.id}`,
  title: spec.title,
  artist: spec.artist,
  album: spec.album,
  albumArtist: spec.albumArtist,
  genre: spec.genre,
  year: spec.year,
  trackNo: spec.trackNo,
  discNo: 1,
  duration: DURATIONS[spec.id] ?? 0,
  src: `${base}demo/${spec.file}`,
  cover: DEMO_COVERS[spec.cover],
  source: 'demo',
  fileName: spec.file,
  fingerprint: `demo:${spec.file}`,
  // newest first: slow-light, paper-moons, ... ; all within the same week
  addedAt: DEMO_EPOCH - index * 36 * 60 * 1000,
  sampleRate: 44100,
  bitDepth: 16,
  bitrate: null,
  codec: 'FLAC',
  lossless: true,
  fileSize: null,
}));

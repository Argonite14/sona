import { hashString, seededRandom } from './format';

export function waveformFor(seed: string, bars = 58): number[] {
  const random = seededRandom(hashString(seed) || 1);
  const phase = random() * Math.PI * 2;
  const frequency = 0.2 + random() * 0.16;
  const centre = 0.34 + random() * 0.24;
  const values: number[] = [];
  for (let i = 0; i < bars; i += 1) {
    const pos = i / Math.max(1, bars - 1);
    const wave = Math.pow(Math.abs(Math.sin(i * frequency + phase)), 1.5);
    const envelope = Math.exp(-Math.pow((pos - centre) / 0.34, 2));
    const accent = Math.pow(Math.abs(Math.sin(i * 0.83 + phase * 0.6)), 5) * 0.32;
    const grain = random();
    const value = 0.13 + wave * envelope * 0.58 + accent * envelope + grain * 0.2;
    values.push(Math.min(1, Math.max(0.12, value)));
  }
  return values;
}

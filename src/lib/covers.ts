import { hashString, initialsFor, seededRandom } from './format';

const PALETTES = [
  { from: '#202733', to: '#0b0f15', ink: '#f3f0e8', soft: 'rgba(243,240,232,.22)' },
  { from: '#e9e6df', to: '#b8b6b0', ink: '#191e26', soft: 'rgba(25,30,38,.16)' },
  { from: '#3c4a57', to: '#18212a', ink: '#eef1f2', soft: 'rgba(238,241,242,.22)' },
  { from: '#d7dde2', to: '#8b98a3', ink: '#111820', soft: 'rgba(17,24,32,.18)' },
  { from: '#5a4c44', to: '#211b18', ink: '#f5eee6', soft: 'rgba(245,238,230,.22)' },
  { from: '#2e403d', to: '#0f1716', ink: '#eef2eb', soft: 'rgba(238,242,235,.2)' },
  { from: '#4b465d', to: '#191725', ink: '#f1edf8', soft: 'rgba(241,237,248,.22)' },
  { from: '#b9a99a', to: '#6c5c50', ink: '#1b1410', soft: 'rgba(27,20,16,.18)' },
];

const cache = new Map<string, string>();

/** Deterministic, self-contained artwork for tracks/albums without embedded art. */
export function fallbackCover(seedKey: string, title: string, artist: string): string {
  const cacheKey = `${seedKey}|${title}|${artist}`;
  const cached = cache.get(cacheKey);
  if (cached) return cached;

  const seed = hashString(seedKey || title || artist);
  const random = seededRandom(seed || 7);
  const palette = PALETTES[seed % PALETTES.length];
  const initials = initialsFor(title || artist);
  const isLight = palette.ink !== '#f3f0e8' && palette.ink !== '#eef1f2' && palette.ink !== '#f5eee6' && palette.ink !== '#eef2eb' && palette.ink !== '#f1edf8';
  const rotation = Math.round(random() * 360);
  const ringCount = 3 + Math.floor(random() * 3);
  const accentX = 120 + Math.floor(random() * 260);
  const accentY = 120 + Math.floor(random() * 260);
  const accentR = 110 + Math.floor(random() * 120);

  const rings = Array.from({ length: ringCount }, (_, index) => {
    const r = accentR + index * 46;
    return `<circle cx="${accentX}" cy="${accentY}" r="${r}" fill="none" stroke="${palette.ink}" stroke-opacity="${(0.26 - index * 0.06).toFixed(2)}" stroke-width="2"/>`;
  }).join('');

  const grain = `<filter id="g"><feTurbulence type="fractalNoise" baseFrequency="0.86" numOctaves="2" seed="${seed % 97}" stitchTiles="stitch"/><feColorMatrix type="saturate" values="0"/><feComponentTransfer><feFuncA type="linear" slope=".18"/></feComponentTransfer></filter>`;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600" viewBox="0 0 600 600">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${palette.from}"/><stop offset="1" stop-color="${palette.to}"/>
    </linearGradient>
    <radialGradient id="glow" cx="${accentX}" cy="${accentY}" r="${accentR + 180}" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="${palette.ink}" stop-opacity="${isLight ? 0.3 : 0.24}"/>
      <stop offset="1" stop-color="${palette.ink}" stop-opacity="0"/>
    </radialGradient>
    ${grain}
  </defs>
  <rect width="600" height="600" fill="url(#bg)"/>
  <rect width="600" height="600" fill="url(#glow)"/>
  <g transform="rotate(${rotation} ${accentX} ${accentY})">
    <circle cx="${accentX}" cy="${accentY}" r="${accentR}" fill="${palette.soft}"/>
    <circle cx="${accentX + accentR * 0.28}" cy="${accentY - accentR * 0.22}" r="${accentR * 0.72}" fill="${palette.from}" fill-opacity=".55"/>
    ${rings}
  </g>
  <g fill="none" stroke="${palette.ink}" stroke-opacity=".16" stroke-width="2">
    <circle cx="300" cy="270" r="214" stroke-dasharray="3 14"/>
    <path d="M0 486 C130 452 240 486 340 468 C430 452 520 464 600 442"/>
  </g>
  <rect width="600" height="600" filter="url(#g)" opacity=".8"/>
  <text x="300" y="322" text-anchor="middle" font-family="Manrope, 'Segoe UI', Arial, sans-serif" font-weight="800" font-size="156" letter-spacing="-6" fill="${palette.ink}">${initials}</text>
  <text x="56" y="552" font-family="Manrope, 'Segoe UI', Arial, sans-serif" font-weight="700" font-size="19" letter-spacing="4.5" fill="${palette.ink}" fill-opacity=".72">${escapeXml((artist || '').toUpperCase().slice(0, 26))}</text>
  <text x="56" y="582" font-family="Manrope, 'Segoe UI', Arial, sans-serif" font-weight="600" font-size="15" letter-spacing="3.2" fill="${palette.ink}" fill-opacity=".48">${escapeXml((title || '').toUpperCase().slice(0, 30))}</text>
</svg>`;

  const uri = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  cache.set(cacheKey, uri);
  return uri;
}

function escapeXml(value: string): string {
  return value.replace(/[<>&'"]/g, (char) => {
    switch (char) {
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '&':
        return '&amp;';
      case "'":
        return '&apos;';
      default:
        return '&quot;';
    }
  });
}

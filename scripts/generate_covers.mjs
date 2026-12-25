/**
 * Renders the three original album covers used by the bundled sample tracks.
 * Everything is drawn procedurally (SVG filters + shapes) and rasterised with
 * the locally installed Microsoft Edge, so the repository ships with
 * self-contained, licence-free artwork.
 *
 * Usage: node scripts/generate_covers.mjs
 */
import { chromium } from 'playwright-core';
import { mkdir, writeFile, access } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'src', 'assets', 'covers');
const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';

const grain = (seed, opacity = 0.22, frequency = 0.82) => `
  <filter id="grain-${seed}" x="0" y="0" width="100%" height="100%">
    <feTurbulence type="fractalNoise" baseFrequency="${frequency}" numOctaves="3" seed="${seed}" stitchTiles="stitch" result="n"/>
    <feColorMatrix in="n" type="saturate" values="0" result="g"/>
    <feComponentTransfer in="g" result="g2">
      <feFuncA type="linear" slope="${opacity}" intercept="0"/>
    </feComponentTransfer>
    <feBlend in="SourceGraphic" in2="g2" mode="overlay"/>
  </filter>`;

const paperMoons = `
<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="1000" viewBox="0 0 1000 1000">
  <defs>
    <radialGradient id="bg" cx="42%" cy="38%" r="85%">
      <stop offset="0" stop-color="#262c34"/>
      <stop offset=".55" stop-color="#12161b"/>
      <stop offset="1" stop-color="#080a0d"/>
    </radialGradient>
    <linearGradient id="leaf" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#fbf8f0"/>
      <stop offset=".55" stop-color="#e3e0d8"/>
      <stop offset="1" stop-color="#b9b8b3"/>
    </linearGradient>
    <linearGradient id="leafShade" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#ffffff" stop-opacity=".2"/>
      <stop offset="1" stop-color="#000000" stop-opacity=".25"/>
    </linearGradient>
    <radialGradient id="vignette" cx="50%" cy="46%" r="72%">
      <stop offset=".55" stop-color="#000" stop-opacity="0"/>
      <stop offset="1" stop-color="#000" stop-opacity=".6"/>
    </radialGradient>
    <filter id="leafTexture" x="-10%" y="-10%" width="120%" height="120%">
      <feTurbulence type="fractalNoise" baseFrequency="0.035 0.06" numOctaves="4" seed="11" result="t"/>
      <feDisplacementMap in="SourceGraphic" in2="t" scale="17" xChannelSelector="R" yChannelSelector="G" result="d"/>
      <feTurbulence type="fractalNoise" baseFrequency="0.7" numOctaves="2" seed="4" result="fine"/>
      <feColorMatrix in="fine" type="matrix" values="0 0 0 0 0.24  0 0 0 0 0.23  0 0 0 0 0.22  0 0 0 .36 0" result="fineC"/>
      <feComposite in="fineC" in2="d" operator="in" result="fineIn"/>
      <feMerge><feMergeNode in="d"/><feMergeNode in="fineIn"/></feMerge>
    </filter>
    <filter id="soft" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="16"/></filter>
    <filter id="shadow" x="-30%" y="-30%" width="160%" height="170%">
      <feDropShadow dx="0" dy="26" stdDeviation="28" flood-color="#000" flood-opacity=".6"/>
    </filter>
    <filter id="bigLeaf" x="-20%" y="-20%" width="140%" height="140%">
      <feTurbulence type="fractalNoise" baseFrequency="0.012" numOctaves="3" seed="21" result="t"/>
      <feDisplacementMap in="SourceGraphic" in2="t" scale="46" xChannelSelector="R" yChannelSelector="G" result="d"/>
      <feGaussianBlur in="d" stdDeviation="1.2"/>
    </filter>
    ${grain(5, 0.32, 0.78)}
  </defs>

  <g filter="url(#grain-5)">
    <rect width="1000" height="1000" fill="url(#bg)"/>

    <!-- ghost leaves in the charcoal background -->
    <g filter="url(#bigLeaf)" opacity=".55">
      <path d="M60 940 C120 660 340 470 610 520 C760 550 900 690 940 930 Z" fill="#1c222a"/>
      <path d="M-40 80 C170 10 420 40 530 210 C360 250 150 200 -40 80 Z" fill="#1a2027"/>
      <path d="M610 -40 C760 60 880 220 900 420 C760 350 650 170 610 -40 Z" fill="#171c23"/>
      <g fill="none" stroke="#2d3540" stroke-width="3" opacity=".7">
        <path d="M120 900 C300 760 520 660 800 700"/>
        <path d="M280 790 C300 700 280 640 240 590"/>
        <path d="M430 720 C460 640 520 600 590 580"/>
        <path d="M560 690 C640 720 720 760 780 820"/>
        <path d="M660 -10 C710 90 760 200 770 320"/>
      </g>
    </g>

    <!-- moon crescent behind the leaf -->
    <circle cx="486" cy="430" r="274" fill="#8b949e" opacity=".5" filter="url(#soft)"/>
    <circle cx="455" cy="405" r="248" fill="#bcc2c7" opacity=".55" filter="url(#soft)"/>

    <!-- torn paper leaf / moon -->
    <g filter="url(#shadow)">
      <g filter="url(#leafTexture)">
        <path d="M430 156
                 C548 136 676 194 736 300
                 C786 390 792 492 744 588
                 C704 668 622 730 544 764
                 C506 780 470 790 430 800
                 C352 776 268 720 214 634
                 C164 556 148 452 178 350
                 C210 242 312 168 430 156 Z" fill="url(#leaf)"/>
        <path d="M430 156
                 C548 136 676 194 736 300
                 C786 390 792 492 744 588
                 C704 668 622 730 544 764
                 C506 780 470 790 430 800
                 C352 776 268 720 214 634
                 C164 556 148 452 178 350
                 C210 242 312 168 430 156 Z" fill="url(#leafShade)"/>
      </g>
      <!-- ink cracks and veins -->
      <g fill="none" stroke="#10141a" stroke-linecap="round" opacity=".82">
        <path d="M520 470 C470 520 420 640 404 774" stroke-width="5.5"/>
        <path d="M520 470 C450 430 320 420 186 430" stroke-width="4"/>
        <path d="M520 470 C560 390 620 300 680 238" stroke-width="4"/>
        <path d="M520 470 C602 500 680 560 734 610" stroke-width="3.4"/>
        <path d="M520 470 C470 380 430 280 430 172" stroke-width="3"/>
      </g>
      <g fill="none" stroke="#1a1f26" stroke-linecap="round" opacity=".55">
        <path d="M470 564 C410 566 360 592 320 636" stroke-width="2.2"/>
        <path d="M436 640 C500 620 560 632 610 668" stroke-width="2.2"/>
        <path d="M440 700 C400 680 340 680 286 690" stroke-width="2"/>
        <path d="M432 440 C360 360 340 310 336 258" stroke-width="2"/>
        <path d="M560 390 C600 390 660 360 704 322" stroke-width="2"/>
        <path d="M590 510 C620 580 650 610 696 640" stroke-width="2"/>
      </g>
      <ellipse cx="508" cy="462" rx="30" ry="24" fill="#10141a" opacity=".18" filter="url(#soft)"/>
    </g>

    <!-- small satellites -->
    <g fill="#e7e4dc">
      <circle cx="146" cy="196" r="3.2" opacity=".8"/>
      <circle cx="850" cy="182" r="2.2" opacity=".55"/>
      <circle cx="826" cy="786" r="2.8" opacity=".5"/>
      <circle cx="132" cy="754" r="2" opacity=".45"/>
      <circle cx="862" cy="424" r="1.9" opacity=".5"/>
      <circle cx="236" cy="96" r="1.7" opacity=".5"/>
    </g>
    <g fill="none" stroke="#e9e5dc" opacity=".2">
      <circle cx="500" cy="470" r="392" stroke-width="1"/>
      <circle cx="500" cy="470" r="446" stroke-width=".8" stroke-dasharray="2 16"/>
    </g>

    <rect width="1000" height="1000" fill="url(#vignette)"/>
  </g>

  <g fill="#efece5" font-family="'Segoe UI', Arial, sans-serif" letter-spacing="7">
    <text x="64" y="928" font-size="19" font-weight="600" opacity=".86">ELIAS VANE</text>
    <text x="64" y="958" font-size="13" opacity=".5">PAPER MOONS</text>
    <text x="936" y="932" font-size="13" opacity=".45" text-anchor="end">01</text>
  </g>
</svg>`;

const glasshouse = `
<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="1000" viewBox="0 0 1000 1000">
  <defs>
    <linearGradient id="fog" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#eef0ee"/>
      <stop offset=".52" stop-color="#cdd4d5"/>
      <stop offset="1" stop-color="#8e999f"/>
    </linearGradient>
    <radialGradient id="sun" cx="50%" cy="50%" r="50%">
      <stop offset="0" stop-color="#ffffff" stop-opacity=".95"/>
      <stop offset=".55" stop-color="#f6f4ee" stop-opacity=".55"/>
      <stop offset="1" stop-color="#f6f4ee" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="glass" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#1b242c" stop-opacity=".7"/>
      <stop offset=".45" stop-color="#5d6d78" stop-opacity=".34"/>
      <stop offset="1" stop-color="#141b21" stop-opacity=".82"/>
    </linearGradient>
    <linearGradient id="sheen" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#ffffff" stop-opacity=".55"/>
      <stop offset=".5" stop-color="#ffffff" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="ground" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#68747c" stop-opacity=".1"/>
      <stop offset="1" stop-color="#39434a" stop-opacity=".75"/>
    </linearGradient>
    <filter id="blur40"><feGaussianBlur stdDeviation="42"/></filter>
    <filter id="blur14"><feGaussianBlur stdDeviation="14"/></filter>
    <filter id="blur3"><feGaussianBlur stdDeviation="2.4"/></filter>
    <filter id="rough" x="-10%" y="-10%" width="120%" height="120%">
      <feTurbulence type="fractalNoise" baseFrequency="0.02" numOctaves="3" seed="8" result="t"/>
      <feDisplacementMap in="SourceGraphic" in2="t" scale="9" xChannelSelector="R" yChannelSelector="G"/>
    </filter>
    <clipPath id="domeClip">
      <path d="M150 846 L150 470 A350 350 0 0 1 850 470 L850 846 Z"/>
    </clipPath>
    ${grain(9, 0.2, 0.9)}
  </defs>

  <g filter="url(#grain-9)">
    <rect width="1000" height="1000" fill="url(#fog)"/>
    <!-- soft sun / mist -->
    <circle cx="690" cy="250" r="290" fill="url(#sun)"/>
    <ellipse cx="250" cy="330" rx="320" ry="70" fill="#ffffff" opacity=".35" filter="url(#blur40)"/>
    <ellipse cx="740" cy="600" rx="400" ry="110" fill="#eef0ee" opacity=".38" filter="url(#blur40)"/>
    <ellipse cx="420" cy="870" rx="560" ry="110" fill="#58636b" opacity=".45" filter="url(#blur40)"/>

    <!-- distant silhouette -->
    <g opacity=".28" fill="#4e5a62" filter="url(#rough)">
      <path d="M0 760 L90 700 L160 736 L260 660 L360 734 L480 690 L620 750 L720 704 L860 746 L1000 700 L1000 1000 L0 1000 Z"/>
    </g>

    <!-- glasshouse -->
    <g>
      <ellipse cx="500" cy="852" rx="390" ry="28" fill="#1b232a" opacity=".35" filter="url(#blur14)"/>
      <path d="M150 846 L150 470 A350 350 0 0 1 850 470 L850 846 Z" fill="url(#glass)"/>
      <g clip-path="url(#domeClip)">
        <rect x="120" y="90" width="760" height="780" fill="#dfe6e7" opacity=".16"/>
        <path d="M180 846 L420 130 L520 120 L330 846 Z" fill="url(#sheen)" opacity=".8"/>
        <path d="M610 846 L700 150 L760 210 L700 846 Z" fill="url(#sheen)" opacity=".55"/>
        <!-- reflection glints -->
        <path d="M250 520 C360 350 620 300 780 470 C640 380 410 400 300 560 Z" fill="#ffffff" opacity=".25"/>
        <!-- shadowed interior foliage -->
        <g fill="#0d1419" opacity=".55" filter="url(#blur3)">
          <path d="M220 846 C230 720 200 650 150 600 C220 620 270 680 280 740 C300 680 350 630 410 610 C360 680 340 760 350 846 Z"/>
          <path d="M680 846 C690 730 730 660 820 610 C760 690 740 760 744 846 Z"/>
          <path d="M470 846 C460 770 500 700 560 676 C520 730 520 800 540 846 Z"/>
        </g>
        <!-- structural ribs -->
        <g fill="none" stroke="#10171d" stroke-linecap="round">
          <!-- dome outer -->
          <path d="M150 846 L150 470 A350 350 0 0 1 850 470 L850 846" stroke-width="12"/>
          <!-- vertical ribs -->
          <path d="M266 846 L266 470 A234 350 0 0 1 340 192" stroke-width="6" opacity=".86"/>
          <path d="M734 846 L734 470 A234 350 0 0 1 660 192" stroke-width="6" opacity=".86"/>
          <path d="M383 846 L383 170" stroke-width="5" opacity=".8"/>
          <path d="M617 846 L617 170" stroke-width="5" opacity=".8"/>
          <path d="M500 846 L500 120" stroke-width="5" opacity=".85"/>
          <!-- horizontal arcs -->
          <path d="M150 470 A350 350 0 0 0 850 470" stroke-width="7" opacity=".9"/>
          <path d="M192 355 A350 300 0 0 1 808 355" stroke-width="5" opacity=".75"/>
          <path d="M150 650 L850 650" stroke-width="5.5" opacity=".8"/>
          <path d="M150 760 L850 760" stroke-width="4" opacity=".65"/>
          <!-- finial -->
          <path d="M500 356 L500 318" stroke-width="6" opacity=".8"/>
          <circle cx="500" cy="306" r="12" fill="#10171d" stroke="none"/>
          <!-- door -->
          <path d="M410 846 L410 700 A90 90 0 0 1 590 700 L590 846" stroke-width="11" fill="#0c1217" fill-opacity=".45"/>
          <path d="M500 700 L500 846" stroke-width="5" opacity=".85"/>
          <path d="M410 758 L590 758" stroke-width="4" opacity=".8"/>
        </g>
        <!-- pane highlights -->
        <g fill="#ffffff" opacity=".2">
          <path d="M408 322 L470 300 L420 610 L392 610 Z"/>
          <path d="M640 250 L676 290 L628 620 L606 620 Z"/>
        </g>
      </g>
      <!-- base steps -->
      <rect x="116" y="842" width="768" height="16" rx="4" fill="#1a2229" opacity=".9"/>
      <rect x="86" y="858" width="828" height="14" rx="4" fill="#28323a" opacity=".85"/>
      <rect x="52" y="872" width="896" height="14" rx="4" fill="#3d4952" opacity=".8"/>
      <!-- ground -->
      <rect x="0" y="884" width="1000" height="116" fill="url(#ground)"/>
      <g opacity=".4" stroke="#e9edef" fill="none" stroke-width="2">
        <path d="M0 902 C160 890 280 912 420 900"/>
        <path d="M590 910 C720 896 860 914 1000 900"/>
      </g>
    </g>

    <!-- caption -->
    <g fill="#151c22" font-family="'Segoe UI', Arial, sans-serif" letter-spacing="7">
      <text x="64" y="950" font-size="19" font-weight="700" opacity=".9">MIRA SOL</text>
      <text x="936" y="950" font-size="13" opacity=".6" text-anchor="end">GLASSHOUSE</text>
    </g>
  </g>
</svg>`;

const nightOrchard = `
<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="1000" viewBox="0 0 1000 1000">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#0a1014"/>
      <stop offset=".48" stop-color="#17242a"/>
      <stop offset=".8" stop-color="#243238"/>
      <stop offset="1" stop-color="#0c1114"/>
    </linearGradient>
    <radialGradient id="moonGlow" cx="50%" cy="50%" r="50%">
      <stop offset="0" stop-color="#fbf7e9" stop-opacity=".95"/>
      <stop offset=".22" stop-color="#f1ead6" stop-opacity=".5"/>
      <stop offset=".55" stop-color="#b8c8c9" stop-opacity=".16"/>
      <stop offset="1" stop-color="#b8c8c9" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="moon" cx="38%" cy="34%" r="72%">
      <stop offset="0" stop-color="#fffdf5"/>
      <stop offset=".6" stop-color="#e7e1cf"/>
      <stop offset="1" stop-color="#b9b5a8"/>
    </radialGradient>
    <linearGradient id="hillBack" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#1f2f34"/>
      <stop offset="1" stop-color="#0c1316"/>
    </linearGradient>
    <linearGradient id="hillFront" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#0b1114"/>
      <stop offset="1" stop-color="#040607"/>
    </linearGradient>
    <linearGradient id="trunk" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#04070a"/>
      <stop offset=".7" stop-color="#0a1215"/>
      <stop offset="1" stop-color="#5e7376" stop-opacity=".75"/>
    </linearGradient>
    <linearGradient id="canopy" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#060b0e" stop-opacity=".35"/>
      <stop offset=".5" stop-color="#0e1a1e" stop-opacity=".82"/>
      <stop offset="1" stop-color="#030607"/>
    </linearGradient>
    <filter id="moonBlur"><feGaussianBlur stdDeviation="20"/></filter>
    <filter id="rough" x="-20%" y="-20%" width="140%" height="140%">
      <feTurbulence type="fractalNoise" baseFrequency="0.016" numOctaves="4" seed="17" result="t"/>
      <feDisplacementMap in="SourceGraphic" in2="t" scale="24" xChannelSelector="R" yChannelSelector="G"/>
    </filter>
    <filter id="canopyFilter" x="-20%" y="-20%" width="140%" height="140%">
      <feTurbulence type="fractalNoise" baseFrequency="0.03" numOctaves="3" seed="5" result="t"/>
      <feDisplacementMap in="SourceGraphic" in2="t" scale="34" xChannelSelector="R" yChannelSelector="G" result="d"/>
      <feGaussianBlur in="d" stdDeviation="1.4"/>
    </filter>
    <filter id="mist"><feGaussianBlur stdDeviation="26"/></filter>
    ${grain(13, 0.3, 0.8)}
  </defs>

  <g filter="url(#grain-13)">
    <rect width="1000" height="1000" fill="url(#sky)"/>

    <!-- stars -->
    <g fill="#e9eadf">
      <circle cx="92" cy="110" r="2.3" opacity=".7"/><circle cx="188" cy="210" r="1.3" opacity=".5"/>
      <circle cx="284" cy="86" r="1.7" opacity=".6"/><circle cx="378" cy="170" r="1.1" opacity=".55"/>
      <circle cx="470" cy="72" r="1.6" opacity=".6"/><circle cx="742" cy="104" r="2.1" opacity=".65"/>
      <circle cx="842" cy="196" r="1.4" opacity=".5"/><circle cx="912" cy="88" r="1.8" opacity=".6"/>
      <circle cx="116" cy="330" r="1.2" opacity=".4"/><circle cx="898" cy="352" r="1.5" opacity=".5"/>
      <circle cx="640" cy="182" r="1.1" opacity=".45"/><circle cx="320" cy="300" r="1.4" opacity=".5"/>
    </g>

    <!-- moon -->
    <circle cx="524" cy="300" r="330" fill="url(#moonGlow)"/>
    <circle cx="524" cy="300" r="172" fill="#f3eedf" opacity=".28" filter="url(#moonBlur)"/>
    <g filter="url(#rough)">
      <circle cx="524" cy="300" r="132" fill="url(#moon)"/>
    </g>
    <g fill="#a8a494" opacity=".22" filter="url(#moonBlur)">
      <ellipse cx="480" cy="268" rx="30" ry="22"/>
      <ellipse cx="566" cy="336" rx="42" ry="26"/>
      <ellipse cx="510" cy="372" rx="20" ry="13"/>
    </g>

    <!-- thin clouds -->
    <g fill="#d9e2e2" opacity=".17" filter="url(#mist)">
      <ellipse cx="380" cy="398" rx="240" ry="18"/>
      <ellipse cx="650" cy="460" rx="280" ry="22"/>
      <ellipse cx="240" cy="482" rx="180" ry="14"/>
    </g>

    <!-- far hills -->
    <path d="M0 640 C140 570 280 606 410 628 C560 654 640 574 780 588 C880 598 950 626 1000 612 L1000 1000 L0 1000 Z" fill="url(#hillBack)" filter="url(#rough)"/>
    <!-- mist band -->
    <ellipse cx="480" cy="690" rx="520" ry="42" fill="#b8c7c8" opacity=".24" filter="url(#mist)"/>

    <!-- orchard: far row -->
    <g opacity=".55">
      ${[
        [60, 716, 46], [166, 700, 50], [274, 708, 44], [382, 690, 48], [488, 700, 42],
        [594, 692, 46], [704, 702, 44], [812, 684, 40], [910, 700, 46], [982, 692, 38],
      ].map(([x, y, s]) => `
        <g>
          <path d="M${x} ${y} C${x + 2} ${y - s * 1.1} ${x - 2} ${y - s * 1.8} ${x} ${y - s * 2.7}" stroke="#0c1619" stroke-width="${s * 0.15}" fill="none" stroke-linecap="round"/>
          <g filter="url(#canopyFilter)">
            <ellipse cx="${x - s * 0.35}" cy="${y - s * 2.75}" rx="${s * 0.86}" ry="${s * 0.72}" fill="url(#canopy)"/>
            <ellipse cx="${x + s * 0.42}" cy="${y - s * 2.55}" rx="${s * 0.78}" ry="${s * 0.66}" fill="url(#canopy)"/>
            <ellipse cx="${x}" cy="${y - s * 3.32}" rx="${s * 0.82}" ry="${s * 0.7}" fill="url(#canopy)"/>
          </g>
        </g>`).join('')}
    </g>
    <ellipse cx="500" cy="744" rx="540" ry="34" fill="#9fb0b4" opacity=".2" filter="url(#mist)"/>

    <!-- orchard: near row -->
    <g>
      ${[
        [124, 882, 112], [436, 854, 98], [748, 874, 104], [956, 898, 124],
      ].map(([x, y, s]) => `
        <g>
          <path d="M${x - s * 0.02} ${y} C${x + s * 0.07} ${y - s * 1.2} ${x - s * 0.08} ${y - s * 2.0} ${x} ${y - s * 2.55}
                   L${x + s * 0.1} ${y - s * 2.5} C${x + s * 0.08} ${y - s * 1.6} ${x + s * 0.15} ${y - s * 0.9} ${x + s * 0.17} ${y} Z" fill="url(#trunk)"/>
          <path d="M${x} ${y - s * 2.0} C${x - s * 0.5} ${y - s * 2.4} ${x - s * 0.74} ${y - s * 2.8} ${x - s * 0.82} ${y - s * 3.24}
                   M${x + s * 0.04} ${y - s * 2.1} C${x + s * 0.44} ${y - s * 2.42} ${x + s * 0.64} ${y - s * 2.8} ${x + s * 0.72} ${y - s * 3.14}" fill="none" stroke="#0a1215" stroke-width="${s * 0.075}" stroke-linecap="round"/>
          <g filter="url(#canopyFilter)">
            <ellipse cx="${x - s * 0.44}" cy="${y - s * 3.36}" rx="${s * 0.62}" ry="${s * 0.5}" fill="url(#canopy)"/>
            <ellipse cx="${x + s * 0.42}" cy="${y - s * 3.3}" rx="${s * 0.6}" ry="${s * 0.48}" fill="url(#canopy)"/>
            <ellipse cx="${x}" cy="${y - s * 3.86}" rx="${s * 0.64}" ry="${s * 0.54}" fill="url(#canopy)"/>
            <ellipse cx="${x - s * 0.1}" cy="${y - s * 3.22}" rx="${s * 0.52}" ry="${s * 0.43}" fill="url(#canopy)"/>
          </g>
          <g fill="#d7dedb" opacity=".28">
            <circle cx="${x - s * 0.56}" cy="${y - s * 3.64}" r="${s * 0.018}"/>
            <circle cx="${x + s * 0.34}" cy="${y - s * 3.82}" r="${s * 0.014}"/>
            <circle cx="${x + s * 0.52}" cy="${y - s * 3.38}" r="${s * 0.018}"/>
            <circle cx="${x - s * 0.16}" cy="${y - s * 4.16}" r="${s * 0.014}"/>
            <circle cx="${x - s * 0.36}" cy="${y - s * 3.26}" r="${s * 0.012}"/>
          </g>
          <!-- hanging fruit glints -->
          <g fill="#ece9db" opacity=".65">
            <circle cx="${x + s * 0.14}" cy="${y - s * 3.0}" r="${s * 0.028}"/>
            <circle cx="${x + s * 0.44}" cy="${y - s * 3.08}" r="${s * 0.022}"/>
            <circle cx="${x - s * 0.28}" cy="${y - s * 3.1}" r="${s * 0.02}"/>
          </g>
        </g>`).join('')}
    </g>

    <!-- foreground ground & grasses -->
    <path d="M0 840 C180 810 360 842 540 834 C720 826 880 802 1000 824 L1000 1000 L0 1000 Z" fill="url(#hillFront)"/>
    <g stroke="#05090b" stroke-width="4" stroke-linecap="round" fill="none">
      ${[40, 72, 104, 160, 286, 334, 604, 654, 836, 878, 928, 968].map((x, i) => {
        const h = 34 + ((i * 37) % 48);
        const bend = (i % 2 ? 1 : -1) * (8 + (i * 5) % 14);
        return `<path d="M${x} 1000 C${x - 4} ${1000 - h * 0.5} ${x + bend} ${1000 - h * 0.8} ${x + bend * 1.5} ${1000 - h}"/>`;
      }).join('')}
    </g>

    <!-- caption -->
    <g fill="#ecebe2" font-family="'Segoe UI', Arial, sans-serif" letter-spacing="7">
      <text x="64" y="936" font-size="19" font-weight="600" opacity=".88">THE QUIET HOURS</text>
      <text x="64" y="964" font-size="13" opacity=".5">NIGHT ORCHARD</text>
    </g>
  </g>
</svg>`;

const covers = [
  ['paper-moons', paperMoons],
  ['glasshouse', glasshouse],
  ['night-orchard', nightOrchard],
];

await mkdir(outDir, { recursive: true });
const browser = await chromium.launch({ executablePath: edge, headless: true });
const page = await browser.newPage({ viewport: { width: 1000, height: 1000 }, deviceScaleFactor: 1 });
for (const [name, svg] of covers) {
  await page.setContent(`<!doctype html><html><body style="margin:0;background:#000">${svg}</body></html>`, { waitUntil: 'load' });
  await page.waitForTimeout(250);
  const file = path.join(outDir, `${name}.png`);
  await page.screenshot({ path: file, clip: { x: 0, y: 0, width: 1000, height: 1000 } });
  console.log('cover:', file);
  await writeFile(path.join(outDir, `${name}.svg`), svg, 'utf8');
}
await browser.close();

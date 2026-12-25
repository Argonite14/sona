"""Generates the Sona app icons and favicon (Pillow)."""
from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
PUBLIC = ROOT / "public"
ICONS = PUBLIC / "icons"
ICONS.mkdir(parents=True, exist_ok=True)


def make_icon(size: int, *, maskable: bool = False, rounded: bool = True, scale: float = 1.0) -> Image.Image:
    ss = 4
    s = size * ss
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    # background: soft vertical gradient inside optional rounded square
    bg = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    px = bg.load()
    for y in range(s):
        t = y / max(1, s - 1)
        base = (
            int(30 + (15 - 30) * t),
            int(36 + (19 - 36) * t),
            int(48 + (26 - 48) * t),
        )
        for x in range(s):
            px[x, y] = (*base, 255)
    if rounded:
        mask = Image.new("L", (s, s), 0)
        md = ImageDraw.Draw(mask)
        md.rounded_rectangle([0, 0, s - 1, s - 1], radius=int(s * 0.225), fill=255)
        img.paste(bg, (0, 0), mask)
    else:
        img.paste(bg, (0, 0), bg)
    d = ImageDraw.Draw(img)

    # halo
    halo = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    hd = ImageDraw.Draw(halo)
    cx, cy = s // 2, s // 2
    r_disc = int(s * (0.285 if maskable else 0.325) * scale)
    hd.ellipse([cx - r_disc * 1.3, cy - r_disc * 1.3, cx + r_disc * 1.3, cy + r_disc * 1.3], fill=(238, 241, 247, 34))
    halo = halo.filter(ImageFilter.GaussianBlur(s * 0.07))
    img.alpha_composite(halo)
    d = ImageDraw.Draw(img)

    # off-white disc
    disc = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    dd = ImageDraw.Draw(disc)
    dd.ellipse([cx - r_disc, cy - r_disc, cx + r_disc, cy + r_disc], fill=(244, 241, 233, 255))
    # subtle lower shading
    shade = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    sd = ImageDraw.Draw(shade)
    sd.ellipse([cx - r_disc, cy - r_disc + int(r_disc * 0.18), cx + r_disc, cy + r_disc + int(r_disc * 0.18)], fill=(12, 16, 22, 72))
    shade = shade.filter(ImageFilter.GaussianBlur(s * 0.035))
    mask_disc = Image.new("L", (s, s), 0)
    ImageDraw.Draw(mask_disc).ellipse([cx - r_disc, cy - r_disc, cx + r_disc, cy + r_disc], fill=255)
    disc.alpha_composite(Image.composite(shade, Image.new("RGBA", (s, s), (0, 0, 0, 0)), mask_disc))
    img.alpha_composite(disc)
    d = ImageDraw.Draw(img)

    # waveform cut-outs
    widths = [0.055, 0.075, 0.075, 0.055]
    heights = [0.72, 1.62, 1.16, 0.52]
    total = sum(widths) + 0.31 * (len(widths) - 1)
    x = cx - r_disc * total / 2
    for w, h in zip(widths, heights):
        bw = r_disc * w
        bh = r_disc * h
        gap = r_disc * 0.31
        d.rounded_rectangle(
            [x, cy - bh / 2, x + bw, cy + bh / 2],
            radius=bw / 2,
            fill=(19, 24, 33, 255),
        )
        x += bw + gap

    return img.resize((size, size), Image.Resampling.LANCZOS)


def main() -> None:
    icon_512 = make_icon(512)
    icon_512.save(ICONS / "icon-512.png")
    make_icon(192).save(ICONS / "icon-192.png")
    make_icon(512, maskable=True, rounded=False, scale=0.93).save(ICONS / "maskable-512.png")
    make_icon(180, rounded=False, scale=0.96).save(PUBLIC / "apple-touch-icon.png")
    make_icon(64, rounded=True).save(ICONS / "favicon-64.png")
    make_icon(32, rounded=True).save(PUBLIC / "favicon-32.png")

    favicon = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#1e2531"/><stop offset="1" stop-color="#0f131a"/>
    </linearGradient>
  </defs>
  <rect width="64" height="64" rx="14.5" fill="url(#bg)"/>
  <circle cx="32" cy="32" r="20.5" fill="#f4f1e9"/>
  <g fill="#131821">
    <rect x="21.2" y="24.6" width="3.6" height="14.8" rx="1.8"/>
    <rect x="27.4" y="15.4" width="4.9" height="33.2" rx="2.45"/>
    <rect x="35" y="20.1" width="4.9" height="23.8" rx="2.45"/>
    <rect x="42.5" y="26.7" width="3.6" height="10.6" rx="1.8"/>
  </g>
</svg>
"""
    (PUBLIC / "favicon.svg").write_text(favicon, encoding="utf-8")
    print("icons generated in", ICONS)


if __name__ == "__main__":
    main()

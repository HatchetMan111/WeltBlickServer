#!/usr/bin/env python3
"""Erzeugt die PWA-Icons und das Favicon für WeltBlick (reproduzierbar)."""
from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
ICONS = ROOT / "app" / "frontend" / "public" / "icons"
PUBLIC = ROOT / "app" / "frontend" / "public"
BG = (10, 12, 15, 255)
YELLOW = (255, 210, 52, 255)


def draw_icon(size: int, maskable: bool = False) -> Image.Image:
    scale = 4
    s = size * scale
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    if maskable:
        d.rectangle([0, 0, s, s], fill=BG)
        inset = 0.22 * s
    else:
        radius = int(s * 0.22)
        d.rounded_rectangle([0, 0, s - 1, s - 1], radius=radius, fill=BG)
        inset = 0.16 * s
    cx = cy = s / 2
    r = (s - 2 * inset) / 2
    w = max(2, int(s * 0.045))
    # Globus-Kreis
    d.ellipse([cx - r, cy - r, cx + r, cy + r], outline=YELLOW, width=w)
    # Längengrad (Ellipse)
    d.ellipse([cx - r * 0.46, cy - r, cx + r * 0.46, cy + r], outline=YELLOW, width=max(2, int(w * 0.7)))
    # Breitengrad
    d.line([cx - r, cy, cx + r, cy], fill=YELLOW, width=max(2, int(w * 0.7)))
    # Leuchtender Ort
    dot = r * 0.19
    d.ellipse([cx + r * 0.36 - dot, cy - r * 0.46 - dot, cx + r * 0.36 + dot, cy - r * 0.46 + dot], fill=YELLOW)
    return img.resize((size, size), Image.LANCZOS)


def main() -> None:
    ICONS.mkdir(parents=True, exist_ok=True)
    draw_icon(192).save(ICONS / "icon-192.png")
    draw_icon(512).save(ICONS / "icon-512.png")
    draw_icon(512, maskable=True).save(ICONS / "icon-maskable-512.png")
    draw_icon(180).save(ICONS / "apple-touch-icon-180.png")
    draw_icon(32).save(ICONS / "favicon-32.png")
    (PUBLIC / "favicon.svg").write_text(
        """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <rect width="64" height="64" rx="14" fill="#0a0c0f"/>
  <circle cx="32" cy="32" r="17" fill="none" stroke="#ffd234" stroke-width="3"/>
  <ellipse cx="32" cy="32" rx="7.8" ry="17" fill="none" stroke="#ffd234" stroke-width="2" opacity=".8"/>
  <path d="M15 32h34" stroke="#ffd234" stroke-width="2" opacity=".8"/>
  <circle cx="41.1" cy="24.2" r="3.4" fill="#ffd234"/>
</svg>
""",
        encoding="utf-8",
    )
    print("Icons geschrieben nach", ICONS)


if __name__ == "__main__":
    main()

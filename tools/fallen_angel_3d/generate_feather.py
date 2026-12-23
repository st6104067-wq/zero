#!/usr/bin/env python3
"""
Procedural transparent PNG generator for assets/fallen_angel_3d/fallen_angel_feather.png
(matching the dark charcoal + muted crimson Fallen Angel art style).
Replace this file with the official fallen_angel_feather.png anytime.
"""
import math
from pathlib import Path
from PIL import Image

OUT_PATH = Path(__file__).resolve().parents[2] / "assets" / "fallen_angel_3d" / "fallen_angel_feather.png"


def main():
    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    w, h = 128, 320
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    px = img.load()

    cx = w / 2.0
    for y in range(16, h - 12):
        t = (y - 16) / (h - 28)  # 0 (quill base) -> 1 (sharp tip)
        if t < 0.16:
            # Smoothly flares from narrow quill stem into vane
            u = t / 0.16
            half_w = 2.4 + math.pow(u, 2.2) * 16.0
        else:
            u = (t - 0.16) / 0.84
            half_w = 18.4 + 17.5 * math.sin(math.pow(u, 0.56) * math.pi)
            half_w *= max(0.0, 1.0 - math.pow(u, 1.75) * 0.99)
        half_w = max(0.0, half_w)

        for x in range(w):
            dx = abs(x - cx)
            if dx > half_w + 1.5:
                continue

            # Subtle angled barb split notch (diagonal V-notch following feather barbs)
            if x > cx:
                notch_y = 0.42 + (dx / 45.0) * 0.08
                if abs(t - notch_y) < 0.008 and dx > half_w * 0.62:
                    continue
            else:
                notch_y = 0.64 + (dx / 45.0) * 0.08
                if abs(t - notch_y) < 0.007 and dx > half_w * 0.66:
                    continue

            alpha = 255
            if dx > half_w:
                alpha = int(255 * max(0.0, 1.0 - (dx - half_w) / 1.5))

            rel = dx / max(1.0, half_w)
            barb = math.sin((y + dx * 0.9) * 0.52) * 6.0
            r = 34 + int((1.0 - rel) * 18 + barb)
            g = 38 + int((1.0 - rel) * 20 + barb)
            b = 46 + int((1.0 - rel) * 24 + barb)

            # Muted dark crimson inner trim along outer vane edge
            if t > 0.18 and rel > 0.78:
                edge_t = (rel - 0.78) / 0.22
                r = int(r * (1 - edge_t) + 132 * edge_t)
                g = int(g * (1 - edge_t) + 38 * edge_t)
                b = int(b * (1 - edge_t) + 42 * edge_t)

            # Central shaft highlight
            if dx < 2.2:
                shaft = 1.0 - dx / 2.2
                r = int(r + shaft * 58)
                g = int(g + shaft * 56)
                b = int(b + shaft * 62)

            px[x, y] = (max(0, min(255, r)), max(0, min(255, g)), max(0, min(255, b)), alpha)

    img.save(OUT_PATH)
    print(f"Saved feather texture: {OUT_PATH}")


if __name__ == "__main__":
    main()

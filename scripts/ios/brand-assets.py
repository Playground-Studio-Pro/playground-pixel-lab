#!/usr/bin/env python3
"""Pixel Pocket iOS icon and launch mark (docs/integrations/IOS.md).

Draws the Pocket wordmark tile (src/components/pocket/pocket-app.tsx: 2x2 squares, fg / accent / accent 60% / fg 60%)
on the Pocket background (#000) with the LED glow (accent, accent +48 deg, accent -64 deg; pocket-ui.ts glowColors).
Run by hand from the repo root when the brand changes; needs Pillow (`python3 -m pip install pillow`). Not part of the
build, and the outputs are committed.
"""
import colorsys
import os
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
ASSETS = os.path.join(ROOT, "ios", "App", "App", "Assets.xcassets")
BG = (0, 0, 0)
FG = (0xF4, 0xF4, 0xF2)
ACCENT = (0x3E, 0xC1, 0xE3)


def rotate(rgb, degrees):
    h, l, s = colorsys.rgb_to_hls(*(c / 255 for c in rgb))
    r, g, b = colorsys.hls_to_rgb((h + degrees / 360) % 1, l, s)
    return tuple(round(c * 255) for c in (r, g, b))


def mix(a, b, t):
    return tuple(round(x * t + y * (1 - t)) for x, y in zip(a, b))


def tile(size, background):
    """The 2x2 mark, `size` px square, gap and corner radius scaled from the 20 px CSS version (gap 1, radius 5)."""
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    gap = max(1, round(size / 20))
    cell = (size - gap) / 2
    colours = [FG, ACCENT, mix(ACCENT, background, 0.6), mix(FG, background, 0.6)]
    draw = ImageDraw.Draw(img)
    for i, colour in enumerate(colours):
        x = 0 if i % 2 == 0 else cell + gap
        y = 0 if i < 2 else cell + gap
        draw.rectangle([round(x), round(y), round(x + cell) - 1, round(y + cell) - 1], fill=colour + (255,))
    mask = Image.new("L", (size, size), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, size - 1, size - 1], radius=round(size * 5 / 20), fill=255)
    img.putalpha(Image.composite(img.getchannel("A"), mask, mask))
    return img


def glow(size):
    img = Image.new("RGB", (size, size), BG)
    layer = Image.new("RGB", (size, size), BG)
    draw = ImageDraw.Draw(layer)
    g1, g2, g3 = ACCENT, rotate(ACCENT, 48), rotate(ACCENT, -64)
    for colour, box, strength in (
        (g1, (-0.35, -0.30, 0.65, 0.40), 0.32),
        (g2, (0.55, 0.45, 1.30, 1.20), 0.26),
        (g3, (-0.30, 0.78, 0.50, 1.35), 0.22),
    ):
        draw.ellipse([round(v * size) for v in box], fill=mix(colour, BG, strength))
    layer = layer.filter(ImageFilter.GaussianBlur(size * 0.12))
    return Image.blend(img, layer, 1.0)


def icon(path, size=1024):
    img = glow(size).convert("RGBA")
    mark = tile(round(size * 0.42), BG)
    offset = (size - mark.width) // 2
    img.alpha_composite(mark, (offset, offset))
    img.convert("RGB").save(path, optimize=True)  # App Store icons must be opaque.


def main():
    icon(os.path.join(ASSETS, "AppIcon.appiconset", "AppIcon-512@2x.png"))
    os.makedirs(os.path.join(ASSETS, "LaunchMark.imageset"), exist_ok=True)
    for scale in (1, 2, 3):
        tile(56 * scale, BG).save(os.path.join(ASSETS, "LaunchMark.imageset", f"launch-mark@{scale}x.png"), optimize=True)


if __name__ == "__main__":
    main()

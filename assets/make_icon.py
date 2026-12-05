# -*- coding: utf-8 -*-
"""Generate assets/icon.png (512) and assets/icon-180.png (180).

Original geometric isometric CAD prism in Siemens-inspired teal-green tones
(no official Siemens logo, no coral square-with-hole from dsh-sw-cad). Both sizes
are downscaled from a single 720px master so they stay crisp and aligned.
"""
from pathlib import Path

from PIL import Image, ImageDraw

S = 720
OUT_SIZES = (512, 180)
BG = (16, 24, 32, 255)          # dark slate
TEAL_BRIGHT = (0, 214, 180, 255)  # top face / datum highlight
TEAL_MID = (0, 168, 143, 255)     # left face / primary accent
TEAL_DEEP = (14, 90, 82, 255)     # right shaded face
EDGE = (10, 16, 22, 255)          # crisp seam line

img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
d = ImageDraw.Draw(img)

# Rounded square card with ~10% inner margin for catalog cropping
d.rounded_rectangle([0, 0, S - 1, S - 1], radius=int(S * 0.22), fill=BG)

cx, cy = S // 2, int(S * 0.51)
rx = int(S * 0.27)
ry = int(S * 0.145)
h = int(S * 0.26)

top_pt = (cx, cy - h)
right_top = (cx + rx, cy - h + ry)
mid_pt = (cx, cy - h + 2 * ry)
left_top = (cx - rx, cy - h + ry)
left_bot = (cx - rx, cy + ry)
bot_pt = (cx, cy + 2 * ry)
right_bot = (cx + rx, cy + ry)

# Isometric solid block: three faces
d.polygon([top_pt, right_top, mid_pt, left_top], fill=TEAL_BRIGHT)
d.polygon([left_top, mid_pt, bot_pt, left_bot], fill=TEAL_MID)
d.polygon([mid_pt, right_top, right_bot, bot_pt], fill=TEAL_DEEP)

# Clean CAD edge seams
seam_w = max(4, int(S * 0.014))
for a, b in [
    (top_pt, right_top),
    (right_top, right_bot),
    (right_bot, bot_pt),
    (bot_pt, left_bot),
    (left_bot, left_top),
    (left_top, top_pt),
    (left_top, mid_pt),
    (mid_pt, right_top),
    (mid_pt, bot_pt),
]:
    d.line([a, b], fill=EDGE, width=seam_w)

# Center datum node on top face
dot_r = int(S * 0.042)
dot_cy = cy - h + ry
d.ellipse([cx - dot_r, dot_cy - dot_r, cx + dot_r, dot_cy + dot_r], fill=BG)
inner_r = int(S * 0.018)
d.ellipse([cx - inner_r, dot_cy - inner_r, cx + inner_r, dot_cy + inner_r], fill=TEAL_BRIGHT)

out_dir = Path(__file__).resolve().parent
for out_size in OUT_SIZES:
    scaled = img.resize((out_size, out_size), Image.LANCZOS)
    name = "icon.png" if out_size == 512 else f"icon-{out_size}.png"
    out = out_dir / name
    scaled.save(out, "PNG", optimize=True)
    print(f"wrote {out} ({out_size}x{out_size}, {out.stat().st_size} bytes)")

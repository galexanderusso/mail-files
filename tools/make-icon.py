# Draws the connector's icon (chosen on 26 November 2026: a deep purple tile, a white envelope in
# outline with the flap shown as a V, a gold magnifying glass over its lower right corner) and writes
# connector/icon.png, 512 by 512.   python3 tools/make-icon.py
import math, pathlib
from PIL import Image, ImageDraw
S = 2048                       # drawn large, then reduced, so that the edges come out smooth
TILE, WHITE, GOLD = (0x3B, 0x2A, 0x6B, 255), (255, 255, 255, 255), (0xFF, 0xD2, 0x7A, 255)
im = Image.new('RGBA', (S, S), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
d.rounded_rectangle([0, 0, S - 1, S - 1], radius=int(S * 0.225), fill=TILE)
w = int(S * 0.058)             # thickness of the envelope's line
l, t, r, b = int(S * 0.17), int(S * 0.27), int(S * 0.80), int(S * 0.69)
d.rounded_rectangle([l, t, r, b], radius=int(S * 0.045), outline=WHITE, width=w)
cx, cy = (l + r) // 2, int(S * 0.515)
d.line([(l + w * 0.6, t + w * 0.75), (cx, cy), (r - w * 0.6, t + w * 0.75)], fill=WHITE, width=w, joint='curve')
d.ellipse([cx - w // 2, cy - w // 2, cx + w // 2, cy + w // 2], fill=WHITE)
# The magnifying glass: a ring and a handle, with a rim in the tile's colour so that it stands clear of the envelope.
gx, gy, gr, gw = int(S * 0.665), int(S * 0.625), int(S * 0.150), int(S * 0.062)
ang = math.radians(45); hx0, hy0 = gx + math.cos(ang) * (gr - gw * 0.2), gy + math.sin(ang) * (gr - gw * 0.2)
hx1, hy1 = gx + math.cos(ang) * (gr + S * 0.150), gy + math.sin(ang) * (gr + S * 0.150)
rim = int(S * 0.034)
d.line([(hx0, hy0), (hx1, hy1)], fill=TILE, width=gw + 2 * rim + int(S * 0.012))
d.ellipse([hx1 - (gw / 2 + rim + S * 0.006), hy1 - (gw / 2 + rim + S * 0.006), hx1 + (gw / 2 + rim + S * 0.006), hy1 + (gw / 2 + rim + S * 0.006)], fill=TILE)
d.ellipse([gx - gr - rim, gy - gr - rim, gx + gr + rim, gy + gr + rim], fill=TILE)
d.line([(hx0, hy0), (hx1, hy1)], fill=GOLD, width=gw + int(S * 0.012))
d.ellipse([hx1 - (gw + S * 0.012) / 2, hy1 - (gw + S * 0.012) / 2, hx1 + (gw + S * 0.012) / 2, hy1 + (gw + S * 0.012) / 2], fill=GOLD)
d.ellipse([gx - gr, gy - gr, gx + gr, gy + gr], outline=GOLD, width=gw)
out = pathlib.Path(__file__).resolve().parent.parent / 'connector' / 'icon.png'
im.resize((512, 512), Image.LANCZOS).save(out, optimize=True)
for n in (64, 32, 16):         # small versions, only to look at: is it still readable in a list?
    im.resize((n, n), Image.LANCZOS).save(out.parent.parent / 'work' / f'icon-{n}.png')
print('written', out)

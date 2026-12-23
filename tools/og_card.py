"""Build assets/img/og-card.png, the link-preview image (LinkedIn, Slack, iMessage).

    python -P tools/og_card.py <font_dir>   (-P: tools/copy.py shadows the stdlib)     # font_dir holds IBMPlexMono-{Regular,SemiBold}.ttf + PlexSans.ttf (variable)

1200 x 627 is LinkedIn's size (1.91:1), so nothing gets cropped. Every element sits inside a 72 px safe margin and the
colours are the site tokens in site.css (--bg, --white, --muted, --accent). Layout (Kyle picked "B", 2026-11-30):
portrait disc + headline on top, a strip of four photos along the bottom. Each photo is cropped TIGHT on its subject
(STRIP below: centre and crop height as fractions of the source) because the strip shows ~70 px tall on a phone.
"""
import os, sys
from PIL import Image, ImageDraw, ImageFont, ImageEnhance

FD = os.path.join(sys.argv[1], "")
W, H, M = 1200, 627, 72
BG, WHITE, MUTED, ACCENT = (11, 12, 11), (242, 243, 240), (186, 188, 184), (217, 178, 111)
SS = 3                                                     # supersample, then downscale for clean edges
STRIP = [  # order follows the subtitle: alloy thermo (Cp puck), spectrometer prototype, then making, then people
    ("assets/img/proj-calorimetry.jpg", .53, .50, .62),          # heat-capacity puck
    ("assets/img/proj-spectrometer.jpg", .50, .50, 1.0),        # spectrometer prototype on the bench
    ("assets/img/gallery/art/resin-lamp.jpg", .50, .56, .66),    # resin lamp
    ("assets/img/outreach/alpine.jpg", .50, .64, .74),           # Caltech Alpine Club group hike, banner centred
]


def mono(w, s):
    return ImageFont.truetype(FD + f"IBMPlexMono-{w}.ttf", s)


def sans(s, wght=400):
    f = ImageFont.truetype(FD + "PlexSans.ttf", s)
    try:
        f.set_variation_by_axes([wght, 100])   # axes are (Weight, Width)
    except Exception:
        pass
    return f


def tile(f, cx, cy, hf, tw, th):
    im = Image.open(f).convert("RGB")
    w0, h0 = im.size
    h = hf * h0; w = h * tw / th
    if w > w0:
        w = w0; h = w * th / tw
    x0 = min(max(cx * w0 - w / 2, 0), w0 - w); y0 = min(max(cy * h0 - h / 2, 0), h0 - h)
    im = im.crop((int(x0), int(y0), int(x0 + w), int(y0 + h))).resize((tw, th), Image.LANCZOS)
    return ImageEnhance.Contrast(ImageEnhance.Color(im).enhance(1.06)).enhance(1.04)


im = Image.new("RGB", (W * SS, H * SS), BG)
d = ImageDraw.Draw(im)

# photo: hard circle, thin gold ring
D, px, py = 230, M, 52
src = Image.open("assets/img/hero-disc.png").convert("RGBA")
s = src.width
c = int(s * 0.06)                                          # trim the soft vignette rim
ph = src.crop((c, c, s - c, s - c)).resize((D * SS, D * SS), Image.LANCZOS)
mask = Image.new("L", ph.size, 0)
ImageDraw.Draw(mask).ellipse((0, 0, D * SS - 1, D * SS - 1), fill=255)
im.paste(ph.convert("RGB"), (px * SS, py * SS), mask)
r = 5 * SS
d.ellipse((px * SS - r, py * SS - r, (px + D) * SS + r, (py + D) * SS + r), outline=ACCENT, width=2 * SS)

# text column, vertically centred on the disc
x = px + D + 50
colw = W - M - x
lines = ["Materials science", "PhD candidate, Caltech"]
size = 50
while max(mono("SemiBold", size).getlength(l) for l in lines) > colw:
    size -= 1
lh = int(size * 1.2)
block = 22 + 24 + lh * 2 + 14 + 30
y = py + (D - block) // 2
d.text((x * SS, y * SS), "KYLE HUNADY", font=mono("Regular", 22 * SS), fill=ACCENT)
y += 22 + 24
for l in lines:
    d.text((x * SS, y * SS), l, font=mono("SemiBold", size * SS), fill=WHITE)
    y += lh
d.text((x * SS, (y + 14) * SS), "Alloy thermodynamics and planetary spectrometers", font=sans(26 * SS), fill=MUTED)

# photo strip
g, th = 12, 236
tw = (W - 2 * M - 3 * g) // 4
ty = H - th - 44
for k, (f, cx, cy, hf) in enumerate(STRIP):
    im.paste(tile(f, cx, cy, hf, tw * SS, th * SS), ((M + k * (tw + g)) * SS, ty * SS))

im = im.resize((W, H), Image.LANCZOS)
im.save("assets/img/og-card.png", optimize=True)
print("og-card.png", im.size, "headline", size, "px")

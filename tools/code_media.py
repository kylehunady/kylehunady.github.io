"""Build the media beside entries on bc.html (the Code page).

    python -I tools/code_media.py [--zip PATH] [--villager-skin PATH]     (-I: tools/copy.py shadows the stdlib copy)

1. ESP32-CAM timelapse -> assets/img/code-esp32cam-timelapse.webp (animated, loops) + code-esp32cam-poster.jpg
   (the still shown under prefers-reduced-motion).
   Source: Kyle's Google Drive export of the camera folder, CAM0-20261202T223906Z-1-001.zip (1287 JPEGs,
   CAM0/<name>.jpg), read with zipfile (nothing extracted, nothing run). It sat on the Desktop and is GONE (2026-12-16):
   the Desktop is transient, never a source. The only copy of the chosen frames is now the unstamped WebP in git
   (8e3a065); rebuild with --frames-from. If Kyle re-exports the zip, keep it OUTSIDE this public repo, in
   ~/Documents/2Projects/kylehunady.github.io-sources/esp32cam/ with a README, and pass --zip.
   Filenames carry a 12-hour clock with no am/pm, so frames are ordered by the zip entry time, which is 24-hour.
   Chosen range: 2022-08-01-08-09-26-CAM0.jpg .. 2022-08-01-09-04-38-CAM0.jpg (zip times 20:09:30 to 21:04:42),
   every third photo = 95 frames. The camera faced a rubber plant by a window from 20:07 to 23:15 that evening
   with nobody in frame, so this is the stretch where the light visibly fades from dusk to dark. The first photo of
   the run (08-07-43) is skipped because its bottom third is corrupted. Earlier runs that day and the 2022-08-02 run
   have people in frame; after ~22:13 a fan is moved in front of the lens. Every one of the 95 frames was viewed
   (contrast-equalised) before publishing; keep that check if the range changes.
   The camera took a photo every 10-14 s (median 12 s); one frame per 3 photos at 10 fps is ~360x real time.
   Output: 600 x 450, EXIF dropped (frames are re-encoded from pixels only).
   Each frame carries the local time in the bottom-left corner (Kyle, 2026-12-16: "consider putting the local
   tim (or just mins) in bottom left"), from the zip entry time (the camera's own clock, local time).
   --frames-from WEBP: the zip is no longer on the Desktop (2026-12-16), so re-stamp the frames of an UNSTAMPED
   timelapse instead (git show 8e3a065:assets/img/code-esp32cam-timelapse.webp). Its times are then interpolated
   linearly between the first and last zip times above (20:09:30 .. 21:04:42); the camera's 10-14 s jitter
   averages out over 3 photos a frame, so the minute shown is within about one minute of the true one.

2. Villager texture -> assets/img/code-villager.png (64 x 64), mapped onto CSS-3D boxes in bc.html between the
   <!-- villager --> markers, which this script also rewrites.
   --villager-skin PATH: use Minecraft's own villager skin (Kyle OK'd using it, 2026-12-02). Source in order of
   preference: assets/minecraft/textures/entity/villager/villager.png read out of a local client jar
   (%APPDATA%/.minecraft/versions/<v>/<v>.jar, opened as a zip, nothing run), else the single PNG from
   minecraft.wiki. No client jar exists on this machine (only the Paper server jar, which has no textures), so
   without the flag a flat-colour stand-in is drawn in the SAME 64 x 64 UV layout and the real skin is a drop-in.
   LIVE (2026-12-02): minecraft.wiki "Villager (texture).png" (base) alpha-composited with "Plains (villager
   texture).png" (brown robe). Running WITHOUT --villager-skin overwrites it with the stand-in; pass the
   committed assets/img/code-villager.png itself as --villager-skin to keep it.
   Box UVs follow the vanilla VillagerModel: head 8x10x8 @ (0,0), nose 2x4x2 @ (24,0), robe 8x20x6 @ (0,38),
   arms 4x8x4 @ (44,22) and 8x4x4 @ (40,38) tilted 0.75 rad, legs 4x12x4 @ (0,22).
"""
import argparse
import io
import re
import zipfile
from pathlib import Path

import datetime as dt

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
IMG = ROOT / "assets" / "img"
ZIP = Path.home() / "Documents/2Projects/kylehunady.github.io-sources/esp32cam/CAM0-20261202T223906Z-1-001.zip"
FIRST, LAST, STEP = "2022-08-01-08-09-26-CAM0.jpg", "2022-08-01-09-04-38-CAM0.jpg", 3
WIDTH, FPS, HOLD_MS = 600, 10, 1200
T_FIRST, T_LAST = dt.datetime(2022, 8, 1, 20, 9, 30), dt.datetime(2022, 8, 1, 21, 4, 42)  # zip times, see above
FONT = Path("C:/Windows/Fonts/segoeuib.ttf")


def stamp(im, when):
    """Local time ("8:09 pm") in the bottom-left corner, white on a dark outline so it reads on light and dark."""
    im = im.copy()
    d = ImageDraw.Draw(im)
    font = ImageFont.truetype(str(FONT), 19)
    text = f"{when.hour % 12 or 12}:{when.minute:02d} {'am' if when.hour < 12 else 'pm'}"
    d.text((12, im.height - 12), text, font=font, anchor="ls", fill=(255, 255, 255),
           stroke_width=2, stroke_fill=(0, 0, 0))
    return im


def save_timelapse(frames, times):
    frames = [stamp(f, t) for f, t in zip(frames, times)]
    dur = [1000 // FPS] * len(frames)
    dur[0] = dur[-1] = HOLD_MS
    out = IMG / "code-esp32cam-timelapse.webp"
    frames[0].save(out, save_all=True, append_images=frames[1:], duration=dur, loop=0, quality=70, method=6)
    frames[0].save(IMG / "code-esp32cam-poster.jpg", quality=82)
    print(f"{out.name}: {len(frames)} frames, {out.stat().st_size / 1e6:.2f} MB, {times[0]:%H:%M:%S} .. {times[-1]:%H:%M:%S}")


def timelapse_from_webp(path):
    """Frames of an unstamped timelapse, with times interpolated between T_FIRST and T_LAST."""
    im = Image.open(path)
    frames = []
    for i in range(im.n_frames):
        im.seek(i)
        frames.append(Image.frombytes("RGB", im.size, im.convert("RGB").tobytes()))
    n = len(frames) - 1
    times = [T_FIRST + (T_LAST - T_FIRST) * i / n for i in range(len(frames))]
    save_timelapse(frames, times)


def timelapse(zpath):
    with zipfile.ZipFile(zpath) as z:
        infos = sorted((i for i in z.infolist() if i.filename.lower().endswith(".jpg")), key=lambda i: i.date_time)
        names = [Path(i.filename).name for i in infos]
        a, b = names.index(FIRST), names.index(LAST)
        pick = infos[a:b + 1:STEP]
        frames = []
        for i in pick:
            im = Image.open(io.BytesIO(z.read(i))).convert("RGB")
            h = round(im.height * WIDTH / im.width)
            frames.append(Image.frombytes("RGB", (WIDTH, h), im.resize((WIDTH, h), Image.LANCZOS).tobytes()))
    save_timelapse(frames, [dt.datetime(*i.date_time) for i in pick])


# ---------------------------------------------------------------- villager
S = 5  # CSS px per texel
# (u, v, w, h, d, centre x, y, z in model units; y down, +z toward the viewer)
HEAD = (0, 0, 8, 10, 8, 0, -5, 0)
NOSE = (24, 0, 2, 4, 2, 0, -1, 5)
ROBE = (0, 38, 8, 20, 6, 0, 10, 0)
LEGS = [(0, 22, 4, 12, 4, -2, 18, 0), (0, 22, 4, 12, 4, 2, 18, 0)]
ARMS = [(44, 22, 4, 8, 4, -6, 2, 0), (44, 22, 4, 8, 4, 6, 2, 0), (40, 38, 8, 4, 4, 0, 4, 0)]  # in the arm group
ARM_PIVOT, ARM_TILT = (0, 3, 1), 0.75
YMID = 7  # model spans y -10 .. 24


def box(b):
    u, v, w, h, d, x, y, z = b
    faces = [  # (tex u, tex v, face w, face h, transform)
        (u + d, v + d, w, h, f"translateZ({d * S / 2}px)"),                     # front
        (u + 2 * d + w, v + d, w, h, f"rotateY(180deg) translateZ({d * S / 2}px)"),  # back
        (u, v + d, d, h, f"rotateY(-90deg) translateZ({w * S / 2}px)"),         # viewer's left
        (u + d + w, v + d, d, h, f"rotateY(90deg) translateZ({w * S / 2}px)"),  # viewer's right
        (u + d, v, w, d, f"rotateX(90deg) translateZ({h * S / 2}px)"),          # top
        (u + d + w, v, w, d, f"rotateX(-90deg) translateZ({h * S / 2}px)"),     # bottom
    ]
    out = []
    for tu, tv, fw, fh, t in faces:
        out.append(f'<i style="width:{fw * S}px;height:{fh * S}px;margin:{-fh * S / 2}px 0 0 {-fw * S / 2}px;'
                   f'background-position:{-tu * S}px {-tv * S}px;transform:translate3d({x * S}px,{y * S}px,{z * S}px) {t}"></i>')
    return "".join(out)


def villager_markup():
    px, py, pz = ARM_PIVOT
    arms = "".join(box((u, v, w, h, d, x, y, z)) for u, v, w, h, d, x, y, z in ARMS)
    body = box(HEAD) + box(NOSE) + box(ROBE) + "".join(box(l) for l in LEGS)
    return (f'<div class="vx" role="img" aria-label="A Minecraft villager, turning slowly">'
            f'<div class="vx__bob"><div class="vx__spin" style="transform:translateY({-YMID * S}px)">{body}'
            f'<div class="vx__grp" style="transform:translate3d({px * S}px,{py * S}px,{pz * S}px) rotateX({ARM_TILT}rad)">'
            f'{arms}</div></div></div></div>')


def standin_skin():
    """Flat colours in the vanilla villager UV layout: tan skin, unibrow, green eyes, big nose, brown robe."""
    skin, skin2, brow, eye, white, robe, robe2, leg = ((178, 132, 104), (156, 112, 88), (52, 36, 26), (58, 140, 74),
                                                       (232, 232, 226), (104, 72, 46), (82, 56, 36), (64, 48, 36))
    im = Image.new("RGBA", (64, 64), (0, 0, 0, 0))
    p = im.load()

    def fill(x0, y0, w, h, c):
        for x in range(x0, x0 + w):
            for y in range(y0, y0 + h):
                p[x, y] = c + (255,)

    def unwrap(u, v, w, h, d, c):
        fill(u + d, v, 2 * w, d, c)
        fill(u, v + d, 2 * (w + d), h, c)

    unwrap(0, 0, 8, 10, 8, skin)
    fill(8, 8 + 3, 8, 1, brow)                                   # unibrow across the front
    fill(9, 12, 1, 1, white); fill(10, 12, 1, 1, eye)            # eyes
    fill(13, 12, 1, 1, eye); fill(14, 12, 1, 1, white)
    fill(10, 16, 4, 1, skin2)                                    # mouth line
    unwrap(24, 0, 2, 4, 2, skin2)                                # nose
    unwrap(0, 38, 8, 20, 6, robe)                                # robe
    fill(0, 62, 28, 2, robe2)                                    # hem
    fill(6, 44, 1, 20, robe2); fill(13, 44, 1, 20, robe2)        # front seams
    unwrap(16, 20, 8, 12, 6, robe)
    unwrap(44, 22, 4, 8, 4, robe)                                # sleeves
    unwrap(40, 38, 8, 4, 4, robe)
    fill(44, 42, 8, 4, skin)                                     # crossed hands, front of the middle bar
    unwrap(0, 22, 4, 12, 4, leg)
    return im


def villager(skin_path):
    if skin_path:
        im = Image.open(skin_path).convert("RGBA")
        if im.size != (64, 64):
            raise SystemExit(f"{skin_path}: expected a 64 x 64 villager skin, got {im.size}")
        im = Image.frombytes("RGBA", im.size, im.tobytes())  # pixels only, no metadata chunks
    else:
        im = standin_skin()
    im.save(IMG / "code-villager.png", optimize=True)
    page = ROOT / "bc.html"
    html = page.read_text(encoding="utf-8")
    new, n = re.subn(r"<!-- villager -->.*?<!-- /villager -->", lambda m: f"<!-- villager -->{villager_markup()}<!-- /villager -->", html, flags=re.S)
    if n != 1:
        raise SystemExit("bc.html: expected one <!-- villager --> ... <!-- /villager --> block")
    page.write_text(new, encoding="utf-8")
    print("code-villager.png:", "Minecraft skin" if skin_path else "stand-in", "| bc.html villager block rewritten")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--zip", type=Path, default=ZIP)
    ap.add_argument("--villager-skin", type=Path)
    ap.add_argument("--frames-from", type=Path, help="re-stamp an unstamped timelapse WebP (no zip needed)")
    ap.add_argument("--skip-timelapse", action="store_true")
    ap.add_argument("--skip-villager", action="store_true", help="leave code-villager.png and bc.html alone")
    a = ap.parse_args()
    if a.frames_from:
        timelapse_from_webp(a.frames_from)
    elif not a.skip_timelapse:
        timelapse(a.zip)
    if not a.skip_villager:
        villager(a.villager_skin)

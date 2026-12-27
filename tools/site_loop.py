"""Record a short, seamlessly looping animated WebP of someone using a website.

    python -I tools/site_loop.py gsc            # -> assets/img/design-gsc-loop.webp + .avif + -poster.jpg
    python -I tools/site_loop.py alpine
    python -I tools/site_loop.py fultz --base http://127.0.0.1:PORT/
    python -I tools/site_loop.py explore URL    # dump menu links + a screenshot to plan a script
    python -I tools/site_loop.py before URL NAME   # a still of an old site -> design-NAME-before.jpg
    python -I tools/site_loop.py gsc --encode --quality 48   # re-encode the last take only
    python -I tools/site_loop.py gsc --width 960             # smaller output (default 1440x900)
    python -I tools/site_loop.py billinge                    # the Billinge Group site, desktop
    python -I tools/site_loop.py billinge_phone --phone      # ... and on a phone: 390x844 CSS px -> 585x1266
    python -I tools/site_loop.py billinge_phone --phone --encode --width 440   # published size (~2 MB)

Recording takes ~40 s a site; the WebP encode (method 6) takes ~3 min. Keep clips < ~3 MB at 1440.
The page always lays out at 1280x800 CSS px; --width sets the rasterisation (deviceScaleFactor =
width/1280), so a wider clip is sharper, not a different layout. Cursor and click ring scale with it.
--phone lays out at 390x844 CSS px with mobile emulation instead (default output width 585, i.e. 1.5x); a
phone clip draws no arrow cursor, only the orange ring where a finger taps.

Drives headless Microsoft Edge over the Chrome DevTools Protocol (websocket-client, no
Playwright). Each frame is a real screenshot; the mouse is moved with real CDP mouse events
(so :hover menus open) and a cursor + click ring is drawn on top in PIL, because a headless
screenshot has no pointer. Page loads happen off camera: after a click the clip cuts straight
to the loaded page. Every clip starts and ends on the home page at the top with the cursor in
the same spot; the closing duplicate frame is dropped so the loop point is invisible.

Cookie banners are hidden with CSS (never clicked: no consent is given). Nothing is typed,
no form is submitted, nothing is logged into. Run with `python -I` (tools/copy.py shadows
the stdlib `copy`).
"""
from __future__ import annotations

import argparse
import base64
import io
import json
import math
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

import websocket  # websocket-client
from PIL import Image, ImageChops, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
IMG = ROOT / "assets" / "img"
EDGE = r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
VW, VH = 1280, 800          # browser viewport
OUT_W = 1440                # output width (16:10 -> 1440x900); set by --width via configure()
SCALE = OUT_W / VW
K = OUT_W / 960             # cursor/ring size relative to the original 960px clips
PHONE = False               # --phone: 390x844 mobile layout, no arrow cursor
STEP_MS = 80                # duration of one motion frame

# Hide cookie/consent banners without accepting anything.
HIDE_CSS = """
#cookie-law-info-bar, .cli-modal, .cookie-notice-container, #cookie-notice, .cky-consent-container,
.cky-overlay, #onetrust-banner-sdk, #onetrust-consent-sdk, .osano-cm-window, #CybotCookiebotDialog,
.cc-window, .cookie-banner, #cookie-banner, .cookieconsent, [id*=cookie-banner], [class*=cookie-banner],
[aria-label*="cookie" i][role=dialog], [aria-label*="cookie" i][role=region]
{ display: none !important; }
html { scroll-behavior: auto !important; }
"""
HIDE_JS = """
(() => {
  let s = document.getElementById('__loop_hide');
  if (!s) { s = document.createElement('style'); s.id = '__loop_hide'; document.head.appendChild(s); }
  s.textContent = %s;
  // Any remaining fixed/sticky box near the bottom that talks about cookies.
  for (const el of document.querySelectorAll('body *')) {
    const cs = getComputedStyle(el);
    if (cs.position !== 'fixed' && cs.position !== 'sticky') continue;
    const t = (el.innerText || '').toLowerCase();
    if (t.includes('cookie') && t.length < 1500) el.style.setProperty('display', 'none', 'important');
  }
  return true;
})()
""" % json.dumps(HIDE_CSS)


# --------------------------------------------------------------------------- CDP
def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class Browser:
    def __init__(self):
        self.port = free_port()
        self.profile = tempfile.mkdtemp(prefix="site_loop_edge_")
        self.proc = subprocess.Popen([
            EDGE, "--headless=new", f"--remote-debugging-port={self.port}",
            f"--user-data-dir={self.profile}", "--no-first-run", "--no-default-browser-check",
            "--hide-scrollbars", "--mute-audio", "--disable-gpu",
            "--disable-renderer-backgrounding", "--disable-background-timer-throttling",
            "--disable-backgrounding-occluded-windows", f"--window-size={VW},{VH}",
            "--disable-features=msEdgeSidebarV2,msHubApps,Translate", "about:blank"],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for _ in range(100):
            try:
                tabs = json.load(urllib.request.urlopen(f"http://127.0.0.1:{self.port}/json", timeout=1))
                page = next(t for t in tabs if t.get("type") == "page")
                break
            except Exception:
                time.sleep(0.2)
        else:
            raise RuntimeError("Edge did not start")
        self.ws = websocket.create_connection(page["webSocketDebuggerUrl"], timeout=60,
                                              suppress_origin=True)
        self.n = 0
        self.events: list[dict] = []
        self.call("Page.enable")
        self.call("Runtime.enable")
        # Lay out at VW x VH CSS px but rasterise straight at the output size, and grab JPEG:
        # PNG encoding inside headless Edge costs ~1 s a frame, JPEG ~0.1 s.
        self.call("Emulation.setDeviceMetricsOverride", width=VW, height=VH,
                  deviceScaleFactor=SCALE, mobile=PHONE)
        self.call("Emulation.setFocusEmulationEnabled", enabled=True)
        self.call("Page.bringToFront")

    def call(self, method, **params):
        self.n += 1
        mid = self.n
        self.ws.send(json.dumps({"id": mid, "method": method, "params": params}))
        while True:
            msg = json.loads(self.ws.recv())
            if msg.get("id") == mid:
                if "error" in msg:
                    raise RuntimeError(f"{method}: {msg['error']}")
                return msg.get("result", {})
            if "method" in msg:
                self.events.append(msg)

    def wait_event(self, name, timeout=20.0) -> bool:
        end = time.time() + timeout
        while time.time() < end:
            for i, e in enumerate(self.events):
                if e["method"] == name:
                    del self.events[: i + 1]
                    return True
            self.ws.settimeout(max(0.05, end - time.time()))
            try:
                msg = json.loads(self.ws.recv())
            except websocket.WebSocketTimeoutException:
                break
            finally:
                self.ws.settimeout(60)
            if "method" in msg:
                self.events.append(msg)
        return False

    def js(self, expr):
        r = self.call("Runtime.evaluate", expression=expr, returnByValue=True, awaitPromise=True)
        return r.get("result", {}).get("value")

    def shot(self) -> Image.Image:
        r = self.call("Page.captureScreenshot", format="jpeg", quality=94)
        return Image.open(io.BytesIO(base64.b64decode(r["data"]))).convert("RGB")

    def mouse(self, kind, x, y, **kw):
        self.call("Input.dispatchMouseEvent", type=kind, x=float(x), y=float(y), **kw)

    def close(self):
        try:
            self.call("Browser.close")
        except Exception:
            pass
        try:
            self.proc.wait(timeout=10)
        except Exception:
            self.proc.kill()
        shutil.rmtree(self.profile, ignore_errors=True)


# --------------------------------------------------------------------------- cursor
ARROW = [(0, 0), (0, 17), (4, 13.2), (7, 20), (10, 18.8), (7.1, 12.2), (12.2, 12.2)]


def cursor_layer(scale=1.6, ss=4) -> Image.Image:
    k = scale * ss
    pts = [(2 * ss + x * k, 2 * ss + y * k) for x, y in ARROW]
    w = int(16 * k + 4 * ss)
    h = int(24 * k + 4 * ss)
    im = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.polygon(pts, fill=(255, 255, 255, 255), outline=(255, 255, 255, 255), width=int(3.2 * ss))
    shrink = [(x, y) for x, y in pts]
    d.polygon(shrink, fill=(20, 20, 20, 255))
    d.line(shrink + [shrink[0]], fill=(255, 255, 255, 255), width=int(1.4 * ss))
    return im.resize((w // ss, h // ss), Image.LANCZOS)


CURSOR = cursor_layer(scale=1.25 * K)
TIP = (2, 2)


def configure(width: int, phone: bool = False):
    """Set the output width: rasterisation scale, cursor and click-ring size all follow it."""
    global OUT_W, SCALE, K, CURSOR, VW, VH, PHONE
    if phone:
        VW, VH, PHONE = 390, 844, True
    OUT_W, SCALE = width, width / VW
    K = (1280 / VW) * width / 960 * 0.75 if phone else width / 960   # phone: a fingertip-sized ring
    CURSOR = cursor_layer(scale=1.25 * K)


T0 = time.time()


def log(*a):
    print(f"  [{time.time() - T0:5.1f}s]", *a, flush=True)


def ease(t: float) -> float:
    return 4 * t ** 3 if t < 0.5 else 1 - (-2 * t + 2) ** 3 / 2


# --------------------------------------------------------------------------- recorder
class Recorder:
    def __init__(self, b: Browser):
        self.b = b
        self.x, self.y = VW * 0.62, VH * 0.55
        self.frames: list[list] = []  # [Image, duration_ms]
        self.ring = None              # (x, y, age)

    # -- page state
    def goto(self, url):
        log('goto', len(self.frames))
        self.b.events.clear()
        self.b.call("Page.navigate", url=url)
        self.b.wait_event("Page.loadEventFired", 30)
        self.settle()

    def settle(self, pause=1.2):
        """Off camera: hide banners, scroll the whole page once so lazy images load, back to top."""
        log('settle', len(self.frames))
        time.sleep(0.6)
        self.b.js(HIDE_JS)
        self.b.js("""(async () => { const h = document.documentElement.scrollHeight;
          for (let y = 0; y < h; y += 500) { window.scrollTo(0, y); await new Promise(r => setTimeout(r, 90)); }
          window.scrollTo(0, 0); return h; })()""")
        time.sleep(pause)
        self.b.js(HIDE_JS)
        # Loops must close: finish one-shot entrance animations, park endless ones (a bouncing
        # "scroll down" chevron, a spinner) at t=0 so every visit to a page looks the same.
        self.b.js("""document.getAnimations().forEach(a => { try {
            if (a.effect.getComputedTiming().iterations === Infinity) { a.pause(); a.currentTime = 0; }
            else a.finish(); } catch (e) {} })""")
        self.b.mouse("mouseMoved", self.x, self.y)
        time.sleep(0.3)

    def rect(self, js_selector_expr):
        """Centre of an element found by a JS expression returning an Element."""
        r = self.b.js(f"""(() => {{ const el = {js_selector_expr}; if (!el) return null;
            const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }})()""")
        if not r:
            raise RuntimeError(f"element not found: {js_selector_expr}")
        return r

    # -- frames
    def capture(self, dur=STEP_MS):
        im = self.b.shot()
        if self.ring:
            cx, cy, age = self.ring                # CSS px; keep them unscaled (the ring must stay put)
            rx, ry = cx * SCALE, cy * SCALE
            ov = Image.new("RGBA", im.size, (0, 0, 0, 0))
            d = ImageDraw.Draw(ov)
            r = (7 + age * 5.5) * K
            a = max(0, 210 - age * 38)
            d.ellipse([rx - r, ry - r, rx + r, ry + r], outline=(255, 140, 0, a), width=max(1, round(3 * K)))
            if age < 2:
                r0 = 6 * K
                d.ellipse([rx - r0, ry - r0, rx + r0, ry + r0], fill=(255, 140, 0, 120))
            im = Image.alpha_composite(im.convert("RGBA"), ov).convert("RGB")
            self.ring = (cx, cy, age + 1) if age < 5 else None
        if not PHONE:
            im.paste(CURSOR, (int(round(self.x * SCALE - TIP[0])), int(round(self.y * SCALE - TIP[1]))), CURSOR)
        if self.frames and ImageChops.difference(im, self.frames[-1][0]).getbbox() is None:
            self.frames[-1][1] += dur
        else:
            self.frames.append([im, dur])

    def hold(self, ms):
        """Stay still for `ms`, sampling a few frames so hover transitions play out."""
        log('hold', len(self.frames))
        n = max(1, round(ms / (STEP_MS * 2)))
        for _ in range(n):
            time.sleep(STEP_MS * 2 / 1000 * 0.5)
            self.capture(STEP_MS * 2)

    def hold_until(self, js_cond, min_ms, max_real_ms):
        """Stay still until a page condition is true (real time), then at least `min_ms` more on screen."""
        log('hold_until', len(self.frames))
        end = time.time() + max_real_ms / 1000
        while time.time() < end and not self.b.js(js_cond):
            self.capture(STEP_MS * 2)
            time.sleep(0.15)
        self.hold(min_ms)

    def move(self, to, ms=700):
        log('move', len(self.frames))
        x0, y0 = self.x, self.y
        x1, y1 = to
        n = max(2, round(ms / STEP_MS))
        # slight arc so the path looks hand-made
        bend = 0.08 * math.hypot(x1 - x0, y1 - y0)
        for i in range(1, n + 1):
            t = ease(i / n)
            self.x = x0 + (x1 - x0) * t
            self.y = y0 + (y1 - y0) * t - bend * math.sin(math.pi * t)
            self.b.mouse("mouseMoved", self.x, self.y)
            self.capture()

    def click(self, navigates=True, show_after=True):
        """show_after=False: leave the first frame after a navigation to the caller (e.g. a replayed intro animation)."""
        log('click', len(self.frames))
        self.ring = (self.x, self.y, 0)
        self.capture()
        self.b.events.clear()
        self.b.mouse("mousePressed", self.x, self.y, button="left", clickCount=1)
        self.b.mouse("mouseReleased", self.x, self.y, button="left", clickCount=1)
        if navigates:
            if not self.b.wait_event("Page.loadEventFired", 30):
                raise RuntimeError("click did not navigate")
            self.settle(pause=0.8)
        else:
            time.sleep(0.6)                      # in-page click: let the view redraw
        if show_after:
            self.capture()

    def type(self, text, ms_per_key=110):
        """Type into the focused field one key at a time (only for filter boxes on Kyle's own sites; never a form)."""
        log('type', len(self.frames))
        for ch in text:
            self.b.call("Input.insertText", text=ch)
            time.sleep(0.05)
            self.capture(ms_per_key)

    def scroll(self, to_y, ms=1400, el=None):
        """Scroll the window, or the element `el` (a JS expression) when the page scrolls a panel instead."""
        log('scroll', len(self.frames))
        y0 = self.b.js(f"({el}).scrollTop" if el else "window.scrollY") or 0
        if to_y == "end":
            to_y = self.b.js(f"({el}).scrollHeight - ({el}).clientHeight" if el else
                             "document.documentElement.scrollHeight - innerHeight")
        n = max(2, round(ms / STEP_MS))
        for i in range(1, n + 1):
            y = y0 + (to_y - y0) * ease(i / n)
            set_ = f"({el}).scrollTop = {y:.1f}" if el else f"window.scrollTo(0, {y:.1f})"
            # wait two animation frames so the screenshot never catches half-painted tiles
            self.b.js(f"""new Promise(r => {{ {set_};
                requestAnimationFrame(() => requestAnimationFrame(r)); }})""")
            # wheel-free scroll: re-send the mouse position so hover follows the content
            self.b.mouse("mouseMoved", self.x, self.y)
            self.capture()

    # -- output
    def dump(self, name):
        """Keep the raw frames so the clip can be re-encoded without re-recording (--encode)."""
        d = Path(tempfile.gettempdir()) / f"site_loop_{name}"
        shutil.rmtree(d, ignore_errors=True)
        d.mkdir()
        for i, (im, _) in enumerate(self.frames):
            im.save(d / f"{i:04d}.png")
        (d / "durations.json").write_text(json.dumps([f[1] for f in self.frames]))

    @classmethod
    def load(cls, name):
        d = Path(tempfile.gettempdir()) / f"site_loop_{name}"
        rec = cls.__new__(cls)
        durs = json.loads((d / "durations.json").read_text())
        rec.frames = [[Image.open(d / f"{i:04d}.png").convert("RGB"), t] for i, t in enumerate(durs)]
        return rec

    def save(self, name, quality=52):
        frames = [list(f) for f in self.frames]
        # Seamless loop: the closing frame repeats the opening one, so fold it into it.
        diff = ImageChops.difference(frames[-1][0], frames[0][0]).convert("L")
        hist = diff.histogram()
        changed = sum(hist[16:])  # pixels off by more than encoder noise
        if changed < 50:
            frames[0][1] += frames.pop()[1]
            print(f"  loop closes: last frame == first ({changed} px differ)")
        else:
            print(f"  WARNING: last frame != first frame ({changed} px differ, bbox {diff.point(lambda v: 255 if v > 15 else 0).getbbox()})")
        ims = [f[0] for f in frames]
        if ims[0].size[0] != OUT_W:             # --encode --width W: re-encode a take at a smaller size
            h = round(ims[0].size[1] * OUT_W / ims[0].size[0])
            ims = [im.resize((OUT_W, h), Image.LANCZOS) for im in ims]
        durs = [int(f[1]) for f in frames]
        name = name.replace("_", "-")
        out = IMG / f"design-{name}-loop.webp"
        ims[0].save(out, save_all=True, append_images=ims[1:], duration=durs, loop=0,
                    quality=quality, method=6, minimize_size=True, allow_mixed=True)
        # Animated AVIF beside the WebP: it codes motion between frames, so a long clip is about a third the
        # size. The page lists it first in <picture>; the WebP is the fallback.
        w = min(ims[0].size[0], 1200)
        small = [im.resize((w, round(im.size[1] * w / im.size[0])), Image.LANCZOS) for im in ims]
        avif = out.with_suffix(".avif")
        small[0].save(avif, save_all=True, append_images=small[1:], duration=durs, quality=55, speed=6)
        print(f"  {avif.name}: {avif.stat().st_size / 1e6:.2f} MB, {w} px wide")
        poster = IMG / f"design-{name}-poster.jpg"
        ims[0].save(poster, quality=84, optimize=True, progressive=True)
        print(f"  {out.name}: {out.stat().st_size / 1e6:.2f} MB, {len(ims)} frames, "
              f"{sum(durs) / 1000:.1f} s, {ims[0].size[0]}x{ims[0].size[1]}")
        print(f"  {poster.name}: {poster.stat().st_size / 1e3:.0f} kB")


# --------------------------------------------------------------------------- scripts
def link(text, scope="header, nav, #masthead, .site-header, body"):
    """JS expression: first visible link in `scope` whose own text is `text` (case-insensitive)."""
    return f"""[...document.querySelectorAll({json.dumps(scope)})].flatMap(s => [...s.querySelectorAll('a')])
      .find(a => a.innerText.trim().toLowerCase() === {json.dumps(text.lower())} && a.getBoundingClientRect().width > 0)"""


SCRIPTS = {}


def script(fn):
    SCRIPTS[fn.__name__] = fn
    return fn


@script
def gsc(rec: Recorder, base=None):
    home = "https://gsc.caltech.edu/"
    p0 = (930, 660)
    rec.x, rec.y = p0
    rec.goto(home)
    rec.hold(800)
    rec.move(rec.rect(link("about")), 650)
    rec.hold(700)
    rec.move(rec.rect(link("for clubs")), 550)
    rec.hold(800)
    rec.click()                                  # -> /resources/ (a short page)
    rec.hold(700)
    rec.move(rec.rect("document.querySelector('header a[href=\"https://gsc.caltech.edu/\"]')"), 750)
    rec.hold(250)
    rec.click()                                  # -> home, then scroll the long home page
    rec.move((VW * 0.74, VH * 0.62), 500)
    rec.scroll(1150, 1500)
    rec.hold(600)
    rec.scroll(0, 1100)
    rec.move(p0, 500)


@script
def alpine(rec: Recorder, base=None):
    home = "https://alpine.caltech.edu/"
    p0 = (1010, 650)
    rec.x, rec.y = p0
    rec.goto(home)
    rec.hold(800)
    rec.move(rec.rect(link("events & trips")), 700)
    rec.hold(350)
    rec.move(rec.rect(link("get involved")), 450)
    rec.hold(350)
    rec.move(rec.rect(link("gear")), 400)
    rec.hold(500)
    rec.click()                                  # -> gear.php
    rec.hold(500)
    rec.move((VW * 0.72, VH * 0.6), 500)
    rec.scroll(900, 1500)
    rec.hold(500)
    rec.scroll(0, 1100)
    rec.move(rec.rect("document.querySelector('header a[href=\"index.php\"], a[href=\"index.php\"]')"), 700)
    rec.hold(300)
    rec.click()                                  # -> home
    rec.move(p0, 800)


@script
def fultz(rec: Recorder, base=None):
    if not base:
        raise SystemExit("fultz needs --base, e.g. from: python -m research_kit.serve_page "
                         "<fultzlab/btfgrp> BTF_Group1.html --expect BTF_Group2.html")
    home = base.rstrip("/") + "/BTF_Group1.html"
    p0 = (1150, 640)
    rec.x, rec.y = p0
    rec.goto(home)
    rec.hold(800)
    rec.move(rec.rect(link("about us")), 750)
    rec.hold(350)
    rec.move(rec.rect(link("video talks")), 500)
    rec.hold(350)
    rec.move(rec.rect(link("group members")), 400)
    rec.hold(500)
    rec.click()                                  # -> BTFGrp_people.html
    rec.hold(500)
    rec.move((1150, VH * 0.6), 500)
    rec.scroll(900, 1500)
    rec.hold(500)
    rec.scroll(0, 1100)
    rec.move(rec.rect(link("home")), 700)
    rec.hold(300)
    rec.click()                                  # -> home
    card = rec.rect("[...document.querySelectorAll('a')].find(a => a.innerText.includes('Glass Transition'))")
    rec.move(card, 700)
    rec.hold(500)
    rec.move(p0, 700)


@script
def beamline(rec: Recorder, base=None):
    """The beamline data viewer. --base = the http:// URL of a viewer page built OUTSIDE this repo with the sample
    and compound names masked and pressures removed (the masking builder is not published). Opens a scan, then
    Trends vs time, scrolls its panels, and returns to the newest scan."""
    if not base:
        raise SystemExit("beamline needs --base http://127.0.0.1:PORT/viewer.html (a masked build served by its mock server)")
    page = base.split("#")[0]
    p0 = (1180, 178)
    rec.x, rec.y = p0
    rec.goto(page + "#trends")
    # Off camera: hide the local-machine bits (the "stop server" link, the data file path + its copy button).
    rec.b.js("""(() => { const s = document.createElement('style'); s.id = '__loop_beamline';
        s.textContent = '#stopsrv, code.fpath, a.cpath { display: none !important; }';
        document.head.appendChild(s); return true; })()""")
    # Start on the newest scan, and click the 4th newest. Visit both off camera first: a visited scan loses its
    # "new" badge, which would otherwise break the loop seam.
    hrefs = rec.b.js("[...document.querySelectorAll('nav a[href*=\"scan_\"]')].slice(0, 4).map(a => a.getAttribute('href'))")
    first, pick = hrefs[0], hrefs[3]
    for h in (pick, first):
        rec.b.js(f"location.hash = {json.dumps(h)}")
        time.sleep(1.2)
    # The page must hold still between frames: serve it with a frozen page clock and a stub /api/state (see the
    # masking builder), so the status line reads the same at the start and the end.
    scan = lambda h: rec.rect(f"document.querySelector('nav a[href={json.dumps(json.dumps(h))[1:-1]}]')")
    view = "document.getElementById('view')"
    rec.hold(600)
    rec.move(scan(pick), 850)
    rec.click(navigates=False)                   # one scan: its elastic line
    rec.hold(700)
    rec.move(rec.rect("document.querySelector('a[href=\"#trends\"]')"), 800)
    rec.click(navigates=False)                   # Trends vs time
    rec.hold(400)
    rec.move((800, 560), 450)
    rec.scroll("end", 1300, el=view)             # the beam and temperature channels across the whole beamtime
    rec.hold(1200)
    rec.move(scan(first), 900)
    rec.click(navigates=False)                   # back to the newest scan
    rec.scroll(0, 600, el=view)                  # the panel keeps its scroll: back to the top
    if rec.b.js("!!document.getElementById('pullnow') && !document.getElementById('pullnow').disabled"):
        rec.move(rec.rect("document.getElementById('pullnow')"), 800)
        rec.click(navigates=False)               # Pull now: "Pulling from APS...", then back to "Live"
        rec.hold_until("document.getElementById('pullstate').className.includes('ok')", 600, 6000)
    rec.move(p0, 700)


BILLINGE = "https://kylehunady.github.io/not-billinge-group-website/"


# Simon Billinge appears as on the site, but the students and postdocs did not ask to be on Kyle's site. Their names,
# initials and photos on People are the real ones with a blur over them, strong enough that they cannot be read.
MASK = r"""document.addEventListener('DOMContentLoaded', () => { const st=document.createElement('style'); st.textContent=`
  .who strong, button.who-row { display: inline-block; filter: blur(10px); opacity: 0.9; } .bio-head h2 { filter: blur(12px); }
  .avatar:not(.big) { overflow: hidden; }
  .avatar:not(.big) img { filter: blur(9px); transform: scale(1.15); }
  .avatar:not(.big) .ini { filter: blur(11px); }
  #photos figure { overflow: hidden; } #photos figure img { filter: blur(9px); }`; document.head.append(st);
  const run = root => { root.querySelectorAll('.avatar:not(.big)').forEach(a => [...a.childNodes].forEach(n => {
      if (n.nodeType===3 && n.data.trim()) { const i=document.createElement('span'); i.className='ini'; i.textContent=n.data; n.replaceWith(i); } }));
    root.querySelectorAll('template').forEach(t => run(t.content)); };
  run(document); });"""


def billinge_logo(rec: Recorder, t=None):
    """The Home band logo is an <img> of a SMIL SVG that plays once (1.5 s) on load, which a screenshot loop cannot
    seek. Swap it for the same SVG inlined (same box, same white filter) and pause it: t=None plays the sweep frame by
    frame on camera, t=1.5 parks it on the finished logo (the clip's first frame, so the loop closes)."""
    rec.b.js("""(async () => { if (document.querySelector('.band .bg-logo svg')) return true;
        const img = document.querySelector('.band .bg-logo img'); const cs = getComputedStyle(img);
        const w = cs.width, f = cs.filter;
        const box = document.createElement('div'); box.innerHTML = await (await fetch(img.currentSrc || img.src)).text();
        const svg = box.querySelector('svg'); svg.style.cssText = `display:block;width:${w};height:auto;filter:${f}`;
        img.closest('picture').replaceChildren(svg); svg.pauseAnimations(); return true; })()""")
    times = [t] if t is not None else [i * 0.06 for i in range(26)] + [1.5]
    for tt in times:
        rec.b.js(f"""new Promise(r => {{ const s = document.querySelector('.band .bg-logo svg'); s.setCurrentTime({tt});
            requestAnimationFrame(() => requestAnimationFrame(r)); }})""")
        if t is None:
            rec.capture(60)


@script
def billinge(rec: Recorder, base=None):
    """Billinge Group site (desktop): Research cards, a People pop-up, a Publications filter, then Home, where the
    logo's seam sweeps up as it does for a visitor arriving."""
    home = (base or BILLINGE).rstrip("/") + "/"
    nav = lambda t: rec.rect(link(t, "header nav"))
    p0 = (1120, 300)
    rec.x, rec.y = p0
    rec.b.call("Page.addScriptToEvaluateOnNewDocument", source=MASK)
    rec.goto(home + "index.html")
    billinge_logo(rec, 1.5)
    rec.hold(900)
    rec.move(nav("research"), 800)
    rec.hold(250)
    rec.click()                                  # -> research.html: the area cards
    rec.move((1120, 560), 500)
    rec.scroll(620, 1400)
    rec.hold(900)
    rec.move(nav("people"), 800)
    rec.hold(200)
    rec.click()                                  # -> people.html
    rec.move((1120, 560), 400)
    card = "document.querySelector('button[data-person=sbanerjee]')"   # a profile with positions, education, skills
    y = rec.b.js(f"({card}).getBoundingClientRect().top + scrollY") - 260
    rec.scroll(y, 1300)
    rec.hold(300)
    rec.move(rec.rect(card), 700)
    rec.hold(250)
    rec.click(navigates=False)                   # the pop-up
    rec.hold(1800)
    rec.move(rec.rect("document.querySelector('dialog.bio .bio-close')"), 700)
    rec.click(navigates=False)
    rec.hold(300)
    rec.move(nav("publications"), 900)
    rec.hold(200)
    rec.click()                                  # -> publications.html
    rec.move(rec.rect("document.querySelector('input.filter')"), 700)
    rec.click(navigates=False)
    rec.type("perovskite")                       # the list filters as you type (9 papers)
    rec.hold(1400)
    rec.move(nav("home"), 900)
    rec.hold(200)
    rec.click(show_after=False)                  # -> Home: the logo sweep, then the opening frame
    billinge_logo(rec)
    rec.hold(500)
    rec.move(p0, 800)
    rec.hold(300)


@script
def billinge_phone(rec: Recorder, base=None):
    """Billinge Group site on a phone (--phone): the stacked Home page, the 3x2 menu, a People pop-up, back to Home."""
    home = (base or BILLINGE).rstrip("/") + "/"
    nav = lambda t: rec.rect(link(t, "header nav"))
    p0 = (195, 700)
    rec.x, rec.y = p0
    rec.goto(home + "index.html")
    billinge_logo(rec, 1.5)
    rec.hold(1000)
    rec.scroll(1100, 1800)
    rec.hold(900)
    rec.scroll(0, 1200)
    rec.hold(300)
    rec.move(nav("people"), 300)
    rec.click()                                  # -> people.html
    rec.hold(500)
    card = "[...document.querySelectorAll('button.who')][1]"
    y = rec.b.js(f"({card}).getBoundingClientRect().top + scrollY") - 300
    rec.scroll(y, 1800)
    rec.hold(400)
    rec.move(rec.rect(card), 300)
    rec.click(navigates=False)                   # the pop-up
    rec.hold(2000)
    rec.move(rec.rect("document.querySelector('dialog.bio .bio-close')"), 300)
    rec.click(navigates=False)
    rec.hold(300)
    rec.scroll(0, 1400)
    rec.move(nav("home"), 300)
    rec.click(show_after=False)                  # -> Home: the logo sweep
    billinge_logo(rec)
    rec.move(p0, 300)
    rec.hold(400)


def run(name, base=None, quality=52):
    b = Browser()
    try:
        rec = Recorder(b)
        SCRIPTS[name](rec, base)
        rec.dump(name)
    finally:
        b.close()
    rec.save(name, quality)


def before(url, name):
    """A still of an old site at the clips' frame (1280x800 CSS px, top of the page, banners hidden, no cursor)
    -> assets/img/design-<name>-before.jpg."""
    b = Browser()
    try:
        rec = Recorder(b)
        rec.goto(url)
        out = IMG / f"design-{name}-before.jpg"
        b.shot().save(out, quality=84, optimize=True, progressive=True)
        print(f"  {out.name}: {out.stat().st_size / 1e3:.0f} kB")
    finally:
        b.close()


def explore(url):
    b = Browser()
    try:
        rec = Recorder(b)
        rec.goto(url)
        links = b.js("""[...document.querySelectorAll('a')].map(a => { const r = a.getBoundingClientRect();
            return [a.innerText.trim().slice(0, 40), a.getAttribute('href'), a.target, Math.round(r.left), Math.round(r.top),
                    Math.round(r.width), Math.round(r.height)]; }).filter(l => l[6] > 0 && l[4] < 300)""")
        for l in links:
            print(ascii(l))
        print("scrollHeight", b.js("document.documentElement.scrollHeight"))
        out = Path(tempfile.gettempdir()) / "site_loop_explore.png"
        b.shot().save(out)
        print("screenshot", out)
    finally:
        b.close()


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("site", help="explore | " + " | ".join(SCRIPTS) if SCRIPTS else "site")
    ap.add_argument("url", nargs="?")
    ap.add_argument("name", nargs="?", help="before: the design-<name>-before.jpg name")
    ap.add_argument("--base", help="base URL for a locally served site (fultz)")
    ap.add_argument("--encode", action="store_true", help="re-encode the last recording only")
    ap.add_argument("--quality", type=int, default=52, help="WebP quality (default 52)")
    ap.add_argument("--width", type=int, help="output width in px (default 1440 at 16:10; 585 with --phone)")
    ap.add_argument("--phone", action="store_true", help="390x844 mobile layout (billinge_phone)")
    a = ap.parse_args()
    configure(a.width or (585 if a.phone else 1440), a.phone)
    if a.encode:
        Recorder.load(a.site).save(a.site, a.quality)
    elif a.site == "explore":
        explore(a.url)
    elif a.site == "before":                     # before URL NAME
        before(a.url, a.name)
    else:
        run(a.site, a.base, a.quality)

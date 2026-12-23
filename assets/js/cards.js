/* cards.js - motion for the project-card thumbnails on index.html.
   The static <img> stays in the card and is what no-JS, reduced-motion and data-saver visitors see.
   A motion layer is laid over it only when motion is allowed, fades in once it is ready, and only
   runs while the card is on screen. Every animation is a function of (time mod period), so the
   loop point has no jump.

   data-motion="lit"  sideways-scrolling strip of paper first pages (assets/img/proj-literature-strip.jpg,
                      built by tools/lit_strip.py; CSS animation, repeat-x so the wrap is seamless), under the
                      .lit-prompt terminal panel, which retypes three real /lit-fetch questions in turn (litPrompt)
   data-motion="melt" the two Pb coexistence slabs from melting.html, crystal growing at 590 K and melting at 663 K
   data-motion="anim" a looping animated image (data-anim, an animated WebP made from a phone clip) laid over its
                      own poster frame; loads on first view. Used by the subway card. Not a <video>: muted autoplay is
                      refused on some devices (iOS Low Power Mode, battery savers) and a hardware decoder painted a
                      colored line along the clip's edge, while an animated image decodes in software and always plays. */
"use strict";
(function () {
  var thumbs = document.querySelectorAll(".project__thumb[data-motion]");
  if (!thumbs.length || !("IntersectionObserver" in window)) return;
  var RM = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
  var conn = navigator.connection || {};
  var slowNet = !!conn.saveData || /(^|-)2g$/.test(conn.effectiveType || "");

  var live = [];   // {el, layer, start(), stop(), visible}
  var FRAME_MS = 31;   // canvas cards redraw at most ~30 times a second
  // one column (phones): the two canvas cards (Monte Carlo head, melting slabs) stack and can both be on screen;
  // together they dropped a throttled phone to ~8 fps, so there only the more visible one runs (the other keeps its frame)
  var ONECOL = window.matchMedia ? window.matchMedia("screen and (max-width: 640px)") : null;
  function apply() {
    var lead = null;
    if (ONECOL && ONECOL.matches) live.forEach(function (m) { if (m.heavy && m.visible && (!lead || m.ratio > lead.ratio)) lead = m; });
    live.forEach(function (m) { var on = m.visible && !document.hidden && (!m.heavy || !lead || m === lead); on ? m.start() : m.stop(); });
  }
  var io = new IntersectionObserver(function (es) {
    es.forEach(function (e) {
      var m = live.find(function (x) { return x.el === e.target; }); if (!m) return;
      m.visible = e.isIntersecting; m.ratio = e.intersectionRatio;
    });
    apply();
  }, { rootMargin: "80px 0px", threshold: [0, 0.25, 0.5, 0.75, 1] });
  document.addEventListener("visibilitychange", apply);

  function init() {
    if (RM && RM.matches) return;
    thumbs.forEach(function (el) {
      var kind = el.getAttribute("data-motion"), m = null;
      if (kind === "lit") m = litCard(el, !slowNet);
      if (kind === "drift") m = drift(el);
      if (kind === "melt" && !slowNet) m = meltSlabs(el);
      if (kind === "anim" && !slowNet) m = animImg(el);
      if (!m) return;
      m.el = el; m.visible = false; m.ratio = 0; m.heavy = kind === "melt"; live.push(m); io.observe(el);
    });
  }
  function teardown() {
    live.forEach(function (m) { m.stop(); io.unobserve(m.el); m.layer.remove(); });
    live = [];
  }
  if (RM && RM.addEventListener) RM.addEventListener("change", function () { teardown(); init(); });
  function layerOn(el, node) {
    var d = document.createElement("div"); d.className = "thumb-motion"; d.setAttribute("aria-hidden", "true");
    d.appendChild(node); el.appendChild(d); return d;
  }

  /* ---------------------------------------------------------------- photo drift */
  // a slow push-in and back on the photo itself (CSS, alternate direction, so the loop has no jump)
  function drift(el) {
    el.classList.add("is-drift");
    return { layer: { remove: function () { el.classList.remove("is-drift", "is-on"); } },
      start: function () { el.classList.add("is-on"); }, stop: function () { el.classList.remove("is-on"); } };
  }

  /* ---------------------------------------------------------------- animated image (subway card) */
  // data-anim is fetched the first time the card scrolls into view and fades in over the static poster once it
  // has decoded. Browsers do not paint (or advance) an animated image that is off screen, so start/stop only
  // decide when it first loads.
  function animImg(el) {
    var src = el.getAttribute("data-anim"); if (!src) return null;
    var im = new Image(); im.alt = ""; im.decoding = "async";
    var layer = layerOn(el, im), loaded = false;
    im.onload = function () { layer.classList.add("is-ready"); };
    return { layer: layer,
      start: function () { if (!loaded) { loaded = true; im.src = src; } },
      stop: function () {} };
  }

  /* ---------------------------------------------------------------- literature strip */
  function litStrip(el) {
    var src = el.getAttribute("data-strip"); if (!src) return null;
    var strip = document.createElement("div"); strip.className = "lit-strip";
    var layer = layerOn(el, strip), img = new Image();
    img.onload = function () {
      strip.style.backgroundImage = "url(" + src + ")";
      strip.style.aspectRatio = (2 * img.naturalWidth) + " / " + img.naturalHeight;   // two copies: translate -50% = one strip
      layer.classList.add("is-ready");
    };
    var loaded = false;
    return { layer: layer,
      start: function () { if (!loaded) { loaded = true; img.src = src; } layer.classList.add("is-on"); },
      stop: function () { layer.classList.remove("is-on"); } };
  }

  /* lit card prompt 2026-11: the .lit-prompt panel in index.html holds three real /lit-fetch runs, each a
     .lit-prompt__run with its question and finished status line (the first is what no-JS and reduced-motion
     visitors see). Here they are retyped in turn: /lit-fetch + question, a spinner counting the papers read,
     the finished status, a hold, then it clears and the next run types. The runs share one grid cell and each
     keeps its full text in the DOM (the untyped rest is invisible), so the panel never changes size.
     Timing is a function of (elapsed mod cycle). */
  function litPrompt(el) {
    var box = el.querySelector(".lit-prompt"); if (!box) return null;
    var PAUSE = 350, COUNT = 1600, HOLD = 3800, FADE = 450, GLYPH = "·✢✳✶✻✽";
    var caret = document.createElement("i"); caret.className = "lit-prompt__caret";
    var off = 0, runs = Array.prototype.map.call(box.querySelectorAll(".lit-prompt__run"), function (r) {
      var tT = 0, segs = Array.prototype.map.call(r.querySelectorAll("[data-type]"), function (s) {
        var full = s.textContent, typed = document.createElement("span"), rest = document.createElement("span");
        rest.className = "lit-prompt__rest"; typed.textContent = full;   // finished line until the first frame
        s.textContent = ""; s.appendChild(typed); s.appendChild(rest);
        var g = { el: s, full: full, typed: typed, rest: rest, ms: +s.getAttribute("data-type"), t0: tT };
        tT += full.length * g.ms; return g;
      });
      var st = r.querySelector(".lit-prompt__st"), P = tT + PAUSE + COUNT + HOLD + FADE;
      var run = { el: r, segs: segs, st: st, stFinal: st.innerHTML, n: +st.getAttribute("data-count") || 0, tT: tT, P: P, t0: off };
      off += P; return run;
    });
    if (!runs.length) return null;
    var CYCLE = off, cur = -1, last = "", raf = 0, acc = 0, base = 0;
    function render(t) {
      var i = 0; while (i < runs.length - 1 && t >= runs[i].t0 + runs[i].P) i++;
      var R = runs[i], e = t - R.t0, key, stHTML = null;
      if (i !== cur) { runs.forEach(function (x, j) { x.el.classList.toggle("is-shown", j === i); }); cur = i; last = ""; }
      R.segs.forEach(function (s, j) {
        var n = Math.max(0, Math.min(s.full.length, Math.floor((e - s.t0) / s.ms)));
        if (s.n !== n) { s.n = n; s.typed.textContent = s.full.slice(0, n); s.rest.textContent = s.full.slice(n); }
        if (e >= s.t0 && (e < s.t0 + s.full.length * s.ms || j === R.segs.length - 1) && caret.nextSibling !== s.rest) s.el.insertBefore(caret, s.rest);
      });
      if (e < R.tT + PAUSE) key = "type";
      else if (e < R.tT + PAUSE + COUNT) {
        var k = Math.round(R.n * (e - R.tT - PAUSE) / COUNT), g = GLYPH[Math.floor(e / 110) % GLYPH.length];
        key = "n" + k + g;
        stHTML = '<span class="lit-prompt__spin">' + g + "</span> " + k + " papers read";
      } else { key = e < R.P - FADE ? "done" : "fade"; stHTML = R.stFinal; }
      box.classList.toggle("is-typing", e < R.tT);
      if (key === last) return; last = key;
      R.st.style.visibility = stHTML === null ? "hidden" : "";
      if (stHTML !== null) R.st.innerHTML = stHTML;
      box.classList.toggle("is-clearing", key === "fade");
    }
    function frame(now) { acc = now - base; render(acc % CYCLE); raf = requestAnimationFrame(frame); }
    box.classList.add("is-live");
    return {
      start: function () { if (!raf) { base = performance.now() - acc; raf = requestAnimationFrame(frame); } },
      stop: function () { cancelAnimationFrame(raf); raf = 0; },
      reset: function () {   // back to the markup: the first run shown with its finished line
        cancelAnimationFrame(raf); raf = 0; caret.remove(); cur = -1; last = "";
        runs.forEach(function (R, j) {
          R.segs.forEach(function (s) { s.el.textContent = s.full; s.n = undefined; });
          R.st.innerHTML = R.stFinal; R.st.style.visibility = ""; R.el.classList.toggle("is-shown", j === 0);
        });
        box.classList.remove("is-live", "is-typing", "is-clearing");
      } };
  }
  function litCard(el, withStrip) {
    var s = withStrip ? litStrip(el) : null, p = litPrompt(el);
    if (!s && !p) return null;
    return { layer: { remove: function () { if (s) s.layer.remove(); if (p) p.reset(); } },
      start: function () { if (s) s.start(); if (p) p.start(); },
      stop: function () { if (s) s.stop(); if (p) p.stop(); } };
  }


  /* ------------------------------------------------------- melting slabs (melting.html card) */
  // Both 1,024-atom MACE lead slabs from melt-sele (assets/data/melt-thumb.json, written by website_export.py):
  // 590 K, where the crystal (gold) grows, and 663 K, where it melts into the liquid (blue). 40 saved frames per run,
  // interpolated; played forward, then rewound 4x faster (a rewind mark over each slab) so the loop has no jump.
  // Atoms crossing a periodic face fade across.
  function meltSlabs(el) {
    var cv = document.createElement("canvas"), ctx = cv.getContext("2d"); if (!ctx) return null;
    var layer = layerOn(el, cv), J = null, loading = false, IW = 1800, IH = 1124, T = 12.4;
    var GOLD = [217, 178, 111], BLUE = [127, 167, 201], SPR = {}, PX, PY, PC, KEY;
    function sprite(rgb, r) {
      var k = rgb.join() + r; if (SPR[k]) return SPR[k];
      var c = document.createElement("canvas"); c.width = c.height = Math.ceil(2 * r + 2); var g = c.getContext("2d");
      var gr = g.createRadialGradient(r * 0.65, r * 0.6, r * 0.08, r + 1, r + 1, r);
      var sh = function (f) { return "rgb(" + rgb.map(function (v) { return Math.round(f > 0 ? v + (255 - v) * f : v * (1 + f)); }).join(",") + ")"; };
      gr.addColorStop(0, sh(0.7)); gr.addColorStop(0.4, sh(0)); gr.addColorStop(1, sh(-0.6));
      g.fillStyle = gr; g.beginPath(); g.arc(r + 1, r + 1, r, 0, 7); g.fill(); return (SPR[k] = c);
    }
    function dec(b64) { var s = atob(b64), a = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a; }
    function draw(t) {
      var dpr = Math.min(window.devicePixelRatio || 1, 2), w = el.clientWidth, h = el.clientHeight; if (!w || !h) return;
      if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
      var s = Math.max(cv.width / IW, cv.height / IH), tx = (cv.width - IW * s) / 2, ty = (cv.height - IH * s) / 2;
      ctx.setTransform(s, 0, 0, s, tx, ty);
      ctx.fillStyle = "#151716"; ctx.fillRect(0, 0, IW, IH);
      var FWD = 0.9, ph = (t % T) / T, rev = ph >= FWD, u = rev ? 1 - (ph - FWD) / (1 - FWD) : ph / FWD;   // 0 -> 1, rewind 9x faster (~1.2 s; Kyle 12-02)
      var v = rev ? (ph - FWD) / (1 - FWD) : 0, dim = rev ? Math.min(1, v / 0.2, (1 - v) / 0.2) : 0;   // eased 0 -> 1 -> 0 over the rewind
      ["590", "663"].forEach(function (key, row) {
        var R = J.runs[key], N = R.n, nf = R.t_ps.length, L = R.box, x = u * (nf - 1), f0 = Math.floor(x), f1 = Math.min(f0 + 1, nf - 1), wgt = x - f0;
        // view down fcc [110], the close-packed direction, so the crystal reads as columns; on the square
        // cross-section (x - y) mod L is the exact periodic projection coordinate (same as the static image)
        var hv = L[0] / Math.SQRT2, sc = Math.min((IW - 140) / L[2], 400 / hv), x0 = (IW - L[2] * sc) / 2, y0 = 245 + row * 510,
            r = Math.max(4, Math.round(1.05 * sc)), nb = Math.ceil(N / 8), E = r / sc, n = 0;
        // allocation-free: positions into reused typed arrays, painter's order by one native sort of
        // (depth << 12 | index) keys -- the per-atom arrays and comparator sort cost ~35 ms a frame on a phone
        if (!PX || PX.length < 4 * N) { PX = new Float32Array(4 * N); PY = new Float32Array(4 * N); PC = new Uint8Array(4 * N); KEY = new Uint32Array(4 * N); }
        var F = R.F, b0 = f0 * N * 3, b1 = f1 * N * 3, cb = (wgt < 0.5 ? f0 : f1) * nb, L0 = L[0], L2 = L[2], ky = sc / Math.SQRT2;
        var put = function (zz, vv, dq, cr) { PX[n] = x0 + zz * sc; PY[n] = y0 + vv * ky; PC[n] = cr; KEY[n] = (dq << 12) | n; n++; };
        for (var i = 0; i < N; i++) {
          var o = i * 3, a0 = F[b0 + o] / 256, a1 = F[b0 + o + 1] / 256, a2 = F[b0 + o + 2] / 256,
              d0 = F[b1 + o] / 256 - a0, d1 = F[b1 + o + 1] / 256 - a1, d2 = F[b1 + o + 2] / 256 - a2;
          d0 -= Math.round(d0); d1 -= Math.round(d1); d2 -= Math.round(d2);
          var p0 = ((a0 + wgt * d0) % 1 + 1) % 1 * L0, p1 = ((a1 + wgt * d1) % 1 + 1) % 1 * L[1], p2 = ((a2 + wgt * d2) % 1 + 1) % 1 * L2;
          p2 = ((p2 - R.zs) % L2 + L2) % L2;   // crystal starts at the left face, like the static image
          var cr = (R.C[cb + (i >> 3)] >> (i & 7)) & 1;
          var sv = ((p0 - p1) % L0 + L0) % L0, dep = ((p0 + p1) % L0 + L0) % L0, dq = 0xFFFFF - Math.min(0xFFFFF, Math.round(dep / L0 * 0xFFFFF)) >>> 0;
          // an atom within one radius of a face is also drawn at its periodic image; the box clip cuts both at the
          // face, so atoms cross it cleanly instead of fading (the fade read as a smudge round every edge)
          var sv2 = sv > L0 - E ? sv - L0 : sv < E ? sv + L0 : null, z2 = p2 > L2 - E ? p2 - L2 : p2 < E ? p2 + L2 : null;
          put(p2, sv, dq, cr);
          if (sv2 !== null) put(p2, sv2, dq, cr);
          if (z2 !== null) { put(z2, sv, dq, cr); if (sv2 !== null) put(z2, sv2, dq, cr); }
        }
        var keys = KEY.subarray(0, n); keys.sort();   // far (large dep) first, as before
        ctx.save(); ctx.beginPath(); ctx.rect(x0, y0, L[2] * sc, hv * sc); ctx.clip();
        ctx.globalAlpha = 1 - 0.45 * dim;
        // sprites are made at their on-screen size and drawn 1:1 in device pixels: ~2,000 atoms a frame, and
        // shrinking a 1800-px-layout sprite every draw was most of the card's cost (lag on phones)
        var rd = Math.max(1.5, Math.round(r * s * 2) / 2), sg = sprite(GOLD, rd), sb = sprite(BLUE, rd);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        for (var j = 0; j < n; j++) { var q = keys[j] & 0xFFF; ctx.drawImage(PC[q] ? sg : sb, tx + PX[q] * s - rd, ty + PY[q] * s - rd); }
        ctx.restore();
        ctx.globalAlpha = 1; ctx.font = "500 60px 'IBM Plex Mono', Consolas, monospace"; ctx.fillStyle = "#F2F3F0";
        var cy = y0 - 44, xr = x0 + L[2] * sc;
        ctx.fillText(key + " K · the crystal " + (key === "590" ? "grows" : "melts"), x0, cy);
        ctx.fillStyle = "rgba(242,243,240,0.55)"; ctx.textAlign = "right";
        var ps = (R.t_ps[0] + u * (R.t_ps[nf - 1] - R.t_ps[0])).toFixed(0) + " ps";
        ctx.fillText(ps, xr, cy); ctx.textAlign = "left";
        if (rev) {   // rewind mark: two left-pointing triangles centred over this slab, on the dimmed atoms
          var mx = x0 + L[2] * sc / 2, my = y0 + hv * sc / 2, gh = Math.round(Math.min(hv * sc * 0.3, 110)), gw = Math.round(gh * 1.1);
          ctx.globalAlpha = 0.85 * dim; ctx.fillStyle = "#F2F3F0";
          ctx.shadowColor = "rgba(0,0,0,0.55)"; ctx.shadowBlur = 24;
          [0, 1].forEach(function (j) { var bx = mx + gw - j * gw; ctx.beginPath(); ctx.moveTo(bx, my - gh); ctx.lineTo(bx, my + gh); ctx.lineTo(bx - gw, my); ctx.closePath(); ctx.fill(); });
          ctx.shadowBlur = 0; ctx.shadowColor = "transparent"; ctx.globalAlpha = 1;
        }
      });
    }
    var raf = 0, last = 0, t = 0, drawn = false;
    function frame(now) {
      raf = requestAnimationFrame(frame);
      if (drawn && now - last < FRAME_MS) return;   // 30 fps is plenty for a thumbnail and halves the cost
      t += Math.min(0.1, (now - last) / 1000); last = now; t %= T;
      draw(t); if (!drawn) { drawn = true; layer.classList.add("is-ready"); }
    }
    function go() { last = performance.now(); raf = requestAnimationFrame(frame); }
    return { layer: layer,
      start: function () {
        if (raf) return;
        if (J) return go();
        if (loading) return; loading = true;
        fetch("assets/data/melt-thumb.json").then(function (r) { return r.json(); }).then(function (d) {
          Object.keys(d.runs).forEach(function (k) {
            var R = d.runs[k]; R.F = dec(R.f); R.C = dec(R.c);
            // shift z so the frame-0 crystal (circular mean of its atoms) sits in the left half of the box
            var N = R.n, nb = Math.ceil(N / 8), cs = 0, sn = 0, nc = 0;
            for (var i = 0; i < N; i++) if ((R.C[i >> 3] >> (i & 7)) & 1) { var th = R.F[i * 3 + 2] / 256 * 2 * Math.PI; cs += Math.cos(th); sn += Math.sin(th); nc++; }
            var zc = nc ? ((Math.atan2(sn, cs) / (2 * Math.PI)) % 1 + 1) % 1 : 0;
            R.zs = (zc - nc / N / 2) * R.box[2];
          });
          J = d; if (el.__meltWant !== false) go();
        }).catch(function () { loading = false; });
      },
      stop: function () { if (raf) cancelAnimationFrame(raf); raf = 0; } };
  }

  init();
})();

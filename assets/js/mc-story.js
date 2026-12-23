/* storyboard.js - one engine, eight frames. Every frame draws with the same palette, axes, fonts and clock.
   Data: window.SB (storyboard_data.js, built by build_data.py). Constants: 57Fe from utilities/nucdata. */
"use strict";
(function () {
const SB = window.SB;
const C = {
  ink: "#1d2330", mute: "#6b7280", faint: "#d9d6cc", grid: "#ece9e1", bg: "#ffffff",
  blue: "#2b6cb0", purple: "#805ad5", red: "#e53e3e", src: "#dd6b20", det: "#2c7a7b",
  sample: "#8b5e3c", data: "#2d3748",
};
const LINE6 = ["#1f4e8c", "#3a7bd5", "#2f9e8f", "#7cb342", "#c77d1a", "#a0522d"];
const FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
// 57Fe Mossbauer transition (python -m nucdata probes Fe): E0 14.413 keV, t1/2 98.3 ns, 2Gamma 0.193 mm/s
const E0_EV = 14413, NEV_PER_MMS = E0_EV * 1e-3 / 2.99792458e8 * 1e9;   // 48.08 neV per mm/s
const GAMMA_NEV = 6.582119569e-16 / (98.3e-9 / Math.LN2) * 1e9;        // 4.64 neV natural FWHM
// alpha-Fe line velocities at 33.0 T (research_kit.sim.spectra / sinrg.mossbauer._C)
const VF = [5.3119, 3.0768, 0.8417], A_EXC = VF[0] - VF[1], B_GND = 2 * VF[2] + A_EXC;
const LW = 0.28;   // mm/s, lab effective linewidth (research_kit.sim.spectra.GAMMA_FWHM)

/* ---------------- minerals: Mars-temperature parameters, Morris et al. 2006 (10.1029/2005JE002584) ---------- */
const MIN = [
  { k: "fe", name: "α-Fe metal", col: "#4a5568", ph: [{ type: "sextet", d: 0, q: 0, B: 33.0, A: 1 }], src: "α-Fe calibration standard, 33.0 T" },
  { k: "hem", name: "hematite", col: "#b7472a", ph: [{ type: "sextet", d: 0.37, q: -0.16, B: 51.7, A: 1 }], src: "Morris 2006a Table 3" },
  { k: "goe", name: "goethite", col: "#b7791f", ph: [{ type: "sextet", d: 0.375, q: -0.175, B: 36.55, A: 1 }], src: "Morris 2006a, Clovis" },
  { k: "mag", name: "magnetite", col: "#1a202c", ph: [{ type: "sextet", d: 0.31, q: 0.06, B: 50.1, A: 1 }, { type: "sextet", d: 0.64, q: 0, B: 46.9, A: 2 }], src: "Morris 2006a Table 3 (tet + oct sites)" },
  { k: "ol", name: "olivine", col: "#38a169", ph: [{ type: "doublet", d: 1.15, q: 2.99, A: 1 }], src: "Morris 2006a doublet average" },
  { k: "px", name: "pyroxene", col: "#2c7a7b", ph: [{ type: "doublet", d: 1.16, q: 2.15, A: 1 }], src: "Morris 2006a doublet average" },
  { k: "jar", name: "jarosite", col: "#d69e2e", ph: [{ type: "doublet", d: 0.36, q: 1.22, A: 1 }], src: "Morris 2006b via the PDS McKittrick fit" },
];

/* ---------------- spectrum math ---------------- */
function lines(p) {
  if (p.type === "doublet") return [[p.d - p.q / 2, 0.5], [p.d + p.q / 2, 0.5]];
  const s = p.B / 33.0, e = (p.q || 0) / 2, d = p.d;
  return [[d - VF[0] * s + e, 3 / 12], [d - VF[1] * s - e, 2 / 12], [d - VF[2] * s - e, 1 / 12],
          [d + VF[2] * s - e, 1 / 12], [d + VF[1] * s - e, 2 / 12], [d + VF[0] * s + e, 3 / 12]];
}
function absorb(v, phases, w = LW) {   // unit-area-per-phase Lorentzian sum
  const g = w / 2; let tot = 0, At = 0;
  for (const p of phases) At += p.A;
  for (const p of phases) for (const [x, a] of lines(p)) tot += (p.A / At) * a * (g / Math.PI) / ((v - x) ** 2 + g * g);
  return tot;
}
function grid(a, b, n) { const o = []; for (let i = 0; i < n; i++) o.push(a + (b - a) * i / (n - 1)); return o; }
function interp(xs, ys, x, out = 1) {
  if (x <= xs[0] || x >= xs[xs.length - 1]) return out;
  let lo = 0, hi = xs.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (xs[m] > x) hi = m; else lo = m; }
  const t = (x - xs[lo]) / (xs[hi] - xs[lo]); return ys[lo] + t * (ys[hi] - ys[lo]);
}
function kernelOf(key) {   // MC detected-photon source angles -> (c = cos theta, q)
  const K = key.startsWith("sb") ? SB.setback[key.slice(2)] : SB.kernels[key]; const c = [], q = [];
  for (let i = 0; i < K.theta.length; i++) if (K.q[i] > 0) { c.push(Math.cos(K.theta[i] * Math.PI / 180)); q.push(K.q[i]); }
  return { c, q, K };
}
function smear(f, ker) { return v => { let s = 0; for (let i = 0; i < ker.c.length; i++) s += ker.q[i] * f(v * ker.c[i]); return s; }; }
function thetaCol(th) {   // blue (0 deg) -> purple (25 deg): the same colour for an angle on every frame
  const t = Math.max(0, Math.min(1, th / 25));
  const a = [0x2b, 0x6c, 0xb0], b = [0x80, 0x5a, 0xd5];
  return `rgb(${a.map((x, i) => Math.round(x + (b[i] - x) * t)).join(",")})`;
}
let seed = 12345;
function rnd() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
function gauss() { let u = 0, v = 0; while (u === 0) u = rnd(); v = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
function poisson(l) {
  if (l > 30) return Math.max(0, Math.round(l + Math.sqrt(l) * gauss()));
  const L = Math.exp(-l); let k = 0, p = 1; do { k++; p *= rnd(); } while (p > L); return k - 1;
}

/* ---------------- drawing helpers ---------------- */
function niceTicks(a, b, n) {
  const st0 = (b - a) / n, mag = 10 ** Math.floor(Math.log10(st0)), f = st0 / mag;
  const st = (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * mag, t = [];
  for (let x = Math.ceil(a / st) * st; x <= b + 1e-9; x += st) t.push(+x.toFixed(10));
  return t;
}
function txt(ctx, s, x, y, o = {}) {
  ctx.font = `${o.w || 400} ${o.size || 12}px ${FONT}`; ctx.fillStyle = o.col || C.ink;
  ctx.textAlign = o.align || "left"; ctx.textBaseline = o.base || "alphabetic";
  if (o.halo) { ctx.lineWidth = 4; ctx.strokeStyle = "rgba(255,255,255,.85)"; ctx.strokeText(s, x, y); }
  ctx.fillText(s, x, y);
}
function arrow(ctx, x0, y0, x1, y1, col, lw = 1.5, head = 7) {
  ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = lw;
  ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
  const a = Math.atan2(y1 - y0, x1 - x0);
  ctx.beginPath(); ctx.moveTo(x1, y1);
  ctx.lineTo(x1 - head * Math.cos(a - 0.4), y1 - head * Math.sin(a - 0.4));
  ctx.lineTo(x1 - head * Math.cos(a + 0.4), y1 - head * Math.sin(a + 0.4)); ctx.fill();
}
class Plot {
  constructor(ctx, x, y, w, h, xr, yr) { Object.assign(this, { ctx, x, y, w, h, xr, yr }); }
  X(v) { return this.x + (v - this.xr[0]) / (this.xr[1] - this.xr[0]) * this.w; }
  Y(v) { return this.y + this.h - (v - this.yr[0]) / (this.yr[1] - this.yr[0]) * this.h; }
  frame(o = {}) {
    const c = this.ctx;
    c.strokeStyle = C.faint; c.lineWidth = 1; c.strokeRect(this.x, this.y, this.w, this.h);
    if (o.zero !== false && this.xr[0] < 0 && this.xr[1] > 0) {
      c.strokeStyle = C.grid; c.beginPath(); c.moveTo(this.X(0), this.y); c.lineTo(this.X(0), this.y + this.h); c.stroke();
    }
    if (o.xlabel !== null) {
      for (const t of niceTicks(this.xr[0], this.xr[1], o.nx || 8)) {
        const X = this.X(t); c.strokeStyle = C.mute; c.beginPath(); c.moveTo(X, this.y + this.h); c.lineTo(X, this.y + this.h + 4); c.stroke();
        txt(c, String(t), X, this.y + this.h + 15, { align: "center", size: 11, col: C.mute });
      }
      txt(c, o.xlabel || "velocity (mm/s)", this.x + this.w / 2, this.y + this.h + 30, { align: "center", size: 11.5, col: C.mute });
    }
    if (o.energy) {   // second x axis: the same Doppler velocity as an energy shift of the 14.4 keV photon
      const e0 = this.xr[0] * NEV_PER_MMS, e1 = this.xr[1] * NEV_PER_MMS;
      for (const t of niceTicks(e0, e1, o.ne || 6)) {
        const X = this.X(t / NEV_PER_MMS); c.strokeStyle = C.mute; c.beginPath(); c.moveTo(X, this.y); c.lineTo(X, this.y - 4); c.stroke();
        txt(c, String(t), X, this.y - 7, { align: "center", size: 10.5, col: C.mute });
      }
      txt(c, "energy shift (neV)", this.x + this.w, this.y - 20, { align: "right", size: 11, col: C.mute });
    }
    if (o.ylabel) {
      c.save(); c.translate(this.x - (o.yticks ? 40 : 12), this.y + this.h / 2); c.rotate(-Math.PI / 2);
      txt(c, o.ylabel, 0, 0, { align: "center", size: 11.5, col: C.mute }); c.restore();
    }
    if (o.yticks) for (const t of niceTicks(this.yr[0], this.yr[1], o.ny || 4)) {
      const Y = this.Y(t); txt(c, o.yfmt ? o.yfmt(t) : String(t), this.x - 5, Y + 4, { align: "right", size: 10.5, col: C.mute });
    }
  }
  clip(fn) { const c = this.ctx; c.save(); c.beginPath(); c.rect(this.x, this.y, this.w, this.h); c.clip(); fn(c); c.restore(); }
  line(xs, ys, col, lw = 1.6, dash) {
    this.clip(c => {
      c.strokeStyle = col; c.lineWidth = lw; c.setLineDash(dash || []); c.beginPath();
      xs.forEach((x, i) => (i ? c.lineTo(this.X(x), this.Y(ys[i])) : c.moveTo(this.X(x), this.Y(ys[i]))));
      c.stroke(); c.setLineDash([]);
    });
  }
  dots(xs, ys, col, r = 1.8) {
    this.clip(c => { c.fillStyle = col; xs.forEach((x, i) => { c.beginPath(); c.arc(this.X(x), this.Y(ys[i]), r, 0, 7); c.fill(); }); });
  }
  vline(x, col, lw = 1.5, dash) {
    const c = this.ctx; c.strokeStyle = col; c.lineWidth = lw; c.setLineDash(dash || []);
    c.beginPath(); c.moveTo(this.X(x), this.y); c.lineTo(this.X(x), this.y + this.h); c.stroke(); c.setLineDash([]);
  }
}
function legend(ctx, x, y, items, maxW = Infinity, up = false) {   // items: [label, colour, 'line'|'dot'|'dash']; wraps past maxW, up: y is the last row
  ctx.font = `400 11.5px ${FONT}`;
  let rows = 1, W0 = 0;
  for (const [lab] of items) { const wd = 34 + ctx.measureText(lab).width; if (W0 && W0 + wd > maxW) { rows++; W0 = 0; } W0 += wd; }
  let X = x; if (up) y -= (rows - 1) * 16;
  for (const [lab, col, kind] of items) {
    ctx.font = `400 11.5px ${FONT}`; const wd0 = 34 + ctx.measureText(lab).width;
    if (X > x && X - x + wd0 > maxW) { X = x; y += 16; }
    ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = 2;
    if (kind === "dot") { ctx.beginPath(); ctx.arc(X + 6, y - 4, 2.6, 0, 7); ctx.fill(); }
    else { ctx.setLineDash(kind === "dash" ? [5, 4] : []); ctx.beginPath(); ctx.moveTo(X, y - 4); ctx.lineTo(X + 16, y - 4); ctx.stroke(); ctx.setLineDash([]); }
    txt(ctx, lab, X + 21, y, { size: 11.5 }); ctx.font = `400 11.5px ${FONT}`;
    X += 34 + ctx.measureText(lab).width;
  }
}
function tag(ctx, s, x, y) {   // "SCHEMATIC" badge for drawings that are not data
  ctx.font = `600 9.5px ${FONT}`; const w = ctx.measureText(s).width + 10;
  ctx.fillStyle = "#f3f0e8"; ctx.fillRect(x, y - 11, w, 15);
  txt(ctx, s, x + 5, y, { size: 9.5, w: 600, col: C.mute });
}

/* ---------------- one clock for every frame ---------------- */
const drawables = [];
function canvas(id, aspect, draw, mobileAspect) {
  const cv = document.getElementById(id);
  const d = { cv, aspect, mobileAspect, draw, vis: false, w: 0, h: 0, ctx: null, t: 0, dirty: true };
  new IntersectionObserver(es => { d.vis = es[0].isIntersecting; }, { rootMargin: "100px" }).observe(cv);
  drawables.push(d); return d;
}
function size(d) {
  const w = d.cv.clientWidth; if (!w) return false;
  const asp = (w < 640 && d.mobileAspect) ? d.mobileAspect : d.aspect;
  const h = Math.round(w * asp), dpr = window.devicePixelRatio || 1;
  if (w !== d.w || h !== d.h) {
    d.cv.style.height = h + "px"; d.cv.width = Math.round(w * dpr); d.cv.height = Math.round(h * dpr);
    d.ctx = d.cv.getContext("2d"); d.ctx.setTransform(dpr, 0, 0, dpr, 0, 0); d.w = w; d.h = h;
  }
  return true;
}
let last = performance.now();
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  for (const d of drawables) {
    if (!(d.vis || d.dirty)) continue;
    if (!size(d)) continue;
    d.t += dt; d.ctx.clearRect(0, 0, d.w, d.h); d.draw(d, dt); d.dirty = false;
  }
  requestAnimationFrame(loop);
}
function seg(id, opts, onPick, init) {   // segmented button group
  const el = document.getElementById(id);
  opts.forEach(([val, lab]) => {
    const b = document.createElement("button"); b.textContent = lab; b.dataset.v = val;
    b.onclick = () => { [...el.children].forEach(x => x.classList.toggle("on", x === b)); onPick(val); };
    if (val === init) b.classList.add("on");
    el.appendChild(b);
  });
}

/* =============== FRAME 3: sweeping the Doppler velocity builds the spectrum =============== */
// A photon-by-photon simulation. Each frame emits a Poisson number of source photons at times spread over the frame;
// each one leaves at the drive velocity of its moment and an angle theta drawn from that sample's Monte Carlo kernel
// (SB.kernels: detected-photon source angles), so the rock sees v cos(theta). It comes back to the detector with
// probability PB (non-resonant scatter) plus PB*eff*shape(v cos theta) (resonant re-emission off the sample's lines),
// and a detected photon is counted in the channel of the drive velocity, as the electronics do. Speed = photons per
// second of animation; the drive keeps the same pace, so more speed means more counts per pass and noise ~ 1/sqrt(N).
(function () {
  if (!document.getElementById("f3")) return;
  const VMAX = 10, NB = 512, SEC = 3;                 // 512 channels across +-10 mm/s; one pass takes 3 s on screen
  const RATE = 30000, NMAX = 60000, PB = 0.5;         // source photons per animation second at 1x; per-frame cap
  const SAMPLES = { fe: [MIN[0], 0.30, "fe_8mm"], hem: [MIN[1], 0.30, "hem"], jar: [MIN[6], 0.22, "jarosite_co57"] };
  const TV = 12, TN = 4801, TDV = 2 * TV / (TN - 1);   // resonance lookup table over +-12 mm/s
  const SHOW = { 1: 14, 10: 40, 100: 90 };            // photons drawn in the head per second (a sample of the real ones)
  const RM3 = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;   // reduced motion: start paused
  let samp = "fe", speed = 1, playing = !RM3, tau = 0, nEmit = 0, nDet = 0, nRes = 0;
  let counts, expo, shape, pbar, eff, cosQ;
  const NQ = 4096;                                    // cos(theta) quantile table: one lookup per photon
  const photons = [];
  const binV = i => -VMAX + (i + 0.5) * 2 * VMAX / NB;
  const binOf = v => Math.min(NB - 1, Math.max(0, Math.floor((v + VMAX) / (2 * VMAX) * NB)));
  function reset() {
    counts = new Float64Array(NB); expo = new Float64Array(NB); tau = 0; nEmit = nDet = nRes = 0; seed = 777; photons.length = 0;
    const [m, e, key] = SAMPLES[samp]; eff = e;
    shape = new Float32Array(TN); let mx = 0;
    for (let k = 0; k < TN; k++) { shape[k] = absorb(-TV + k * TDV, m.ph, LW); mx = Math.max(mx, shape[k]); }
    for (let k = 0; k < TN; k++) shape[k] /= mx;
    const ker = kernelOf(key), K = ker.K, nT = K.theta.length;   // invert the angle histogram once
    const thW = nT > 1 ? K.theta[1] - K.theta[0] : 0.25, cdf = new Float64Array(nT + 1);
    for (let i = 0; i < nT; i++) cdf[i + 1] = cdf[i] + Math.max(0, K.q[i]);
    cosQ = new Float32Array(NQ);
    for (let j = 0, i = 0; j < NQ; j++) {
      const u = (j + 0.5) / NQ * cdf[nT]; while (i < nT - 1 && cdf[i + 1] < u) i++;
      const th = K.theta[i] - thW / 2 + thW * (u - cdf[i]) / Math.max(1e-12, cdf[i + 1] - cdf[i]);
      cosQ[j] = Math.cos(th * Math.PI / 180);
    }
    const f = v => shape[Math.round((v + TV) / TDV)] || 0, g = smear(f, ker);
    pbar = new Float64Array(NB); for (let i = 0; i < NB; i++) pbar[i] = PB * (1 + eff * g(binV(i)));
    d3.dirty = true;
  }
  function expose(p0, p1, mu) {   // spread mu expected emissions over the channels the drive crosses in [p0, p1]
    const cut = Math.floor(p0) + 1;
    if (p1 > cut) { const f = (cut - p0) / (p1 - p0); expose(p0, cut - 1e-9, mu * f); expose(cut, p1, mu * (1 - f)); return; }
    let xa = (vOf(p0) + VMAX) / (2 * VMAX) * NB, xb = (vOf(p1) + VMAX) / (2 * VMAX) * NB;
    if (xa > xb) [xa, xb] = [xb, xa];
    const len = xb - xa;
    if (len <= 0) { expo[binOf(vOf(p0))] += mu; return; }
    for (let c = Math.floor(xa); c <= Math.floor(xb); c++) {
      const o = Math.min(xb, c + 1) - Math.max(xa, c); if (o > 0) expo[Math.min(NB - 1, Math.max(0, c))] += mu * o / len;
    }
  }
  function simPhotons(dt) {   // emit, fly, detect, bin: returns how many source photons this frame simulated
    const dTau = dt / SEC, mu = Math.min(RATE * speed * dt, NMAX), n = poisson(mu);   // slow frame -> capped, not stalled
    let nShow = Math.min(poisson(SHOW[speed] * dt), 60 - photons.length);
    expose(tau, tau + dTau, mu);                        // expected emissions per channel, for the model line
    for (let q = 0; q < n; q++) {
      const v = vOf(tau + rnd() * dTau), ve = v * cosQ[(rnd() * NQ) | 0];   // emission time -> drive velocity; angle
      const pr = PB * eff * shape[((ve + TV) / TDV + 0.5) | 0], u = rnd();
      const fate = u < PB ? 1 : u < PB + pr ? 2 : 0;    // 1 scattered, 2 resonant, 0 not detected
      if (fate) { counts[binOf(v)] += 1; nDet++; if (fate === 2) nRes++; }
      if (nShow > 0 && rnd() < 0.05) { photons.push({ t: 0, fate }); nShow--; }   // draw a few of the real ones
    }
    nEmit += n; tau += dTau; return n;
  }
  seg("f3-samp", [["fe", "α-Fe"], ["hem", "hematite"], ["jar", "jarosite"]], v => { samp = v; reset(); }, "fe");
  seg("f3-speed", [[1, "1×"], [10, "10×"], [100, "100×"]], v => { speed = +v; }, 1);
  if (!playing) document.getElementById("f3-play").textContent = "Play";
  document.getElementById("f3-play").onclick = e => { playing = !playing; e.target.textContent = playing ? "Pause" : "Play"; };
  document.getElementById("f3-reset").onclick = () => reset();
  const vOf = p => { p = ((p % 2) + 2) % 2; return p < 1 ? -VMAX + 2 * VMAX * p : VMAX - 2 * VMAX * (p - 1); };
  const xOf = p => {   // displacement (um) at 25 Hz: a half period is 20 ms; constant acceleration -> parabolas
    p = ((p % 2) + 2) % 2; const T = 0.02;
    if (p < 1) return 1e3 * T * (-VMAX * p + VMAX * p * p);
    const q = p - 1; return 1e3 * T * (VMAX * q - VMAX * q * q);
  };
  const fmt = n => n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + " M" : n >= 1e4 ? Math.round(n / 1e3) + " k" : String(Math.round(n));
  let lastN = 0;
  const d3 = canvas("f3", 0.66, (d, dt) => {
    const { ctx, w, h } = d;
    if (playing && dt > 0) lastN = simPhotons(dt);
    const narrow = w < 500;   // phone: shorter labels, spectrum lower down, its legend and readout below the axis
    const v = vOf(tau), pass = Math.floor(tau) + 1;
    // --- setup schematic (top left)
    const Sx = 10, Sw = 0.44 * w, Sy = 30, Sh = 0.42 * h;
    txt(ctx, narrow ? "Side view" : "Backscatter head (side view)", Sx, 18, { w: 600, size: 13 });
    if (narrow) tag(ctx, "SCHEMATIC", Sx, 38); else tag(ctx, "SCHEMATIC: motion exaggerated", Sx + Sw - 190, 18);
    const axY = Sy + Sh * 0.42, xRest = Sx + Sw * 0.32, amp = Sw * 0.06, xs = xRest + amp * xOf(tau) / 50 * 2;
    ctx.fillStyle = "#e2e8f0"; ctx.fillRect(Sx + 6, axY - 26, Sw * 0.16, 52);
    txt(ctx, "drive", Sx + 6 + Sw * 0.08, axY + 42, { align: "center", size: 11, col: C.mute });
    ctx.strokeStyle = C.mute; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(Sx + 6 + Sw * 0.16, axY); ctx.lineTo(xs - 6, axY); ctx.stroke();
    ctx.fillStyle = C.src; ctx.fillRect(xs - 6, axY - 14, 12, 28);
    txt(ctx, "source", xs, axY - 20, { align: "center", size: 11, col: C.src });
    arrow(ctx, xs, axY + 22, xs + (v / VMAX) * 34, axY + 22, C.red, 2, 6);
    const smX = Sx + Sw * 0.86; ctx.fillStyle = C.sample; ctx.fillRect(smX, Sy + 10, 14, Sh - 20);
    txt(ctx, "sample", smX + 7, Sy + Sh + 4, { align: "center", size: 11, col: C.sample });
    const dX = Sx + Sw * 0.46, dY = axY + Sh * 0.36;
    ctx.fillStyle = C.det; ctx.beginPath(); ctx.ellipse(dX, dY, 9, 16, -0.5, 0, 7); ctx.fill();
    txt(ctx, "detector", dX, dY + 30, { align: "center", size: 11, col: C.det });
    for (let i = photons.length - 1; i >= 0; i--) {   // each dot is one of the simulated photons, with its own fate
      const ph = photons[i]; if (playing) ph.t += dt * 1.6;
      if (ph.t < 0.5) { const k = ph.t / 0.5; ctx.fillStyle = C.src; ctx.beginPath(); ctx.arc(xs + 8 + k * (smX - xs - 8), axY, 2.6, 0, 7); ctx.fill(); }
      else if (ph.fate && ph.t < 1) { const k = (ph.t - 0.5) / 0.5; ctx.fillStyle = ph.fate === 2 ? C.purple : "#a0aec0"; ctx.beginPath(); ctx.arc(smX + k * (dX - smX), axY + k * (dY - axY), ph.fate === 2 ? 3.2 : 2.4, 0, 7); ctx.fill(); }
      else if (ph.fate === 2 && ph.t < 1.15) { ctx.fillStyle = "rgba(128,90,213,.35)"; ctx.beginPath(); ctx.arc(dX, dY, 22, 0, 7); ctx.fill(); }
      else if (ph.t > 1.15 || (!ph.fate && ph.t > 0.5) || (ph.fate === 1 && ph.t > 1)) photons.splice(i, 1);
    }
    txt(ctx, narrow ? "Orange: source · Purple: resonant · Grey: scattered" : "Orange: source photons · Purple: resonant · Grey: scattered", Sx + 4, Sy + Sh + 22, { size: 10.5, col: C.mute });
    // --- displacement and velocity vs time (top right)
    const P = new Plot(ctx, (narrow ? 0.58 : 0.55) * w, 40, (narrow ? 0.30 : 0.38) * w, 0.40 * h - 30, [0, 2], [-VMAX * 1.1, VMAX * 1.1]);
    txt(ctx, narrow ? "Drive motion" : "Drive motion over one cycle", P.x, 18, { w: 600, size: 13 });
    const ts = grid(0, 2, 300);
    P.frame({ xlabel: narrow ? "time (half-periods)" : "time (half-periods of the drive)", nx: 4, zero: false, yticks: true, ylabel: narrow ? undefined : "velocity (mm/s)" });   // phone: the sample bar sits where the label would; the legend names the curve
    P.line([0, 2], [0, 0], C.grid, 1);
    P.line(ts, ts.map(vOf), C.red, 2);
    P.line(ts, ts.map(t => xOf(t) / 50 * VMAX), C.ink, 1.6, [5, 4]);
    const tp = ((tau % 2) + 2) % 2;
    P.vline(tp, "rgba(229,62,62,.35)", 1);
    P.dots([tp], [v], C.red, 5); P.dots([tp], [xOf(tau) / 50 * VMAX], C.ink, 4);
    for (const t of [-50, 0, 50]) txt(ctx, String(t), P.x + P.w + 5, P.Y(t / 50 * VMAX) + 4, { size: 10.5, col: C.mute });
    ctx.save(); ctx.translate(P.x + P.w + 34, P.y + P.h / 2); ctx.rotate(Math.PI / 2); txt(ctx, narrow ? "x (µm)" : "displacement (µm)", 0, 0, { align: "center", size: 11.5, col: C.mute }); ctx.restore();
    legend(ctx, P.x + 6, P.y + 14, [["velocity", C.red, "line"], ["displacement", C.ink, "dash"]], P.w - 6);
    // --- spectrum being built (bottom): dots = simulated counts, line = their expectation
    let yMax = 1, yMin = Infinity, tot = 0, nb = 0, eMax = 0;
    for (let i = 0; i < NB; i++) eMax = Math.max(eMax, expo[i]);
    for (let i = 0; i < NB; i++) if (counts[i] > 0) {   // scale the axis on channels at least half as exposed as the most
      tot += counts[i]; nb++;
      if (expo[i] >= 0.5 * eMax) { yMax = Math.max(yMax, counts[i]); yMin = Math.min(yMin, counts[i]); }
    }
    if (yMin === Infinity) yMin = 0;
    const pad = Math.max(0.06 * (yMax - yMin), 3 * Math.sqrt(yMax));
    const S = new Plot(ctx, 60, (narrow ? 0.62 : 0.58) * h, w - 80, (narrow ? 0.22 : 0.31) * h, [-VMAX, VMAX], [Math.max(0, yMin - pad), yMax + pad]);
    S.frame({ energy: true, yticks: true, ylabel: "counts per channel", xlabel: "source velocity (mm/s)", ny: 3 });
    const xm = [], ym = [];
    for (let i = 0; i < NB; i++) if (expo[i] > 0) { xm.push(binV(i)); ym.push(expo[i] * pbar[i]); }
    if (xm.length > 1) S.line(xm, ym, "rgba(128,90,213,.75)", 1.2);
    const r = Math.max(0.8, Math.min(2, 0.8 * S.w / NB));
    S.clip(c => { c.fillStyle = C.data; for (let i = 0; i < NB; i++) if (counts[i] > 0) { c.beginPath(); c.arc(S.X(binV(i)), S.Y(counts[i]), r, 0, 7); c.fill(); } });
    S.vline(v, C.red, 2);
    txt(ctx, `pass ${pass}`, S.x + 6, S.y + 16, { w: 600, size: 13, col: C.red });
    const mean = nb ? tot / nb : 0;
    const stat = `${fmt(nEmit)} photons · ${fmt(lastN)} this frame` + (mean > 0 ? ` · noise ±${(100 / Math.sqrt(mean)).toFixed(mean > 400 ? 1 : 0)} %` : "");
    const vs = `v = ${v >= 0 ? "+" : ""}${v.toFixed(2)} mm/s`, es = `  ·  ΔE = ${(v * NEV_PER_MMS).toFixed(0)} neV`;
    ctx.font = `400 12px ${FONT}`; const wv = ctx.measureText(vs).width, we = ctx.measureText(es).width;
    ctx.font = `400 11px ${FONT}`; const ws = ctx.measureText(stat).width, room = S.w - 70 - 18;
    const fitE = wv + we + ws < room, fitS = wv + ws < room;   // drop ΔE first, then move the readout down a row
    txt(ctx, vs + (fitE || (!fitS && !narrow && wv + we < room) ? es : ""), S.x + 70, S.y + 16, { size: 12, col: C.ink });
    if (narrow) txt(ctx, stat, S.x - 50, S.y + S.h + 64, { size: 11, col: C.mute });
    else txt(ctx, stat, S.x + S.w - 6, fitS ? S.y + 16 : S.y + 32, { align: "right", size: 11, col: C.mute });
    legend(ctx, narrow ? S.x - 50 : S.x, narrow ? S.y + S.h + 48 : S.y - 22, [["simulated counts", C.data, "dot"], ["expected", "rgba(128,90,213,.75)", "line"]]);
    d.cv._sim = { NB, counts, expo, pbar, speed, get nEmit() { return nEmit; }, get nDet() { return nDet; }, get nRes() { return nRes; }, get tau() { return tau; }, lastN };
  }, 1.45);
  reset();
})();

/* =============== FRAME 4: fingerprints on Mars (NASA PDS MER data) =============== */
(function () {
  if (!document.getElementById("f4")) return;
  const keys = Object.keys(SB.mars);
  const hl = { olivine: "olivine", pyroxene: "pyroxene", hematite: "hematite", goethite: "goethite" };
  const colOf = n => (MIN.find(m => n.toLowerCase().includes(m.name)) || { col: C.mute }).col;
  canvas("f4", 0.62, (d) => {
    const { ctx, w, h } = d, narrow = w < 640;
    keys.forEach((k, i) => {
      const M = SB.mars[k], F = M.fit;
      const cx = narrow ? 0 : (i % 2), cy = narrow ? i : Math.floor(i / 2), nr = narrow ? 4 : 2, nc = narrow ? 1 : 2;
      const pw = w / nc, ph = h / nr;
      const ymax = Math.max(...M.y), ymin = Math.min(...M.y);
      const P = new Plot(ctx, cx * pw + 48, cy * ph + 50, pw - 64, ph - 98, [-11, 11], [ymin - 0.1 * (ymax - ymin), ymax + 0.12 * (ymax - ymin)]);
      P.frame({ energy: cy === 0 && !narrow, xlabel: cy === nr - 1 ? undefined : null, yticks: true, ny: 3, yfmt: t => (t * 100).toFixed(0) + "%", ylabel: cx === 0 ? "resonant counts above baseline" : undefined });
      const ci = M.phases.findIndex(p => p.name.toLowerCase().includes(hl[M.highlight]));
      M.phases.forEach((p, j) => { if (j !== ci) P.line(F.vg, F.comps[j], "#b8b4a8", 1); });
      if (ci >= 0) {
        P.clip(c => {
          c.fillStyle = colOf(M.highlight) + "55"; c.beginPath(); c.moveTo(P.X(F.vg[0]), P.Y(F.b0));
          F.vg.forEach((x, j) => c.lineTo(P.X(x), P.Y(F.comps[ci][j]))); c.lineTo(P.X(F.vg[F.vg.length - 1]), P.Y(F.b0)); c.fill();
        });
      }
      P.dots(M.v, M.y, C.data, 1.7);
      P.line(F.vg, F.total, C.ink, 1.4);
      txt(ctx, narrow ? M.label.replace(/ \(.*\)/, "") : M.label, P.x, P.y - (cy === 0 && !narrow ? 26 : 8), { w: 600, size: 12.5 });
      txt(ctx, M.highlight, P.x + 8, P.y + 16, { w: 700, size: 13, col: colOf(M.highlight) });
      txt(ctx, `${M.hours} h · ${M.T} K`, P.x + P.w - 6, P.y + 16, { align: "right", size: 10.5, col: C.mute });
    });
  }, 2.2);
})();

/* =============== FRAME 5: cosine smearing, source 30 mm back (blue) vs 8 mm back (purple) =============== */
(function () {
  if (!document.getElementById("f5")) return;
  let th = 12, sb = "8", zoom = "outer", pos = 8;
  const SBK = SB.setback, COL = { "30": C.blue, "8": C.purple };
  const sl = document.getElementById("f5-th"); sl.oninput = () => { th = +sl.value; };
  seg("f5-sb", [["30", "source 30 mm back"], ["8", "source 8 mm back"]], v => { sb = v; }, "8");
  seg("f5-zoom", [["full", "full spectrum"], ["outer", "zoom: outer line"]], v => { zoom = v; }, "outer");
  const T = SB.transmission && SB.transmission.fe_260508;
  const FE = (() => { const g = grid(-12, 12, 2400), a = g.map(v => absorb(v, MIN[0].ph)), mx = Math.max(...a); return { v: g, y: a.map(x => 1 - 0.22 * x / mx) }; })();
  const REF = T || FE, f = v => interp(REF.v, REF.y, v, 1);
  const ker = k => { const K = SBK[k]; const c = [], q = []; K.theta.forEach((t, i) => { if (K.q[i] > 0) { c.push(Math.cos(t * Math.PI / 180)); q.push(K.q[i]); } }); return { c, q, K }; };
  const xs = grid(-11, 11, 1100), SM = {};
  for (const k of ["30", "8"]) { const g = smear(f, ker(k)); SM[k] = xs.map(g); }
  canvas("f5", 0.52, (d, dt) => {
    const { ctx, w, h } = d;
    pos += (+sb - pos) * (1 - Math.exp(-dt * 4));
    // --- geometry (left): the source slides along the drive axis behind a fixed aperture
    const Lw = 0.44 * w;
    txt(ctx, "Velocity along the photon path is v cos θ", 10, 18, { w: 600, size: 13 });
    tag(ctx, "SCHEMATIC", w < 900 ? 10 : Lw - 80, w < 900 ? 38 : 18);
    // to scale vertically too: 8 mm source, 8 mm opening (SB.setback.geometry), so the widest ray drawn,
    // source edge to opposite opening edge, is the widest angle the MC detects (14.9 deg at 30 mm, 45 deg at 8 mm)
    const G = SBK.geometry || { source_d_mm: 8, aperture_d_mm: 8 };
    const sy = 0.46 * h, smX = Lw - 24, apX = 10 + 0.62 * (smX - 10), mmPx = (apX - 40) / 32;
    const apR = G.aperture_d_mm / 2 * mmPx, sR = G.source_d_mm / 2 * mmPx, sx = apX - pos * mmPx, L = 0.40 * h;
    ctx.setLineDash([6, 4]); ctx.strokeStyle = C.mute; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(apX - 32 * mmPx - 20, sy); ctx.lineTo(smX, sy); ctx.stroke(); ctx.setLineDash([]);
    for (const k of ["30", "8"]) {   // where each setback puts the source
      const gx = apX - +k * mmPx; ctx.strokeStyle = COL[k]; ctx.globalAlpha = 0.45; ctx.lineWidth = 1; ctx.strokeRect(gx - 8, sy - sR, 10, 2 * sR); ctx.globalAlpha = 1;
      txt(ctx, `${k} mm back`, gx - 3, sy + sR + 16, { align: "center", size: 10.5, col: COL[k] });
    }
    for (const s0 of [-1, 0, 1]) for (const s1 of [-1, -0.5, 0, 0.5, 1]) {   // rays that clear the opening
      const y0 = sy + s0 * sR, y1 = sy + s1 * apR, m = (y1 - y0) / (apX - sx);
      ctx.strokeStyle = thetaCol(Math.abs(Math.atan(m)) * 180 / Math.PI); ctx.globalAlpha = 0.55; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(sx + 2, y0); ctx.lineTo(smX, y0 + m * (smX - sx)); ctx.stroke(); ctx.globalAlpha = 1;
    }
    ctx.fillStyle = "#4a5568"; ctx.fillRect(apX - 3, sy - L, 6, L - apR); ctx.fillRect(apX - 3, sy + apR, 6, L - apR);
    txt(ctx, "aperture", apX, sy + L + 14, { align: "center", size: 10.5, col: C.mute });
    txt(ctx, "drive axis", smX - 4, sy + 14, { align: "right", size: 10.5, col: C.mute, halo: true });
    ctx.fillStyle = "#e2e8f0"; ctx.fillRect(sx - 30, sy - sR - 6, 22, 2 * sR + 12);
    ctx.fillStyle = C.src; ctx.fillRect(sx - 8, sy - sR, 10, 2 * sR);
    ctx.fillStyle = C.sample; ctx.fillRect(smX, sy - L, 12, 2 * L);
    txt(ctx, "sample", smX + 6, sy + L + 14, { align: "center", size: 10.5, col: C.sample });
    // the selected photon leaves the source edge that gives it the best chance through the opening
    const r = th * Math.PI / 180, y0 = sy + sR, yAp = y0 - Math.tan(r) * (apX - sx), open = yAp >= sy - apR;
    const xEnd = open ? smX : apX - 3, ey = y0 - Math.tan(r) * (xEnd - sx);
    ctx.strokeStyle = C.red; ctx.lineWidth = 2.4; ctx.beginPath(); ctx.moveTo(sx + 2, y0); ctx.lineTo(xEnd, ey); ctx.stroke();
    if (!open) { ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(xEnd - 5, ey - 5); ctx.lineTo(xEnd + 5, ey + 5); ctx.moveTo(xEnd + 5, ey - 5); ctx.lineTo(xEnd - 5, ey + 5); ctx.stroke(); }
    ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(sx + 2, y0, 46, -r, 0); ctx.stroke();
    txt(ctx, open ? `θ = ${th}°` : `θ = ${th}°, stopped`, sx + 52, y0 + 16, { size: 12, w: 600, col: C.red, halo: true });
    const by = sy + 0.30 * h, V = 0.22 * Lw;
    arrow(ctx, 20, by, 20 + V, by, C.ink, 2.2); txt(ctx, "v (drive)", 26 + V, by + 4, { size: 11.5, halo: true });
    arrow(ctx, 20, by, 20 + V * Math.cos(r) * Math.cos(r), by - V * Math.cos(r) * Math.sin(r), C.red, 2.2);   // projection of v onto the path
    txt(ctx, `v cos θ = ${Math.cos(r).toFixed(3)} v`, 26 + V, by - Math.max(16, V * Math.cos(r) * Math.sin(r)), { size: 11.5, col: C.red, halo: true });
    txt(ctx, `a line at v₀ is reached at v₀ / cos θ, ${(100 / Math.cos(r) - 100).toFixed(1)}% further out`, 10, h - 10, { size: 11.5 });
    // --- MC angle distributions (top right)
    const qmax = Math.max(...SBK["30"].q, ...SBK["8"].q);
    const H = new Plot(ctx, 0.53 * w, 46, 0.44 * w, 0.24 * h, [0, 45], [0, qmax * 1.12]);
    txt(ctx, "Angles of detected photons", H.x, 18, { w: 600, size: 13 });
    H.frame({ xlabel: "θ, angle from the drive axis (deg)", ylabel: "share", nx: 9, zero: false });
    for (const k of ["30", "8"]) {
      const K = SBK[k]; H.clip(c => {
        c.fillStyle = COL[k] + (k === sb ? "55" : "22"); c.strokeStyle = COL[k]; c.lineWidth = k === sb ? 1.8 : 1;
        c.beginPath(); c.moveTo(H.X(0), H.Y(0)); K.theta.forEach((t, i) => c.lineTo(H.X(t), H.Y(K.q[i]))); c.lineTo(H.X(K.theta[K.theta.length - 1]), H.Y(0)); c.closePath(); c.fill(); c.stroke();
      });
    }
    H.vline(th, C.red, 1.5);
    const e = SBK["8"].eff / SBK["30"].eff;
    ctx.font = `400 11.5px ${FONT}`;
    txt(ctx, `30 mm back: mean θ ${SBK["30"].theta_mean}°`, H.x + H.w - 6, H.y + 16, { align: "right", size: 11.5, col: C.blue });
    txt(ctx, `8 mm back: mean θ ${SBK["8"].theta_mean}°, ${e.toFixed(1)}× the counts`, H.x + H.w - 6, H.y + 32, { align: "right", size: 11.5, col: C.purple });
    // --- the alpha-Fe spectrum through each kernel (bottom right)
    const xr = zoom === "full" ? [-7, 7] : [4.4, 6.9];
    const yv = REF.y.filter((_, i) => REF.v[i] > xr[0] && REF.v[i] < xr[1]);
    const Q = new Plot(ctx, 0.53 * w, 0.47 * h, 0.44 * w, 0.40 * h, xr, [Math.min(...yv) - 0.02, 1.02]);
    Q.frame({ nx: zoom === "full" ? 7 : 5, xlabel: "source velocity (mm/s)", ylabel: "transmission" });
    if (T) Q.dots(T.v, T.y, C.data, zoom === "full" ? 1.5 : 2.4); else Q.line(REF.v, REF.y, "#8a8f87", 2.2);
    Q.line(xs, SM["30"], C.blue, sb === "30" ? 2.6 : 1.6);
    Q.line(xs, SM["8"], C.purple, sb === "8" ? 2.6 : 1.6);
    const nw = w < 760;   // the canvas never gets narrower than 640 px (site.css min-width), so shorten the key instead of wrapping it
    legend(ctx, nw ? 0.46 * w : 0.48 * w, Q.y + Q.h + 44, [T ? ["α-Fe in transmission (measured)", C.data, "dot"] : [nw ? "unbroadened" : "α-Fe unbroadened", "#8a8f87", "line"], [nw ? "30 mm" : "30 mm back", C.blue, "line"], [nw ? "8 mm" : "8 mm back", C.purple, "line"]]);
  }, 1.4);
})();

requestAnimationFrame(loop);
})();

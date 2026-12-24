/* Figures for entropy.html. Needs md.js (linePlot). Each figure is a function of its root
 * element, wired by data-hea="<name>".
 *
 * Teaching models are tagged "model" on the page. The data figures (hea-cp.json, the entropy
 * budget) are the published values of Hunady, Elmasri & Fultz, Acta Mater. 321, 122808 (2026).
 */
(function () {
  'use strict';
  var SAGE = '#8FA095', GOLD = '#D9B26F', BLUE = '#7FA7C9', ROSE = '#C98A7F', LILAC = '#A99BC9',
      INK = 'rgba(242,243,240,0.55)', RULE = 'rgba(242,243,240,0.14)', WHITE = '#F2F3F0';
  var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  function $(r, s) { return r.querySelector(s); }
  function ctx2d(cv) {
    var dpr = Math.min(window.devicePixelRatio || 1, 2), w = cv.clientWidth, h = cv.clientHeight;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    }
    var c = cv.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, w, h);
    c.font = '10px "IBM Plex Mono", monospace';
    return { c: c, w: w, h: h };
  }
  function onResize(f) { var t; window.addEventListener('resize', function () { clearTimeout(t); t = setTimeout(f, 80); }); }

  /* ---------------------------------------------------------- the assumption ---
   * G = H - TS for two competing states, per atom, in meV.
   *   random solid solution: H = dH (enthalpy penalty), S = kB ln n + dSvib
   *   ordered compound:      H = 0,                       S = 0  (reference)
   * Crossover T* = dH / S_ss. The vibrational slider is a difference between the two states,
   * the size measured in the paper (tenths of kB/atom). */
  function gibbs(root) {
    var cv = $(root, 'canvas.hea-g'), n = $(root, '.hea-n'), dh = $(root, '.hea-dh'),
        sv = $(root, '.hea-svib'), out = $(root, '.fig-out');
    var KB = 0.08617;                         // meV/K
    function draw() {
      var k = +n.value, dH = +dh.value, dSv = +sv.value;
      var Sss = Math.log(k) + dSv;            // kB/atom, relative to the ordered state
      var TMAX = 2000, Ts = [], Gss = [], Gord = [];
      for (var T = 0; T <= TMAX; T += 20) { Ts.push(T); Gss.push(dH - T * KB * Sss); Gord.push(0); }
      var Tx = Sss > 0 ? dH / (KB * Sss) : Infinity;
      var lo = Math.min(-150, Gss[Gss.length - 1] - 10), hi = Math.max(dH + 20, 60);
      linePlot(cv, [
        { x: Ts, y: Gord, color: ROSE, width: 1.8 },
        { x: Ts, y: Gss, color: SAGE, width: 2 }
      ], { xmin: 0, xmax: TMAX, ymin: lo, ymax: hi, xticks: [0, 500, 1000, 1500, 2000],
           yticks: [Math.round(lo), 0, Math.round(dH)], xlabel: 'temperature (K)', ylabel: 'G  (meV / atom)',
           marks: Tx < TMAX ? [{ x: Tx, label: 'solid solution wins above ' + Math.round(Tx) + ' K', color: GOLD }] : [] });
      out.textContent = 'Entropy difference for the solid solution ' + Sss.toFixed(2) + ' kB/atom  (' +
        Math.log(k).toFixed(2) + ' mixing ' + (dSv >= 0 ? '+ ' : '− ') + Math.abs(dSv).toFixed(2) + ' vibrational)  ·  ' +
        (Tx < TMAX ? 'crossover ' + Math.round(Tx) + ' K' : 'no crossover below 2000 K');
    }
    [n, dh, sv].forEach(function (el) { el.addEventListener('input', draw); });
    onResize(draw); draw();
  }

  /* ------------------------------------------------------------ the budget ---
   * Published Table 2(b) of the paper, 385 K, kB/atom: the entropy change on adding Al,
   * split into ideal mixing, measured, and ordering or segregation. */
  var DELTA = [   // Table 2(b): adding Al
    { a: 'CoCrFeNi → AlCoCrFeNi', cfgI: 0.22, meas: -0.38, cfgE: -0.08 },
    { a: 'CoCrFeMnNi → Al1.25CoCrFeMnNi', cfgI: 0.18, meas: -0.44, cfgE: -0.18 },
    { a: 'NbTa0.5TiZr → Al0.3NbTa0.5TiZr', cfgI: 0.16, meas: -0.34, cfgE: 0.17 }
  ];
  // Unicode subscript digits for alloy formulas drawn on canvas (Al1.25 -> Al₁.₂₅)
  var SUBD = '₀₁₂₃₄₅₆₇₈₉';
  function sub(s) { return s.replace(/\d/g, function (d) { return SUBD[+d]; }); }
  function budget(root) {
    var cv2 = $(root, 'canvas.hea-delta');
    function drawDelta() {
      var g = ctx2d(cv2), c = g.c, L = 12, R = 12, T = 22, B = 46;
      var groups = DELTA.length, gw = (g.w - L - R) / groups;
      var Y = function (v) { return T + (0.3 - v) / 0.95 * (g.h - T - B); };
      c.strokeStyle = 'rgba(242,243,240,0.35)'; c.beginPath(); c.moveTo(L, Y(0)); c.lineTo(g.w - R, Y(0)); c.stroke();
      // value labels are drawn after all bars, on a patch of the figure background: at phone
      // width a label is wider than the bar spacing and would otherwise be hidden by the next bar
      var labs = [], bg = getComputedStyle(cv2.parentElement).backgroundColor || '#151714';
      DELTA.forEach(function (d, i) {
        var x0 = L + i * gw, bars = [
          { v: d.cfgI, col: BLUE, lab: 'mixing, ideal' },
          { v: d.meas, col: SAGE, lab: 'measured' },
          { v: d.cfgE - d.cfgI, col: LILAC, lab: 'ordering or segregation' },
          { v: d.meas + d.cfgE, col: GOLD, lab: 'net' }
        ], bw = gw / 5.2;
        bars.forEach(function (b, j) {
          var x = x0 + bw * (0.5 + j * 1.15);
          c.fillStyle = b.col; c.fillRect(x, Math.min(Y(0), Y(b.v)), bw, Math.abs(Y(b.v) - Y(0)));
          labs.push([(b.v > 0 ? '+' : '') + b.v.toFixed(2), x + bw / 2, b.v >= 0 ? Y(b.v) - 4 : Y(b.v) + 11]);
        });
        c.fillStyle = WHITE; c.textAlign = 'center';
        var parts = d.a.split(' → ');
        c.fillText('+ Al', x0 + gw / 2, g.h - B + 16);
        c.fillStyle = INK; c.fillText(sub(parts[0]), x0 + gw / 2, g.h - B + 30);
      });
      c.textAlign = 'center';
      labs.forEach(function (l) {
        var tw = c.measureText(l[0]).width;
        c.fillStyle = bg; c.fillRect(l[1] - tw / 2 - 1, l[2] - 9, tw + 2, 12);
        c.fillStyle = INK; c.fillText(l[0], l[1], l[2]);
      });
      c.fillStyle = INK; c.textAlign = 'left'; c.fillText('change on adding Al  (kB / atom)', L, 12);
    }
    onResize(drawDelta); drawDelta();
  }

  /* ---------------------------------------------------------- measured Cp ---
   * hea-cp.json: measured points (dots). Cp/T and S share the temperature axis (a plain Cp
   * panel is drawn only if the page has a canvas.hea-cp);
   * the slider marks a temperature and reads S(T) for each alloy in the family. */
  var FAM = {
    cantor: { title: 'CoCrFeNi + Al', cols: [BLUE, SAGE, GOLD] },
    cantor5: { title: 'CoCrFeMnNi + Al', cols: [BLUE, GOLD] },
    refractory: { title: 'NbTa0.5TiZr + Al', cols: [BLUE, SAGE, GOLD] }
  };
  var CP = null, cpWaiters = [];
  function withCp(f) {
    if (CP) return f(CP);
    cpWaiters.push(f);
    if (cpWaiters.length > 1) return;
    fetch($(document, '[data-hea-src]').dataset.heaSrc).then(function (r) { return r.json(); })
      .then(function (j) { CP = j; cpWaiters.forEach(function (w) { w(j); }); });
  }
  function interp(xs, ys, x) {
    if (x <= xs[0]) return ys[0];
    for (var i = 1; i < xs.length; i++) if (xs[i] >= x) {
      var t = (x - xs[i - 1]) / (xs[i] - xs[i - 1]); return ys[i - 1] + t * (ys[i] - ys[i - 1]);
    }
    return ys[ys.length - 1];
  }
  /* Small multiples: one Cp/T panel per family, the Al-free alloy (blue) against the alloy with
   * the most Al (gold). The area between the two curves up to 385 K is the change in measured
   * entropy, shaded and labelled with the published Table 2 value. */
  var DS385 = { cantor: ['CCFN1', 'ACCFN1', -0.38], cantor5: ['CCFMN1', 'A1p25CCFMN1', -0.44],
                refractory: ['NTTZ1', 'Ap3NTTZ1', -0.34] };
  function cppair(root) {
    var cvs = root.querySelectorAll('canvas.hea-cpt[data-fam]');
    withCp(function (J) {
      function byId(id) { return J.samples.filter(function (s) { return s.id === id; })[0]; }
      function draw() {
        cvs.forEach(function (cv) {
          var f = cv.dataset.fam, d = DS385[f], a = byId(d[0]), b = byId(d[1]), ymax = f === 'refractory' ? 32 : 24;
          var ct = function (s) { return s.Cp.map(function (v, k) { return 1000 * v / s.T[k]; }); };
          var ya = ct(a), yb = ct(b);
          var ax = linePlot(cv, [{ x: a.T, y: ya, color: BLUE, dots: true, r: 1.7 }, { x: b.T, y: yb, color: GOLD, dots: true, r: 1.7 }],
            { xmin: 0, xmax: 400, ymin: 0, ymax: ymax, xticks: [0, 100, 200, 300, 400],
              yticks: [0, 10, 20, 30].filter(function (v) { return v <= ymax; }),
              xlabel: 'temperature (K)', ylabel: 'Cp/T  (10⁻³ kB/atom/K)' });
          var c = cv.getContext('2d'), top = [], bot = [];
          a.T.forEach(function (t, k) { if (t <= 385) { top.push([ax.X(t), ax.Y(ya[k])]); bot.push([ax.X(t), ax.Y(interp(b.T, yb, t))]); } });
          // close the shading at 385 K itself (the data jump from ~300 K to ~390 K)
          top.push([ax.X(385), ax.Y(interp(a.T, ya, 385))]); bot.push([ax.X(385), ax.Y(interp(b.T, yb, 385))]);
          c.fillStyle = 'rgba(169,155,201,0.32)'; c.beginPath();
          top.forEach(function (p, i) { if (i) c.lineTo(p[0], p[1]); else c.moveTo(p[0], p[1]); });
          for (var i = bot.length - 1; i >= 0; i--) c.lineTo(bot[i][0], bot[i][1]);
          c.fill();
          c.font = '10px "IBM Plex Mono", monospace'; c.textAlign = 'right';
          c.fillStyle = WHITE; c.fillText(FAM[f].title.replace('0.5', '₀.₅'), ax.X(395), ax.Y(ymax) + 10);
          c.fillStyle = LILAC; c.fillText('ΔS(385 K) = ' + d[2].toFixed(2) + ' kB', ax.X(395), ax.Y(ymax) + 24);
          c.fillStyle = BLUE; c.fillText(sub(a.label), ax.X(395), ax.Y(ymax * 0.18) + 0);
          c.fillStyle = GOLD; c.fillText(sub(b.label), ax.X(395), ax.Y(ymax * 0.18) + 13);
        });
      }
      onResize(draw); draw();
    });
  }
  /* ---------------------------------------------------- simulated Cp ---
   * hea-sim.json (written by tools/hea_phonons.py): phonon S(T) from the MACE medium-omat-0
   * force field (the model name recorded in hea-sim.json) with phonopy, drawn as a line against
   * the measured entropy as dots. Side by side: one S(T) panel per alloy named in data-id,
   * with the 385 K gap read out on the panel. */
  function simpair(root) {
    var cvs = root.querySelectorAll('canvas.hea-dos[data-id]');
    withCp(function (J) {
      fetch(root.dataset.sim).then(function (r) { return r.json(); }).then(function (S) {
        function draw() {
          cvs.forEach(function (cv) {
            var id = cv.dataset.id, a = S.alloys.filter(function (x) { return x.id === id; })[0],
                m = J.samples.filter(function (s) { return s.id === id; })[0];
            var T = [], St = []; a.T.forEach(function (t, k) { if (t <= 400) { T.push(t); St.push(a.S[k]); } });
            var ax = linePlot(cv, [{ x: T, y: St, color: GOLD, width: 1.8 }, { x: m.T, y: m.S, color: SAGE, dots: true, r: 1.8 }],
              { xmin: 0, xmax: 400, ymin: 0, ymax: 6, xticks: [0, 100, 200, 300, 400], yticks: [0, 2, 4, 6],
                xlabel: 'temperature (K)', ylabel: 'S  (kB/atom)' });
            var ds = interp(m.T, m.S, 385) - interp(T, St, 385), c = cv.getContext('2d');
            c.font = '10px "IBM Plex Mono", monospace'; c.textAlign = 'left';
            c.fillStyle = WHITE; c.fillText(sub(a.label), ax.X(12), ax.Y(5.6));
            c.fillStyle = INK; c.fillText('measured − calculated at 385 K: ' + (ds >= 0 ? '+' : '−') + Math.abs(ds).toFixed(2) + ' kB', ax.X(12), ax.Y(5.6) + 14);
          });
        }
        onResize(draw); draw();
      });
    });
  }
  /* ------------------------------------------------------------------ XRD ---
   * hea-xrd.json: the eight Cu K-alpha patterns, each scaled to its strongest peak and
   * stacked. The dashed line is where the B2 {100} superlattice peak falls for a = 2.88 A. */
  function xrd(root) {
    // one canvas per family (data-fam), side by side; an older single canvas + select still works
    var cvs = root.querySelectorAll('canvas.hea-xrd'), fam = $(root, '.hea-fam');
    fetch(root.dataset.src).then(function (r) { return r.json(); }).then(function (J) {
      var GROUP = { cantor: ['CCFN1', 'Ap2CCFN2', 'ACCFN1', 'CCFMN1', 'A1p25CCFMN1'],
                    refractory: ['NTTZ1', 'Ap2NTTZ1', 'Ap3NTTZ1'] };
      function drawAll() { cvs.forEach(function (cv) { drawOne(cv, cv.dataset.fam || fam.value); }); }
      function drawOne(cv, fv) {
        var ids = GROUP[fv], P = J.patterns.filter(function (p) { return ids.indexOf(p.id) >= 0; });
        var ser = P.map(function (p, i) {
          var off = (P.length - 1 - i) * 1.05, col = p.structure === 'B2' ? GOLD : (p.structure === 'BCC' ? SAGE : BLUE);
          return { x: p.tt, y: p.I.map(function (v) { return v + off; }), color: col, dots: true, r: 0.9 };
        });
        var b2 = 2 * Math.asin(1.5418 / (2 * 2.88)) * 180 / Math.PI;
        var ax = linePlot(cv, ser, { xmin: 20, xmax: 90, ymin: 0, ymax: P.length * 1.05 + 0.1,
          xticks: [20, 30, 40, 50, 60, 70, 80, 90], yticks: [], xlabel: '2θ  (degrees, Cu Kα)', ylabel: 'intensity, offset',
          // refractory: where a B2 {100} peak would fall (2θ ≈ 26°, the paper); none is seen
          marks: fv === 'cantor' ? [{ x: b2, label: 'B2 {100}', color: GOLD }] : [{ x: 26, label: 'no B2 {100}', color: 'rgba(242,243,240,0.4)' }] });
        var c = cv.getContext('2d'); c.font = '10px "IBM Plex Mono", monospace'; c.textAlign = 'right';
        P.forEach(function (p, i) {
          var off = (P.length - 1 - i) * 1.05;
          c.fillStyle = ser[i].color; c.fillText(sub(p.label) + '  ' + p.structure, ax.X(75.5), ax.Y(off + 0.62));
        });
      }
      if (fam) fam.addEventListener('change', drawAll); onResize(drawAll); drawAll();
    });
  }

  /* ------------------------------------------------- four kinds of entropy ---
   * A stacked bar of the four kinds for CoCrFeMnNi at 385 K: ideal configurational kB ln 5,
   * electronic from DFT (paper Table 2), and vibrational + magnetic = measured 4.71 minus electronic. */
  function kinds(root) {
    var bar = $(root, 'canvas.hea-kindbar');
    function drawBar() {
      var g = ctx2d(bar), c = g.c, L = 8, R = 8, y0 = 22, h = 22;
      var narrow = g.w < 560;                         // phone width: short labels fit inside the bars
      var parts = [{ v: 4.71 - 0.155, col: SAGE, lab: narrow ? 'vib. + mag. 4.55' : 'vibrational + magnetic  4.55' },
                   { v: 0.155, col: BLUE, lab: 'electronic 0.16' },
                   { v: Math.log(5), col: GOLD, lab: narrow ? 'mixing 1.61' : 'configurational (ideal)  1.61' }];
      var tot = parts.reduce(function (a, p) { return a + p.v; }, 0), X = function (v) { return L + v / 6.6 * (g.w - L - R); }, x = 0;
      parts.forEach(function (p, i) {
        c.fillStyle = p.col; c.fillRect(X(x), y0, X(x + p.v) - X(x) - 1, h);
        c.fillStyle = i === 1 ? BLUE : WHITE; c.textAlign = i === 1 ? 'center' : 'left';
        if (i === 1) c.fillText('electronic 0.16', X(x + p.v / 2), y0 + h + 14);
        else c.fillText(p.lab, X(x) + 6, y0 + h / 2 + 3);
        x += p.v;
      });
      c.fillStyle = INK; c.textAlign = 'left'; c.fillText('CoCrFeMnNi at 385 K, kB per atom (total ≈ ' + tot.toFixed(1) + ')', L, 12);
    }
    onResize(drawBar); drawBar();
  }

  /* --------------------------------------------------------------- B2 cell ---
   * A 2x2x2 block of BCC cells in oblique projection. Two sublattices: corners (alpha)
   * and body centers (beta). Order parameter eta mixes each sublattice from the random
   * equiatomic AlCoCrFeNi (0.2 each) toward the most ordered B2 state that keeps the
   * composition: alpha = Al 0.4, Co 0.2, Cr 0.4; beta = Ni 0.4, Co 0.2, Fe 0.4. Al and Ni sit on
   * OPPOSITE sublattices to maximize Al-Ni neighbors, as in the paper (main.tex sec:b2, SI Fig. S1
   * formation energies); Co splits evenly. Cr-with-Al / Fe-with-Ni is one of the lowest-entropy
   * splits of the rest (each sublattice 0.4/0.4/0.2), and is not claimed. S_cfg at full order is
   * 1.055 kB, the floor for any B2 arrangement of this alloy (no sublattice can hold more
   * than 0.4 of one element). The linear mix keeps the composition at every eta.
   * S_cfg = mean over sublattices of -sum c ln c. The {100} superlattice intensity scales
   * as (f_alpha - f_beta)^2 with f ~ Z, normalized to its fully ordered value. */
  function cell(root) {
    var cv = $(root, 'canvas.hea-cell'), cvP = $(root, 'canvas.hea-peak'), eta = $(root, '.hea-eta'), out = $(root, '.fig-out');
    var EL = ['Al', 'Ni', 'Co', 'Cr', 'Fe'], Z = [13, 28, 27, 24, 26], COL = [GOLD, BLUE, SAGE, ROSE, LILAC];
    var ALPHA = [0.4, 0, 0.2, 0.4, 0], BETA = [0, 0.4, 0.2, 0, 0.4];
    var sites = [];
    for (var x = 0; x <= 2; x++) for (var y = 0; y <= 2; y++) for (var z = 0; z <= 2; z++) sites.push({ p: [x, y, z], sub: 0, u: Math.random() });
    for (var a = 0; a < 2; a++) for (var b = 0; b < 2; b++) for (var d = 0; d < 2; d++) sites.push({ p: [a + 0.5, b + 0.5, d + 0.5], sub: 1, u: Math.random() });
    function comp(sub, e) { var o = sub ? BETA : ALPHA; return o.map(function (v) { return (1 - e) * 0.2 + e * v; }); }
    function scfg(e) {
      return [0, 1].reduce(function (s, sub) { return s + 0.5 * comp(sub, e).reduce(function (q, c) { return q - (c > 0 ? c * Math.log(c) : 0); }, 0); }, 0);
    }
    function fdiff(e) {
      var fa = comp(0, e).reduce(function (s, c, i) { return s + c * Z[i]; }, 0), fb = comp(1, e).reduce(function (s, c, i) { return s + c * Z[i]; }, 0);
      return fa - fb;
    }
    var F1 = fdiff(1);
    function pick(sub, e, u) { var c = comp(sub, e), acc = 0; for (var i = 0; i < 5; i++) { acc += c[i]; if (u < acc) return i; } return 4; }
    function draw() {
      var e = +eta.value, g = ctx2d(cv), c = g.c;
      var s = Math.min(g.w * 0.8 / 2.62, g.h * 0.8 / 2.44), ox = g.w / 2 - s * 1.31, oy = g.h / 2 + s * 1.22;
      var P = function (p) { return [ox + p[0] * s + p[1] * s * 0.62, oy - p[2] * s - p[1] * s * 0.22]; };
      c.strokeStyle = 'rgba(242,243,240,0.16)';
      for (var i = 0; i <= 2; i++) for (var j = 0; j <= 2; j++) {
        [[[i, j, 0], [i, j, 2]], [[i, 0, j], [i, 2, j]], [[0, i, j], [2, i, j]]].forEach(function (seg) {
          var A = P(seg[0]), B = P(seg[1]); c.beginPath(); c.moveTo(A[0], A[1]); c.lineTo(B[0], B[1]); c.stroke();
        });
      }
      sites.slice().sort(function (A, B) { return B.p[1] - A.p[1]; }).forEach(function (st) {
        var q = P(st.p), el = pick(st.sub, e, st.u);
        c.fillStyle = COL[el]; c.beginPath(); c.arc(q[0], q[1], st.sub ? s * 0.12 : s * 0.095, 0, 6.2832); c.fill();
        if (st.sub) { c.strokeStyle = 'rgba(11,12,11,0.8)'; c.lineWidth = 1.5; c.stroke(); c.lineWidth = 1; }
      });
      c.textAlign = 'left';
      EL.forEach(function (n, i) { c.fillStyle = COL[i]; c.fillText('● ' + n, 6, 14 + i * 14); });
      c.fillStyle = INK; c.fillText('small: corners', 6, 94); c.fillText('outlined: centers', 6, 108);
      // right: S_cfg vs eta, and the superlattice peak growing
      var Es = [], Ss = []; for (var k = 0; k <= 50; k++) { Es.push(k / 50); Ss.push(scfg(k / 50)); }
      var I = Math.pow(fdiff(e) / F1, 2);
      linePlot(cvP, [{ x: Es, y: Ss, color: GOLD, width: 1.8 }, { x: [e], y: [scfg(e)], color: WHITE, dots: true, r: 4 }],
        { xmin: 0, xmax: 1, ymin: 0.9, ymax: 1.7, xticks: [0, 0.5, 1], yticks: [1, 1.2, 1.4, 1.6],   // linePlot shows one decimal above 1, so 1.05 would read "1.1"
          xlabel: 'degree of B2 order', ylabel: 'S_cfg  (kB / atom)',
          marks: [{ y: Math.log(5), label: 'random: kB ln 5', color: 'rgba(127,167,201,0.8)' }, { y: 1.31, label: 'AlCoCrFeNi, from XRD', color: 'rgba(201,138,127,0.9)' }] });
      out.textContent = 'Order parameter ' + e.toFixed(2) + '  ·  S_cfg ' + scfg(e).toFixed(2) + ' kB/atom  ·  B2 {100} superlattice peak at ' + Math.round(100 * I) + '% of the fully ordered peak height';
    }
    eta.addEventListener('input', draw); onResize(draw); draw();
  }

  /* ------------------------------------------------------- count the ways ---
   * N sites, k of them gold, reshuffled continuously. W = N! / (k! (N-k)!), S = kB ln W.
   * The curve is S per site against k/N. */
  function count(root) {
    var cv = $(root, 'canvas.hea-box'), cvS = $(root, 'canvas.hea-w'), kk = $(root, '.hea-k'), out = $(root, '.fig-out');
    var N = 40, COLS = 10, order = [], t = 0, visible = true;
    function lnC(n, k) { var s = 0; for (var i = 1; i <= k; i++) s += Math.log(n - k + i) - Math.log(i); return s; }
    function shuffle() { order = []; for (var i = 0; i < N; i++) order.push(i); for (var j = N - 1; j > 0; j--) { var r = Math.floor(Math.random() * (j + 1)), q = order[j]; order[j] = order[r]; order[r] = q; } }
    function draw() {
      var k = +kk.value, g = ctx2d(cv), c = g.c, rows = N / COLS;
      var s = Math.min(g.w / COLS, g.h / rows), ox = (g.w - s * COLS) / 2, oy = (g.h - s * rows) / 2;
      for (var i = 0; i < N; i++) {
        var x = i % COLS, y = Math.floor(i / COLS);
        c.fillStyle = order[i] < k ? GOLD : BLUE;
        c.beginPath(); c.arc(ox + (x + 0.5) * s, oy + (y + 0.5) * s, s * 0.36, 0, 6.2832); c.fill();
      }
      var xs = [], ys = []; for (var m = 0; m <= N; m++) { xs.push(m / N); ys.push(lnC(N, m) / N); }
      linePlot(cvS, [{ x: xs, y: ys, color: GOLD, width: 1.8 }, { x: [k / N], y: [lnC(N, k) / N], color: WHITE, dots: true, r: 4 }],
        { xmin: 0, xmax: 1, ymin: 0, ymax: 0.75, xticks: [0, 0.5, 1], yticks: [0, 0.35, 0.69],
          xlabel: 'fraction gold', ylabel: 'S per site  (kB)', marks: [{ y: Math.log(2), label: 'kB ln 2', color: 'rgba(127,167,201,0.8)' }] });
      var W = lnC(N, k) / Math.LN10;
      out.textContent = k + ' gold sites out of ' + N + '  ·  ' + (k === 0 || k === N ? 'exactly 1 arrangement' :
        (W < 6 ? Math.round(Math.pow(10, W)).toLocaleString() : '~10^' + W.toFixed(1)) + ' arrangements') +
        '  ·  S = kB ln W = ' + (lnC(N, k) / N).toFixed(2) + ' kB per site';
    }
    function frame() { if (visible && ++t % 40 === 0) { shuffle(); draw(); } requestAnimationFrame(frame); }
    kk.addEventListener('input', draw);
    if ('IntersectionObserver' in window) new IntersectionObserver(function (es) { visible = es[0].isIntersecting; }).observe(root);
    onResize(draw); shuffle(); draw(); if (!reduced) requestAnimationFrame(frame);
  }

  /* ------------------------------------------------ molecular dynamics ---
   * hea-md.json (tools/md_assets.py): the real MACE MD of a 160-atom Al0.3NbTa0.5TiZr supercell
   * at 50, 150 and 300 K, 150 saved frames 20 fs apart, as displacements from each atom's mean
   * position. Played forwards then backwards: Newton's equations run either way, so the
   * reversed half is also a valid trajectory and the loop has no jump. One cell is drawn (the
   * temperature index in its data-k); drag to turn it. Below: the path one niobium atom traces
   * at each of the three temperatures, at true scale. */
  var MDCOL = { Al: GOLD, Nb: BLUE, Ta: LILAC, Ti: SAGE, Zr: ROSE };
  function md(root) {
    var cvs = root.querySelectorAll('canvas.hea-md'), paths = root.querySelectorAll('canvas.hea-path'),
        ex = $(root, '.hea-ex'), play = $(root, '.hea-play'),
        out = $(root, '.fig-out');
    fetch(root.dataset.src).then(function (r) { return r.json(); }).then(function (J) {
      var N = J.symbols.length, F = 0, yaw = 0.2, pitch = 0.24, tick = 0, running = !reduced, visible = true;
      var D = J.temps.map(function (t) {
        var b = atob(t.disp), a = new Int8Array(b.length);
        for (var i = 0; i < b.length; i++) a[i] = b.charCodeAt(i) << 24 >> 24;
        return a;
      });
      var NF = D[0].length / (N * 3), ctr = J.cell.map(function (v) { return v / 2; });
      // the niobium atom nearest the middle of the cell
      var pick = 0, best = 1e9;
      J.ref.forEach(function (p, i) {
        if (J.symbols[i] !== 'Nb') return;
        var d = Math.pow(p[0] - ctr[0], 2) + Math.pow(p[1] - ctr[1], 2) + Math.pow(p[2] - ctr[2], 2);
        if (d < best) { best = d; pick = i; }
      });
      J.temps.forEach(function (t, k) {
        var cap = root.querySelector('.hea-mdcap[data-k="' + k + '"]'); if (!cap) return;
        cap.innerHTML = '<b>' + t.T + ' K</b>Average simulation temperature ' + t.T_mean + ' K · RMS displacement ' + t.rms_A.toFixed(2) +
          ' Å · Niobium RMS speed ' + t.v_rms_Nb + ' m/s';
      });
      function frameIndex() { var p = F % (2 * NF - 2); return p < NF ? p : 2 * NF - 2 - p; }
      function drawCell(cv, f) {
        var k = +cv.dataset.k, g = ctx2d(cv), c = g.c, s = +ex.value, d = D[k], cy = Math.cos(yaw), sy = Math.sin(yaw),
            cp = Math.cos(pitch), sp = Math.sin(pitch);
        var proj = function (x, y, z) {
          x -= ctr[0]; y -= ctr[1]; z -= ctr[2];
          var x1 = x * cy - y * sy, y1 = x * sy + y * cy;
          return [x1, -z * cp - y1 * sp, y1 * cp - z * sp];
        };
        var sc = Math.min(g.w / 21, g.h / 21), ox = g.w / 2, oy = g.h / 2;
        // cell box
        var L = J.cell, E = [[0, 0, 0], [L[0], 0, 0], [L[0], L[1], 0], [0, L[1], 0], [0, 0, L[2]], [L[0], 0, L[2]], [L[0], L[1], L[2]], [0, L[1], L[2]]];
        var P = E.map(function (e) { return proj(e[0], e[1], e[2]); });
        c.strokeStyle = 'rgba(242,243,240,0.13)';
        [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]].forEach(function (e) {
          c.beginPath(); c.moveTo(ox + P[e[0]][0] * sc, oy + P[e[0]][1] * sc); c.lineTo(ox + P[e[1]][0] * sc, oy + P[e[1]][1] * sc); c.stroke();
        });
        var pts = [];
        for (var i = 0; i < N; i++) {
          var o = (f * N + i) * 3, r = J.ref[i];
          var q = proj(r[0] + d[o] * J.q * s, r[1] + d[o + 1] * J.q * s, r[2] + d[o + 2] * J.q * s);
          pts.push([q[0], q[1], q[2], i]);
        }
        pts.sort(function (a, b) { return b[2] - a[2]; });
        pts.forEach(function (p) {
          var x = ox + p[0] * sc, y = oy + p[1] * sc, rad = sc * (J.symbols[p[3]] === 'Zr' ? 0.5 : 0.44);
          var shade = 0.55 + 0.45 * Math.max(0, Math.min(1, 0.5 - p[2] / 22));
          c.globalAlpha = shade; c.fillStyle = MDCOL[J.symbols[p[3]]];
          c.beginPath(); c.arc(x, y, rad, 0, 6.2832); c.fill();
          if (p[3] === pick) { c.globalAlpha = 1; c.strokeStyle = WHITE; c.lineWidth = 1.6; c.stroke(); c.lineWidth = 1; }
        });
        c.globalAlpha = 1;
      }
      function drawPath(k, f) {
        var g = ctx2d(paths[k]), c = g.c, d = D[k], span = 0.3, sc = Math.min(g.w, g.h) / (2 * span) * 0.9,
            ox = g.w / 2, oy = g.h / 2, t = J.temps[k];
        c.strokeStyle = RULE; c.setLineDash([3, 3]);
        c.beginPath(); c.arc(ox, oy, t.rms_A * sc, 0, 6.2832); c.stroke(); c.setLineDash([]);
        var xy = function (j) { var o = (j * N + pick) * 3; return [ox + d[o] * J.q * sc, oy - d[o + 2] * J.q * sc]; };
        c.strokeStyle = 'rgba(127,167,201,0.35)'; c.beginPath();
        for (var j = 0; j < NF; j++) { var p = xy(j); if (j) c.lineTo(p[0], p[1]); else c.moveTo(p[0], p[1]); }
        c.stroke();
        var cur = xy(f); c.fillStyle = BLUE; c.beginPath(); c.arc(cur[0], cur[1], 4, 0, 6.2832); c.fill();
        c.fillStyle = WHITE; c.beginPath(); c.arc(ox, oy, 1.6, 0, 6.2832); c.fill();
        // scale bar: 0.1 angstrom
        var bx = 10, by = g.h - 10; c.strokeStyle = INK; c.beginPath(); c.moveTo(bx, by); c.lineTo(bx + 0.1 * sc, by); c.stroke();
        c.fillStyle = INK; c.textAlign = 'left'; c.fillText('0.1 Å', bx, by - 5);
        c.fillStyle = WHITE; c.textAlign = 'left'; c.fillText(t.T + ' K', 8, 14); c.fillStyle = INK;
        if (g.w >= 220) {                 // phone width: the three panels are ~100 px, too narrow for labels
          c.textAlign = 'right'; c.fillText('Same scale in all three panels', g.w - 8, 14);
          c.textAlign = 'left'; c.fillText('rms ' + t.rms_A.toFixed(2) + ' Å', ox + t.rms_A * sc * 0.72 + 4, oy - t.rms_A * sc * 0.72 - 2);
        } else { c.textAlign = 'right'; c.fillText('rms ' + t.rms_A.toFixed(2) + ' Å', g.w - 4, 27); }   // below the temperature label
      }
      function draw() {
        var f = frameIndex();
        cvs.forEach(function (cv) { drawCell(cv, f); });
        for (var k = 0; k < paths.length; k++) drawPath(k, f);
        out.textContent = 't = ' + (f * J.frame_fs / 1000).toFixed(2) + ' ps of a ' + ((NF - 1) * J.frame_fs / 1000).toFixed(1) +
          ' ps  ·  Motion magnified ' + ex.value + '× true size  ·  ringed atom = the niobium traced below';
      }
      function frame() {
        if (running && visible && ++tick % 2 === 0) { F++; draw(); }
        requestAnimationFrame(frame);
      }
      var drag = null;
      cvs.forEach(function (cv) {
        cv.style.touchAction = 'pan-y'; cv.style.cursor = 'grab';
        cv.addEventListener('pointerdown', function (e) { drag = [e.clientX, e.clientY, yaw, pitch]; cv.setPointerCapture(e.pointerId); });
        cv.addEventListener('pointermove', function (e) {
          if (!drag) return;
          yaw = drag[2] + (e.clientX - drag[0]) * 0.01;
          pitch = Math.max(-1.2, Math.min(1.2, drag[3] + (e.clientY - drag[1]) * 0.006));
          draw();
        });
        cv.addEventListener('pointerup', function () { drag = null; });
      });
      ex.addEventListener('change', draw);
      play.addEventListener('click', function () { running = !running; play.textContent = running ? 'Pause' : 'Play'; });
      play.textContent = running ? 'Pause' : 'Play';
      if ('IntersectionObserver' in window) new IntersectionObserver(function (es) { visible = es[0].isIntersecting; }).observe(root);
      onResize(draw); draw(); requestAnimationFrame(frame);
    });
  }

  /* ------------------------------------------------------------- phonopy ---
   * The 477 real harmonic frequencies of the 160-atom MD cell (3 x 160 minus the three
   * zero-frequency translations of the whole cell), each bar lit by the
   * entropy one vibration of that frequency carries at the slider temperature,
   * s(x) = x/(e^x - 1) - ln(1 - e^-x), x = h nu / kB T. */
  function phon(root) {
    var dos = $(root, 'canvas.hea-phdos'), tt = $(root, '.hea-pht'), out = $(root, '.fig-out');
    var F = null;
    function drawDos() {
      if (!F) return;
      var g = ctx2d(dos), c = g.c, T = +tt.value, L = 40, R = 10, Tp = 10, B = 28, nb = 36, fmax = 9.5, H = [];
      for (var b = 0; b < nb; b++) H.push(0);
      var hk = 0.04799 * 1000;                               // h/kB in K per THz = 47.99
      var S = 0, sm = function (nu) { var x = hk * nu / T; return x > 50 ? 0 : x / (Math.exp(x) - 1) - Math.log(1 - Math.exp(-x)); };
      F.forEach(function (nu) { H[Math.min(nb - 1, Math.floor(nu / fmax * nb))]++; S += sm(nu); });
      var hmax = Math.max.apply(null, H), bw = (g.w - L - R) / nb;
      c.strokeStyle = RULE; c.beginPath(); c.moveTo(L, g.h - B); c.lineTo(g.w - R, g.h - B); c.stroke();
      for (var j = 0; j < nb; j++) {
        var nu = (j + 0.5) * fmax / nb, lit = Math.min(1, sm(nu) / 3.2), h = H[j] / hmax * (g.h - Tp - B);
        c.fillStyle = 'rgba(217,178,111,' + (0.12 + 0.88 * lit).toFixed(3) + ')';
        c.fillRect(L + j * bw + 1, g.h - B - h, bw - 2, h);
      }
      c.fillStyle = INK; c.textAlign = 'center';
      // energy axis in meV (1 THz = 4.1357 meV); the modes are stored in THz
      [0, 10, 20, 30].forEach(function (v) { c.fillText(v, L + v / 4.1357 / fmax * (g.w - L - R), g.h - B + 13); });
      c.fillText('vibration energy (meV)', (L + g.w - R) / 2, g.h - 2);
      c.save(); c.translate(12, (Tp + g.h - B) / 2); c.rotate(-Math.PI / 2); c.fillText('Number of modes', 0, 0); c.restore();
      out.textContent = T + ' K  ·  the ' + F.length + ' modes in the 160-atom cell give S_vib = ' + (S / 160).toFixed(2) +
        ' kB per atom  ·  Brighter bars show more entropy per mode';
    }
    fetch(root.dataset.src).then(function (r) { return r.json(); }).then(function (J) { F = J.f_harm_THz; drawDos(); });
    tt.addEventListener('input', drawDos);
    onResize(drawDos);
  }

  var FIGS = { cppair: cppair, simpair: simpair, count: count, gibbs: gibbs, budget: budget, xrd: xrd, kinds: kinds, cell: cell, md: md, phon: phon };
  document.addEventListener('DOMContentLoaded', function () {
    document.querySelectorAll('[data-hea]').forEach(function (el) {
      // one figure failing (e.g. a canvas with no width yet) must not stop the ones after it
      var f = FIGS[el.dataset.hea]; if (f) { try { f(el); } catch (err) { if (window.console) console.error(err); } }
    });
  });
})();

/* SynaptoSnap — depth context in the slice views.

   One intensity channel (the ZYP1 channel by default) can be drawn with depth context:
   - single plane: the plane itself as usual (in white, or in the channel's own colour), plus faint "ghosts" of what
     lies just above and below it, where the plane itself is dark: one colour for higher slices, another for lower
     ones (pink and cyan unless changed in the popover).
     How much each nearby plane counts is set by an attenuation curve (one for each side) over a range of ± µm,
     edited in the Depth popover in the header.
   - max projection: the projection coloured by the depth of its brightest voxel (blue low, red high, over the
     clipping box's range along the view's own axis).
   Works in Slice and in all three Ortho panes (each along its own axis: XY along z, XZ along y, YZ along x).
   compositeSlice (slices.js) hands the channel to depthAccumulate; SliceView.draw calls drawDepthKey for the key.
   Settings other than the on/off switch and the channel are kept in localStorage. D switches it on and off. */
(function () {
  if (typeof App === 'undefined' || typeof UI === 'undefined') return;
  const KEY = 'synaptoSnap.depthContext';
  const DEF_UP = '#ff4d8c', DEF_DN = '#26bfff';   // ghosts of higher / lower slices: pink, cyan (changeable)
  const HEX = /^#[0-9a-f]{6}$/i;
  const rgbOf = (hex) => Colormaps.hexToRgb(HEX.test(hex || '') ? hex : '#ffffff');   // 0..1
  const cssOf = (hex, a = 1) => `rgba(${rgbOf(hex).map((x) => Math.round(x * 255)).join(',')},${a})`;
  const GHOST = 0.85;            // ghost brightness at weight 1 and strength 1
  const KMAX = 200;              // most planes looked at on each side
  const PRESETS = {
    smooth: { label: 'Smooth', pts: [[0, 1], [0.35, 0.6], [1, 0]] },
    linear: { label: 'Linear', pts: [[0, 1], [1, 0]] },
    near: { label: 'Nearest', pts: [[0, 1], [0.25, 0.12], [1, 0]] },
    flat: { label: 'Flat', pts: [[0, 0.8], [1, 0.8]] },
  };
  const copy = (pts) => pts.map((p) => p.slice());
  const fmtRange = (r) => (r < 1 ? r.toFixed(2) : r.toFixed(1)).replace(/\.?0+$/, '');
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const defaults = () => ({ on: false, layerId: null, plane: 'white', range: 0.6, strength: 1, link: true, up: copy(PRESETS.smooth.pts), dn: copy(PRESETS.smooth.pts), proj: true, colUp: DEF_UP, colDn: DEF_DN });

  function load() {
    const d = defaults();
    try {
      const s = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (s && typeof s === 'object') {
        for (const k of ['plane', 'range', 'strength', 'link', 'proj']) if (s[k] != null && typeof s[k] === typeof d[k]) d[k] = s[k];
        for (const k of ['up', 'dn']) if (validCurve(s[k])) d[k] = s[k];
        for (const k of ['colUp', 'colDn']) if (typeof s[k] === 'string' && HEX.test(s[k])) d[k] = s[k];
        d.range = clamp(d.range, 0.05, 5); d.strength = clamp(d.strength, 0, 3);
        if (d.plane !== 'white' && d.plane !== 'layer') d.plane = 'white';
      }
    } catch (e) { /* storage off or bad JSON: defaults */ }
    return d;
  }
  function validCurve(c) {
    return Array.isArray(c) && c.length >= 2 && c.length <= 12 && c.every((p) => Array.isArray(p) && p.length === 2 && p.every((x) => typeof x === 'number' && isFinite(x)))
      && c[0][0] === 0 && c[c.length - 1][0] === 1 && c.every((p, i) => i === 0 || p[0] > c[i - 1][0]);
  }
  let saveT = 0;
  function save(d) {
    clearTimeout(saveT);
    saveT = setTimeout(() => {
      try { localStorage.setItem(KEY, JSON.stringify({ plane: d.plane, range: d.range, strength: d.strength, link: d.link, up: d.up, dn: d.dn, proj: d.proj, colUp: d.colUp, colDn: d.colDn })); } catch (e) { /* storage off */ }
    }, 250);
  }

  // ------------------------------------------------------------------ the attenuation curve
  /** Weight at x (0 = next to the plane, 1 = the edge of the range): monotone cubic through the points (no overshoot). */
  function curveAt(pts, x) {
    const n = pts.length;
    if (x <= pts[0][0]) return pts[0][1];
    if (x >= pts[n - 1][0]) return pts[n - 1][1];
    let i = 1;
    while (pts[i][0] < x) i++;
    const slope = (j) => (pts[j + 1][1] - pts[j][1]) / (pts[j + 1][0] - pts[j][0]);
    const tan = (j) => {   // Fritsch–Carlson tangent at point j
      if (j === 0) return slope(0);
      if (j === n - 1) return slope(n - 2);
      const a = slope(j - 1), b = slope(j);
      return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
    };
    const x0 = pts[i - 1][0], x1 = pts[i][0], y0 = pts[i - 1][1], y1 = pts[i][1], hh = x1 - x0, t = (x - x0) / hh;
    const m0 = tan(i - 1) * hh, m1 = tan(i) * hh, t2 = t * t, t3 = t2 * t;
    return clamp((2 * t3 - 3 * t2 + 1) * y0 + (t3 - 2 * t2 + t) * m0 + (-2 * t3 + 3 * t2) * y1 + (t3 - t2) * m1, 0, 1);
  }
  /** Spacing (µm) along a view's own axis, and how many slices there are along it. */
  function normalOf(app, axis) {
    const [W, H, D] = app.dims, [sx, sy, sz] = app.spacing;
    return axis === 'xy' ? { sp: sz, n: D, stride: W * H, letter: 'z' } : axis === 'xz' ? { sp: sy, n: H, stride: W, letter: 'y' } : { sp: sx, n: W, stride: 1, letter: 'x' };
  }
  /** Per-plane weights on each side: up[k] / dn[k] for the plane k slices away (k ≥ 1). */
  function weights(d, sp) {
    const K = Math.min(KMAX, Math.floor(d.range / sp + 1e-6)), up = new Float32Array(K + 1), dn = new Float32Array(K + 1);
    for (let k = 1; k <= K; k++) { const x = (k * sp) / d.range; up[k] = curveAt(d.up, x); dn[k] = curveAt(d.dn, x); }
    return { K, up, dn };
  }

  // ------------------------------------------------------------------ which channel, and its brightness
  function depthLayer(app) {
    const d = app.depth, ok = (L) => L && L.kind === 'intensity';
    if (d.layerId != null) { const L = app.layers.find((l) => l.id === d.layerId); if (ok(L)) return L; }
    try { const z = app.nucRole ? app.nucRole('ZYP1') : null; if (ok(z)) return z; } catch (e) { /* no roles yet */ }
    if (ok(app.selected)) return app.selected;
    return app.layers.find(ok) || null;
  }
  /** Raw value -> displayed brightness 0..1 (the channel's contrast and gamma, as in the left panel). Cached per layer. */
  function scalarLUT(L) {
    const dd = L.disp, key = [dd.lo, dd.hi, dd.gamma, L.version, L.dtype].join('|');
    if (L._dlut && L._dlutKey === key) return L._dlut;
    const lo = dd.lo, span = (dd.hi - dd.lo) || 1, g = dd.gamma;
    const f = (x) => { let v = (x - lo) / span; v = v < 0 ? 0 : v > 1 ? 1 : v; return Math.pow(v, g); };
    let tab, mode = 'direct', scale = 0, offset = 0;
    if (L.dtype === 'uint8' || L.dtype === 'uint16') {
      const n = L.dtype === 'uint8' ? 256 : 65536;
      tab = new Float32Array(n); for (let i = 0; i < n; i++) tab[i] = f(i);
    } else {
      const n = 4096; tab = new Float32Array(n);
      for (let i = 0; i < n; i++) tab[i] = f(lo + (i / (n - 1)) * span);
      mode = 'scaled'; scale = (n - 1) / span; offset = lo;
    }
    L._dlut = { tab, mode, scale, offset }; L._dlutKey = key;
    return L._dlut;
  }
  function brightnessFn(L) {
    const s = scalarLUT(L), t = s.tab;
    if (s.mode === 'direct') return (x) => t[x];
    const sc = s.scale, off = s.offset, mx = t.length - 1;
    return (x) => { let k = ((x - off) * sc) | 0; return t[k < 0 ? 0 : k > mx ? mx : k]; };
  }

  /** Is depth context on for this view? { L, proj } or null. */
  function depthFor(app, axis, proj) {
    const d = app.depth;
    if (!d || !d.on || !app.dims || !app.layers.length) return null;
    const L = depthLayer(app);
    if (!L || !L.disp.visible) return null;
    if (proj && !d.proj) return null;
    return { L, proj: !!proj, axis };
  }

  // ------------------------------------------------------------------ depth-coloured max projection
  /** Max and the slice it came from, along the view's own axis, inside the clipping box; laid out as the pane sees it. */
  function depthProjection(app, L, axis) {
    const [W, H, D] = app.dims, P = W * H, a = L.data, r = app.roiBox();
    const x0 = Math.max(0, r.x0), x1 = Math.min(W, r.x0 + r.w), y0 = Math.max(0, r.y0), y1 = Math.min(H, r.y0 + r.h), z0 = Math.max(0, r.z0), z1 = Math.min(D, r.z0 + r.d);
    const key = [axis, x0, x1, y0, y1, z0, z1, L.kind === 'intensity' ? '' : L.version].join(',');
    if (L._dproj && L._dproj.src === a && L._dproj.key === key) return L._dproj;
    let max, arg, n0, n1;
    if (axis === 'xy') {
      max = new a.constructor(P); arg = new Uint16Array(P); n0 = z0; n1 = z1;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        const i = y * W + x; let m = a[z0 * P + i], am = z0;
        for (let z = z0 + 1; z < z1; z++) { const v = a[z * P + i]; if (v > m) { m = v; am = z; } }
        max[i] = m; arg[i] = am;
      }
    } else if (axis === 'xz') {
      max = new a.constructor(W * D); arg = new Uint16Array(W * D); n0 = y0; n1 = y1;
      for (let z = z0; z < z1; z++) for (let x = x0; x < x1; x++) {
        let m = a[z * P + y0 * W + x], am = y0;
        for (let y = y0 + 1; y < y1; y++) { const v = a[z * P + y * W + x]; if (v > m) { m = v; am = y; } }
        max[z * W + x] = m; arg[z * W + x] = am;
      }
    } else {
      max = new a.constructor(D * H); arg = new Uint16Array(D * H); n0 = x0; n1 = x1;
      for (let z = z0; z < z1; z++) for (let y = y0; y < y1; y++) {
        const s = z * P + y * W; let m = a[s + x0], am = x0;
        for (let x = x0 + 1; x < x1; x++) { const v = a[s + x]; if (v > m) { m = v; am = x; } }
        max[y * D + z] = m; arg[y * D + z] = am;
      }
    }
    L._dproj = { src: a, key, max, arg, n0, n1 };
    return L._dproj;
  }
  /**
   * The depths the colours run over: from the 1st to the 99th percentile of the depths of the visibly bright pixels
   * (so the colours spread over where the tracks are, not over empty slices). Cached per contrast.
   */
  function fittedRange(pr, L, bf) {
    const dd = L.disp, key = [dd.lo, dd.hi, dd.gamma].join('|');
    if (pr.fit && pr.fitKey === key) return pr.fit;
    const n = pr.n1 - pr.n0, hist = new Float64Array(Math.max(1, n)), mx = pr.max, ag = pr.arg;
    let tot = 0;
    for (let i = 0; i < mx.length; i++) { const b = bf(mx[i]); if (b > 0.2) { hist[ag[i] - pr.n0] += b; tot += b; } }
    let lo = pr.n0, hi = pr.n1 - 1;
    if (tot > 0) {
      let c = 0, j = 0;
      while (j < n - 1 && (c += hist[j]) < 0.01 * tot) j++;
      lo = pr.n0 + j;
      c = 0; j = n - 1;
      while (j > 0 && (c += hist[j]) < 0.01 * tot) j--;
      hi = pr.n0 + j;
      if (hi <= lo) { lo = pr.n0; hi = pr.n1 - 1; }
    }
    pr.fit = { lo, hi }; pr.fitKey = key;
    return pr.fit;
  }
  let turboLUT = null;
  const T_LO = 0.08, T_HI = 0.92;   // the darkest ends of Turbo are left out, so deep and high tracks stay visible
  function depthColour(t) {   // t 0..1 -> index into the Turbo table
    return Math.round((T_LO + (T_HI - T_LO) * t) * 255) * 3;
  }

  // ------------------------------------------------------------------ compositing (called by compositeSlice)
  /**
   * Adds the depth channel's colours to acc (Uint16 RGB, as the other intensity layers are added).
   * g: { w, base, du, dv, U0, U1, V0, V1 } — the slice geometry compositeSlice uses (for a projection, base 0,
   * du 1, dv w).
   */
  function depthAccumulate(app, dc, index, g, acc) {
    const L = dc.L, d = app.depth, op = L.disp.opacity, a = L.data, bf = brightnessFn(L);
    const { w, base, du, dv, U0, U1, V0, V1 } = g;
    if (dc.proj) {
      const pr = depthProjection(app, L, dc.axis), fit = fittedRange(pr, L, bf), span = Math.max(1, fit.hi - fit.lo);
      if (!turboLUT) turboLUT = Colormaps.lut('turbo');
      const T = turboLUT, mx = pr.max, ag = pr.arg;
      for (let v = V0; v < V1; v++) {
        for (let u = U0, i = v * w + U0, p = i * 3; u < U1; u++, i++, p += 3) {
          const b = bf(mx[i]) * op;
          if (b <= 0) continue;
          const t = (ag[i] - fit.lo) / span, k = depthColour(t < 0 ? 0 : t > 1 ? 1 : t);
          acc[p] += T[k] * b; acc[p + 1] += T[k + 1] * b; acc[p + 2] += T[k + 2] * b;
        }
      }
      return;
    }
    const N = normalOf(app, dc.axis), st = N.stride, wt = weights(d, N.sp);
    // only the planes inside the clipping box count
    const r = app.roiBox();
    let nLo = 0, nHi = N.n;
    if (!r.full) { const lim = dc.axis === 'xy' ? [r.z0, r.z0 + r.d] : dc.axis === 'xz' ? [r.y0, r.y0 + r.h] : [r.x0, r.x0 + r.w]; nLo = Math.max(0, lim[0]); nHi = Math.min(N.n, lim[1]); }
    const Kup = Math.max(0, Math.min(wt.K, nHi - 1 - index)), Kdn = Math.max(0, Math.min(wt.K, index - nLo));
    const ku = [], kd = [];   // only planes with a weight worth drawing
    for (let k = 1; k <= Kup; k++) if (wt.up[k] > 0.004) ku.push(k);
    for (let k = 1; k <= Kdn; k++) if (wt.dn[k] > 0.004) kd.push(k);
    const ou = Int32Array.from(ku, (k) => k * st), od = Int32Array.from(kd, (k) => -k * st);
    const wu = Float32Array.from(ku, (k) => wt.up[k]), wd = Float32Array.from(kd, (k) => wt.dn[k]);
    const gs = 255 * GHOST * d.strength * op, white = d.plane !== 'layer', CU = rgbOf(d.colUp), CD = rgbOf(d.colDn);
    const lut = white ? null : layerLUT(L), lt = lut ? lut.tab : null;
    const lsc = lut && lut.mode !== 'direct' ? lut.scale : 0, loff = lut ? lut.offset : 0;
    const nu = ou.length, nd = od.length;
    for (let v = V0; v < V1; v++) {
      let vi = base + v * dv + U0 * du, p = (v * w + U0) * 3;
      for (let u = U0; u < U1; u++, vi += du, p += 3) {
        const x0 = a[vi], b0 = bf(x0);
        // the plane itself
        if (white) { const c = b0 * 255 * op; acc[p] += c; acc[p + 1] += c; acc[p + 2] += c; }
        else {
          let k;
          if (lut.mode === 'direct') k = x0 * 3;
          else { k = ((x0 - loff) * lsc) | 0; k = (k < 0 ? 0 : k > 4095 ? 4095 : k) * 3; }
          acc[p] += lt[k]; acc[p + 1] += lt[k + 1]; acc[p + 2] += lt[k + 2];
        }
        // ghosts where the plane is dark
        const gh = 1 - 1.6 * b0;
        if (gh <= 0) continue;
        let up = 0, dn = 0;
        for (let j = 0; j < nu; j++) { const x = bf(a[vi + ou[j]]) * wu[j]; if (x > up) up = x; }
        for (let j = 0; j < nd; j++) { const x = bf(a[vi + od[j]]) * wd[j]; if (x > dn) dn = x; }
        if (up <= 0 && dn <= 0) continue;
        const f = gh * gs;
        acc[p] += Math.max(up * CU[0], dn * CD[0]) * f;
        acc[p + 1] += Math.max(up * CU[1], dn * CD[1]) * f;
        acc[p + 2] += Math.max(up * CU[2], dn * CD[2]) * f;
      }
    }
  }

  // ------------------------------------------------------------------ the key drawn in each view
  function drawDepthKey(view, ctx, proj) {
    const app = view.app, dc = depthFor(app, view.axis, proj);
    if (!dc) return;
    const N = normalOf(app, view.axis), d = app.depth, X = view.host.clientWidth - 10, KW = proj ? 176 : 92;
    // top right; below the view's title when the pane is too narrow for both on one line
    const b = view.badge, Y = b && X - KW < b.offsetLeft + b.offsetWidth + 6 ? b.offsetTop + b.offsetHeight + 4 : 10;
    ctx.save();
    ctx.font = '11px Lato, Segoe UI, sans-serif'; ctx.textBaseline = 'middle';
    const bg = (w, h) => { ctx.fillStyle = 'rgba(15,19,21,0.72)'; ctx.fillRect(X - w, Y, w, h); };
    if (proj) {
      const pr = depthProjection(app, dc.L, view.axis), fit = fittedRange(pr, dc.L, brightnessFn(dc.L)), lo = fit.lo * N.sp, hi = fit.hi * N.sp;
      const bw = 90, w = KW, h = 22;
      bg(w, h);
      if (!turboLUT) turboLUT = Colormaps.lut('turbo');
      for (let i = 0; i < bw; i++) { const k = depthColour(i / (bw - 1)); ctx.fillStyle = `rgb(${turboLUT[k]},${turboLUT[k + 1]},${turboLUT[k + 2]})`; ctx.fillRect(X - w + 34 + i, Y + 6, 1, 10); }
      ctx.fillStyle = '#dfe5ee'; ctx.textAlign = 'right'; ctx.fillText(lo.toFixed(1), X - w + 31, Y + 11);
      ctx.textAlign = 'left'; ctx.fillText(hi.toFixed(1) + ' µm ' + N.letter, X - w + 38 + bw, Y + 11);
    } else {
      const lines = [[d.colUp, `higher ${N.letter}`], [d.colDn, `lower ${N.letter}`]], w = KW, h = 50;
      bg(w, h);
      lines.forEach(([c, t], i) => {
        ctx.fillStyle = cssOf(c); ctx.fillRect(X - w + 8, Y + 7 + i * 14, 10, 8);
        ctx.fillStyle = '#dfe5ee'; ctx.textAlign = 'left'; ctx.fillText(t, X - w + 24, Y + 11 + i * 14);
      });
      ctx.fillStyle = '#9aa4b2'; ctx.textAlign = 'left'; ctx.fillText('within ± ' + fmtRange(d.range) + ' µm', X - w + 8, Y + 40);
    }
    ctx.restore();
  }

  // ------------------------------------------------------------------ curve editor
  function curveEditor(app, onChange) {
    const CW = 288, CH = 128, PL = 10, PR = 10, PT = 12, PB = 20;
    const cv = h('canvas', { class: 'depth-curve', title: 'Drag a point to change how much the planes at that distance show. Double-click to add a point, double-click a point to remove it.' });
    const ctx = cv.getContext('2d');
    const readout = h('div', { class: 'muted small depth-readout' });
    const half = (CW - PL - PR) / 2, cx = PL + half;
    const xOf = (side, x) => (side === 'up' ? cx + x * half : cx - x * half);
    const yOf = (w) => PT + (1 - w) * (CH - PT - PB);
    const sideAt = (px) => (px >= cx ? 'up' : 'dn');
    const xFrom = (side, px) => clamp((side === 'up' ? px - cx : cx - px) / half, 0, 1);
    const wFrom = (py) => clamp(1 - (py - PT) / (CH - PT - PB), 0, 1);
    let drag = null, hover = null;
    function sync(side) { const d = app.depth; if (d.link) d[side === 'up' ? 'dn' : 'up'] = copy(d[side]); }
    function draw() {
      const d = app.depth, dpr = window.devicePixelRatio || 1;
      cv.width = Math.round(CW * dpr); cv.height = Math.round(CH * dpr); cv.style.width = CW + 'px'; cv.style.height = CH + 'px';
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = '#101317'; ctx.fillRect(0, 0, CW, CH);
      ctx.strokeStyle = 'rgba(255,255,255,0.08)'; ctx.lineWidth = 1;
      for (const w of [0.25, 0.5, 0.75]) { ctx.beginPath(); ctx.moveTo(PL, yOf(w) + 0.5); ctx.lineTo(CW - PR, yOf(w) + 0.5); ctx.stroke(); }
      ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.beginPath(); ctx.moveTo(PL, yOf(0) + 0.5); ctx.lineTo(CW - PR, yOf(0) + 0.5); ctx.stroke();
      // the planes actually used (Slice view: along z), as stems
      const sp = app.dims ? app.spacing[2] : 0.1, wt = weights(d, sp);
      for (const side of ['dn', 'up']) {
        const hex = side === 'up' ? d.colUp : d.colDn, pts = d[side];
        const rgb = (a) => cssOf(hex, a);
        // area and line
        ctx.beginPath(); ctx.moveTo(xOf(side, 0), yOf(0));
        for (let i = 0; i <= 64; i++) { const x = i / 64; ctx.lineTo(xOf(side, x), yOf(curveAt(pts, x))); }
        ctx.lineTo(xOf(side, 1), yOf(0)); ctx.closePath(); ctx.fillStyle = rgb(0.16); ctx.fill();
        ctx.beginPath();
        for (let i = 0; i <= 64; i++) { const x = i / 64, X = xOf(side, x), Y = yOf(curveAt(pts, x)); if (i) ctx.lineTo(X, Y); else ctx.moveTo(X, Y); }
        ctx.strokeStyle = rgb(0.95); ctx.lineWidth = 1.6; ctx.stroke();
        const ws = side === 'up' ? wt.up : wt.dn;
        ctx.strokeStyle = rgb(0.55); ctx.lineWidth = 1;
        for (let k = 1; k <= wt.K; k++) { const X = xOf(side, (k * sp) / d.range) + 0.5; ctx.beginPath(); ctx.moveTo(X, yOf(0)); ctx.lineTo(X, yOf(ws[k])); ctx.stroke(); }
        pts.forEach((p, i) => {
          const on = (drag && drag.side === side && drag.i === i) || (hover && hover.side === side && hover.i === i);
          ctx.beginPath(); ctx.arc(xOf(side, p[0]), yOf(p[1]), on ? 5 : 4, 0, 6.2832);
          ctx.fillStyle = on ? '#ffffff' : rgb(1); ctx.fill(); ctx.strokeStyle = '#000'; ctx.lineWidth = 1; ctx.stroke();
        });
      }
      // the plane itself
      ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(cx + 0.5, PT - 4); ctx.lineTo(cx + 0.5, yOf(0)); ctx.stroke(); ctx.setLineDash([]);
      ctx.font = '10.5px Lato, Segoe UI, sans-serif'; ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = '#9aa4b2'; ctx.textAlign = 'left'; ctx.fillText('−' + fmtRange(d.range) + ' µm', PL, CH - 6);
      ctx.textAlign = 'right'; ctx.fillText('+' + fmtRange(d.range) + ' µm', CW - PR, CH - 6);
      ctx.textAlign = 'center'; ctx.fillStyle = '#dfe5ee'; ctx.fillText('plane', cx, CH - 6);
      ctx.fillStyle = cssOf(d.colDn); ctx.textAlign = 'left'; ctx.fillText('lower', PL + 2, PT + 2);
      ctx.fillStyle = cssOf(d.colUp); ctx.textAlign = 'right'; ctx.fillText('higher', CW - PR - 2, PT + 2);
      const nUp = Array.from(wt.up).filter((x, k) => k && x > 0.004).length, nDn = Array.from(wt.dn).filter((x, k) => k && x > 0.004).length;
      readout.textContent = hover && hover.info ? hover.info : `${nDn} plane${nDn === 1 ? '' : 's'} below, ${nUp} above (Slice: ${sp.toFixed(2)} µm apart)`;
    }
    const local = (e) => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    function hit(px, py) {
      const d = app.depth;
      let best = null;
      for (const side of ['up', 'dn']) d[side].forEach((p, i) => { const dd = Math.hypot(xOf(side, p[0]) - px, yOf(p[1]) - py); if (dd < 8 && (!best || dd < best.dd)) best = { side, i, dd }; });
      return best;
    }
    const changed = () => { save(app.depth); draw(); onChange(); };
    cv.addEventListener('pointerdown', (e) => {
      const [px, py] = local(e), b = hit(px, py);
      if (!b) return;
      drag = { side: b.side, i: b.i }; try { cv.setPointerCapture(e.pointerId); } catch (_) { /* lost pointer */ }
      e.preventDefault(); draw();
    });
    cv.addEventListener('pointermove', (e) => {
      const [px, py] = local(e), d = app.depth;
      if (drag) {
        const pts = d[drag.side], i = drag.i, n = pts.length;
        const x = i === 0 ? 0 : i === n - 1 ? 1 : clamp(xFrom(drag.side, px), pts[i - 1][0] + 0.02, pts[i + 1][0] - 0.02);
        pts[i] = [x, Math.round(wFrom(py) * 100) / 100];
        sync(drag.side);
        hover = { side: drag.side, i, info: `${(x * d.range).toFixed(2)} µm ${drag.side === 'up' ? 'above' : 'below'} · weight ${pts[i][1].toFixed(2)}` };
        changed();
        return;
      }
      const b = hit(px, py), side = sideAt(px), x = xFrom(side, px);
      hover = b ? { side: b.side, i: b.i, info: `${(d[b.side][b.i][0] * d.range).toFixed(2)} µm ${b.side === 'up' ? 'above' : 'below'} · weight ${d[b.side][b.i][1].toFixed(2)}` }
        : { info: `${(x * d.range).toFixed(2)} µm ${side === 'up' ? 'above' : 'below'} · weight ${curveAt(d[side], x).toFixed(2)}` };
      draw();
    });
    const end = () => { if (drag) { drag = null; draw(); } };
    cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
    cv.addEventListener('pointerleave', () => { if (!drag) { hover = null; draw(); } });
    cv.addEventListener('dblclick', (e) => {
      const [px, py] = local(e), b = hit(px, py), d = app.depth;
      if (b) {
        const pts = d[b.side];
        if (b.i === 0 || b.i === pts.length - 1) return;   // the ends stay
        pts.splice(b.i, 1); sync(b.side);
      } else {
        const side = sideAt(px), pts = d[side], x = xFrom(side, px);
        if (pts.length >= 12 || x <= 0.02 || x >= 0.98) return;
        let i = 1; while (pts[i][0] < x) i++;
        if (x - pts[i - 1][0] < 0.03 || pts[i][0] - x < 0.03) return;
        pts.splice(i, 0, [x, Math.round(wFrom(py) * 100) / 100]); sync(side);
      }
      hover = null; changed();
    });
    return { el: h('div', { class: 'depth-curve-wrap' }, cv, readout), draw };
  }

  // ------------------------------------------------------------------ popover with the settings
  Object.assign(App.prototype, {
    depthChanged() { this.displayVersion++; this.requestRender('2d'); },
    depthToggle(on) {
      if (!this.dims) return;
      this.depth.on = on == null ? !this.depth.on : !!on;
      const c = document.getElementById('depthOn'); if (c) c.checked = this.depth.on;
      this.depthChanged();
      if (this.ui.depthRefresh) this.ui.depthRefresh();
    },
  });
  // the app is made before this file runs; give it its settings now
  function init(app) {
    if (app.depth) return;
    app.depth = load();
    const box = document.getElementById('depthOn'), more = document.getElementById('depthMore');
    if (!box || !more) return;
    box.checked = app.depth.on;
    box.addEventListener('change', () => app.depthToggle(box.checked));
    let pop = null, curve = null, layerSel = null, resolved = null;
    const ui = app.ui;
    function build() {
      const d = app.depth, ch = () => app.depthChanged();
      const opts = () => [['auto', 'Auto (ZYP1 channel)']].concat(app.layers.filter((L) => L.kind === 'intensity').map((L) => [String(L.id), L.name]));
      layerSel = selectEl(opts(), d.layerId == null ? 'auto' : String(d.layerId), (v) => { d.layerId = v === 'auto' ? null : +v; refresh(); ch(); });
      resolved = h('div', { class: 'muted small' });
      const range = sliderRow({ label: 'Range ±', min: 0.1, max: 3, log: true, step: 0.01, value: d.range, fmt: (v) => v.toFixed(2), hint: 'How far above and below the plane to look (µm)', onInput: (v) => { d.range = v; save(d); curve.draw(); ch(); } });
      const strength = sliderRow({ label: 'Strength', min: 0, max: 2, step: 0.01, value: d.strength, fmt: (v) => v.toFixed(2), hint: 'How bright the ghosts of nearby planes are', onInput: (v) => { d.strength = v; save(d); ch(); } });
      curve = curveEditor(app, ch);
      const preset = (k) => h('button', { class: 'mini', onclick: () => { d.up = copy(PRESETS[k].pts); d.dn = copy(PRESETS[k].pts); save(d); curve.draw(); ch(); } }, PRESETS[k].label);
      const sideOnly = (side) => h('button', { class: 'mini', title: side === 'up' ? 'Only the planes above' : 'Only the planes below', onclick: () => { d.link = false; linkBox.querySelector('input').checked = false; d[side === 'up' ? 'dn' : 'up'] = [[0, 0], [1, 0]]; if (!d[side].some((p) => p[1] > 0)) d[side] = copy(PRESETS.smooth.pts); save(d); curve.draw(); ch(); } }, side === 'up' ? 'Above only' : 'Below only');
      const linkBox = check('Same above and below', d.link, (v) => { d.link = v; if (v) d.dn = copy(d.up); save(d); curve.draw(); ch(); }, 'Edit both sides together');
      // ghost colours: one for the planes above, one for those below
      const colUp = h('input', { type: 'color', value: d.colUp }), colDn = h('input', { type: 'color', value: d.colDn });
      const setCols = (up, dn) => { d.colUp = up; d.colDn = dn; colUp.value = up; colDn.value = dn; save(d); curve.draw(); ch(); };
      colUp.addEventListener('input', () => setCols(colUp.value, d.colDn));
      colDn.addEventListener('input', () => setCols(d.colUp, colDn.value));
      const head = h('div', { class: 'depth-pop-head', title: 'Drag to move this window; double-click: back to its usual place' },
        h('b', null, 'Depth in slices'), h('button', { class: 'mini', title: 'Close (Esc)', onclick: () => close() }, '✕'));
      dragBy(head);
      pop = h('div', { id: 'depthPop', class: 'depth-pop', role: 'dialog', 'aria-label': 'Depth in slices' },
        head,
        h('p', { class: 'muted small' }, 'Single plane: the plane as usual, plus faint ghosts of the planes nearby where the plane is dark, in one colour for higher slices and another for lower ones. The curve sets how much each nearby plane counts.'),
        row2('Channel', layerSel), resolved,
        row2('Plane', selectEl([['white', 'White'], ['layer', 'Channel colour']], d.plane, (v) => { d.plane = v; save(d); ch(); })),
        h('div', { class: 'depth-row' }, h('span', null, 'Ghost colours'), h('span', { class: 'depth-cols' },
          h('label', { title: 'Colour of the planes above (higher slices)' }, colUp, 'above'),
          h('label', { title: 'Colour of the planes below (lower slices)' }, colDn, 'below'),
          h('button', { class: 'mini', title: 'Swap the two colours', onclick: () => setCols(d.colDn, d.colUp) }, '⇄'),
          h('button', { class: 'mini', title: 'Back to pink above and cyan below', onclick: () => setCols(DEF_UP, DEF_DN) }, '↺'))),
        range.el, strength.el,
        h('div', { class: 'depth-curve-head' }, h('span', null, 'Attenuation'), h('span', { class: 'depth-presets' }, preset('smooth'), preset('linear'), preset('near'), preset('flat'))),
        curve.el,
        h('div', { class: 'depth-row' }, linkBox, h('span', { class: 'depth-presets' }, sideOnly('dn'), sideOnly('up'))),
        check('Colour the max projection by depth', d.proj, (v) => { d.proj = v; save(d); ch(); }, 'With Max projection on: colour each pixel by the depth of its brightest voxel (blue low, red high)'));
      pop.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } });
      document.body.append(pop);
      refresh();
    }
    function refresh() {
      if (!pop) return;
      const d = app.depth, L = depthLayer(app);
      const want = [['auto', 'Auto (ZYP1 channel)']].concat(app.layers.filter((l) => l.kind === 'intensity').map((l) => [String(l.id), l.name]));
      layerSel.innerHTML = ''; want.forEach(([v, l]) => layerSel.append(h('option', { value: v }, l)));
      layerSel.value = d.layerId == null || !want.some(([v]) => v === String(d.layerId)) ? 'auto' : String(d.layerId);
      resolved.textContent = !app.dims ? 'Load an image first.' : L ? (d.layerId == null ? 'Using ' + L.name + (app.nucRole && app.nucRole('ZYP1') === L ? ' (the ZYP1 channel)' : ' (the selected layer; set a ZYP1 channel in Analyze › Nuclei)') : '') + (L.disp.visible ? '' : ' — hidden') : 'No intensity layer.';
      curve.draw();
    }
    // Moved by dragging its title bar; it then opens where it was left (for this session), kept inside the window.
    // A double-click on the title bar puts it back in its usual place.
    let moved = null; // [left, top] (px) once dragged
    const inWindow = (x, y) => [Math.max(4, Math.min(innerWidth - (pop.offsetWidth || 316) - 4, x)), Math.max(4, Math.min(innerHeight - 40, y))];
    function dragBy(head) {
      head.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || e.target.closest('button')) return;
        e.preventDefault();
        const r = pop.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
        try { head.setPointerCapture(e.pointerId); } catch (_) { /* synthetic or lost pointer */ }
        const move = (ev) => { moved = inWindow(ev.clientX - dx, ev.clientY - dy); pop.style.left = moved[0] + 'px'; pop.style.top = moved[1] + 'px'; };
        const up = () => { head.removeEventListener('pointermove', move); head.removeEventListener('pointerup', up); head.removeEventListener('pointercancel', up); };
        head.addEventListener('pointermove', move); head.addEventListener('pointerup', up); head.addEventListener('pointercancel', up);
      });
      head.addEventListener('dblclick', (e) => { if (!e.target.closest('button')) { moved = null; place(); } });
    }
    // under the ▾ that opens it, its left edge at the button's (kept inside the window), or where it was moved to. It used to
    // open at the right edge, over the tools panel (changed 2026-12-16, requested)
    function place() {
      if (moved) { const [x, y] = inWindow(moved[0], moved[1]); pop.style.left = x + 'px'; pop.style.top = y + 'px'; return; }
      const r = more.getBoundingClientRect(), w = pop.offsetWidth || 316;
      pop.style.left = Math.max(8, Math.min(r.left, innerWidth - w - 8)) + 'px';
      pop.style.top = r.bottom + 6 + 'px';
    }
    function open() { if (!pop) build(); else refresh(); pop.classList.add('on'); place(); more.classList.add('on'); }
    function close() { if (pop) pop.classList.remove('on'); more.classList.remove('on'); }
    more.addEventListener('click', () => (pop && pop.classList.contains('on') ? close() : open()));
    document.addEventListener('pointerdown', (e) => { if (pop && pop.classList.contains('on') && !pop.contains(e.target) && !more.contains(e.target)) close(); }, true);
    addEventListener('resize', () => { if (pop && pop.classList.contains('on')) place(); });
    ui.depthRefresh = refresh;
  }
  // after the app exists (index.html makes it once every script has run)
  const wrapP = (proto, name, fn) => { const orig = proto[name]; proto[name] = function (...a) { return fn.call(this, orig, ...a); }; };
  wrapP(App.prototype, 'setVolume', function (orig, ...a) { if (this.depth) this.depth.layerId = null; const r = orig.apply(this, a); if (this.ui && this.ui.depthRefresh) this.ui.depthRefresh(); return r; });
  const start = () => { if (window.app) init(window.app); };
  if (document.readyState === 'complete' || document.readyState === 'interactive') setTimeout(start, 0); else addEventListener('DOMContentLoaded', start);

  /** What the cached slice images depend on here, besides the display version: which channel Auto picks follows the selection. */
  window.depthKey = (app) => { const d = app.depth; if (!d || !d.on) return ''; const L = app.dims ? depthLayer(app) : null; return 'd' + (L ? L.id : '-'); };
  window.depthFor = depthFor;
  window.depthAccumulate = depthAccumulate;
  window.drawDepthKey = drawDepthKey;
  window.DepthContext = { curveAt, weights, PRESETS };
})();

/* SynaptoSnap — several nuclei in one image: channel labels, nucleus proposals, and regions (one trace each).
 *
 * The core (window.NucleiCore) works on max projections only and needs nothing else from the app.
 */
(function () {
  // ------------------------------------------------------------------ small image helpers
  /** Max-pool a W×H image by f: { a, w, h }. */
  function pool(a, W, H, f) {
    const w = Math.ceil(W / f), h = Math.ceil(H / f), o = new Float32Array(w * h);
    for (let y = 0; y < H; y++) {
      const r = ((y / f) | 0) * w, s = y * W;
      for (let x = 0; x < W; x++) { const i = r + ((x / f) | 0), v = a[s + x]; if (v > o[i]) o[i] = v; }
    }
    return { a: o, w, h };
  }
  /** Gaussian blur (σ in pixels), separable, edges clamped. */
  function gauss(a, w, h, s) {
    if (!(s > 0.3)) return Float32Array.from(a);
    const r = Math.ceil(3 * s), k = [];
    let ks = 0;
    for (let i = -r; i <= r; i++) { const v = Math.exp(-(i * i) / (2 * s * s)); k.push(v); ks += v; }
    for (let i = 0; i < k.length; i++) k[i] /= ks;
    const t = new Float32Array(w * h), o = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let v = 0; for (let j = -r; j <= r; j++) v += a[y * w + Math.min(w - 1, Math.max(0, x + j))] * k[j + r]; t[y * w + x] = v; }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let v = 0; for (let j = -r; j <= r; j++) v += t[Math.min(h - 1, Math.max(0, y + j)) * w + x] * k[j + r]; o[y * w + x] = v; }
    return o;
  }
  /** Value at quantile q (0–1) of a, from every stride-th value. */
  function quantile(a, q, stride = 1) {
    const s = [];
    for (let i = 0; i < a.length; i += stride) s.push(a[i]);
    s.sort((x, y) => x - y);
    return s[Math.min(s.length - 1, Math.max(0, Math.floor(q * (s.length - 1))))];
  }
  /** Otsu threshold of the values in a (only those > floor count). */
  function otsu(a, floor = -Infinity) {
    let lo = Infinity, hi = -Infinity;
    for (const v of a) if (v > floor) { if (v < lo) lo = v; if (v > hi) hi = v; }
    if (!(hi > lo)) return hi;
    const NB = 256, hst = new Float64Array(NB);
    let n = 0;
    for (const v of a) if (v > floor) { hst[Math.min(NB - 1, ((v - lo) / (hi - lo) * NB) | 0)]++; n++; }
    let sum = 0;
    for (let i = 0; i < NB; i++) sum += i * hst[i];
    let wB = 0, sB = 0, best = 0, bt = 0;
    for (let i = 0; i < NB; i++) {
      wB += hst[i]; if (!wB) continue;
      const wF = n - wB; if (!wF) break;
      sB += i * hst[i];
      const mB = sB / wB, mF = (sum - sB) / wF, v = wB * wF * (mB - mF) ** 2;
      if (v > best) { best = v; bt = i; }
    }
    return lo + ((bt + 1) / NB) * (hi - lo);
  }
  /** 8-connected components of a boolean mask: { lab: Int32Array (0 = none), n }. */
  function components(m, w, h) {
    const lab = new Int32Array(w * h), q = new Int32Array(w * h);
    let n = 0;
    for (let s = 0; s < w * h; s++) {
      if (!m[s] || lab[s]) continue;
      n++; lab[s] = n;
      let qh = 0, qt = 0; q[qt++] = s;
      while (qh < qt) {
        const v = q[qh++], y = (v / w) | 0, x = v - y * w;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const yy = y + dy, xx = x + dx;
          if (yy < 0 || yy >= h || xx < 0 || xx >= w) continue;
          const u = yy * w + xx;
          if (m[u] && !lab[u]) { lab[u] = n; q[qt++] = u; }
        }
      }
    }
    return { lab, n };
  }
  /** Fill holes: background not connected to the image border becomes foreground. */
  function fillHoles(m, w, h) {
    const out = new Uint8Array(w * h), seen = new Uint8Array(w * h), q = new Int32Array(w * h);
    let qt = 0;
    const push = (u) => { if (!m[u] && !seen[u]) { seen[u] = 1; q[qt++] = u; } };
    for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
    for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
    for (let qh = 0; qh < qt; qh++) {
      const v = q[qh], y = (v / w) | 0, x = v - y * w;
      if (x > 0) push(v - 1); if (x < w - 1) push(v + 1); if (y > 0) push(v - w); if (y < h - 1) push(v + w);
    }
    for (let i = 0; i < w * h; i++) out[i] = m[i] || !seen[i] ? 1 : 0;
    return out;
  }
  /** Binary dilation (grow) or erosion (shrink) by a disk of radius r pixels. */
  function morph(m, w, h, r, grow) {
    const out = new Uint8Array(w * h), off = [];
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (dx * dx + dy * dy <= r * r + 0.5) off.push([dx, dy]);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let v = grow ? 0 : 1;
      for (const [dx, dy] of off) {
        const xx = x + dx, yy = y + dy, inside = xx >= 0 && xx < w && yy >= 0 && yy < h, s = inside ? m[yy * w + xx] : 0;
        if (grow && s) { v = 1; break; }
        if (!grow && !s) { v = 0; break; }
      }
      out[y * w + x] = v;
    }
    return out;
  }
  /** Distance (pixels) from each foreground pixel to the background: chamfer 3-4, two passes. */
  function distance(m, w, h) {
    const d = new Float32Array(w * h), BIG = 1e9;
    for (let i = 0; i < w * h; i++) d[i] = m[i] ? BIG : 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x; if (!d[i]) continue;
      let v = d[i];
      if (x > 0) v = Math.min(v, d[i - 1] + 3); else v = Math.min(v, 3);
      if (y > 0) { v = Math.min(v, d[i - w] + 3); if (x > 0) v = Math.min(v, d[i - w - 1] + 4); if (x < w - 1) v = Math.min(v, d[i - w + 1] + 4); } else v = Math.min(v, 3);
      d[i] = v;
    }
    for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
      const i = y * w + x; if (!d[i]) continue;
      let v = d[i];
      if (x < w - 1) v = Math.min(v, d[i + 1] + 3); else v = Math.min(v, 3);
      if (y < h - 1) { v = Math.min(v, d[i + w] + 3); if (x < w - 1) v = Math.min(v, d[i + w + 1] + 4); if (x > 0) v = Math.min(v, d[i + w - 1] + 4); } else v = Math.min(v, 3);
      d[i] = v;
    }
    for (let i = 0; i < w * h; i++) d[i] /= 3;
    return d;
  }
  /**
   * Split a mask into one region per seed (watershed on the distance map: the deepest pixels first, each joining the
   * region of a neighbour already assigned). seeds: pixel indices. Returns Int32Array labels (1 … seeds.length; 0 none).
   */
  function watershed(m, w, h, dist, seeds) {
    const lab = new Int32Array(w * h), NB = 1024;
    let mx = 0;
    for (let i = 0; i < w * h; i++) if (m[i] && dist[i] > mx) mx = dist[i];
    const level = (i) => Math.min(NB - 1, Math.floor((1 - dist[i] / (mx || 1)) * (NB - 1)));
    const buckets = Array.from({ length: NB }, () => []);
    seeds.forEach((s, k) => { lab[s] = k + 1; buckets[level(s)].push(s); });
    for (let b = 0; b < NB; b++) {
      const q = buckets[b];
      for (let qi = 0; qi < q.length; qi++) {
        const v = q[qi], y = (v / w) | 0, x = v - y * w;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const yy = y + dy, xx = x + dx;
          if (yy < 0 || yy >= h || xx < 0 || xx >= w) continue;
          const u = yy * w + xx;
          if (!m[u] || lab[u]) continue;
          lab[u] = lab[v];
          const lu = Math.max(b, level(u));
          (lu === b ? q : buckets[lu]).push(u);
        }
      }
    }
    return lab;
  }
  /** Area of the convex hull of points [[x, y]…] (monotone chain). */
  function hullArea(P) {
    if (P.length < 3) return P.length;
    P = P.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lo = [], up = [];
    for (const p of P) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
    for (let i = P.length - 1; i >= 0; i--) { const p = P[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
    const Hl = lo.slice(0, -1).concat(up.slice(0, -1));
    let A = 0;
    for (let i = 0; i < Hl.length; i++) { const a = Hl[i], b = Hl[(i + 1) % Hl.length]; A += a[0] * b[1] - b[0] * a[1]; }
    return Math.abs(A) / 2;
  }

  // ------------------------------------------------------------------ nucleus proposals
  /**
   * Propose boxes around nuclei from a max projection of the SC channel (ZYP1; ASY1 or DAPI if there is none).
   * Conservative: a missed nucleus is better than a bad box. W×H projection, sx µm per pixel.
   * 1. Max-pooled to ~0.25 µm pixels; pixels on tracks are those above 20 % of the robust range over the background.
   * 2. Track density: the share of track pixels around each place (Gaussian, σ = 0.5 µm). A nucleus at pachytene is a
   *    dense tangle; debris and background are not.
   * 3. Dense regions (Otsu on the density), closed and with holes filled, cut into nuclei by a watershed between
   *    density peaks; parts meeting across a wide neck are merged again.
   * 4. Kept only if: away from the image edge (whole nuclei), of typical size (0.45–1.9 × the median), compact
   *    (solidity ≥ 0.8, axis ratio ≤ 1.9, no tail), not spilling tracks (smeared), dense enough, and alone in its box:
   *    the box (outline plus up to 0.6 µm, cut back where it would take in another region's tracks) holds no part of
   *    another nucleus.
   * Returns { cell (µm), kept: [...], rejected: [...] } with outlines in projection pixels { x0, y0, x1, y1 } (end
   * exclusive), box (image pixels [x0, y0, x1, y1], end exclusive) and, per candidate, area (µm²), solidity, ratio,
   * reach, spill, density, foreign (other nuclei's track pixels in its outline box), why (rejections).
   */
  function proposeNuclei(mip, W, H, sx, o = {}) {
    const f = Math.max(1, Math.round((o.cell || 0.25) / sx)), cs = f * sx;
    const P = pool(mip, W, H, f), w = P.w, h = P.h;
    const med = quantile(P.a, 0.5, 3), hi = quantile(P.a, 0.995, 3), sc = hi - med || 1;
    const T = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) T[i] = (P.a[i] - med) / sc > (o.track || 0.2) ? 1 : 0;
    const Dn = gauss(T, w, h, (o.sigma || 0.5) / cs);
    const t0 = Math.max(o.minDensity || 0.04, otsu(Dn, 0.01));
    // dense regions, closed (0.5 µm) and with holes filled: whole nuclei, touching ones still joined
    const cr = Math.max(1, Math.round(0.5 / cs));
    let mask = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) mask[i] = Dn[i] > t0 ? 1 : 0;
    mask = fillHoles(morph(morph(mask, w, h, cr, true), w, h, cr, false), w, h);
    // One seed per tangle: the peaks of the track density smoothed at σ = 1.5 µm (about half a nucleus's radius: one
    // peak per nucleus, also where nuclei touch), inside the mask; then a watershed on that density between the seeds.
    const dist = distance(mask, w, h), Ds = gauss(T, w, h, (o.seedSigma || 1.5) / cs), pr = Math.max(2, Math.round(1.0 / cs));
    const seeds = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x, v = Ds[i];
      if (!mask[i] || v < 1.5 * t0 * 0.5) continue;
      let top = true;
      for (let dy = -pr; dy <= pr && top; dy++) for (let dx = -pr; dx <= pr; dx++) {
        const yy = y + dy, xx = x + dx;
        if ((dx || dy) && yy >= 0 && yy < h && xx >= 0 && xx < w && (Ds[yy * w + xx] > v || (Ds[yy * w + xx] === v && yy * w + xx < i))) { top = false; break; }
      }
      if (top) seeds.push(i);
    }
    // parts of the mask with no density peak of their own (often nuclei cut by the image edge): a seed at the deepest
    // place of each, so the watershed does not flood them from a neighbour
    const rSeed = Math.max(2, Math.round(1.2 / cs)), far = Math.round(3.0 / cs), dmax = [];
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x, d = dist[i];
      if (d < rSeed) continue;
      let top = true;
      for (let dy = -1; dy <= 1 && top; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && dist[i + dy * w + dx] > d) { top = false; break; }
      if (top) dmax.push(i);
    }
    dmax.sort((a, b) => dist[b] - dist[a]);
    for (const i of dmax) {
      const y = (i / w) | 0, x = i - y * w;
      if (seeds.every((s) => { const sy = (s / w) | 0, sx2 = s - sy * w; return Math.hypot(x - sx2, y - sy) > far; })) seeds.push(i);
    }
    const lab = watershed(mask, w, h, Ds, seeds);
    // Merge parts that meet across a wide neck: two touching nuclei meet at a narrow waist, while the parts of one
    // lobed or elongated nucleus meet where the mask is nearly as deep as at their centres.
    // Track density along the border between two parts against inside them: tracks of two nuclei that touch thin out
    // where they meet, those of one nucleus do not.
    const peak = new Float32Array(seeds.length + 1), dSum = new Float64Array(seeds.length + 1), dN = new Float64Array(seeds.length + 1);
    const neck = new Map(), bSum = new Map(), parent = Int32Array.from({ length: seeds.length + 1 }, (_, i) => i);
    const root = (a) => { while (parent[a] !== a) a = parent[a] = parent[parent[a]]; return a; };
    for (let i = 0; i < w * h; i++) if (lab[i]) { if (dist[i] > peak[lab[i]]) peak[lab[i]] = dist[i]; dSum[lab[i]] += Dn[i]; dN[lab[i]]++; }
    for (let y = 0; y < h - 1; y++) for (let x = 0; x < w - 1; x++) {
      const i = y * w + x, a = lab[i];
      if (!a) continue;
      for (const j of [i + 1, i + w, i + w + 1]) {
        const b = lab[j];
        if (!b || b === a) continue;
        const k = a < b ? a * 65536 + b : b * 65536 + a, v = Math.min(dist[i], dist[j]);
        if (!(neck.get(k) >= v)) neck.set(k, v);
        const s = bSum.get(k) || [0, 0]; s[0] += (Dn[i] + Dn[j]) / 2; s[1]++; bSum.set(k, s);
      }
    }
    const pairs = [...neck].sort((p, q) => q[1] - p[1]), necks = [];
    for (const [k, v] of pairs) {
      const a = root(Math.floor(k / 65536)), b = root(k % 65536);
      if (a === b) continue;
      const ratio = v / Math.min(peak[a], peak[b]), s = bSum.get(k), valley = (s[0] / s[1]) / Math.min(dSum[a] / dN[a], dSum[b] / dN[b]);
      if (o.debug) { const sa = seeds[Math.floor(k / 65536) - 1], sb = seeds[(k % 65536) - 1]; necks.push({ a: [sa % w, (sa / w) | 0], b: [sb % w, (sb / w) | 0], ratio: +ratio.toFixed(2), valley: +valley.toFixed(2), neck: +(v * cs).toFixed(2), peaks: [+(peak[a] * cs).toFixed(2), +(peak[b] * cs).toFixed(2)] }); }
      if (ratio >= (o.neck || 0.9)) { parent[b] = a; peak[a] = Math.max(peak[a], peak[b]); dSum[a] += dSum[b]; dN[a] += dN[b]; }
    }
    for (let i = 0; i < w * h; i++) if (lab[i]) lab[i] = root(lab[i]);
    const describe = (pix) => {
      let x0 = w, y0 = h, x1 = -1, y1 = -1, sx1 = 0, sy1 = 0, sxx = 0, syy = 0, sxy = 0, dens = 0;
      const pts = [];
      for (const i of pix) {
        const y = (i / w) | 0, x = i - y * w;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        sx1 += x; sy1 += y; sxx += x * x; syy += y * y; sxy += x * y; dens += Dn[i];
        pts.push([x, y], [x + 1, y], [x, y + 1], [x + 1, y + 1]);
      }
      const n = pix.length, mx = sx1 / n, my = sy1 / n, cxx = sxx / n - mx * mx, cyy = syy / n - my * my, cxy = sxy / n - mx * my;
      const tr = cxx + cyy, dt = Math.sqrt((cxx - cyy) ** 2 + 4 * cxy * cxy), l1 = (tr + dt) / 2, l2 = Math.max(1e-9, (tr - dt) / 2);
      // reach: how far the region extends from its centre (98th percentile), over the radius of a disk of its area:
      // about 1.1–1.3 for a compact nucleus, more where a smeared tail sticks out
      const dd = pix.map((i) => { const y = (i / w) | 0, x = i - y * w; return Math.hypot(x + 0.5 - mx - 0.5, y + 0.5 - my - 0.5); }).sort((a, b) => a - b);
      const reach = dd[Math.floor(0.98 * (dd.length - 1))] / Math.sqrt(n / Math.PI);
      return { pix, n, area: n * cs * cs, x0, y0, x1: x1 + 1, y1: y1 + 1, cx: mx, cy: my, solidity: n / Math.max(1, hullArea(pts)), ratio: Math.sqrt(l1 / l2), reach, density: dens / n };
    };
    // the regions: watershed parts, and parts of the mask no seed reached (too thin for a nucleus)
    const groups = Array.from({ length: seeds.length + 1 }, () => []), rest = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) { if (lab[i]) groups[lab[i]].push(i); else if (mask[i]) rest[i] = 1; }
    const C = components(rest, w, h), extra = Array.from({ length: C.n }, () => []);
    for (let i = 0; i < w * h; i++) if (C.lab[i]) extra[C.lab[i] - 1].push(i);
    let cands = [];
    for (const g of groups.concat(extra)) {
      if (!g.length) continue;
      const c = describe(g);
      if (c.area >= (o.minArea || 2)) cands.push(c);
    }
    // typical nucleus size: the median of the larger regions
    const areas = cands.map((c) => c.area).filter((a) => a >= 10).sort((a, b) => a - b);
    const typ = areas.length ? areas[areas.length >> 1] : 50;
    // smears: track pixels just outside a region (within 1.5 µm) that belong to no other nucleus-sized region (a
    // fragment beside it counts: that is where a smeared nucleus's tracks went), against those inside
    const own = new Uint8Array(w * h);
    for (const c of cands) if (c.area >= 0.45 * typ) for (const i of c.pix) own[i] = 1;
    const ring = Math.round(1.5 / cs);
    cands.forEach((c, k) => {
      let inside = 0, outside = 0;
      for (const i of c.pix) inside += T[i];
      const X0 = Math.max(0, c.x0 - ring), X1 = Math.min(w, c.x1 + ring), Y0 = Math.max(0, c.y0 - ring), Y1 = Math.min(h, c.y1 + ring);
      const near = new Uint8Array((X1 - X0) * (Y1 - Y0)), bw = X1 - X0;
      for (const i of c.pix) { const y = (i / w) | 0, x = i - y * w; near[(y - Y0) * bw + (x - X0)] = 1; }
      const grown = morph(near, bw, Y1 - Y0, ring, true);
      for (let y = Y0; y < Y1; y++) for (let x = X0; x < X1; x++) { const j = (y - Y0) * bw + (x - X0), i = y * w + x; if (grown[j] && !near[j] && !own[i] && T[i]) outside++; }
      c.spill = inside ? outside / inside : 1;
    });
    // One nucleus per box. The tracks of other nuclei (neighbours, smeared ones, pieces of them) must stay out of it.
    // Each side gets a margin of up to 0.6 µm, less where that would take in another region's tracks. A nucleus whose
    // own outline box already holds another's tracks (more than `foreign` pixels, about 0.5 µm of track) cannot be cut
    // down to itself, and is left out. Specks of debris (regions under a tenth of a typical nucleus) do not count for
    // that, but margins keep clear of them too.
    const lbl = new Int32Array(w * h), W1 = w + 1;
    cands.forEach((c, k) => { for (const i of c.pix) lbl[i] = k + 1; });
    const prefix = (keep) => {
      const S = new Int32Array(W1 * (h + 1));
      for (let y = 0; y < h; y++) { let row = 0; for (let x = 0; x < w; x++) { const i = y * w + x; if (T[i] && lbl[i] && keep(cands[lbl[i] - 1])) row++; S[(y + 1) * W1 + x + 1] = S[y * W1 + x + 1] + row; } }
      return (r) => S[r[3] * W1 + r[2]] - S[r[1] * W1 + r[2]] - S[r[3] * W1 + r[0]] + S[r[1] * W1 + r[0]];
    };
    const inAny = prefix(() => true), inNuc = prefix((c) => c.area >= 0.1 * typ);
    const M = Math.ceil((o.margin != null ? o.margin : 0.6) / cs - 1e-9), mFull = Math.round((o.margin != null ? o.margin : 0.6) / sx);
    const tol = o.foreign != null ? o.foreign : Math.max(1, Math.round(0.5 / cs));
    for (const c of cands) {
      let ownT = 0;
      for (const i of c.pix) ownT += T[i];
      const rect = (a) => [Math.max(0, c.x0 - a[0]), Math.max(0, c.y0 - a[1]), Math.min(w, c.x1 + a[2]), Math.min(h, c.y1 + a[3])];
      const core = rect([0, 0, 0, 0]);
      c.foreign = inNuc(core) - (c.area >= 0.1 * typ ? ownT : 0);
      const any0 = inAny(core);
      // the widest margins (most in total, then the narrowest side widest) that take in nothing more of anything else
      let best = { a: [0, 0, 0, 0], s: -1, mn: -1 };
      for (let l = 0; l <= M; l++) for (let t = 0; t <= M; t++) for (let r = 0; r <= M; r++) for (let b = 0; b <= M; b++) {
        const s = l + t + r + b, mn = Math.min(l, t, r, b);
        if (s < best.s || (s === best.s && mn <= best.mn)) continue;
        if (inAny(rect([l, t, r, b])) <= any0) best = { a: [l, t, r, b], s, mn };
      }
      const mg = best.a.map((a) => Math.min(mFull, a * f));
      c.margin = mg.map((m) => +(m * sx).toFixed(2));
      c.box = [Math.max(0, c.x0 * f - mg[0]), Math.max(0, c.y0 * f - mg[1]), Math.min(W, c.x1 * f + mg[2]), Math.min(H, c.y1 * f + mg[3])];
    }
    // cut by the image edge: the region reaches the edge (within 1 µm) and its centre is closer to it than about a
    // typical nucleus's radius (debris beside a whole nucleus can reach the edge too)
    const edge = Math.ceil((o.edge || 1.0) / cs), rTyp = Math.sqrt(typ / Math.PI) / cs, kept = [], rejected = [];
    for (const c of cands) {
      const why = [];
      const near = [[c.x0 <= edge, c.cx], [c.y0 <= edge, c.cy], [c.x1 >= w - edge, w - c.cx], [c.y1 >= h - edge, h - c.cy]];
      if (near.some(([touch, d]) => touch && d < 0.9 * rTyp)) why.push('cut by the image edge');
      if (c.area < 0.45 * typ) why.push('small (a fragment?)');
      if (c.area > 1.9 * typ) why.push('large (nuclei together?)');
      if (c.solidity < (o.solidity || 0.8)) why.push('irregular outline');
      if (c.ratio > (o.ratio || 1.9)) why.push('elongated (smeared?)');
      if (c.reach > (o.reach || 1.45)) why.push('a tail sticks out (smeared?)');
      if (c.spill > (o.spill || 0.1)) why.push('tracks spill out (smeared?)');
      if (c.density < 1.25 * t0) why.push('sparse');
      if (c.foreign > tol) why.push('part of another nucleus in its box');
      c.why = why;
      (why.length ? rejected : kept).push(c);
    }
    kept.sort((a, b) => a.cy - b.cy || a.cx - b.cx);
    return { f, cell: cs, w, h, t0, typical: typ, kept, rejected, density: Dn, mask, labels: lab, necks };
  }

  window.NucleiCore = { pool, gauss, quantile, otsu, components, fillHoles, morph, distance, watershed, hullArea, proposeNuclei };

  // ================================================================== the app: channel labels, regions, one trace each
  if (typeof App === 'undefined' || typeof UI === 'undefined') return; // the core alone (tests)
  // The built-in channel labels ("roles" in the code), what each does (hover text), and a few words for the label menu
  const ROLES = ['ZYP1', 'ASY1', 'HEI10', 'DAPI'];
  const ROLE_TIP = {
    ZYP1: 'the synaptonemal complex: chromosomes are traced, and nuclei found, on it',
    ASY1: 'chromosome axes: after a split, the unpaired axes follow it',
    HEI10: 'crossover foci', DAPI: 'DNA',
  };
  const ROLE_SHORT = { ZYP1: 'synaptonemal complex', ASY1: 'axes', HEI10: 'crossover foci', DAPI: 'DNA' };
  // Roles used to be remembered by channel name across files (this key); no longer, so the stale list is dropped
  try { localStorage.removeItem('synaptoSnap.channelRoles'); } catch (e) { /* storage off */ }
  // Labels you add (＋ New label) are offered for every image: the names alone are kept, in this browser. Which channel
  // has which label stays with each image (its regions file).
  const LABELS_KEY = 'synaptoSnap.channelLabels';
  const myLabels = () => { try { const a = JSON.parse(localStorage.getItem(LABELS_KEY) || '[]'); return Array.isArray(a) ? a.filter((s) => typeof s === 'string' && s.trim()) : []; } catch (e) { return []; } };
  const saveMyLabels = (a) => { try { localStorage.setItem(LABELS_KEY, JSON.stringify(a)); } catch (e) { /* storage off */ } };
  const cleanLabel = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, 24);
  const frame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
  // the house state colours (index.html :root): teal done, gold to do, coral left out; proposals in a light steel blue
  const COLOR = { active: '#ffffff', traced: '#77c3b9', proposed: '#96a8c1', other: '#debb1d', rejected: '#ec585b' };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const unsaved = (t) => !!t && (t.edits || 0) > (t.savedEdits || 0);
  // A region box (voxels [x0, y0, z0, x1, y1, z1], end exclusive) as a slice view sees it: [u0, v0, u1, v1] along that
  // view's image axes (XY: x, y; XZ: x, z; YZ: z, y), and back. So one box is drawn and edited the same way in every pane.
  const AX = { xy: [0, 1], xz: [0, 2], yz: [2, 1] };
  const uvOf = (b, axis) => { const [i, j] = AX[axis]; return [b[i], b[j], b[i + 3], b[j + 3]]; };
  const withUV = (b, axis, q) => { const [i, j] = AX[axis], o = b.slice(); o[i] = q[0]; o[j] = q[1]; o[i + 3] = q[2]; o[j + 3] = q[3]; return o; };
  /** How much two region boxes overlap in XY, as a share of the smaller (0–1). */
  const nucOverlap = (a, b) => {
    const ix = Math.max(0, Math.min(a[3], b[3]) - Math.max(a[0], b[0])), iy = Math.max(0, Math.min(a[4], b[4]) - Math.max(a[1], b[1]));
    return (ix * iy) / Math.max(1, Math.min((a[3] - a[0]) * (a[4] - a[1]), (b[3] - b[0]) * (b[4] - b[1])));
  };
  /** May this page write to file handle h? Asks the browser when it has not said yet. */
  async function canWrite(h) {
    try { return (await h.queryPermission({ mode: 'readwrite' })) === 'granted' || (await h.requestPermission({ mode: 'readwrite' })) === 'granted'; } catch (e) { return false; }
  }

  Object.assign(App.prototype, {
    // ------------------------------------------------------------ channel labels (the label chips in Layers)
    /** The image's channels (the opened ones, in file order): the layers that can have a label. */
    nucChannels() {
      if (!this.dims) return [];
      const N = this.dims[0] * this.dims[1] * this.dims[2];
      const all = this.layers.filter((L) => L.kind === 'intensity' && L.data && L.data.length === N);
      const orig = all.filter((L) => L.source && L.source.c != null);
      return (orig.length ? orig : all).slice().sort((a, b) => (a.source && b.source ? (a.source.c - b.source.c) || 0 : 0));
    },
    /**
     * Each channel's label: { [layer id]: { role, how: 'set' | 'file' } }, for this image only. Each image starts with
     * none: labels are not carried over from earlier files by channel name (Zeiss names such as "ChS1-T1" repeat across
     * files, so an earlier file's choices came back where they did not belong). A regions file brings the labels saved
     * with it ('file'). Nothing is guessed: the guess from the images (and the excitation wavelengths) was removed on
     * 2026-12-17, being too often wrong. Channels no longer open drop out (layer ids are never reused, so a new image
     * starts with none).
     */
    nucRoleMap() {
      const R = this._nucRoles || (this._nucRoles = { map: {} }), ids = new Set(this.nucChannels().map((L) => String(L.id)));
      for (const id of Object.keys(R.map)) if (!ids.has(id)) delete R.map[id];
      return R.map;
    },
    /** The channel with this label, or null. */
    nucRole(role) {
      const m = this.nucRoleMap();
      return this.nucChannels().find((L) => m[L.id] && m[L.id].role === role) || null;
    },
    /** A layer's label, or '' (a channel with none, or not a channel). */
    nucLabelOf(L) { const v = L ? this.nucRoleMap()[L.id] : null; return (v && v.role) || ''; },
    /**
     * Set a channel's label ('' for none), for this image (saved in its regions file). A label is held by one channel at
     * a time: giving it to this one takes it from the one that had it (never refused).
     */
    nucSetRole(L, role) {
      const m = this.nucRoleMap();
      if (role) for (const C of this.nucChannels()) if (C !== L && m[C.id] && m[C.id].role === role) delete m[C.id];
      if (role) m[L.id] = { role, how: 'set' }; else delete m[L.id];
      // the ZYP1 channel is what chromosomes are traced on: the tracing form follows
      const f = role === 'ZYP1' && this.ui.anaForms && this.ui.anaForms.trace, s = f && f.inputSel && f.inputSel[0];
      if (s && [...s.options].some((o) => o.value === String(L.id)) && s.value !== String(L.id)) { s.value = String(L.id); f.inputChanged(0); }
      this.ui.refreshLayers();
      this.ui.refreshNuclei();   // the regions' "not saved yet": the labels are saved with them
      if (this.trace) this.ui.refreshTrace();
    },
    /** The labels to offer: the built-in ones, then those you added, then any other a channel has (from a regions file). */
    nucLabels() {
      const out = [], seen = new Set();
      const add = (s) => { const k = s && s.toLowerCase(); if (k && !seen.has(k)) { seen.add(k); out.push(s); } };
      ROLES.forEach(add); myLabels().forEach(add); Object.values(this.nucRoleMap()).forEach((v) => add(v.role));
      return out;
    },
    /** Add a label to those offered for every image (＋ New label). Returns it as offered (a known one's spelling), or ''. */
    nucAddLabel(s) {
      s = cleanLabel(s);
      if (!s) return '';
      const known = this.nucLabels().find((x) => x.toLowerCase() === s.toLowerCase()) || s;
      if (!ROLES.includes(known) && !myLabels().includes(known)) saveMyLabels(myLabels().concat(known));
      return known;
    },
    /** Stop offering a label you added (a channel that has it keeps it). */
    nucForgetLabel(s) { saveMyLabels(myLabels().filter((x) => x !== s)); },
    /** The channel nuclei are found on: ZYP1, else ASY1, else the most line-like channel, else DAPI. */
    nucMarker() { return this.nucRole('ZYP1') || this.nucRole('ASY1') || this.traceSCChannel() || this.nucRole('DAPI'); },

    // ------------------------------------------------------------ regions
    nucState() {
      // pins: notes placed in the image (notes.js); imageNote: the whole image's notes (as a region's r.note)
      return this._nuc || (this._nuc = { list: [], active: null, nextId: 1, imageTrace: null, imageRef: null, rejected: [], undo: [], info: '', labels: null, draft: null,
        pins: [], pinUndo: [], nextPin: 0, imageNote: '' });
    },
    nucActive() { const N = this._nuc; return N && N.active != null ? N.list.find((r) => r.id === N.active) || null : null; },
    /** A region's trace (the one being edited for the selected region). */
    nucTraceOf(r) { return r === this.nucActive() ? this.trace : r.trace; },
    /**
     * The nuclei's traces shown alongside the one being edited: all of them while the whole image is shown (no nucleus
     * selected) and in Edit regions; none while a nucleus is selected (its region is the clipping box).
     */
    nucOtherTraces() {
      const N = this._nuc;
      if (!N || !N.list.length || (N.active != null && this.tool !== 'regions')) return [];
      return N.list.map((r) => this.nucTraceOf(r)).filter((t) => t && t !== this.trace && t.edges && t.edges.length);
    },
    /**
     * The points that place trace t (µm): its chromosomes' paths, or all its paths when none is assigned. all: every
     * point (for its extent); otherwise at most ~4000 of them, evenly spread.
     */
    nucTracePoints(t, all = false) {
      const k2 = t.edgeChrom2 || [];
      let E = t.edges.filter((e, i) => t.edgeChrom[i] > 0 || k2[i] > 0);
      if (!E.length) E = t.edges;
      const n = E.reduce((s, e) => s + e.pts.length, 0), step = all ? 1 : Math.max(1, Math.ceil(n / 4000)), out = [];
      let i = 0;
      for (const e of E) for (const p of e.pts) if (i++ % step === 0) out.push(p);
      return out;
    },
    /**
     * The region holding most of trace t (nucTracePoints, in XY) and the share of it there (0–1), the smaller region
     * on a tie; null without regions. among: the regions to look in (default: all).
     */
    nucRegionFor(t, among = null) {
      const list = among || (this._nuc ? this._nuc.list : []);
      if (!list.length || !t || !t.edges || !t.edges.length) return null;
      const [sx, sy] = this.spacing, pts = this.nucTracePoints(t);
      if (!pts.length) return null;
      let best = null;
      for (const r of list) {
        const b = r.box, area = (b[3] - b[0]) * (b[4] - b[1]);
        let n = 0;
        for (const p of pts) { const x = Math.round(p[0] / sx), y = Math.round(p[1] / sy); if (x >= b[0] && x < b[3] && y >= b[1] && y < b[4]) n++; }
        const f = n / pts.length;
        if (!best || f > best.f + 1e-9 || (Math.abs(f - best.f) <= 1e-9 && area < best.area)) best = { r, f, area };
      }
      return best;
    },
    /**
     * Grow region r to take in trace t (nucTracePoints, with a 0.3 µm margin) where it sticks out, so none of it is cut
     * off when the nucleus is shown (the box is the clipping box then). Returns true when the region grew.
     */
    nucFitTrace(r, t) {
      const pts = this.nucTracePoints(t, true);
      if (!pts.length) return false;
      const [W, H, D] = this.dims, [sx, sy, sz] = this.spacing, b = r.box;
      let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
      for (const p of pts) {
        const x = Math.round(p[0] / sx), y = Math.round(p[1] / sy), z = Math.round(p[2] / sz);
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z;
      }
      if (x0 >= b[0] && x1 < b[3] && y0 >= b[1] && y1 < b[4] && z0 >= b[2] && z1 < b[5]) return false;
      const m = Math.max(1, Math.round(0.3 / sx)), mz = Math.max(1, Math.round(0.3 / sz));
      r.box = [Math.min(b[0], Math.max(0, x0 - m)), Math.min(b[1], Math.max(0, y0 - m)), Math.min(b[2], Math.max(0, z0 - mz)),
        Math.max(b[3], Math.min(W, x1 + 1 + m)), Math.max(b[4], Math.min(H, y1 + 1 + m)), Math.max(b[5], Math.min(D, z1 + 1 + mz))];
      return true;
    },
    /**
     * The whole image's trace (opened or traced before there were regions) is a nucleus the user has given, and is taken
     * as one: once there are regions it always gets one. It goes to the region holding at least half of it (as opening a
     * trace file does) when that region has no trace yet, and the region grows to hold all of it; otherwise it gets a
     * region of its own around its paths. Proposals (Find nuclei, untouched) that its region then mostly covers go: the
     * trace says that is one nucleus. Its labels move into the layer all nuclei share. Returns the region, or null.
     */
    nucAdoptImageTrace(always = false) {
      const N = this._nuc;
      // (always: Find nuclei ran, so regions are in use, even if it found none)
      if (!N || (!N.list.length && !always)) return null;
      N.lastAdopt = null;
      const whole = N.active == null, t = whole ? this.trace : N.imageTrace;
      if (!t || !t.edges || !t.edges.length || t.maskLocal) return null;
      const fit = this.nucRegionFor(t);
      let r = fit && fit.f >= 0.5 ? fit.r : null, made = false;
      if (r) { const t0 = this.nucTraceOf(r); if (t0 && t0.edges && t0.edges.length) r = null; }
      if (r) this.nucFitTrace(r, t);
      else {
        const nm = t.file && t.file.name ? t.file.name.replace(/\.traces$/i, '') : undefined;
        r = this.nucAdd(this.nucBoxAround(t), { name: nm, source: nm ? 'imported' : 'drawn' });
        made = true;
      }
      const dropped = this.nucDropCovered(r);
      N.lastAdopt = { r, made, dropped };
      t.tip = null; t.sel = null; t.anchor = null; t.linkFrom = null; t.sugg = null;
      const oldL = t.labelsLayer, oldM = t.maskLayer;
      if (oldL || oldM) {
        // its tube, cut to the region; its labels into the layer all nuclei share
        const [W, H, D] = this.dims, b = r.box, box = { x0: b[0], y0: b[1], z0: b[2], w: b[3] - b[0], h: b[4] - b[1], d: b[5] - b[2], W, H, D };
        t.maskLocal = { box, data: oldM && oldM.data && oldM.data.length === W * H * D ? this.roiCrop(oldM.data, box) : null };
        t.maskLayer = null; t.labelsLayer = this.nucLabelsLayer(); t._labels = null;
        const keep = this.trace;
        this.trace = t;
        try { this.traceRefreshLabels(true); } finally { this.trace = keep; }
        // its whole-image layers go: its labels are in the shared layer now, and an opened file's tube was made for it
        const used = (L) => [N.imageTrace, this.trace, ...N.list.map((q) => q.trace)].some((x) => x && x !== t && (x.labelsLayer === L || x.maskLayer === L));
        if (oldL && oldL !== t.labelsLayer && this.layers.includes(oldL) && !used(oldL)) this.removeLayer(oldL.id);
        if (oldM && oldM.madeForTrace === t && this.layers.includes(oldM) && !used(oldM)) this.removeLayer(oldM.id);
      }
      if (whole) { this.trace = null; this.traceRef = null; } else { N.imageTrace = null; N.imageRef = null; }
      if (r === this.nucActive()) { this.trace = t; this.traceRef = null; } else { r.trace = t; r.traceRef = null; }
      this.ui.refreshTrace(); this.ui.refreshNuclei(); this.requestRender();
      return r;
    },
    /** What nucAdoptImageTrace did, for the line under the Nuclei buttons ('' when it did nothing). */
    nucAdoptNote(r) {
      const t = r && this.nucTraceOf(r), a = this._nuc && this._nuc.lastAdopt && this._nuc.lastAdopt.r === r ? this._nuc.lastAdopt : null;
      if (!t) return '';
      const name = `The whole image's trace${t.file ? ' (' + t.file.name + ')' : ''}`;
      return (a && a.made ? ` ${name} is a nucleus of its own: it has a region around it now (${r.name}).` : ` ${name} lies in ${r.name}, so it is now that nucleus's trace.`) +
        (a && a.dropped.length ? ` ${a.dropped.length === 1 ? 'A proposed region it covers' : a.dropped.length + ' proposed regions it covers'} (${a.dropped.join(', ')}) went: the trace is one nucleus.` : '');
    },
    /**
     * Proposed regions (Find nuclei, not edited, no trace) that region r, holding a trace, mostly covers (over half of
     * the smaller in XY) go: the trace says that is one nucleus. Returns their names.
     */
    nucDropCovered(r) {
      const N = this._nuc, b = r.box, gone = [];
      N.list = N.list.filter((q) => {
        if (q === r || q.source !== 'proposed' || q.edited || q.id === N.active) return true;
        const t = this.nucTraceOf(q);
        if (t && t.edges && t.edges.length) return true;
        if (nucOverlap(q.box, b) <= 0.5) return true;
        gone.push(q.name);
        return false;
      });
      return gone;
    },
    /** A region box (voxels [x0, y0, z0, x1, y1, z1], end exclusive) as a clipping box (0–1). */
    nucNorm(b) { const [W, H, D] = this.dims; return [b[0] / W, b[1] / H, b[2] / D, b[3] / W, b[4] / H, b[5] / D]; },
    nucAdd(box, o = {}) {
      const N = this.nucState(), id = N.nextId++;
      // a new region: the lowest "Nucleus n" not taken; a name given that is taken gets a number ("nucA (2)")
      let name = o.name;
      const used = new Set(N.list.map((r) => r.name));
      if (!name) { let k = 1; while (used.has('Nucleus ' + k)) k++; name = 'Nucleus ' + k; }
      else if (used.has(name)) { let k = 2; while (used.has(`${o.name} (${k})`)) k++; name = `${o.name} (${k})`; }
      const r = { id, name, box: box.map((v) => Math.round(v)), source: o.source || 'drawn', trace: null, traceRef: null, note: o.note ? String(o.note) : '' };
      N.list.push(r);
      return r;
    },
    /** Remember the regions (boxes, names, which is selected) for Ctrl+Z in Edit regions. */
    nucSnapshot() {
      const N = this.nucState();
      N.undo.push({ list: N.list.map((r) => ({ r, box: r.box.slice(), name: r.name })), active: N.active, rejected: N.rejected.slice() });
      if (N.undo.length > 50) N.undo.shift();
    },
    /**
     * Accept left-out proposal i (Edit regions: Enter, or Accept in the Nuclei panel): it becomes a region like any
     * other, with its depth from the signal (nucZRange) as for one you draw, kept by Find nuclei, and selected so it can
     * be adjusted straight away.
     */
    nucAcceptRejected(i) {
      const N = this._nuc, c = N && N.rejected[i];
      if (!c) return;
      this.nucSnapshot();
      const z = this.nucZRange([c.box[0], c.box[1], 0, c.box[3], c.box[4], this.dims[2]]);
      const r = this.nucAdd([c.box[0], c.box[1], z[0], c.box[3], c.box[4], z[1]], { source: 'proposed' });
      r.edited = true;
      N.rejected = N.rejected.filter((x) => x !== c); N.rejSel = null;
      const ad = this.nucAdoptImageTrace();
      this.nucSelect(r.id);
      if (this.view === 'ortho') this.nucCursorTo(r);
      N.info = `Accepted ${r.name} (left out as ${c.why[0]}).` + this.nucAdoptNote(ad);
      this.status(N.info);
      this.ui.refreshNuclei(); this.requestRender(); // (3D too: its region boxes)
    },
    /** Remove left-out proposal i from the list (Edit regions: Delete, or Delete in the Nuclei panel). */
    nucDismissRejected(i) {
      const N = this._nuc, c = N && N.rejected[i];
      if (!c) return;
      this.nucSnapshot();
      N.rejected = N.rejected.filter((x) => x !== c); N.rejSel = null;
      this.ui.refreshNuclei(); this.requestRender(); // (3D too: its region boxes)
    },
    /** In Ortho, the slices through the middle of region r, so its XZ and YZ panes show it. */
    nucCursorTo(r) {
      const b = r.box;
      this.cursor = [(b[0] + b[3] - 1) >> 1, (b[1] + b[4] - 1) >> 1, (b[2] + b[5] - 1) >> 1];
      this.cursorChanged();
    },
    nucUndo() {
      const N = this._nuc;
      if (!N || !N.undo.length) return this.toast('No region change to undo');
      const s = N.undo.pop();
      if (s.rejected) { N.rejected = s.rejected; N.rejSel = null; }
      if (N.active != null && !s.list.some((x) => x.r.id === N.active)) this.nucSelect(null, { noView: true });
      const had = new Set(N.list);
      N.list = s.list.map((x) => { x.r.box = x.box; x.r.name = x.name; return x.r; });
      // a region undone out of existence: its labels go; a deleted one back: its labels too
      const keepT = new Set(N.list.map((r) => this.nucTraceOf(r)));
      for (const r of had) if (!N.list.includes(r)) { const t = this.nucTraceOf(r); if (t && t.maskLocal && !keepT.has(t)) this.nucClearLabels(t); }
      for (const r of N.list) if (!had.has(r)) this.nucRefillLabels(this.nucTraceOf(r));
      if (s.active !== N.active) this.nucSelect(s.active, { noView: this.tool === 'regions' });
      this.ui.refreshNuclei(); this.requestRender(); // (3D too: its region boxes)
    },
    async nucDelete(id) {
      const N = this._nuc, r = N && N.list.find((x) => x.id === id);
      if (!r) return;
      const t = this.nucTraceOf(r);
      if (t && t.edges && t.edges.length && !(await this.ui.confirmDialog('Delete ' + r.name + '?', unsaved(t) ? `Its trace has changes that are not saved to a file. They are lost with the region.` : `Its trace goes with it (its file, if saved, stays).`, 'Delete'))) return;
      this.nucSnapshot();
      if (r === this.nucActive()) this.nucSelect(null, { noView: this.tool === 'regions' });
      N.list = N.list.filter((x) => x !== r);
      if (t && t.maskLocal && t.labelsLayer) this.nucClearLabels(t);
      this.ui.refreshNuclei(); this.requestRender();
    },
    nucRename(id, name) {
      const r = this._nuc && this._nuc.list.find((x) => x.id === id);
      if (!r || !name || !name.trim()) return;
      this.nucSnapshot();
      r.name = name.trim();
      this.ui.refreshNuclei(); this.ui.refreshTrace(); this.requestRender(); // (3D too: its region boxes)
    },
    /**
     * A region's notes (free text, per nucleus). They are saved in the regions file (Export…), not in the .traces files:
     * SNT checks those against the format's DTD and would not keep anything else. Until exported they count as unsaved
     * (closing the page asks first).
     */
    nucSetNote(id, text) {
      const N = this.nucState(), r = id != null ? N.list.find((x) => x.id === id) : null;
      if (id != null && !r) return;
      // id null: the whole image's notes (one nucleus the size of the volume, while there are no regions)
      if (((r ? r.note : N.imageNote) || '') === text) return;
      if (r) r.note = text; else N.imageNote = text;
      N.notesUnsaved = true;
    },
    /**
     * Select a region (null: the whole image): its trace becomes the one shown and edited (the one shown before is kept
     * with its region), and the clipping box moves smoothly to the region. o.instant: no animation; o.noView: leave the
     * clipping box alone.
     */
    nucSelect(id, o = {}) {
      const N = this.nucState(), cur = this.nucActive(), next = id != null ? N.list.find((r) => r.id === id) || null : null;
      if (cur !== next) {
        const t = this.trace;
        if (t) { t.tip = null; t.sel = null; t.anchor = null; t.linkFrom = null; t.sugg = null; }
        if (cur) { cur.trace = this.trace; cur.traceRef = this.traceRef; } else { N.imageTrace = this.trace; N.imageRef = this.traceRef; }
        N.active = next ? next.id : null;
        this.trace = next ? next.trace : N.imageTrace;
        this.traceRef = next ? next.traceRef : N.imageRef;
        this.selectedLabel = 0; this.traceStroke = null; this.traceHoverAt = null;
      }
      if (!o.noView && this.tool !== 'regions') {
        const target = next ? this.nucNorm(next.box) : [0, 0, 0, 1, 1, 1];
        // instant: a move still under way (to the nucleus picked before) stops first, or it would carry the box off again
        if (o.instant) { cancelAnimationFrame(this._nucAnim); this._nucAnimating = false; this.rs.box = target; this.boxChanged(); this.ui.refreshRender(); } else this.nucAnimateBox(target);
      }
      this.ui.refreshTrace(); this.ui.refreshNuclei(); this.ui.refreshRoiNote && this.ui.refreshRoiNote();
      this.requestRender();
    },
    /** N / Shift+N: the next / previous nucleus. */
    nucNext(dir = 1) {
      const N = this._nuc;
      if (!N || !N.list.length) return;
      const i = N.list.findIndex((r) => r.id === N.active), j = i < 0 ? (dir > 0 ? 0 : N.list.length - 1) : (i + dir + N.list.length) % N.list.length;
      this.nucSelect(N.list[j].id);
    },
    /** The clipping box was changed by hand (Render tab): the selected region follows it. */
    nucBoxEdited() {
      if (this.tool === 'regions' || this._nucAnimating) return;
      const r = this.nucActive();
      if (!r) return;
      const q = this.roiBox();
      r.box = [q.x0, q.y0, q.z0, q.x0 + q.w, q.y0 + q.h, q.z0 + q.d];
      r.edited = true;
      clearTimeout(this._nucRefreshT);
      this._nucRefreshT = setTimeout(() => this.ui.refreshNuclei(), 150);
    },
    /**
     * Move the clipping box smoothly to target (0–1 box) over ms; the slice views and the 3D view frame it all the way.
     * While moving it spans the whole depth (the views reuse the loaded max projections); the region's depth is set at
     * the end.
     */
    nucAnimateBox(target, ms = 450) {
      cancelAnimationFrame(this._nucAnim);
      for (const s of Object.values(this.sliceViews || {})) s.fitted = true;
      if (this.renderer) this.renderer.camera.fitted = true;
      const from = this.rs.box.slice(), t0 = performance.now();
      const ease = (u) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);
      if (from.every((v, k) => Math.abs(v - target[k]) < 1e-6)) { this.boxChanged(); this.ui.refreshRender(); return; }
      this._nucAnimating = true;
      const step = (now) => {
        const u = Math.min(1, (now - t0) / ms);
        if (u < 1) {
          const e = ease(u), b = from.map((v, k) => v + (target[k] - v) * e);
          b[2] = 0; b[5] = 1;
          this.rs.box = b; this.boxChanged();
          this._nucAnim = requestAnimationFrame(step);
        } else {
          this._nucAnimating = false;
          this.rs.box = target.slice(); this.boxChanged();
          this.ui.refreshRender(); this.ui.refreshRoiNote && this.ui.refreshRoiNote();
        }
      };
      this._nucAnim = requestAnimationFrame(step);
    },
    /** The depth a nucleus spans in box b (voxels): where the marker channel's brightest pixels stand out, ± 0.5 µm. */
    nucZRange(b, L = this.nucMarker()) {
      const [W, H, D] = this.dims, P = W * H;
      if (!L || D < 3) return [0, D];
      const st = Math.max(1, Math.round(0.25 / this.spacing[0])), prof = new Float64Array(D), vals = [];
      for (let z = 0; z < D; z++) {
        vals.length = 0;
        for (let y = b[1]; y < b[4]; y += st) for (let x = b[0]; x < b[3]; x += st) vals.push(L.data[z * P + y * W + x]);
        vals.sort((p, q) => p - q);
        prof[z] = vals.length ? vals[Math.floor(0.98 * (vals.length - 1))] : 0;
      }
      const s = Float64Array.from(prof).sort(), bg = s[Math.floor(0.1 * (D - 1))], mx = s[D - 1];
      if (!(mx > bg)) return [0, D];
      const thr = bg + 0.2 * (mx - bg);
      let z0 = 0, z1 = D - 1;
      while (z0 < D - 1 && prof[z0] < thr) z0++;
      while (z1 > 0 && prof[z1] < thr) z1--;
      const pad = Math.round(0.5 / this.spacing[2]);
      return z1 < z0 ? [0, D] : [Math.max(0, z0 - pad), Math.min(D, z1 + pad + 1)];
    },
    /**
     * Find nuclei: proposes a region around each whole, clean nucleus (NucleiCore.proposeNuclei on the max projection
     * of the channel labelled ZYP1, else ASY1, else the most line-like channel). Earlier proposals that were not traced or changed
     * are replaced; regions you drew, changed or traced stay.
     */
    async nucFind() {
      if (!this.dims) return this.toast('Open an image first');
      this.status('Finding nuclei…');
      await frame();
      const t0 = performance.now();
      const L = this.nucMarker();
      if (!L) return this.toast('There is no channel to find nuclei on', 'warn');
      const [W, H, D] = this.dims, sx = this.spacing[0];
      const R = NucleiCore.proposeNuclei(projectedXY(this, L), W, H, sx);
      // the proposal's box: its outline plus a margin, cut back where it would take in another nucleus's tracks
      const toBox = (c) => [c.box[0], c.box[1], 0, c.box[2], c.box[3], D];
      const N = this.nucState();
      this.nucSnapshot();
      if (N.active != null) { const a = this.nucActive(); if (a && a.source === 'proposed' && !a.edited && !this.nucTraceOf(a)) this.nucSelect(null, { noView: true }); }
      N.list = N.list.filter((r) => r.source !== 'proposed' || r.edited || this.nucTraceOf(r));
      let added = 0;
      for (const c of R.kept) {
        const b = toBox(c);
        if (N.list.some((r) => nucOverlap(r.box, b) > 0.5)) continue;
        const z = this.nucZRange(b, L);
        b[2] = z[0]; b[5] = z[1];
        this.nucAdd(b, { source: 'proposed' });
        added++;
      }
      // A trace opened (or made) before there were regions is a nucleus the user has given: it always gets a region,
      // even where the search found none or left that nucleus out (nucAdoptImageTrace)
      const ad = this.nucAdoptImageTrace(true);
      if (ad && N.lastAdopt) added -= N.lastAdopt.dropped.length;
      // what was left out, but not where a nucleus with a trace is: the trace says that one is a nucleus
      const traced = N.list.filter((r) => { const t = this.nucTraceOf(r); return t && t.edges && t.edges.length; });
      N.rejSel = null;
      N.rejected = R.rejected.filter((c) => c.area >= 0.3 * R.typical).map((c) => ({ box: toBox(c), why: c.why }))
        .filter((c) => !traced.some((r) => nucOverlap(r.box, c.box) > 0.5));
      const kinds = {};
      for (const c of N.rejected) { const k = c.why[0].replace(/ \(.*/, ''); kinds[k] = (kinds[k] || 0) + 1; }
      N.info = `Found ${added} nucle${added === 1 ? 'us' : 'i'} on ${L.name} in ${((performance.now() - t0) / 1000).toFixed(1)} s.` +
        (N.rejected.length ? ` Left out ${N.rejected.length} (${Object.entries(kinds).map(([k, n]) => n + ' ' + k).join(', ')}): dashed red in ✎ Edit regions, where you can draw any of them in.` : '') +
        this.nucAdoptNote(ad);
      this.status(N.info);
      this.ui.refreshNuclei(); this.requestRender(); // (3D too: its region boxes)
    },
    /** Edit regions: the whole image with every region; drag to draw, move or resize, Delete, Ctrl+Z. */
    nucEditToggle(on = this.tool !== 'regions') {
      if (!this.dims) return;
      if (on) {
        if (this.tool === 'trace') this.ui.toggleTraceEdit();
        this.tool = 'regions';
        if (this.view === '3d') this.setView('xy');
        this.nucAnimateBox([0, 0, 0, 1, 1, 1]);
      } else {
        this.tool = null;
        this._nucDrag = null;
        if (this._nuc) { this._nuc.draft = null; this._nuc.rejSel = null; }
        for (const v of Object.values(this.sliceViews || {})) v.canvas.style.cursor = '';
        const r = this.nucActive();
        this.nucAnimateBox(r ? this.nucNorm(r.box) : [0, 0, 0, 1, 1, 1]);
      }
      this.ui.syncTool(); this.ui.refreshNuclei(); this.requestRender();
    },
    /**
     * What is under a point of a slice view in Edit regions: a region and the part of it (corner, edge, inside), as the
     * view sees its box (XY: x, y; XZ: x, z; YZ: z, y), or a left-out proposal ({ rej: index }; it can only be selected).
     */
    nucHit(view, mx, my) {
      const N = this._nuc;
      if (!N) return null;
      // the round ✓ / ✕ buttons beside the selected box come first
      for (const b of view._nucBtns || []) if (Math.hypot(mx - b.cx, my - b.cy) <= b.R + 2) return { btn: b };
      const order = N.list.slice().sort((a, b) => (a.id === N.active ? -1 : b.id === N.active ? 1 : 0)), g = 6;
      for (const r of order) {
        const q = uvOf(r.box, view.axis), [ax, ay] = view.toScreen(q[0], q[1]), [bx, by] = view.toScreen(q[2], q[3]);
        if (mx < ax - g || mx > bx + g || my < ay - g || my > by + g) continue;
        const mode = (Math.abs(my - ay) <= g ? 'n' : Math.abs(my - by) <= g ? 's' : '') + (Math.abs(mx - ax) <= g ? 'w' : Math.abs(mx - bx) <= g ? 'e' : '');
        if (mode) return { r, mode };
        if (mx > ax && mx < bx && my > ay && my < by) return { r, mode: 'move' };
      }
      // left-out proposals (dashed red), the selected one first
      const rs = N.rejected.map((c, i) => i).sort((a, b) => (a === N.rejSel ? -1 : b === N.rejSel ? 1 : 0));
      for (const i of rs) {
        const q = uvOf(N.rejected[i].box, view.axis), [ax, ay] = view.toScreen(q[0], q[1]), [bx, by] = view.toScreen(q[2], q[3]);
        if (mx >= ax - 3 && mx <= bx + 3 && my >= ay - 3 && my <= by + 3) return { rej: i };
      }
      return null;
    },
    /**
     * Edit regions: the mouse in a slice view (type 'hover', 'down', 'move', 'up'). In XY: draw a new region on empty
     * image, move or resize one. In XZ / YZ (Ortho), the same box is moved or resized along that pane's axes: its depth
     * there; a drag on empty image pans. A click selects a region (in Ortho the slices then go through it) or a left-out
     * proposal (Enter accepts it, Delete removes it).
     */
    nucPointer(type, view, mx, my) {
      const N = this.nucState(), [W, H, D] = this.dims, [u, v] = view.toImage(mx, my), axis = view.axis;
      if (type === 'hover') {
        const hit = this.nucHit(view, mx, my);
        view.canvas.title = hit && hit.btn ? { acc: 'Accept: make it a region (Enter)', dis: 'Remove it from the list (Delete)', del: 'Delete this region (Delete)' }[hit.btn.act] : '';
        view.canvas.style.cursor = hit ? (hit.btn || hit.rej != null ? 'pointer' : { move: 'move', n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize', ne: 'nesw-resize', sw: 'nesw-resize', nw: 'nwse-resize', se: 'nwse-resize' }[hit.mode]) : axis === 'xy' ? 'crosshair' : '';
        return;
      }
      if (type === 'down') {
        const hit = this.nucHit(view, mx, my);
        this._nucDrag = { btn: hit && hit.btn ? hit.btn : null, hit: hit && hit.r ? hit : null, rej: hit && hit.rej != null ? hit.rej : null, u0: u, v0: v, mx0: mx, my0: my, cx0: view.cx, cy0: view.cy, moved: false, box0: hit && hit.r ? hit.r.box.slice() : null };
        return;
      }
      const d = this._nucDrag;
      if (!d) return;
      if (type === 'move') {
        if (!d.moved && Math.hypot(mx - d.mx0, my - d.my0) < 4) return;
        if (d.btn) { d.moved = true; return; }
        if (!d.hit && axis !== 'xy') { // XZ / YZ: no new regions there; a drag pans
          d.moved = true;
          view.cx = d.cx0 - (mx - d.mx0) / view.zoom; view.cy = d.cy0 - (my - d.my0) / view.zoom; view.fitted = false;
          view.draw(); this.syncOrtho(view);
          return;
        }
        if (!d.moved) { d.moved = true; this.nucSnapshot(); }
        const du = Math.round(u - d.u0), dv = Math.round(v - d.v0);
        if (d.hit) {
          // the box along this view's axes; the smallest size: 1 µm across, 0.3 µm deep
          const [i, j] = AX[axis], lim = [W, H, D], mn = (k) => (k === 2 ? Math.max(2, Math.round(0.3 / this.spacing[2])) : Math.max(4, Math.round(1 / this.spacing[k])));
          const U = lim[i], V = lim[j], q = uvOf(d.box0, axis), m = d.hit.mode;
          if (m === 'move') { const dx = clamp(du, -q[0], U - q[2]), dy = clamp(dv, -q[1], V - q[3]); q[0] += dx; q[2] += dx; q[1] += dy; q[3] += dy; }
          else {
            if (m.includes('w')) q[0] = clamp(q[0] + du, 0, q[2] - mn(i));
            if (m.includes('e')) q[2] = clamp(q[2] + du, q[0] + mn(i), U);
            if (m.includes('n')) q[1] = clamp(q[1] + dv, 0, q[3] - mn(j));
            if (m.includes('s')) q[3] = clamp(q[3] + dv, q[1] + mn(j), V);
          }
          d.hit.r.box = withUV(d.box0, axis, q); d.hit.r.edited = true;
        } else {
          N.draft = [clamp(Math.floor(Math.min(d.u0, u)), 0, W), clamp(Math.floor(Math.min(d.v0, v)), 0, H), clamp(Math.ceil(Math.max(d.u0, u)), 0, W), clamp(Math.ceil(Math.max(d.v0, v)), 0, H)];
        }
        this.requestRender('2d');
        return;
      }
      // up
      this._nucDrag = null;
      if (d.btn) { // a ✓ / ✕ button (a drag that started on one does nothing)
        if (!d.moved) { const b = d.btn; view.canvas.title = ''; if (b.act === 'acc') this.nucAcceptRejected(b.i); else if (b.act === 'dis') this.nucDismissRejected(b.i); else this.nucDelete(b.id); }
        return;
      }
      if (!d.moved) {
        if (d.rej != null) { // a left-out proposal: selected (the region selection goes, so Delete means this one)
          if (N.active != null) this.nucSelect(null);
          N.rejSel = d.rej;
          this.ui.refreshNuclei(); this.requestRender(); // (3D too: its region boxes)
          return;
        }
        N.rejSel = null;
        if (d.hit) { this.nucSelect(d.hit.r.id); if (this.view === 'ortho') this.nucCursorTo(d.hit.r); } else if (N.active != null) this.nucSelect(null);
        this.ui.refreshNuclei(); this.requestRender(); // (3D too: its region boxes)
        return;
      }
      if (!d.hit && axis !== 'xy') return; // a pan
      if (!d.hit && N.draft) {
        const [x0, y0, x1, y1] = N.draft;
        N.draft = null;
        if ((x1 - x0) * this.spacing[0] < 1 || (y1 - y0) * this.spacing[1] < 1) { N.undo.pop(); this.requestRender('2d'); return this.toast('Drag a larger box (at least 1 µm across)'); }
        const z = this.nucZRange([x0, y0, 0, x1, y1, D]);
        const r = this.nucAdd([x0, y0, z[0], x1, y1, z[1]], { source: 'drawn' });
        // drawn around the whole image's trace: it becomes this nucleus's trace
        const ad = this.nucAdoptImageTrace();
        if (ad) { N.info = this.nucAdoptNote(ad).trim(); this.status(N.info); }
        this.nucSelect(r.id);
      }
      this.ui.refreshNuclei(); this.requestRender(); // (3D too: its region boxes)
    },

    // ------------------------------------------------------------ labels of nuclei traces (one layer for all)
    /** The labels layer all nuclei's traces fill, each in its own region (made the first time it is needed). */
    nucLabelsLayer() {
      const N = this.nucState(), n = this.dims[0] * this.dims[1] * this.dims[2];
      if (N.labels && this.layers.includes(N.labels) && N.labels.data.length === n) return N.labels;
      N.labels = this.addLayer({ name: 'Chromosomes · nuclei', kind: 'labels', data: new Uint16Array(n), range: [0, 1], silent: true, disp: { visible: false } }); // hidden until shown (Layers panel)
      this.layersChanged();
      return N.labels;
    },
    /**
     * Box-sized labels into the labels layer inside box r (voxels { x0, y0, z0, w, h, d }). own (box-sized, optional):
     * the nucleus's tube; then only voxels in it (or labelled) are written, so an overlapping neighbour keeps its labels.
     */
    nucPasteLabels(L, r, data, K = 1, own = null) {
      const [W, H] = this.dims;
      for (let z = 0; z < r.d; z++) for (let y = 0; y < r.h; y++) {
        const s = (z * r.h + y) * r.w, d = ((z + r.z0) * H + y + r.y0) * W + r.x0;
        if (!own) { L.data.set(data.subarray(s, s + r.w), d); continue; }
        for (let k = 0; k < r.w; k++) if (own[s + k] || data[s + k]) L.data[d + k] = data[s + k];
      }
      L.range = [0, Math.max(L.range ? L.range[1] : 1, K)]; L.version++;
      if (!this.renderer || !this.renderer.updateLabelsRegion(L, r)) this.upload(L);
    },
    /** A nucleus's labels cleared (deleted, or traced again): its tube and its paths, in its region. */
    nucClearLabels(t) {
      const L = t.labelsLayer, keep = this.trace;
      if (!L || !this.layers.includes(L) || !t.maskLocal) return;
      this.trace = t;
      const r = this.traceRegionOf(t);
      this.trace = keep;
      if (r.w < 1) return;
      const [W, H] = this.dims, P = W * H, own = new Uint8Array(r.w * r.h * r.d), b = t.maskLocal.box, m = t.maskLocal.data;
      if (m) for (let z = 0; z < b.d; z++) for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) {
        if (!m[(z * b.h + y) * b.w + x]) continue;
        const lx = x + b.x0 - r.x0, ly = y + b.y0 - r.y0, lz = z + b.z0 - r.z0;
        if (lx >= 0 && lx < r.w && ly >= 0 && ly < r.h && lz >= 0 && lz < r.d) own[(lz * r.h + ly) * r.w + lx] = 1;
      }
      for (const e of t.edges) if (e.vox) for (const v of e.vox) {
        const z = (v / P) | 0, q = v - z * P, y = (q / W) | 0, x = q - y * W, lx = x - r.x0, ly = y - r.y0, lz = z - r.z0;
        if (lx >= 0 && lx < r.w && ly >= 0 && ly < r.h && lz >= 0 && lz < r.d) own[(lz * r.h + ly) * r.w + lx] = 1;
      }
      this.nucPasteLabels(L, r, new Uint16Array(r.w * r.h * r.d), 1, own);
      // where its tube overlapped a neighbour's: the neighbour's labels back
      const N = this._nuc;
      if (N) for (const q of N.list) {
        const t2 = this.nucTraceOf(q);
        if (!t2 || t2 === t || !t2.maskLocal || t2.labelsLayer !== L) continue;
        const b2 = t2.maskLocal.box;
        if (b2.x0 < r.x0 + r.w && b2.x0 + b2.w > r.x0 && b2.y0 < r.y0 + r.h && b2.y0 + b2.h > r.y0 && b2.z0 < r.z0 + r.d && b2.z0 + b2.d > r.z0) this.nucRefillLabels(t2);
      }
      this.displayChanged(L);
    },
    /** A nucleus's labels filled again from its trace (its region back after an undo). */
    nucRefillLabels(t) {
      if (!t || !t.maskLocal || !t.labelsLayer || !this.layers.includes(t.labelsLayer)) return;
      const keep = this.trace;
      this.trace = t;
      try { this.traceRefreshLabels(true); } finally { this.trace = keep; }
      this.displayChanged(t.labelsLayer);
    },

    // ------------------------------------------------------------ files
    /** Any nucleus's trace (or the whole image's, while a nucleus is shown) with unsaved changes, or notes not exported? */
    nucAnyUnsaved() {
      const N = this._nuc;
      if (!N) return false;
      return this.nucRegionsDirty() || N.list.some((r) => unsaved(this.nucTraceOf(r))) || (N.active != null && unsaved(N.imageTrace));
    },
    /** The regions file's name: the image's, with .regions for .czi (drop it in with the image, or pick both in Open…). */
    nucRegionsName() {
      const v = this.vol || {};
      return (v.fileName ? v.fileName.replace(/\.czi$/i, '') : v.name || 'image') + '.regions';
    },
    /** Anything for a regions file: regions, notes, or notes placed in the image. */
    nucHasContent() {
      const N = this._nuc;
      return !!N && (N.list.length > 0 || (N.pins && N.pins.length > 0) || !!(N.imageNote || '').trim());
    },
    /**
     * The regions file's contents: the regions, their notes and the notes placed in the image, and the channel labels.
     * Notes in no region (the whole image's) go at the top level.
     */
    nucRegionsData() {
      const N = this.nucState(), pins = N.pins || [];
      const [W, H, D] = this.dims, sp = this.spacing, roles = {}, map = this.nucRoleMap();
      for (const L of this.nucChannels()) if (map[L.id] && map[L.id].role) roles[L.name] = map[L.id].role;
      const um = (a, b, s) => [+(a * s).toFixed(4), +(b * s).toFixed(4)];
      const pt = (p) => p.map((v) => +v.toFixed(4)), pinOut = (p) => ({ text: p.text || '', at: pt(p.at), label: pt(p.label) });
      const pinsOf = (r) => (this.pinsOf ? this.pinsOf(r) : r ? [] : pins).map(pinOut);
      return {
        format: 'synaptosnap-regions', version: 1, app: typeof APP_VERSION !== 'undefined' ? APP_VERSION : '',
        image: { name: this.vol ? this.vol.name : '', file: this.vol && this.vol.fileName ? this.vol.fileName : '', dims: [W, H, D], spacing: sp }, channels: roles,
        // the whole image's notes, and its placed notes that lie in no region (all of them, while there are no regions)
        note: N.imageNote || '', pins: pinsOf(null),
        regions: N.list.map((r) => {
          const t = this.nucTraceOf(r);
          return { name: r.name, source: r.source, voxels: { x: [r.box[0], r.box[3]], y: [r.box[1], r.box[4]], z: [r.box[2], r.box[5]] },
            um: { x: um(r.box[0], r.box[3], sp[0]), y: um(r.box[1], r.box[4], sp[1]), z: um(r.box[2], r.box[5], sp[2]) }, trace: t && t.file ? t.file.name : null,
            note: r.note || '', pins: pinsOf(r) };
        }),
      };
    },
    /** The contents as they matter for saving (not the app version): compared with what was last saved or opened. */
    // (not the trace file names either: they only say which file a nucleus's trace was in, and traces opened after the
    // regions file, as when an image is dropped in with both, would otherwise make it unsaved straight away)
    nucRegionsSig(data = this.nucRegionsData()) { const d = Object.assign({}, data); delete d.app; d.regions = d.regions.map((r) => Object.assign({}, r, { trace: null })); return JSON.stringify(d); },
    /** Regions or notes not in their file: there is no file yet, or they changed since it was saved or opened. */
    nucRegionsDirty() {
      const N = this._nuc;
      return this.nucHasContent() && (!N.regionsFile || N.savedSig !== this.nucRegionsSig());
    },
    /**
     * Save the regions file: back to the file it was opened from (dropped or picked with the image) or last saved to;
     * else, or with `as`, where the save dialog says (it opens in the image's folder, named `{image}.regions`). Returns
     * true when it was written.
     */
    async nucWriteRegions(as = false) {
      if (!this.nucHasContent()) { this.toast('There are no regions or notes to save'); return false; }
      const N = this._nuc, data = this.nucRegionsData(), name = this.nucRegionsName(), pins = N.pins || [];
      const blob = () => new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' });
      let res = null;
      try {
        let h = !as && N.regionsFile && N.regionsFile.handle;
        if (h && !(await canWrite(h))) h = null;
        if (h) { await writeToHandle(h, blob()); res = { handle: h, name: h.name }; }
        else res = await saveFileAs(blob, name, { description: 'SynaptoSnap regions', mime: 'application/json', ext: ['.regions'], startIn: (this.vol && this.vol.fileHandle) || null });
      } catch (e) { this.error('Could not save the regions: ' + e.message); return false; }
      if (!res) return false;
      N.regionsFile = { handle: res.handle, name: res.name };
      N.savedSig = this.nucRegionsSig(data); N.notesUnsaved = false;
      const nn = N.list.filter((r) => r.note && r.note.trim()).length;
      this.status(`Saved ${N.list.length} region${N.list.length === 1 ? '' : 's'}` + (nn ? ` (${nn} with notes)` : '') + (pins.length ? `, ${pins.length} note${pins.length === 1 ? '' : 's'} in the image` : '') + ` to ${res.name}` + (res.handle ? '' : ' (in your downloads)'));
      this.ui.refreshNuclei();
      return true;
    },
    /** Export…: save the regions file where the save dialog says (it opens in the image's folder). */
    nucExport() { return this.nucWriteRegions(true); },
    /**
     * Import regions from a file made by Export. They replace the regions here; each trace goes with the new region
     * that holds it (or else one of the same name), and a traced region that matches none is kept.
     */
    nucImport() {
      const go = (f, hd) => f && this.nucImportFile(f, hd);
      if (window.showOpenFilePicker) {
        const at = this.vol && this.vol.fileHandle;
        window.showOpenFilePicker(Object.assign({ types: [{ description: 'SynaptoSnap regions', accept: { 'application/json': ['.regions', '.json'] } }] }, at ? { startIn: at } : null))
          .then(async ([hd]) => go(await hd.getFile(), hd)).catch((e) => { if (e.name !== 'AbortError') this.error(e.message); });
        return;
      }
      const inp = document.createElement('input');
      inp.type = 'file'; inp.accept = '.regions,.json,application/json';
      inp.addEventListener('change', () => go(inp.files[0], null));
      inp.click();
    },
    async nucImportFile(file, handle = null) {
      if (!this.dims) return this.toast('Open the image first');
      let d;
      try { d = JSON.parse(await file.text()); } catch (e) { return this.error(`Could not read ${file.name}: ${e.message}`); }
      if (!d || d.format !== 'synaptosnap-regions' || !Array.isArray(d.regions)) return this.error(file.name + ' is not a SynaptoSnap regions file');
      const [W, H, D] = this.dims, sp = this.spacing, notes = [];
      const same = d.image && Array.isArray(d.image.dims) && d.image.dims.join() === this.dims.join();
      if (!same) notes.push(`it was made on a ${d.image && d.image.dims ? d.image.dims.join(' × ') : 'different'} image, this one is ${this.dims.join(' × ')}: placed by position in µm`);
      const boxOf = (g) => {
        let b = null;
        if (same && g.voxels) b = [g.voxels.x[0], g.voxels.y[0], g.voxels.z[0], g.voxels.x[1], g.voxels.y[1], g.voxels.z[1]];
        else if (g.um) b = [g.um.x[0] / sp[0], g.um.y[0] / sp[1], g.um.z[0] / sp[2], g.um.x[1] / sp[0], g.um.y[1] / sp[1], g.um.z[1] / sp[2]];
        if (!b || b.some((v) => !isFinite(v))) return null;
        b = [clamp(Math.round(b[0]), 0, W - 1), clamp(Math.round(b[1]), 0, H - 1), clamp(Math.round(b[2]), 0, D - 1), clamp(Math.round(b[3]), 1, W), clamp(Math.round(b[4]), 1, H), clamp(Math.round(b[5]), 1, D)];
        return b[3] > b[0] && b[4] > b[1] && b[5] > b[2] ? b : null;
      };
      const N = this.nucState();
      // notes on regions without a trace go with them (a traced region's notes follow its trace)
      // (only notes the file does not hold for a region of that name)
      const inFile = new Set(d.regions.map((g) => g.name + '\u0000' + (typeof g.note === 'string' ? g.note.trim() : '')));
      const lostNotes = N.list.filter((r) => { const t = this.nucTraceOf(r); return r.note && r.note.trim() && !(t && t.edges && t.edges.length) && !inFile.has(r.name + '\u0000' + r.note.trim()); }).map((r) => r.name);
      // the whole image's notes are replaced by the file's, when it has some
      const fileNote = typeof d.note === 'string' ? d.note : '';
      if ((N.imageNote || '').trim() && fileNote.trim() && fileNote.trim() !== N.imageNote.trim()) lostNotes.push('the whole image');
      if ((N.list.length || lostNotes.length) && !(await this.ui.confirmDialog('Replace the regions?', (N.list.length ? `The ${N.list.length} regions here are replaced by the ${d.regions.length} in ${file.name}. Each trace goes with the new region that holds it (or else one of the same name); a region with a trace that matches none is kept.` : `${file.name} has notes on the whole image.`) +
        (lostNotes.length ? `\n\nThe notes on ${lostNotes.join(', ')} are replaced or lost${this.nucRegionsDirty() ? ' unless you save them first (Ctrl+S)' : ''}.` : '') +
        (N.pins && N.pins.length ? '\n\nNotes placed in the image stay where they are (with the file\'s added).' : ''), 'Replace'))) return;
      this.nucSnapshot();
      this.nucSelect(null, { instant: true });   // (the trace shown goes back to its region)
      const traced = N.list.filter((r) => r.trace && r.trace.edges && r.trace.edges.length);
      N.list = [];
      let skipped = 0;
      for (const g of d.regions) {
        const b = boxOf(g);
        if (!b) { skipped++; continue; }
        this.nucAdd(b, { name: g.name, source: g.source === 'proposed' ? 'proposed' : 'imported', note: typeof g.note === 'string' ? g.note : '' });
      }
      // the traces: to the new region holding most of each (by position, not by name: a region of the same name in
      // another file can be another nucleus), else one of the same name that holds a fair part of it; else their old
      // region stays
      const fresh = N.list.slice(), taken = new Set(), kept = [], grown = [];
      let carried = 0;
      for (const o of traced) {
        const free = fresh.filter((r) => !taken.has(r)), fit = this.nucRegionFor(o.trace, free);
        const named = free.find((q) => q.name === o.name), byName = named ? this.nucRegionFor(o.trace, [named]) : null;
        const r = fit && fit.f >= 0.5 ? fit.r : byName && byName.f >= 0.2 ? named : null;
        if (!r) { if (fresh.some((q) => q.name === o.name)) o.name += ' (kept)'; N.list.push(o); kept.push(o.name); continue; }
        taken.add(r); r.trace = o.trace; r.traceRef = o.traceRef;
        // its notes go with it where the file has none for that region (made here, not exported yet)
        if (o.note && o.note.trim() && !(r.note && r.note.trim())) { r.note = o.note; carried++; }
        if (this.nucFitTrace(r, r.trace)) grown.push(r.name);
      }
      N.notesUnsaved = carried > 0 || kept.some((nm) => { const o = N.list.find((q) => q.name === nm); return o && o.note && o.note.trim(); });
      if (carried) notes.push(`${carried} kept ${carried === 1 ? 'its' : 'their'} notes from before (not in the file)`);
      if (fileNote.trim() || !(N.imageNote || '').trim()) N.imageNote = fileNote; else N.notesUnsaved = true;
      // notes placed in the image: the file's (in µm, like the regions), and any placed here that the file does not have
      const readPin = (g) => {
        const ok = (a) => Array.isArray(a) && a.length === 3 && a.every((v) => isFinite(+v));
        return g && ok(g.at) && ok(g.label) ? { at: g.at.map(Number), label: g.label.map(Number), text: typeof g.text === 'string' ? g.text : '' } : null;
      };
      const filePins = [d.pins, ...d.regions.map((g) => g.pins)].flatMap((a) => (Array.isArray(a) ? a.map(readPin).filter(Boolean) : []));
      const pinKey = (p) => p.text + '\u0000' + p.at.map((v) => v.toFixed(3)).join(',');
      const have = new Set(filePins.map(pinKey)), ownPins = (N.pins || []).filter((p) => !have.has(pinKey(p)));
      N.pins = filePins.map((p) => Object.assign(p, { id: N.nextPin = (N.nextPin || 0) + 1 })).concat(ownPins);
      N.pinUndo = [];
      if (ownPins.length) { N.notesUnsaved = true; notes.push(`kept ${ownPins.length} note${ownPins.length === 1 ? '' : 's'} placed here that the file does not have`); }
      if (filePins.length) notes.push(`${filePins.length} note${filePins.length === 1 ? '' : 's'} in the image` + (this.pinsShown ? '' : ' (hidden: M shows them)'));
      if (kept.length) notes.push(`kept ${kept.join(', ')}: ${kept.length === 1 ? 'its trace lies' : 'their traces lie'} in none of the new regions`);
      if (grown.length) notes.push(`${grown.join(', ')} grew to hold ${grown.length === 1 ? 'its' : 'their'} trace`);
      // channel labels from the file (built-in or your own), for channels with no label set here
      if (d.channels && typeof d.channels === 'object') {
        const m = this.nucRoleMap();
        for (const L of this.nucChannels()) { const role = cleanLabel(d.channels[L.name]); if (role && !(m[L.id] && m[L.id].how === 'set') && !Object.values(m).some((v) => v.role === role && v.how === 'set')) m[L.id] = { role, how: 'file' }; }
        this.ui.refreshLayers();
      }
      if (skipped) notes.push(`${skipped} region${skipped === 1 ? '' : 's'} could not be placed`);
      N.rejected = []; N.rejSel = null;
      const ad = this.nucAdoptImageTrace();
      // Save (Ctrl+S) writes back to this file. As opened, nothing is unsaved, unless something here was added to what
      // the file holds (kept notes or regions, a region grown or made for a trace)
      N.regionsFile = { handle: handle || null, name: file.name };
      N.savedSig = N.notesUnsaved || kept.length || grown.length || ad ? null : this.nucRegionsSig();
      N.notesUnsaved = false;
      N.info = `Imported ${N.list.length - kept.length} region${N.list.length - kept.length === 1 ? '' : 's'} from ${file.name}` + (notes.length ? ' — ' + notes.join('; ') : '') + '.' + this.nucAdoptNote(ad);
      this.status(N.info);
      this.ui.refreshNuclei(); this.requestRender();
    },
    /**
     * Save every nucleus's trace, each to its own .traces file named after the image and the nucleus, into a folder you
     * pick (Chrome, Edge); each trace is then linked to its file, so Save writes to it. Other browsers: downloads.
     */
    async nucSaveAll() {
      const N = this._nuc;
      const items = N ? N.list.map((r) => ({ r, t: this.nucTraceOf(r) })).filter((x) => x.t && x.t.edges && x.t.edges.length) : [];
      if (!items.length) return this.toast('No nucleus has a trace yet');
      const base = this.vol ? this.vol.name : 'image', fname = (r) => (base + '_' + r.name).replace(/[\\/:*?"<>|]+/g, '_') + '.traces';
      const xmlOf = (t) => { const keep = this.trace; this.trace = t; try { return SNTTraces.write(this, { unassigned: true }); } finally { this.trace = keep; } };
      let dir = null;
      if (window.showDirectoryPicker) {
        try { dir = await window.showDirectoryPicker({ id: 'synaptosnap-traces', mode: 'readwrite' }); } catch (e) { if (e.name === 'AbortError') return; dir = null; }
      }
      let n = 0;
      try {
        for (const { r, t } of items) {
          const res = xmlOf(t);
          if (!res.nPaths) continue;
          const blob = await SNTTraces.gzip(res.xml), name = fname(r), edits = t.edits || 0;
          if (dir) { const fh = await dir.getFileHandle(name, { create: true }); await writeToHandle(fh, blob); t.file = { handle: fh, name, gzip: true, confirmed: true }; }
          else { download(blob, name); t.file = { handle: null, name, gzip: true, downloaded: true }; }
          t.savedEdits = edits;
          n++;
        }
      } catch (e) { this.error('Could not save all traces: ' + e.message); }
      this.ui.refreshTraceFile(); this.ui.refreshNuclei();
      this.status(`Saved ${n} trace file${n === 1 ? '' : 's'}` + (dir ? ' to the folder ' + dir.name : ' (in your downloads)'));
    },
    /**
     * Open .traces files into the nuclei: each goes to the region holding most of its chromosomes (at least half, in
     * XY; the region grows where the trace sticks out), or gets a region of its own around its paths. A region another
     * file of the same batch went to is not used again, and a region with another trace (or this file's, with unsaved
     * changes) asks first. items: [{ file, handle }].
     */
    async nucOpenTraces(items) {
      if (!this.dims) return this.toast('Open the image the traces were made on first');
      const N = this.nucState(), done = [], skipped = [], notes = [], grown = [], start = N.active, got = new Map();
      const fromFile = (t, f) => !!t && ((t.file && t.file.name === f.name) || t.source === f.name);
      let first = null;
      for (const { file, handle, parsed } of items) {
        let info, R;
        if (parsed) ({ info, R } = parsed);
        else try { info = await SNTTraces.readTextInfo(file); R = SNTTraces.toTrace(SNTTraces.parse(info.text), this); } catch (e) { skipped.push(`${file.name} (${e.message})`); continue; }
        if (!R.edges.length) { skipped.push(file.name + ' (no paths)'); continue; }
        const fit = this.nucRegionFor(R);
        let r = fit && fit.f >= 0.5 ? fit.r : null;
        if (r && got.has(r)) { notes.push(`${file.name} lies in ${r.name} too, which ${got.get(r)} went to: it got a region of its own`); r = null; }
        if (r) {
          const t0 = this.nucTraceOf(r), has = !!(t0 && t0.edges && t0.edges.length), same = fromFile(t0, file);
          if (has && same && unsaved(t0)) {
            if (!(await this.ui.confirmDialog(`Open ${file.name} again?`, `${r.name} has the trace from ${file.name}, with changes that are not saved to a file. Opening the file again replaces it, and those changes are lost.`, 'Open again', 'Keep mine'))) { skipped.push(`${file.name} (${r.name} keeps its trace with unsaved changes)`); continue; }
          } else if (has && !same) {
            const was = t0.file ? t0.file.name : t0.source && /\.traces$/i.test(t0.source) ? t0.source : 'traced here';
            if (!(await this.ui.confirmDialog(`${r.name} already has a trace`, `${file.name} lies in ${r.name}, which already has a trace (${was})${unsaved(t0) ? ', with changes that are not saved to a file' : ''}.\n\nReplace that trace with ${file.name}${unsaved(t0) ? ' (the unsaved changes are lost)' : ''}, or give ${file.name} a region of its own (overlapping ${r.name})?`, 'Replace', 'Own region'))) r = null;
          }
        }
        if (!r) r = this.nucAdd(this.nucBoxAround(R), { name: file.name.replace(/\.traces$/i, ''), source: 'imported' });
        else if (this.nucFitTrace(r, R)) grown.push(r.name);
        got.set(r, file.name);
        this.nucSelect(r.id, { noView: true });
        await this.importTraces(file, handle || null, { quiet: true, force: true, parsed: info, trace: R });
        done.push(`${file.name} → ${r.name}`);
        if (!first) first = r;
      }
      if (grown.length) notes.push(`${grown.join(', ')} grew to hold ${grown.length === 1 ? 'its' : 'their'} trace`);
      const ad = this.nucAdoptImageTrace();
      this.nucSelect(first ? first.id : start, { noView: !first });
      this.ui.showTab('analyze');
      this.ui.refreshNuclei();
      N.info = (done.length ? `Opened ${done.length} trace file${done.length === 1 ? '' : 's'}: ${done.join(', ')}.` : 'No trace file was opened.') +
        (notes.length ? ' ' + notes.map((s) => s[0].toUpperCase() + s.slice(1)).join('. ') + '.' : '') + (skipped.length ? ` Skipped: ${skipped.join('; ')}.` : '') + this.nucAdoptNote(ad);
      this.status(N.info);
      if (skipped.length || notes.length) this.toast(N.info, 'warn');
      this.ui.refreshNuclei();
    },
    /** A region box (voxels) around trace t (nucTracePoints, all paths when none is assigned), 1 µm wider and 0.5 µm deeper. */
    nucBoxAround(t) {
      const [W, H, D] = this.dims, [sx, sy, sz] = this.spacing, m = Math.round(1 / sx), mz = Math.round(0.5 / sz);
      let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
      for (const p of this.nucTracePoints(t, true)) {
        const x = Math.round(p[0] / sx), y = Math.round(p[1] / sy), z = Math.round(p[2] / sz);
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z;
      }
      if (!(x1 >= x0)) return [0, 0, 0, W, H, D];
      return [Math.max(0, x0 - m), Math.max(0, y0 - m), Math.max(0, z0 - mz), Math.min(W, x1 + 1 + m), Math.min(H, y1 + 1 + m), Math.min(D, z1 + 1 + mz)];
    },
    /**
     * A .traces file opened with no regions while the whole image has a trace: when the two lie apart (another nucleus:
     * less than half of either within the other's extent), the trace shown gets a region around it and the file one of
     * its own, instead of replacing it. Returns true when it did that; otherwise the file read ({ info, R }, for
     * importTraces: it then replaces the trace, as before), or null.
     */
    async nucOpenApart(file, handle = null) {
      const t = this.trace, N0 = this._nuc;
      if (!this.dims || !t || !t.edges || !t.edges.length || t.maskLocal || (N0 && N0.list.length)) return null;
      let info, R;
      try { info = await SNTTraces.readTextInfo(file); R = SNTTraces.toTrace(SNTTraces.parse(info.text), this); } catch (e) { return null; }
      if (!R.edges.length) return null;
      const boxT = this.nucBoxAround(t), boxR = this.nucBoxAround(R);
      const inT = this.nucRegionFor(R, [{ box: boxT }]), inR = this.nucRegionFor(t, [{ box: boxR }]);
      if ((inT && inT.f >= 0.5) || (inR && inR.f >= 0.5)) return { info, R };
      const was = t.file ? t.file.name : null;
      const r = this.nucAdd(boxT, { name: was ? was.replace(/\.traces$/i, '') : undefined, source: was ? 'imported' : 'drawn' });
      if (this.nucAdoptImageTrace() !== r) { this._nuc.list = this._nuc.list.filter((q) => q !== r); return { info, R }; }
      await this.nucOpenTraces([{ file, handle, parsed: { info, R } }]);
      const N = this._nuc;
      N.info = `${file.name} lies apart from the trace shown${was ? ' (' + was + ')' : ''}, so each now has a region of its own: one nucleus each (Analyze › Nuclei). ` + N.info;
      this.status(N.info);
      this.toast(N.info);
      return true;
    },
  });

  // ------------------------------------------------------------ the rest of the app, aware of roles and nuclei
  const wrap = (proto, name, f) => { const orig = proto[name]; proto[name] = function (...a) { return f.call(this, orig, ...a); }; };
  // Saving (Ctrl+S, Save as…, Save all traces…) also saves the regions and notes, when their file does not exist yet
  // or they changed since it was saved or opened; not when the traces' save was cancelled or failed
  for (const name of ['saveTraces', 'saveTracesAs', 'nucSaveAll']) {
    wrap(App.prototype, name, async function (orig, ...a) {
      this._nucSaving = (this._nucSaving || 0) + 1;
      let r;
      try { r = await orig.apply(this, a); } finally { this._nucSaving--; }
      if (!this._nucSaving && this.nucRegionsDirty() && !(this.traceUnsaved && this.traceUnsaved())) await this.nucWriteRegions();
      return r;
    });
  }
  // the SC channel to trace on: the ZYP1 channel when roles say which it is
  wrap(App.prototype, 'traceSCChannel', function (orig) { return (this.nucRole && this.nucRole('ZYP1')) || orig.call(this); });
  // the axis channel for unpaired axes: the ASY1 channel unless one was picked under "Axes on"
  wrap(App.prototype, 'traceAxisImage', function (orig) { return orig.call(this) || (this.trace && this.nucRole ? this.nucRole('ASY1') : null); });
  // a new image, or one cropped or binned: no regions
  wrap(App.prototype, 'setVolume', function (orig, v) { cancelAnimationFrame(this._nucAnim); this._nucAnimating = false; this._nuc = null; this._nucRoles = null; if (this.tool === 'regions') this.tool = null; return orig.call(this, v); });
  // A new voxel size (App.rescaleUm): the other nuclei's traces and the whole image's, and the notes placed in the image
  // (and their undo steps), are in µm too, so they are scaled to stay on the same voxels. Region boxes are in voxels.
  wrap(App.prototype, 'rescaleUm', function (orig, f) {
    const r0 = orig.call(this, f), N = this._nuc;
    if (!N) return r0;
    const S = (p) => (Array.isArray(p) && p.length === 3 ? [p[0] * f[0], p[1] * f[1], p[2] * f[2]] : p);
    const done = new Set([this.trace]);   // the one being edited: done already
    for (const t of [N.imageTrace, ...N.list.map((r) => r.trace)]) if (t && !done.has(t)) { done.add(t); this.traceRescale(t, f); }
    N.imageRef = this.traceDropRef(N.imageRef);
    for (const r of N.list) r.traceRef = this.traceDropRef(r.traceRef);
    for (const p of N.pins || []) { p.at = S(p.at); p.label = S(p.label); }
    for (const step of N.pinUndo || []) for (const p of step) { p.at = S(p.at); p.label = S(p.label); }
    return r0;
  });
  wrap(App.prototype, 'geometryChanged', function (orig, ...a) {
    const had = this._nuc && this._nuc.list.length;
    this._nuc = null; this._nucRoles = null;
    if (this.tool === 'regions') this.tool = null;
    const r = orig.apply(this, a);
    if (had) this.toast('The image changed size, so its nuclei regions were removed', 'warn');
    return r;
  });
  // the nuclei list shows each trace's state
  wrap(App.prototype, 'traceChanged', function (orig, ...a) { const r = orig.apply(this, a); if (this._nuc && this._nuc.list.length) this.ui.refreshNuclei(); return r; });
  wrap(UI.prototype, 'volumeChanged', function (orig, ...a) { const r = orig.apply(this, a); this.refreshNuclei(); return r; });
  wrap(UI.prototype, 'syncTool', function (orig, ...a) { const r = orig.apply(this, a); document.body.classList.toggle('tool-regions', this.app.tool === 'regions'); return r; });
  // edit traces switched on: out of Edit regions first
  wrap(UI.prototype, 'toggleTraceEdit', function (orig, ...a) { if (this.app.tool === 'regions') { this.app.tool = null; this.app._nucDrag = null; } return orig.apply(this, a); });

  // ------------------------------------------------------------ drawing: regions on the XY view
  /**
   * The other nuclei's traces on a slice view (XY, XZ and YZ), drawn as the one being edited is (ladders with both
   * shades, axes, ends; faded away from the plane): with no nucleus selected (the whole image) and in Edit regions.
   * Drawn before the trace being edited, so that one stays on top.
   */
  window.drawNucleiTraces = function (view, ctx) {
    const app = view.app;
    if (!app.dims || !window.drawTracePaths) return;
    for (const t of app.nucOtherTraces()) drawTracePaths(view, ctx, app.traceLines(t), app.traceEnds(t));
  };
  /**
   * The regions on an XY slice view: with no nucleus selected (the whole image) and in Edit regions. Proposed ones
   * dashed steel blue, others gold, traced ones teal, the selected one white (with handles in Edit regions); left-out
   * proposals dashed coral red in Edit regions.
   */
  window.drawRegionsOverlay = function (view, ctx) {
    const app = view.app, N = app._nuc;
    view._nucBtns = []; // the round buttons drawn this time (nucHit)
    if (!N || !app.dims) return;
    const editing = app.tool === 'regions', act = app.nucActive(), axis = view.axis;
    // XZ and YZ (Ortho) show the boxes only in Edit regions, where their depth is edited
    if (axis !== 'xy' && !editing) return;
    if (!editing && act) return; // a nucleus is shown: its region is the clipping box
    if (!N.list.length && !N.draft && !(editing && N.rejected.length)) return;
    const [sx, sy, sz] = app.spacing;
    ctx.save();
    ctx.font = '12px Lato, Segoe UI, sans-serif'; ctx.textBaseline = 'top'; ctx.textAlign = 'left'; ctx.lineJoin = 'round';
    const rect = (b) => { const q = uvOf(b, axis), [ax, ay] = view.toScreen(q[0], q[1]), [bx, by] = view.toScreen(q[2], q[3]); return [ax, ay, bx - ax, by - ay]; };
    const label = (txt, x, y, col) => {
      const w = ctx.measureText(txt).width + 8, cw = ctx.canvas.clientWidth || ctx.canvas.width, ch = ctx.canvas.clientHeight || ctx.canvas.height;
      x = clamp(x, 2, Math.max(2, cw - w - 2)); y = clamp(y, 2, Math.max(2, ch - 19));
      ctx.globalAlpha = 0.75; ctx.fillStyle = '#000'; ctx.fillRect(x, y, w, 17);
      ctx.globalAlpha = 1; ctx.fillStyle = col; ctx.fillText(txt, x + 4, y + 2);
    };
    // Edit regions: round buttons beside the selected box's top-right corner, one under the other (n): ✓ accepts a
    // left-out proposal, ✕ removes it, or deletes a region. Enter / Delete do the same.
    const button = (cx0, cy0, act, ref, n = 0) => {
      if (!editing) return;
      const cw = ctx.canvas.clientWidth || ctx.canvas.width, ch = ctx.canvas.clientHeight || ctx.canvas.height, R = 10;
      const cx = clamp(cx0 + 14, R + 2, cw - R - 2), cy = clamp(cy0 + 10 + n * 24, R + 2, ch - R - 2), col = act === 'acc' ? COLOR.traced : COLOR.rejected;
      ctx.save(); ctx.globalAlpha = 1; ctx.setLineDash([]);
      ctx.beginPath(); ctx.arc(cx, cy, R, 0, 6.2832); ctx.fillStyle = 'rgba(15,19,21,0.92)'; ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = col; ctx.stroke();
      ctx.lineWidth = 2; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.beginPath();
      if (act === 'acc') { ctx.moveTo(cx - 4.5, cy + 0.5); ctx.lineTo(cx - 1.2, cy + 3.8); ctx.lineTo(cx + 4.8, cy - 3.8); }
      else { ctx.moveTo(cx - 3.8, cy - 3.8); ctx.lineTo(cx + 3.8, cy + 3.8); ctx.moveTo(cx + 3.8, cy - 3.8); ctx.lineTo(cx - 3.8, cy + 3.8); }
      ctx.stroke(); ctx.restore();
      view._nucBtns.push(Object.assign({ cx, cy, R, act }, ref));
    };
    // in XZ / YZ a box the slice does not cut through is faint: it lies in front of or behind this pane
    const k = axis === 'xz' ? 1 : axis === 'yz' ? 0 : -1, at = k >= 0 ? app.cursor[k] : 0;
    const flat = window.isProjected && isProjected(app, axis); // a projection shows every depth
    const cut = (b) => k < 0 || flat || (at >= b[k] && at < b[k + 3]);
    if (editing) N.rejected.forEach((c, i) => {
      const [x, y, w, h] = rect(c.box), on = i === N.rejSel;
      ctx.globalAlpha = on ? 1 : cut(c.box) ? 0.8 : 0.35; ctx.setLineDash(on ? [] : [3, 4]); ctx.strokeStyle = COLOR.rejected; ctx.lineWidth = on ? 2.2 : 1;
      if (on) { ctx.strokeStyle = '#000'; ctx.lineWidth = 4.5; ctx.strokeRect(x, y, w, h); ctx.strokeStyle = COLOR.rejected; ctx.lineWidth = 2.2; }
      ctx.strokeRect(x, y, w, h); ctx.setLineDash([]);
      if (axis === 'xy' || on) label('left out: ' + c.why[0], x, y + h + 2, COLOR.rejected);
      if (on) { button(x + w, y, 'acc', { i }); button(x + w, y, 'dis', { i }, 1); }
    });
    ctx.globalAlpha = 1;
    for (const r of N.list) {
      const [x, y, w, h] = rect(r.box), on = r.id === N.active, t = app.nucTraceOf(r), traced = !!(t && t.edges && t.edges.length);
      const col = on ? COLOR.active : traced ? COLOR.traced : r.source === 'proposed' ? COLOR.proposed : COLOR.other;
      ctx.globalAlpha = on || cut(r.box) ? 1 : 0.4;
      ctx.strokeStyle = '#000'; ctx.lineWidth = on ? 4.5 : 3; ctx.strokeRect(x, y, w, h);
      ctx.strokeStyle = col; ctx.lineWidth = on ? 2.2 : 1.4;
      ctx.setLineDash(r.source === 'proposed' && !traced && !on ? [7, 4] : []);
      ctx.strokeRect(x, y, w, h); ctx.setLineDash([]);
      // names in XY; in XZ / YZ the selected one, with its depth
      if (axis === 'xy') label(r.name + (traced ? (unsaved(t) ? '  ●' : '  ✓') : ''), x, y - 19 >= 0 ? y - 19 : y + 2, col);
      else if (on) label(`${r.name} · z ${(r.box[2] * sz).toFixed(2)}–${(r.box[5] * sz).toFixed(2)} µm`, x, y - 19 >= 0 ? y - 19 : y + 2, col);
      if (editing && on) {
        ctx.fillStyle = '#fff'; ctx.strokeStyle = '#000'; ctx.lineWidth = 1;
        for (const [hx, hy] of [[x, y], [x + w / 2, y], [x + w, y], [x, y + h / 2], [x + w, y + h / 2], [x, y + h], [x + w / 2, y + h], [x + w, y + h]]) { ctx.fillRect(hx - 4, hy - 4, 8, 8); ctx.strokeRect(hx - 4, hy - 4, 8, 8); }
        button(x + w, y, 'del', { id: r.id });
      }
    }
    ctx.globalAlpha = 1;
    if (N.draft && axis === 'xy') {
      const [x0, y0, x1, y1] = N.draft, [x, y, w, h] = rect([x0, y0, 0, x1, y1, 1]);
      ctx.setLineDash([5, 4]); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.strokeRect(x, y, w, h); ctx.setLineDash([]);
      label(`${((x1 - x0) * sx).toFixed(1)} × ${((y1 - y0) * sy).toFixed(1)} µm`, x, y + h + 2, '#fff');
    }
    ctx.restore();
  };

  // 3D (the 3D view and Ortho's 3D pane): the regions as wireframe boxes wherever the slice views show them (Edit regions,
  // or the whole image with no nucleus selected), coloured as there; in Edit regions the left-out proposals too, dashed red
  if (typeof VolumeRenderer !== 'undefined') {
    const orig3 = VolumeRenderer.prototype.drawOverlay;
    VolumeRenderer.prototype.drawOverlay = function (o) {
      orig3.call(this, o);
      const app = window.app, N = app && app._nuc;
      if (!N || !app.dims || !this.octx) return;
      const editing = app.tool === 'regions';
      if (!editing && N.active != null) return; // a nucleus is shown: its region is the clipping box
      const boxes = N.list.map((r) => {
        const t = app.nucTraceOf(r), traced = !!(t && t.edges && t.edges.length), on = r.id === N.active;
        return { b: r.box, on, col: on ? COLOR.active : traced ? COLOR.traced : r.source === 'proposed' ? COLOR.proposed : COLOR.other, dash: r.source === 'proposed' && !traced && !on };
      });
      if (editing) N.rejected.forEach((c, i) => boxes.push({ b: c.box, on: i === N.rejSel, col: COLOR.rejected, dash: i !== N.rejSel }));
      if (!boxes.length) return;
      const M = this.lastMatrices || this.matrices(), [W, H, D] = app.dims, ctx = this.octx;
      const E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
      ctx.save(); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      // the selected one last, on top
      for (const x of boxes.sort((p, q) => p.on - q.on)) {
        const b = x.b, C = [];
        for (let i = 0; i < 8; i++) C.push(this.project([(i & 1 ? b[3] : b[0]) / W, (i & 2 ? b[4] : b[1]) / H, (i & 4 ? b[5] : b[2]) / D], M));
        ctx.beginPath();
        for (const [a, c] of E) if (C[a] && C[c]) { ctx.moveTo(C[a][0], C[a][1]); ctx.lineTo(C[c][0], C[c][1]); }
        ctx.globalAlpha = 0.85; ctx.setLineDash([]); ctx.strokeStyle = '#000'; ctx.lineWidth = x.on ? 4 : 2.6; ctx.stroke();
        ctx.globalAlpha = 1; ctx.setLineDash(x.dash ? [5, 4] : []); ctx.strokeStyle = x.col; ctx.lineWidth = x.on ? 2 : 1.2; ctx.stroke();
      }
      ctx.restore();
    };
  }

  // ------------------------------------------------------------ channel labels in Layers (2026-12-17; they were under
  // "Channels" in the Nuclei panel, with a Guess button): a chip on each channel's row, and a menu under it
  Object.assign(UI.prototype, {
    /** A channel's label chip for its Layers row: its label, or a dashed "label" with none. Null for other layers. */
    channelChip(L) {
      const app = this.app;
      if (!app.nucChannels || !app.nucChannels().includes(L)) return null;
      const lab = app.nucLabelOf(L);
      const tip = lab ? `${lab}${ROLE_TIP[lab] ? ': ' + ROLE_TIP[lab] : ''}. Click to change the label.` : `What does this channel show? Click to label it: ${ROLES.join(', ')}, or a label of your own.`;
      const b = h('button', { class: 'chan-chip' + (lab ? '' : ' none'), title: tip, 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-label': `Label of ${L.name}: ${lab || 'none'}` }, lab || 'label');
      b.addEventListener('click', (ev) => { ev.stopPropagation(); this.labelMenu(L, b); });   // not the row's click: the layer stays as selected
      return b;
    },
    /**
     * The label menu under a channel's chip: every label (each on one channel at a time: picking one another channel has
     * moves it here), No label, and ＋ New label, a text box for a label of your own. A second click on the chip, Esc, or
     * a click elsewhere closes it.
     */
    labelMenu(L, anchor) {
      const app = this.app, open = this._labMenu;
      this.closeLabelMenu();
      if (open && open.L === L) return;
      const ex = L.source && L.source.meta && L.source.meta.excitation;
      const menu = h('div', { class: 'label-menu', role: 'menu', 'aria-label': 'Label for ' + L.name });
      const items = () => [...menu.querySelectorAll('.label-item, .label-forget, .label-new input')];
      const pick = (role) => {
        this.closeLabelMenu();
        if (role !== app.nucLabelOf(L)) app.nucSetRole(L, role);
        const c = document.querySelector(`.layer-row[data-id="${L.id}"] .chan-chip`);
        if (c) c.focus();
      };
      const fill = () => {
        menu.innerHTML = '';
        const m = app.nucRoleMap(), cur = app.nucLabelOf(L), chans = app.nucChannels();
        menu.append(h('div', { class: 'label-menu-head', title: L.name }, L.name, ex ? h('span', { class: 'muted' }, ` · excited at ${ex} nm`) : null));
        for (const r of app.nucLabels()) {
          const on = chans.find((C) => C !== L && m[C.id] && m[C.id].role === r);
          const item = h('button', { class: 'label-item', role: 'menuitemradio', 'aria-checked': String(r === cur),
            title: (ROLE_TIP[r] ? `${r}: ${ROLE_TIP[r]}.` : `${r}: a label of your own.`) + (on ? ` ${on.name} has it now: it moves to this channel.` : ''), onclick: () => pick(r) },
          h('span', { class: 'chk' }, r === cur ? '✓' : ''), h('span', { class: 'lab' }, r), h('span', { class: 'desc' }, on ? 'on ' + on.name : ROLE_SHORT[r] || ''));
          // a label of your own can be forgotten (no longer offered); channels that have it keep it
          menu.append(!ROLES.includes(r) && myLabels().includes(r)
            ? h('div', { class: 'label-row' }, item, h('button', { class: 'label-forget', title: `Stop offering ${r} (a channel that has it keeps it)`, 'aria-label': 'Forget the label ' + r,
              onclick: (ev) => { ev.stopPropagation(); app.nucForgetLabel(r); fill(); const f = items()[0]; if (f) f.focus(); } }, '×'))
            : item);
        }
        menu.append(h('div', { class: 'label-sep' }),
          h('button', { class: 'label-item', role: 'menuitemradio', 'aria-checked': String(!cur), title: 'Take the label off this channel', onclick: () => pick('') },
            h('span', { class: 'chk' }, cur ? '' : '✓'), h('span', { class: 'lab none' }, 'No label'), h('span', { class: 'desc' }, '')));
        const add = h('button', { class: 'label-item label-add', role: 'menuitem', title: 'A label of your own, such as SYCP3 or CENH3: it goes on this channel, and is offered for every image from now on' },
          h('span', { class: 'chk' }, '＋'), h('span', { class: 'lab' }, 'New label'), h('span', { class: 'desc' }, ''));
        add.addEventListener('click', () => {
          const inp = h('input', { type: 'text', placeholder: 'e.g. SYCP3', maxlength: 24, 'aria-label': 'New label' });
          const go = () => { const s = app.nucAddLabel(inp.value); if (s) pick(s); else inp.focus(); };
          inp.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') { e.preventDefault(); go(); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fill(); const f = menu.querySelector('.label-add'); if (f) f.focus(); }
            else if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') e.stopPropagation();   // typing is not a shortcut
          });
          add.replaceWith(h('div', { class: 'label-new' }, h('span', { class: 'chk' }, '＋'), inp, h('button', { class: 'mini', title: 'Add this label (Enter)', onclick: go }, 'Add')));
          inp.focus();
        });
        menu.append(add);
      };
      fill();
      // keys: ↑ ↓ move, Esc closes (back to the chip), Tab out closes
      menu.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.closeLabelMenu(); anchor.focus(); return; }
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          const a = items(), i = a.indexOf(document.activeElement);
          e.preventDefault(); e.stopPropagation();
          const n = a[(i + (e.key === 'ArrowDown' ? 1 : a.length - 1)) % a.length];
          if (n) n.focus();
        }
      });
      menu.addEventListener('focusout', (e) => { if (e.relatedTarget && !menu.contains(e.relatedTarget) && e.relatedTarget !== anchor) this.closeLabelMenu(); });
      document.body.append(menu);
      // under the chip, right edges lined up; above it where there is no room below
      const r = anchor.getBoundingClientRect(), w = menu.offsetWidth, ht = menu.offsetHeight;
      const x = clamp(r.right - w, 6, innerWidth - w - 6), y = r.bottom + 4 + ht > innerHeight - 6 ? Math.max(6, r.top - 4 - ht) : r.bottom + 4;
      menu.style.left = x + 'px'; menu.style.top = y + 'px';
      anchor.setAttribute('aria-expanded', 'true');
      const outside = (e) => { if (!menu.contains(e.target) && e.target !== anchor) this.closeLabelMenu(); };
      const away = (e) => { if (!(e.target instanceof Node && menu.contains(e.target))) this.closeLabelMenu(); };   // a scroll elsewhere, or a resize
      document.addEventListener('pointerdown', outside, true);
      addEventListener('scroll', away, true); addEventListener('resize', away);
      this._labMenu = { L, menu, anchor, off: () => { document.removeEventListener('pointerdown', outside, true); removeEventListener('scroll', away, true); removeEventListener('resize', away); } };
      const first = menu.querySelector('.label-item[aria-checked="true"]') || menu.querySelector('.label-item');
      if (first) first.focus();
    },
    closeLabelMenu() {
      const M = this._labMenu;
      if (!M) return;
      this._labMenu = null;
      M.off(); M.menu.remove();
      if (M.anchor.isConnected) M.anchor.setAttribute('aria-expanded', 'false');
    },
  });

  // ------------------------------------------------------------ the Nuclei panel (Analyze tab)
  Object.assign(UI.prototype, {
    buildNucleiSection() {
      this.nucHost = h('div');
      return h('details', { class: 'section', open: true },
        explain(h('summary', null, 'Nuclei'), 'Several nuclei in one image: one region per nucleus, each with its own trace and its own .traces file. Find nuclei proposes a region around each whole, clean nucleus, on the channel labelled ZYP1 in Layers (else ASY1, else the most line-like channel); add, change or delete regions with Edit regions.\n\n' +
          'Click a region to frame it and work on its trace; tracing (automatic or by hand) works inside its region. N / Shift+N go to the next / previous one. Whole image shows every nucleus\'s trace at once.\n\n' +
          'Edit regions: draw, move and resize regions in XY; in Ortho, set their depth in the XZ and YZ panes. Click a left-out proposal (dashed red) for its ✓ (accept) and ✕ (remove) buttons; a selected region has ✕ too. The 3D view shows the boxes as well.\n\n' +
          'Notes (▸ Notes, under the list): each nucleus has its own (with one selected; the whole image\'s with none, as one nucleus the size of the volume; ✎ marks those with notes). Place notes in the image puts notes on the image itself: click the point a note is about, then where its text goes. M shows or hides them.\n\n' +
          'Save (Ctrl+S) saves the regions and all notes as {image}.regions whenever they changed; the I/O tab has Import regions… and Export regions… (a copy anywhere), and opens or saves every nucleus\'s .traces file at once. To open them again, drop the image in together with its .regions file (and its .traces files), or pick them all in Open…. A trace you open is always its own nucleus: Find nuclei never leaves it out. The .traces files are left exactly as SNT reads them.'),
        this.nucHost);
    },
    /**
     * The regions' part of the I/O tab (2026-12-16; it was in the Nuclei panel): import and export the regions file,
     * save every nucleus's trace (opening several .traces files is Open .traces…, in the trace's part).
     */
    refreshNucIO() {
      const app = this.app, host = this.nucIOHost;
      if (!host) return;
      host.innerHTML = '';
      if (!app.dims) return;
      const N = app.nucState();
      host.append(h('label', { class: 'sub' }, 'Regions and nuclei'),
        h('div', { class: 'btns' },
          h('button', { title: 'Load regions saved with Export regions (.regions, or .json from earlier versions). They replace these; each trace goes with the new region that holds it, and a traced region that matches none is kept', onclick: () => app.nucImport() }, 'Import regions…'),
          h('button', { disabled: !(N.list.length || (N.pins && N.pins.length) || (N.imageNote || '').trim()) || null, title: 'Save the regions (boxes, names, notes, notes placed in the image, channel labels) as ' + app.nucRegionsName() + ', anywhere; drop it in with the image (and its .traces files) to open them together. Ctrl+S saves them next to the image whenever they changed.', onclick: () => app.nucExport() }, 'Export regions…')),
        // (Open trace files… was here until 2026-12-17: Open .traces…, above, takes several files and does the same)
        h('div', { class: 'btns' },
          h('button', { disabled: !N.list.some((r) => { const t = app.nucTraceOf(r); return t && t.edges && t.edges.length; }) || null, title: 'Save each nucleus\'s trace to its own .traces file (named after the image and the nucleus) in a folder you pick; each trace is then linked to its file, so Save (Ctrl+S) writes to it', onclick: () => app.nucSaveAll() }, 'Save all traces…')));
    },
    refreshNuclei() {
      const app = this.app, host = this.nucHost;
      this.refreshNucIO();
      if (!host) return;
      host.innerHTML = '';
      if (!app.dims) { host.append(h('p', { class: 'muted small' }, 'Open an image first.')); return; }
      const N = app.nucState(), editing = app.tool === 'regions';
      // (the channels' labels were here until 2026-12-17: they are the chips in Layers now)
      const btns = h('div', { class: 'btns' },
        h('button', { class: 'primary', title: 'Propose a region around each whole, clean nucleus. Conservative: nuclei cut by the image edge, smeared or damaged ones, fragments and nuclei that cannot be told apart are left out (shown dashed red in Edit regions). Regions you drew, changed or traced are kept.', onclick: () => app.nucFind() }, 'Find nuclei'),
        h('button', { class: editing ? 'on' : null, title: 'Show the whole image with every region: drag to draw a new region, drag a region or its edges to move or resize it, click one to select it, Delete removes it, Ctrl+Z undoes. In Ortho, the XZ and YZ panes show each region\'s depth: drag its edges there. Click a dashed red (left-out) box to select it, then ✓ accepts it and ✕ removes it (or Enter / Delete); a selected region\'s ✕ deletes it. Esc or this button again goes back to the selected nucleus.', onclick: () => app.nucEditToggle() }, editing ? '✓ Done editing' : '✎ Edit regions'));
      // the regions
      const tbody = h('tbody'), act = app.nucActive();
      const whole = h('tr', { class: !act ? 'sel' : null, title: 'The whole image, with every nucleus\'s trace shown (in all views); its own trace, if any, is the one edited', onclick: () => app.nucSelect(null) },
        h('td', null, ''), h('td', { style: { textAlign: 'left' } }, 'Whole image'), h('td', null, ''), h('td', null, ''), h('td', null, ''));
      tbody.append(whole);
      for (const r of N.list) {
        const t = app.nucTraceOf(r), traced = !!(t && t.edges && t.edges.length), sp = app.spacing;
        const nChr = traced && t.summary ? t.summary.rows.filter((x) => x.nSeg).length : 0;
        const hasNote = !!(r.note && r.note.trim());
        const nameCell = h('td', { style: { textAlign: 'left' }, title: 'Double-click to rename' + (hasNote ? '\n\nNotes: ' + r.note.trim() : '') }, r.name,
          hasNote ? h('span', { class: 'muted', style: { marginLeft: '5px' }, 'aria-label': 'has notes' }, '✎') : null);
        nameCell.addEventListener('dblclick', (ev) => {
          ev.stopPropagation();
          const inp = h('input', { type: 'text', value: r.name, style: { width: '100%' } });
          nameCell.innerHTML = ''; nameCell.append(inp); inp.focus(); inp.select();
          const done = (ok) => { if (ok) app.nucRename(r.id, inp.value); else this.refreshNuclei(); };
          inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') done(true); if (e.key === 'Escape') done(false); });
          inp.addEventListener('blur', () => done(true));
          inp.addEventListener('click', (e) => e.stopPropagation());
        });
        const del = h('button', { class: 'mini', title: 'Delete this region (Ctrl+Z in Edit regions brings it back)', onclick: (ev) => { ev.stopPropagation(); app.nucDelete(r.id); } }, '×');
        tbody.append(h('tr', { class: r === act ? 'sel' : null, onclick: () => app.nucSelect(r.id) },
          h('td', null, h('span', { class: 'swatch', style: { background: traced ? COLOR.traced : r.source === 'proposed' ? COLOR.proposed : COLOR.other, width: '10px' } })),
          nameCell,
          h('td', { title: 'Width × height of the region (µm)' }, `${((r.box[3] - r.box[0]) * sp[0]).toFixed(1)}×${((r.box[4] - r.box[1]) * sp[1]).toFixed(1)}`),
          h('td', { title: traced ? `${nChr} chromosome${nChr === 1 ? '' : 's'}` + (t.file ? ', file ' + t.file.name : ', not saved to a file yet') : 'No trace yet' }, traced ? nChr + ' chr' + (unsaved(t) ? ' ●' : '') : '—'),
          h('td', null, del)));
      }
      const table = h('div', { class: 'tablewrap' }, h('table', { class: 'data nuc-list' }, h('thead', null, h('tr', null, ['', 'Region', 'µm', 'Trace', ''].map((c) => h('th', null, c)))), tbody));
      host.append(btns);
      if (N.info) host.append(h('p', { class: 'muted small' }, N.info));
      host.append(table);
      // Notes, folded away under "Notes" (closed by default; open or closed it stays so while the panel is rebuilt):
      // the selected nucleus's, or the whole image's (with none selected: one nucleus the size of the volume), and
      // the notes placed in the image. Saved in the regions file (Ctrl+S; Export regions… in the I/O tab), so the .traces files stay as SNT reads them.
      const who = act ? act.name : 'the whole image', unsavedTxt = () => (app.nucRegionsDirty() ? '● not saved yet' : '');
      const text = (act ? act.note : N.imageNote) || '', pinsHere = app.pinsOf ? (act ? app.pinsOf(act) : N.pins || []) : [];
      const hint = h('span', { class: 'muted small', title: 'Ctrl+S saves the regions and their notes' }, unsavedTxt());
      const what = [text.trim() ? '✎' : null, pinsHere.length ? pinsHere.length + ' in the image' : null].filter(Boolean).join(' · ');
      const fold = h('details', { class: 'moretools notes-fold', open: this.notesOpen === true || null, ontoggle: (ev) => { this.notesOpen = ev.target.open; } },
        h('summary', { title: 'Notes on ' + who + ': a text box, and notes placed in the image' }, 'Notes', what ? h('span', { class: 'muted small' }, ' · ' + what) : null, ' ', hint));
      const ta = h('textarea', { rows: 3, placeholder: `Notes on ${act ? 'this nucleus' : 'the whole image'}: stage, quality, anything to come back to…`, 'aria-label': 'Notes on ' + who,
        title: 'Saved with the regions (Ctrl+S, or Export regions… in the I/O tab), one note per nucleus; the .traces files are left as SNT reads them' }, text);
      ta.addEventListener('input', () => { app.nucSetNote(act ? act.id : null, ta.value); hint.textContent = unsavedTxt(); });
      ta.addEventListener('change', () => this.refreshNuclei()); // the ✎ in the list
      fold.append(h('label', { class: 'sub' }, 'Notes on ' + who), ta);
      host.append(fold);
      // notes placed in the image (notes.js): this nucleus's, or all of them on the whole image
      if (app.pinToolToggle) {
        const placing = app.tool === 'notes', pins = pinsHere;
        fold.append(h('div', { class: 'btns' },
          h('button', { class: placing ? 'on' : null, title: 'Place notes in the image: in the XY view (Slice, or Ortho\'s XY pane), click the point a note is about, then where its text goes, and type (Enter keeps it). Drag a note\'s box or point to move it, double-click its box to edit it, Delete removes the selected one, Ctrl+Z undoes. Esc or this button again: done.', onclick: () => app.pinToolToggle() }, placing ? '✓ Done placing notes' : '＋ Place notes in the image'),
          check('Show notes', app.pinsShown === true, (v) => app.pinToggleShown(v), 'Show or hide the notes placed in the image (key M). They show in the XY view and 3D, not in Ortho\'s XZ / YZ panes.')));
        if (pins.length) {
          const list = h('div', { class: 'pin-list' });
          for (const p of pins) {
            const owner = act ? null : app.pinOwner(p), txt = (p.text || '(no text)').replace(/\s+/g, ' ');
            list.append(h('button', { class: 'pin-item' + (p.id === app._pinSel ? ' on' : ''), title: 'Go to this note' + (p.text ? ':\n\n' + p.text : ''), onclick: () => app.pinGoTo(p.id) },
              h('span', { class: 'pin-dot' }), h('span', { class: 'pin-txt' }, txt.length > 70 ? txt.slice(0, 68) + '…' : txt), owner ? h('span', { class: 'muted small' }, ' · ' + owner.name) : null));
          }
          fold.append(list);
        }
      }
    },
  });
})();

/* SynaptoSnap — the loading animation shown while a .czi file is decoded: a stylised pachytene bivalent drawn like the app
   icon (icon.svg). The two homolog axes (white and pale steel) pair up along a vertical S from both ends at once, with
   transverse filaments closing behind the two zips; HEI10 loads as small gold foci along the synaptonemal complex and then
   coarsens until one to three crossover foci remain. The coarsening is a small simulation, new each time: foci swap HEI10
   with their nearest neighbours down the difference in chemical potential (mu = c^-1/3), so big foci drain small ones.
   The animation follows the load: coarsening ends as decoding ends (LoadAnim.progress).
     Hei10Loader.create(canvas, opts) — the animation on one canvas
     LoadAnim.show(name) / .progress(f, msg) / .hide() — the overlay over the views (App.openFile) */
(function () {
  'use strict';
  const TAU = Math.PI * 2;
  // Timeline (ms): pairing, coarsening, hold on the crossover foci, fade.
  const T = { ZIP: 1500, CO0: 1500, CO1: 5200, HOLD: 6400, END: 7200 };
  const PULSE = 850;   // ms of the crossover pulse (1.1 s) to show before the overlay fades over the rest
  const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
  const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const easeOut = (t) => 1 - Math.pow(1 - t, 3);
  function rng(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6D2B79F5) >>> 0; let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // The icon's palette (tools/make-icons.html: JIC Pantone 432 grey, 5415 steel blue, 117 gold).
  const COL = { band: 'rgba(105,130,167,0.5)', a: '#ffffff', b: '#9fb1cc', rung: '255,255,255', focus: '#debb1d', gold: '222,187,29', edge: '#2c3236' };

  /* Coarsening: N foci along the SC (arc length 0..1) exchange HEI10 with their nearest living neighbours; a focus that
     falls below cMin dissolves into its larger neighbour. Runs until K foci remain (1, 2 or 3: about 10, 72, 18 %). Every
     step is kept, and the display is paced by the HEI10 moved, so each unit of exchange gets the same screen time. */
  function simulate(seed, N) {
    const R = rng(seed);
    const pos = new Float64Array(N), c = new Float64Array(N);
    for (let i = 0; i < N; i++) { pos[i] = (i + 0.5 + (R() - 0.5) * 0.55) / N; c[i] = 0.8 + 0.4 * R(); }
    c[0] *= 1.2; c[N - 1] *= 1.2;                       // a little more HEI10 near the ends
    const r = R(), K = r < 0.15 ? 1 : r < 0.8 ? 2 : 3;
    const alive = [...Array(N).keys()];
    const snaps = [Float32Array.from(c)], cum = [0];
    const mu = new Float64Array(N), dc = new Float64Array(N);
    const cMin = 0.02;
    let moved = 0, steps = 0;
    while (alive.length > K && steps < 20000) {
      steps++;
      for (const i of alive) { mu[i] = Math.cbrt(1 / c[i]); dc[i] = 0; }
      let lam = 0;
      for (let a = 0; a < alive.length - 1; a++) {
        const i = alive[a], j = alive[a + 1], d = pos[j] - pos[i];
        const f = (mu[i] - mu[j]) / d;
        dc[i] -= f; dc[j] += f;
        lam = Math.max(lam, (Math.pow(c[i], -4 / 3) + Math.pow(c[j], -4 / 3)) / (3 * d));
      }
      let dt = 0.2 / lam;
      for (const i of alive) if (dc[i] < 0) dt = Math.min(dt, 0.05 * c[i] / -dc[i]);
      let m = 0;
      for (const i of alive) { c[i] += dc[i] * dt; m += Math.abs(dc[i] * dt); }
      moved += m / 2;
      for (let a = 0; a < alive.length; a++) {
        const i = alive[a];
        if (c[i] >= cMin) continue;
        const L = alive[a - 1], Rt = alive[a + 1];
        const to = L === undefined ? Rt : Rt === undefined ? L : (c[L] > c[Rt] ? L : Rt);
        if (to !== undefined) c[to] += c[i];
        c[i] = 0; alive.splice(a, 1); a--;
      }
      snaps.push(Float32Array.from(c)); cum.push(moved);
    }
    return { pos, snaps, cum, K, alive: alive.slice(), phase: R() * TAU };
  }

  /* The icon's S on its 256 grid: two 240° arcs of radius 38 centred on (128, 92) and (128, 168), meeting at (128, 130).
     Scaled by k (canvas px per icon unit) and centred; +normal is the white axis's side, as in the icon. */
  const GRID = { cx: 128, cy: 130, w: 150, h: 226 };   // room for the loose axes before pairing
  function buildPath(W, H) {
    const M = 360, half = M / 2, xs = new Float32Array(M), ys = new Float32Array(M);
    const k = Math.min(W / GRID.w, H / GRID.h), ox = W / 2, oy = H / 2;
    for (let j = 0; j < M; j++) {
      const top = j < half, t = top ? j / (half - 1) : (j - half) / (half - 1);
      const ang = top ? -Math.PI / 6 - (4 * Math.PI / 3) * t : -Math.PI / 2 + (4 * Math.PI / 3) * t;
      const lx = 128 + 38 * Math.cos(ang), ly = (top ? 92 : 168) + 38 * Math.sin(ang);
      xs[j] = ox + (lx - GRID.cx) * k; ys[j] = oy + (ly - GRID.cy) * k;
    }
    const u = new Float32Array(M), nx = new Float32Array(M), ny = new Float32Array(M);
    for (let j = 1; j < M; j++) u[j] = u[j - 1] + Math.hypot(xs[j] - xs[j - 1], ys[j] - ys[j - 1]);
    const len = u[M - 1];
    for (let j = 0; j < M; j++) {
      u[j] /= len;
      const a = Math.max(0, j - 1), b = Math.min(M - 1, j + 1);
      const tx = xs[b] - xs[a], ty = ys[b] - ys[a], l = Math.hypot(tx, ty) || 1;
      nx[j] = -ty / l; ny[j] = tx / l;
    }
    function at(v) {
      let lo = 0, hi = M - 1;
      while (hi - lo > 1) { const m = (lo + hi) >> 1; if (u[m] <= v) lo = m; else hi = m; }
      const f = clamp((v - u[lo]) / ((u[hi] - u[lo]) || 1));
      return [xs[lo] + (xs[hi] - xs[lo]) * f, ys[lo] + (ys[hi] - ys[lo]) * f, nx[lo], ny[lo]];
    }
    return { M, xs, ys, u, nx, ny, at, k, len: len / k };   // len in icon units
  }

  /**
   * The animation on a canvas (sized by CSS). opts: seed, foci (default 14), staticAt (ms: draw that moment only),
   * onCycle. Returns { setProgress(f | null), setReduced(on), restart(), destroy() }. With a progress set, the animation
   * follows it (coarsening ends at 1) and then plays out; without, it loops. Reduced motion: the final frame, still.
   */
  function create(canvas, opts = {}) {
    const ctx = canvas.getContext('2d');
    const mq = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)');
    const st = {
      N: opts.foci || 14, seedR: rng(opts.seed ?? ((Math.random() * 2 ** 32) >>> 0)),
      staticAt: opts.staticAt ?? null, reduced: !!(mq && mq.matches),
      progress: null, shown: 0, released: false, clock: 0, last: 0, raf: 0, t: 0, onDone: null,
      W: 0, H: 0, dpr: 1, P: null, sim: null, dead: false,
    };
    st.sim = simulate((st.seedR() * 2 ** 32) >>> 0, st.N);

    function resize() {
      const r = canvas.getBoundingClientRect();
      st.W = Math.max(1, r.width); st.H = Math.max(1, r.height);
      st.dpr = Math.min(3, window.devicePixelRatio || 1);
      canvas.width = Math.round(st.W * st.dpr); canvas.height = Math.round(st.H * st.dpr);
      st.P = buildPath(st.W, st.H);
    }

    function amounts(q) {
      const { snaps, cum } = st.sim, target = q * cum[cum.length - 1];
      let lo = 0, hi = cum.length - 1;
      if (hi === 0) return Float32Array.from(snaps[0]);
      while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= target) lo = m; else hi = m; }
      const f = clamp((target - cum[lo]) / ((cum[hi] - cum[lo]) || 1));
      const a = snaps[lo], b = snaps[hi], out = new Float32Array(a.length);
      for (let i = 0; i < a.length; i++) out[i] = a[i] + (b[i] - a[i]) * f;
      return out;
    }

    function render(t) {
      const { W, H, P, sim } = st, k = P.k;
      ctx.setTransform(st.dpr, 0, 0, st.dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      const base = smooth(0, 350, t) * (1 - smooth(T.HOLD, T.END, t));
      ctx.globalAlpha = base;
      ctx.lineJoin = 'round';

      // Level of detail as in the icons: below ~56 px of icon, no filaments and thicker axes.
      const big = k * 256 >= 56, axW = Math.max(1, (big ? 13 : 20) * k);
      // Pairing runs in from both ends at once: zf is how far each front has come (arc length), meeting at 0.5.
      const zf = -0.05 + 0.6 * easeInOut(clamp(t / T.ZIP));
      const fromEnd = (v) => Math.min(v, 1 - v);
      const syn = (v) => 1 - smooth(zf - 0.03, zf + 0.05, fromEnd(v));
      const gC = 14 * k, gW = 20 * k, wob = 3 * k;                // half-gap paired / apart, wobble
      const gap = (v, sg) => {
        const open = 1 - syn(v);
        return gC + (gW - gC) * open + open * wob * Math.sin(v * TAU * 2.6 + sg * 1.7 + sim.phase);
      };
      const q = 1 - Math.pow(1 - clamp((t - T.CO0) / (T.CO1 - T.CO0)), 1.6);

      // Steel band under the paired stretches (one stroke, so the two meet without a seam), then the filaments.
      const reach = zf - 0.015;
      if (reach > 0) {
        ctx.beginPath();
        if (reach >= 0.5) { ctx.moveTo(P.xs[0], P.ys[0]); for (let j = 1; j < P.M; j++) ctx.lineTo(P.xs[j], P.ys[j]); }
        else {
          ctx.moveTo(P.xs[0], P.ys[0]);
          for (let j = 1; j < P.M && P.u[j] <= reach; j++) ctx.lineTo(P.xs[j], P.ys[j]);
          ctx.moveTo(P.xs[P.M - 1], P.ys[P.M - 1]);
          for (let j = P.M - 2; j >= 0 && 1 - P.u[j] <= reach; j--) ctx.lineTo(P.xs[j], P.ys[j]);
        }
        ctx.lineCap = 'round'; ctx.strokeStyle = COL.band; ctx.lineWidth = 2 * gC + axW + 4 * k; ctx.stroke();
        // Diffuse HEI10 along the SC, used up as the foci coarsen.
        ctx.strokeStyle = `rgba(${COL.gold},${0.35 * (1 - q)})`; ctx.lineWidth = Math.max(1, 7 * k); ctx.stroke();
      }
      if (big) {
        ctx.lineCap = 'butt'; ctx.lineWidth = Math.max(1, 4 * k);
        const n = Math.floor(P.len / 14), off = (P.len - 14 * (n - 1)) / 2;   // centred, so both ends match
        for (let m = 0; m < n; m++) {
          const v = (off + 14 * m) / P.len, a = smooth(0.6, 1, syn(v));
          if (a <= 0) continue;
          const [x, y, nx, ny] = P.at(v), g1 = gap(v, 1) * a, g2 = gap(v, -1) * a;
          ctx.strokeStyle = `rgba(${COL.rung},${0.6 * a})`;
          ctx.beginPath(); ctx.moveTo(x + nx * g1, y + ny * g1); ctx.lineTo(x - nx * g2, y - ny * g2); ctx.stroke();
        }
      }

      // The two homolog axes: loose and apart ahead of the fronts, held parallel behind them.
      ctx.lineCap = 'round'; ctx.lineWidth = axW;
      for (const sg of [1, -1]) {
        ctx.beginPath();
        for (let j = 0; j < P.M; j++) {
          const g = gap(P.u[j], sg) * sg;
          const x = P.xs[j] + P.nx[j] * g, y = P.ys[j] + P.ny[j] * g;
          if (j) ctx.lineTo(x, y); else ctx.moveTo(x, y);
        }
        ctx.strokeStyle = sg > 0 ? COL.a : COL.b; ctx.stroke();
      }

      // HEI10 foci: gold discs with the icon's dark rim.
      const c = amounts(q), r0 = Math.max(1.4, 5.5 * k);
      if (t > T.CO1) {                 // the crossover foci mature: survivors even out a little
        const e = 0.5 * easeOut(clamp((t - T.CO1) / 700));
        let m = 0; for (const i of sim.alive) m += c[i] / sim.alive.length;
        for (const i of sim.alive) c[i] += (m - c[i]) * e;
      }
      const foci = [];
      for (let i = 0; i < c.length; i++) {
        const ap = easeOut(clamp((zf - fromEnd(sim.pos[i]) - 0.02) / 0.07));
        if (ap <= 0 || c[i] <= 0) continue;
        const [x, y] = P.at(sim.pos[i]);
        foci.push({ x, y, r: r0 * Math.sqrt(c[i]) * ap, a: ap * clamp(c[i] / 0.12), i });
      }
      for (const f of foci) {
        ctx.globalAlpha = base * f.a;
        ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, TAU);
        ctx.fillStyle = COL.focus; ctx.fill();
        ctx.lineWidth = Math.max(0.75, 0.26 * f.r); ctx.strokeStyle = COL.edge; ctx.stroke();
      }
      // A single ring from each crossover focus once coarsening has finished.
      const age = (t - T.CO1) / 1100;
      if (age > 0 && age < 1) {
        ctx.lineWidth = Math.max(0.8, 2 * k);
        for (const f of foci) {
          if (!sim.alive.includes(f.i)) continue;
          ctx.globalAlpha = base * 0.7 * (1 - age);
          ctx.strokeStyle = COL.focus;
          ctx.beginPath(); ctx.arc(f.x, f.y, f.r + (4 + 18 * easeOut(age)) * k, 0, TAU); ctx.stroke();
        }
      }
      ctx.globalAlpha = 1;
    }

    function restart() {
      st.sim = simulate((st.seedR() * 2 ** 32) >>> 0, st.N);
      st.clock = 0; st.shown = 0; st.released = false;
    }

    function frame(now) {
      st.raf = requestAnimationFrame(frame);
      // The animation's own clock: a frame advances it by at most 50 ms, so when the window is busy (the volume going
      // to the GPU) the animation pauses there instead of jumping ahead past the crossover pulse.
      const dt = st.last ? Math.min(50, now - st.last) : 16; st.last = now;
      let t;
      if (st.progress != null && !st.released) {
        // Ease toward the moment that matches the load fraction (faster once loading is done); coarsening ends as
        // loading ends.
        const target = clamp(st.progress) * T.CO1;
        st.shown = Math.max(st.shown, st.shown + (target - st.shown) * Math.min(1, dt / (st.progress >= 1 ? 100 : 250)));
        t = st.shown;
        if (st.progress >= 1 && st.shown > T.CO1 - 25) { st.released = true; st.clock = st.shown; }
      } else t = st.clock += dt;
      if (st.onDone && t >= T.CO1 + PULSE && (st.released || st.progress == null)) { const f = st.onDone; st.onDone = null; f(); }
      if (t >= T.END) { restart(); t = 0; if (opts.onCycle) opts.onCycle(); }
      st.t = t;
      render(t);
    }

    function sync() {
      cancelAnimationFrame(st.raf); st.raf = 0; st.last = 0;
      if (st.dead) return;
      if (st.staticAt != null) render(st.staticAt);
      else if (st.reduced) render(5700);
      else st.raf = requestAnimationFrame(frame);
    }

    resize();
    const ro = new ResizeObserver(() => { if (st.dead) return; resize(); if (!st.raf) sync(); else render(st.t); });
    ro.observe(canvas);
    sync();

    return {
      setProgress(p) { st.progress = p; if (p == null) st.released = false; },
      /** cb once the load is done and the crossover pulse has mostly played (at once when the animation is still). */
      whenDone(cb) { if (st.raf) st.onDone = cb; else cb(); },
      setReduced(on) { st.reduced = on; sync(); },
      restart() { restart(); sync(); },
      destroy() { st.dead = true; cancelAnimationFrame(st.raf); st.raf = 0; ro.disconnect(); },
    };
  }

  /* The overlay over the views while a .czi is decoded. It appears only when decoding takes longer than a moment
     (SHOW_AFTER), so a small file does not flash it. Once the views are ready it lets the animation finish (coarsening,
     then the crossover pulse) and fades out; clicks already go through to the views meanwhile. SAFETY: fade anyway if
     the animation stalls (frames stop while the window is in the background). */
  const SHOW_AFTER = 200, FADE = 350, SAFETY = 3000;
  let el = null, anim = null, showT = 0, hideT = 0, frac = 0;
  function build() {
    el = document.createElement('div');
    el.id = 'loadAnim';
    el.setAttribute('role', 'status');
    el.innerHTML = '<div class="la-card"><canvas aria-hidden="true"></canvas><div class="la-name"></div>'
      + '<div class="la-bar"><i></i></div><div class="la-msg"></div></div>';
    (document.getElementById('viewport') || document.body).appendChild(el);
  }
  const LoadAnim = {
    show(name) {
      if (!el) build();
      clearTimeout(showT); clearTimeout(hideT);
      if (anim) { anim.destroy(); anim = null; }
      el.classList.remove('on'); el.hidden = true;
      el.querySelector('.la-name').textContent = name || '';
      el.querySelector('.la-msg').textContent = 'Decoding image data…';
      el.querySelector('.la-bar > i').style.width = '0%';
      frac = 0;
      showT = setTimeout(() => {
        el.hidden = false;
        anim = create(el.querySelector('canvas'));
        anim.setProgress(frac);
        requestAnimationFrame(() => el.classList.add('on'));
      }, SHOW_AFTER);
    },
    progress(f, msg) {
      if (!el) return;
      f = frac = clamp(f || 0);
      if (anim) anim.setProgress(f);
      el.querySelector('.la-bar > i').style.width = (f * 100).toFixed(1) + '%';
      if (msg) el.querySelector('.la-msg').textContent = msg;
    },
    /** The views are ready (or, with now, the load was cancelled or failed: gone at once). */
    hide(now) {
      if (!el) return;
      clearTimeout(showT); clearTimeout(hideT);
      const done = () => { clearTimeout(hideT); el.classList.remove('on', 'ending'); el.hidden = true; if (anim) { anim.destroy(); anim = null; } };
      if (now || el.hidden || !anim) return done();
      const a = anim;
      const fade = () => { if (anim !== a) return; clearTimeout(hideT); el.classList.remove('on'); hideT = setTimeout(done, FADE); };
      el.classList.add('ending');
      a.setProgress(1);
      a.whenDone(fade);
      hideT = setTimeout(fade, SAFETY);
    },
  };

  window.Hei10Loader = { create, simulate };
  window.LoadAnim = LoadAnim;
})();

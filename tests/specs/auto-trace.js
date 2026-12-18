/* The automatic tracer, run from its own form on the demo nuclei and scored against their ground truth (the curves
   the demo was drawn from). A guard against a change to the tracing engine quietly making it worse: the thresholds sit
   a little under what it scores now (see the notes each run prints), so a real loss fails and noise does not. */
describe('Automatic tracing', () => {
  // how well trace t matches the truth curves: coverage (truth within tol of the trace), precision (trace within tol
  // of the truth), and per curve the share of its covered length on its most common chromosome number (purity)
  const score = (t, curves, tol = 0.2) => {
    const tp = [];
    t.edges.forEach((e, i) => { if (e) for (const p of e.pts) tp.push({ p, k: t.edgeChrom[i] }); });
    // a grid of tol-sized cells for the nearest-point searches
    const key = (p) => p.map((v) => Math.floor(v / tol)).join(',');
    const grid = (pts) => { const g = new Map(); pts.forEach((x, i) => { const kk = key(x.p || x); (g.get(kk) || g.set(kk, []).get(kk)).push(i); }); return g; };
    const near = (g, pts, q) => {
      const c = q.map((v) => Math.floor(v / tol)); let best = null, bd = tol;
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
        for (const i of g.get([c[0] + dx, c[1] + dy, c[2] + dz].join(',')) || []) { const p = pts[i].p || pts[i]; const d = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); if (d <= bd) { bd = d; best = pts[i]; } }
      }
      return best;
    };
    const gT = grid(tp), all = curves.flat(), gC = grid(all);
    let cov = 0, tot = 0;
    const purity = [], owner = [];
    for (const P of curves) {
      const byK = new Map(); let c = 0;
      for (const q of P) { const n = near(gT, tp, q); if (n) { c++; byK.set(n.k, (byK.get(n.k) || 0) + 1); } }
      cov += c; tot += P.length;
      const [k, top] = [...byK].filter(([kk]) => kk > 0).sort((a, b) => b[1] - a[1])[0] || [0, 0];
      purity.push(c ? top / c : 0); owner.push(k);
    }
    let prec = 0;
    for (const x of tp) if (near(gC, all, x.p)) prec++;
    return { coverage: cov / tot, precision: tp.length ? prec / tp.length : 0, purity, owner };
  };
  const runAuto = async (ctx) => {
    const { app, doc } = ctx;
    app.ui.showTab('analyze');
    await ctx.frames();
    const d = doc.querySelector('details.trace-auto');
    if (d) d.open = true;
    await ctx.frames();
    ctx.button(/^Trace chromosomes$/);
    await ctx.until(() => app.trace && app.trace.edges.length && !app.worker.busy && !app.taskRunning, { timeout: 120000, what: 'the automatic trace' });
    await ctx.frames(2);
    return app.trace;
  };
  const pct = (x) => Math.round(x * 1000) / 10 + ' %';

  it('separates the four chromosomes of the sparse demo nucleus', async (ctx) => {
    const truth = await ctx.demo('sparse'), curves = truth.curves.map((c) => c.pts);
    const t = await runAuto(ctx), s = score(t, curves);
    ctx.note(`coverage ${pct(s.coverage)}, precision ${pct(s.precision)}, purity ${s.purity.map(pct).join(' / ')}, chromosomes ${s.owner.join(' ')}`);
    // engine 2026-11-24f on this nucleus (seed 7): coverage 91.6 %, precision 98.8 %, purity 84 / 53 / 100 / 100 %
    // (one SC is split between two numbers where it crosses another). Raise these when the tracer gets better.
    expect(s.coverage, 'share of the true SCs traced').toBeGreaterThan(0.88);
    expect(s.precision, 'share of the trace on a true SC').toBeGreaterThan(0.96);
    expect(s.purity.reduce((a, b) => a + b, 0) / s.purity.length, 'mean share of each SC on one number').toBeGreaterThan(0.8);
    for (let i = 0; i < curves.length; i++) expect(s.purity[i], `SC ${i + 1} mostly on one number`).toBeGreaterThan(0.5);
    expect(new Set(s.owner.filter((k) => k > 0)).size, 'each SC its own chromosome').toBe(curves.length);
  }, { timeout: 180000 });

  it('finds most of the dense, SIM-like demo nucleus as confident pieces', async (ctx) => {
    const truth = await ctx.demo('dense', { seed: 11 }), curves = truth.curves.map((c) => c.pts);
    const t = await runAuto(ctx), s = score(t, curves);
    ctx.note(`coverage ${pct(s.coverage)}, precision ${pct(s.precision)}`);
    // engine 2026-11-24f on this nucleus (seed 11): coverage 89.6 %, precision 99.9 %
    expect(s.coverage, 'share of the true SCs traced').toBeGreaterThan(0.85);
    expect(s.precision, 'share of the trace on a true SC').toBeGreaterThan(0.97);
  }, { timeout: 180000, slow: true });

  it('saves an automatic trace and opens it again with the same chromosomes and lengths', async (ctx) => {
    const { app } = ctx;
    await ctx.demo('sparse');
    const t = await runAuto(ctx);
    // each chromosome's length as the table gives it (synapsed + both axes, gap links included: in the file a gap link
    // is written as part of the path, so it comes back as traced stretch)
    const per = () => { const m = {}; for (const r of app.traceSummary().rows) if (r.nSeg) m[r.id] = r.syn + r.unA + r.unB; return m; };
    const before = per();
    await app.saveTracesAs({ unassigned: true });
    await ctx.until(() => ctx.saved.length, { what: 'the saved file' });
    const xml = await ctx.savedText();
    await ctx.open('auto.traces', xml);
    await ctx.until(() => app.trace !== t && app.trace.edges.length, { what: 'the file to open' });
    const after = per();
    expect(Object.keys(after).sort().join(','), 'chromosome numbers').toBe(Object.keys(before).sort().join(','));
    for (const k of Object.keys(before)) expect(after[k], 'length of chromosome ' + k).toBeCloseTo(before[k], Math.max(0.05, 0.01 * before[k]));
  }, { timeout: 180000 });
});

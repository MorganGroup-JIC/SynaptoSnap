/* SNT .traces files: saving through the I/O tab, opening again, the homologue file and CSV, and the forgiving reader. */
describe('Traces files', () => {
  const add = (p, d) => p.map((v, i) => v + d[i]);
  // traced length (µm) per chromosome and kind: "2s" synapsed, "2a" / "2b" its unpaired axes
  const lengths = (ctx) => {
    const t = ctx.app.trace, m = {};
    t.edges.forEach((e, i) => { if (!e) return; const key = t.edgeChrom[i] + (e.ax || 's'); m[key] = (m[key] || 0) + ctx.len(e.pts); });
    return m;
  };
  const sameLengths = (a, b, tol = 0.02) => {
    expect(Object.keys(b).sort().join(' '), 'chromosomes and axes').toBe(Object.keys(a).sort().join(' '));
    for (const k of Object.keys(a)) expect(b[k], 'length of ' + k).toBeCloseTo(a[k], Math.max(tol, 0.005 * a[k]));
  };
  // a hand trace: chromosome 1 synapsed; chromosome 2 synapsed, then split with both axes traced on
  const drawSplitTrace = async (ctx) => {
    const { app } = ctx, truth = await ctx.demo('sparse');
    await ctx.startTracing();
    const [P1, P2] = truth.curves.map((c) => c.pts);
    await ctx.drawChromosome(1, P1, [0.1, 0.25, 0.4]);
    app.traceDigit(2, false, true);
    for (const f of [0.1, 0.25, 0.4]) await ctx.click(ctx.along(P2, f));
    await ctx.key('f');                                         // split here: the clicks now trace axis a
    await ctx.click(add(ctx.along(P2, 0.5), [0, 0.12, 0]));
    app.traceFinish();
    const fork = ctx.endNear(2, P2, 0.4);
    await ctx.sleep(30);
    return { P1, P2, fork };
  };
  const saveAs = async (ctx, re = /^Save as…$/) => {
    const { app, doc } = ctx, n = ctx.saved.length;
    app.ui.showTab('export');
    await ctx.frames();
    ctx.button(re, doc.getElementById('tab-export'));
    await ctx.until(() => ctx.saved.length > n, { what: 'the file to be saved' });
    return ctx.saved[ctx.saved.length - 1];
  };

  it('saves a hand trace and opens it again unchanged: SC, split axes, numbers and colours', async (ctx) => {
    const { app } = ctx;
    await drawSplitTrace(ctx);
    app.traceSetColor(1, '#ff8800');
    const before = lengths(ctx);
    // (the first axis out of a split takes the letter of the rail on the side it leaves from: a or b)
    const ax = Object.keys(before).find((k) => /^2[ab]$/.test(k));
    expect(!!ax, 'an unpaired axis was traced (' + Object.keys(before).join(' ') + ')').toBe(true);
    const rec = await saveAs(ctx);
    expect(rec.name).toMatch(/\.traces$/);
    const xml = await ctx.savedText();
    expect(xml).toMatch(/<tracings>/);
    expect(xml).toMatch(new RegExp('name="Chromosome 2 axis ' + ax[1]));
    // open it again in a fresh state of the same image
    app.trace = null;
    await ctx.open('again.traces', xml);
    await ctx.until(() => app.trace && app.trace.edges.length, { what: 'the trace to open' });
    sameLengths(before, lengths(ctx));
    expect(ctx.chromosomes()).toBe('1,2');
    expect((app.trace.colors || {})[1], 'chromosome 1 keeps its picked colour').toBe('#ff8800');
    // (the reader lists a loose axis end lying within 1 µm of an SC end of its chromosome, where it might pair up again;
    // the demo's chromosomes curl, so the axis drawn here can end near its SC's other end: that note is expected)
    expect((app.trace.warnings || []).filter((w) => !/axis end is loose/.test(w)), 'warnings').toEqual([]);
  });

  it('writes a homologues file with one path per homologue, end to end', async (ctx) => {
    const { app, win } = ctx;
    await drawSplitTrace(ctx);
    const H = win.traceHomologPaths(app.trace);
    await saveAs(ctx, /^Save homologues…$/);
    const xml = await ctx.savedText(), T = win.SNTTraces.parse(xml);
    const paths = T.paths || T;
    expect(paths.length, 'paths').toBe(H.reduce((s, x) => s + x.parts.length, 0));
    for (const x of H) {
      const p = paths.find((q) => (q.name || '').startsWith('Homologue ' + x.name) || (q.name || '').includes(x.name));
      expect(!!p, 'a path for homologue ' + x.name + ' (' + paths.map((q) => q.name).join(', ') + ')').toBe(true);
    }
    // opening it as a trace warns that it is a homologues file
    const R = win.SNTTraces.toTrace(T, app);
    expect(R.warnings.join(' ')).toMatch(/homologues file/);
  });

  it('exports the homologue paths CSV: distances along each homologue, synapsed or not', async (ctx) => {
    const { app, win } = ctx;
    await drawSplitTrace(ctx);
    app.ui.showTab('export');
    await ctx.frames();
    ctx.button(/^Homologue paths…$/);
    await ctx.until(() => ctx.saved.length, { what: 'the CSV' });
    const csv = (await ctx.savedText()).trim().split('\n');
    expect(csv[0]).toBe('homologue,continues_as,part,point,distance_um,x_um,y_um,z_um,synapsed,on_chromosome');
    const rows = csv.slice(1).map((l) => l.split(','));
    const H = win.traceHomologPaths(app.trace);
    for (const x of H) {
      const mine = rows.filter((r) => r[0] === x.name && r[2] === '1');
      expect(mine.length, 'points of ' + x.name).toBeGreaterThan(5);
      const d = mine.map((r) => +r[4]);
      expect(d[0], 'starts at 0').toBe(0);
      expect(d.every((v, i) => !i || v >= d[i - 1]), x.name + ' distances only grow').toBe(true);
      expect(d[d.length - 1], x.name + ' total length').toBeCloseTo(ctx.len(x.parts[0].pts), 0.01);
    }
    const syn = new Set(rows.map((r) => r[8]));
    expect([...syn].sort().join(''), 'both synapsed and unpaired points').toBe('01');
  });

  it('joins an axis end that is a little off where it pairs up again, and lists one that is too far to join', async (ctx) => {
    const { app } = ctx;
    await ctx.demo('sparse');
    // chromosome 1 in two synapsed pieces, the axes apart between them (an unpaired stretch). Each axis starts on the
    // first piece's end (said in the file); where it ends, on the second piece's start, is up to its points.
    const sc1 = ctx.densify([[1, 1, 1], [3, 1, 1]]), sc2 = ctx.densify([[4, 1, 1], [6, 1, 1]]), end = sc1[sc1.length - 1], start2 = sc2[0];
    const tol = Math.max(0.2, 4 * Math.min(app.spacing[0], app.spacing[1]));
    const make = (off) => ctx.tracesXml([
      { name: 'Chromosome 1', pts: sc1 },
      { name: 'Chromosome 1 (part 2)', pts: sc2 },
      { name: 'Chromosome 1 axis a', on: 0, idx: sc1.length - 1, pts: ctx.densify([end, [3.5, 1.4, 1], add(start2, [0, off, 0])]) },
      { name: 'Chromosome 1 axis b', on: 0, idx: sc1.length - 1, pts: ctx.densify([end, [3.5, 0.6, 1], start2]) },
    ]);
    const nodeNear = (q) => { const t = app.trace; let best = null; for (const n of Object.keys(t.nodes)) { const d = Math.hypot(...t.nodes[n].map((v, j) => v - q[j])); if (!best || d < best.d) best = { n: +n, d }; } return best.n; };
    const axisEnds = (ax) => { const t = app.trace; return t.edges.filter((e) => e && e.ax === ax).flatMap((e) => [e.a, e.b]); };
    const warn = () => app.trace.warnings.join(' ');
    // a little off (half the tolerance): joined onto the second piece's start, and said so
    await app.importTraces(new ctx.win.File([make(tol / 2)], 'near.traces'), null, { force: true });
    expect(axisEnds('a'), 'axis a ends on the second piece').toContain(nodeNear(start2));
    expect(axisEnds('b'), 'axis b (exactly there) too').toContain(nodeNear(start2));
    expect(warn()).toMatch(/a little off/);
    expect(ctx.win.traceHomologPaths(app.trace).every((x) => x.parts.length === 1), 'each homologue in one line').toBe(true);
    // too far to join (0.6 µm): left loose, and listed
    await app.importTraces(new ctx.win.File([make(0.6)], 'far.traces'), null, { force: true });
    expect(axisEnds('a'), 'axis a left loose').not.toContain(nodeNear(start2));
    expect(warn()).toMatch(/loose/);
    // well apart (2 µm): neither joined nor listed
    await app.importTraces(new ctx.win.File([make(2)], 'apart.traces'), null, { force: true });
    expect(warn()).not.toMatch(/a little off|loose/);
  });

  it('opens a file made on another voxel size by voxel position, and says so', async (ctx) => {
    const { app, win } = ctx;
    await ctx.demo('sparse');
    const s = app.spacing, xml = ctx.tracesXml([{ name: 'Chromosome 1', pts: ctx.densify([[1, 1, 1], [3, 1, 1]]) }]).replace(/<samplespacing[^>]*>/, `<samplespacing x="${s[0] * 2}" y="${s[1] * 2}" z="${s[2]}" units="µm"/>`);
    await app.importTraces(new win.File([xml], 'other.traces'), null, { force: true });
    expect(app.trace.warnings.join(' ')).toMatch(/voxel size/);
    expect(app.trace.edges.length).toBeGreaterThan(0);
  });
});

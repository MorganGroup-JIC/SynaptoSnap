/* Several nuclei in one image: a trace per nucleus, kept apart when switching between them, and the regions file. */
describe('Several nuclei', () => {
  // two overlapping regions over the demo's left and right parts
  const twoRegions = async (ctx) => {
    const { app } = ctx, [W, H, D] = app.dims;
    app.nucState().list = [];
    const r1 = app.nucAdd([0, 0, 0, Math.round(0.6 * W), Math.round(0.7 * H), D], { source: 'drawn', name: 'left' });
    const r2 = app.nucAdd([Math.round(0.4 * W), 0, 0, W, Math.round(0.7 * H), D], { source: 'drawn', name: 'right' });
    app.ui.refreshNuclei();
    await ctx.frames();
    return [r1, r2];
  };
  const traceLen = (ctx, t) => (t ? t.edges.reduce((s, e) => s + (e ? ctx.len(e.pts) : 0), 0) : 0);

  it('keeps each nucleus\'s trace when switching between them, and the clipping box follows', async (ctx) => {
    const { app } = ctx, truth = await ctx.demo('sparse'), P = truth.curves.map((c) => c.pts);
    const [r1, r2] = await twoRegions(ctx);
    app.nucSelect(r1.id, { instant: true });
    expect(app.rs.box, 'the box is the left region').toEqual(app.nucNorm(r1.box));
    await ctx.startTracing();
    await ctx.drawChromosome(1, P[0], [0.1, 0.2, 0.3]);
    const t1 = app.trace, l1 = traceLen(ctx, t1);
    expect(l1).toBeGreaterThan(0.5);
    app.nucSelect(r2.id, { instant: true });
    await ctx.frames();
    expect(app.trace === t1, 'the right region has a trace of its own').toBe(false);
    await ctx.startTracing();
    await ctx.drawChromosome(1, P[1], [0.1, 0.2]);
    const t2 = app.trace, l2 = traceLen(ctx, t2);
    app.nucSelect(r1.id, { instant: true });
    await ctx.frames();
    expect(app.trace, 'back on the left region: its own trace').toBe(t1);
    expect(traceLen(ctx, app.trace)).toBeCloseTo(l1, 1e-9);
    expect(r2.trace, 'the right region\'s trace is kept').toBe(t2);
    expect(traceLen(ctx, r2.trace)).toBeCloseTo(l2, 1e-9);
    app.nucSelect(null, { instant: true });
    expect(app.rs.box, 'the whole image again').toEqual([0, 0, 0, 1, 1, 1]);
  });

  it('exports the regions and imports them again: names, boxes and notes', async (ctx) => {
    const { app } = ctx;
    await ctx.demo('sparse');
    const [r1, r2] = await twoRegions(ctx);
    app.nucSetNote(r1.id, 'pachytene, 4 bivalents');
    const before = app.nucState().list.map((r) => [r.name, r.box.join(','), r.note]);
    await app.nucExport();
    await ctx.until(() => ctx.saved.length, { what: 'the regions file' });
    const rec = ctx.saved[ctx.saved.length - 1];
    expect(rec.name).toMatch(/\.regions$/);
    const text = await ctx.savedText();
    expect(Array.isArray(JSON.parse(text).regions || JSON.parse(text)), 'a JSON file with the regions').toBe(true);
    // replace them with nothing, then import the file
    app.nucState().list = []; app.ui.refreshNuclei();
    await app.nucImportFile(new ctx.win.File([text], rec.name));
    await ctx.frames();
    const after = app.nucState().list.map((r) => [r.name, r.box.join(','), r.note]);
    expect(after).toEqual(before);
  });
});

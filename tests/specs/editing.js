/* Tracing by hand, with real pointer events on the XY view: drawing, joining, splits and partner switches, the active
   chromosome, loops, deleting and undo, and what Edit mode may (not) change. */
describe('Editing traces', () => {
  const add = (p, d) => p.map((v, i) => v + d[i]);
  // the kinds of trace meeting at node n, as "2s" (synapsed) or "1b" (an axis)
  const kindsAt = (t, n) => t.edges.map((q, i) => (q && (q.a === n || q.b === n) ? t.edgeChrom[i] + (q.ax || 's') : null)).filter(Boolean).sort().join(' ');
  const setup = async (ctx) => { const truth = await ctx.demo('sparse'); await ctx.startTracing(); return truth.curves.map((c) => c.pts); };

  it('draws a chromosome along the image from clicks, and Backspace takes back the last stretch', async (ctx) => {
    const { app } = ctx, [P1] = await setup(ctx);
    app.traceDigit(1, false, true);
    // each click on the slice where the chromosome is (as a user scrolls to it)
    for (const f of [0.1, 0.2, 0.3, 0.4]) await ctx.click(ctx.along(P1, f), { slice: true });
    const t = app.trace;
    expect(t.edges.filter(Boolean).length, 'stretches').toBe(3);
    // the traced points lie on the chromosome (the demo's ground truth), within the image's resolution
    const dists = [];
    for (const e of t.edges) for (const p of e.pts) { let d = Infinity; for (const q of P1) d = Math.min(d, Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])); dists.push(d); }
    dists.sort((a, b) => a - b);
    expect(dists[Math.floor(dists.length * 0.9)], '90 % of traced points within (µm)').toBeLessThan(0.15);
    expect(dists[dists.length - 1], 'farthest traced point (µm)').toBeLessThan(0.35);
    await ctx.key('Backspace');
    expect(t.edges.filter(Boolean).length, 'after Backspace').toBe(2);
    app.traceFinish();
    expect(ctx.chromosomes()).toBe('1');
    expect(ctx.activeRow()).toBe('1');
  });

  // Joining two traces: the result takes the active chromosome's number (2026-12-18).
  const joinCases = [
    ['a new trace drawn as 3 onto chromosome 1\'s end becomes 3', '3', async (ctx, P) => {
      await ctx.drawChromosome(1, P[0], [0.1, 0.2, 0.3]);
      ctx.app.traceDigit(3, false, true);
      await ctx.click(ctx.along(P[0], 0.55)); await ctx.click(ctx.along(P[0], 0.45));
      await ctx.clickNode(ctx.endNear(1, P[0], 0.3));
    }],
    ['chromosome 1 selected, then joined to 2, stays 1', '1', async (ctx, P) => {
      await ctx.drawChromosome(1, P[0], [0.1, 0.2, 0.3]); await ctx.drawChromosome(2, P[1], [0.1, 0.2, 0.3]);
      await ctx.clickNode(ctx.endNear(1, P[0], 0.3));
      await ctx.clickNode(ctx.endNear(2, P[1], 0.3));
    }],
    ['chromosome 2 selected, then joined to 1, stays 2', '2', async (ctx, P) => {
      await ctx.drawChromosome(1, P[0], [0.1, 0.2, 0.3]); await ctx.drawChromosome(2, P[1], [0.1, 0.2, 0.3]);
      await ctx.clickNode(ctx.endNear(2, P[1], 0.3));
      await ctx.clickNode(ctx.endNear(1, P[0], 0.3));
    }],
    ['chromosome 1 selected, then row 2 clicked, then joined: 2', '2', async (ctx, P) => {
      await ctx.drawChromosome(1, P[0], [0.1, 0.2, 0.3]); await ctx.drawChromosome(2, P[1], [0.1, 0.2, 0.3]);
      await ctx.clickNode(ctx.endNear(1, P[0], 0.3));
      await ctx.rowClick(2);
      await ctx.clickNode(ctx.endNear(2, P[1], 0.3));
    }],
    ['chromosome 2 extended along the image, then joined to 1: 2', '2', async (ctx, P) => {
      await ctx.drawChromosome(1, P[0], [0.1, 0.2, 0.3]); await ctx.drawChromosome(2, P[1], [0.1, 0.2, 0.3]);
      await ctx.clickNode(ctx.endNear(2, P[1], 0.3));
      await ctx.click(ctx.along(P[1], 0.4));
      await ctx.clickNode(ctx.endNear(1, P[0], 0.3));
    }],
    ['an unassigned piece (row 3 active from before) joined to chromosome 1 takes 1', '1,3', async (ctx, P) => {
      await ctx.drawChromosome(1, P[0], [0.1, 0.2, 0.3]); await ctx.drawChromosome(3, P[2], [0.1, 0.2, 0.3]); await ctx.drawChromosome(0, P[1], [0.1, 0.2, 0.3]);
      await ctx.rowClick(3);
      await ctx.clickNode(ctx.endNear(0, P[1], 0.3));
      await ctx.clickNode(ctx.endNear(1, P[0], 0.3));
    }],
    ['a new unassigned trace (no chromosome active) onto chromosome 2 takes 2', '2', async (ctx, P) => {
      await ctx.drawChromosome(2, P[1], [0.1, 0.2, 0.3]);
      ctx.app.traceDigit(0, false, true);
      await ctx.click(ctx.along(P[1], 0.55)); await ctx.click(ctx.along(P[1], 0.45));
      await ctx.clickNode(ctx.endNear(2, P[1], 0.3));
    }],
    ['two pieces of chromosome 2 joined while row 1 is active stay 2', '1,2', async (ctx, P) => {
      await ctx.drawChromosome(1, P[0], [0.1, 0.2, 0.3]); await ctx.drawChromosome(2, P[1], [0.1, 0.2, 0.3]); await ctx.drawChromosome(2, P[1], [0.6, 0.7]);
      await ctx.clickNode(ctx.endNear(2, P[1], 0.3));
      await ctx.rowClick(1);
      await ctx.clickNode(ctx.endNear(2, P[1], 0.6));
    }],
  ];
  for (const [name, want, steps] of joinCases) {
    it('join: ' + name, async (ctx) => {
      const P = await setup(ctx);
      await steps(ctx, P);
      ctx.app.traceFinish();
      expect(ctx.chromosomes(), 'chromosomes after the join').toBe(want);
      expect(ctx.toast()).toMatch(/Joined along/);
    });
  }

  it('Ctrl+Z after a join that renumbered gives both numbers back', async (ctx) => {
    const { app } = ctx, P = await setup(ctx);
    await ctx.drawChromosome(1, P[0], [0.1, 0.2, 0.3]);
    app.traceDigit(3, false, true);
    await ctx.click(ctx.along(P[0], 0.55)); await ctx.click(ctx.along(P[0], 0.45));
    await ctx.clickNode(ctx.endNear(1, P[0], 0.3));
    expect(ctx.chromosomes()).toBe('3');
    app.traceUndo(); await ctx.sleep(50);
    expect(ctx.chromosomes()).toBe('1,3');
  });

  it('Shift+click on another chromosome\'s junction ends the axis being traced there (a partner switch)', async (ctx) => {
    const { app } = ctx, P = await setup(ctx), t = app.trace;
    // chromosome 2: synapsed, split, only axis a traced on: its split keeps rail b free
    app.traceDigit(2, false, true);
    for (const f of [0.1, 0.25, 0.4]) await ctx.click(ctx.along(P[1], f));
    await ctx.key('f');
    const J2 = t.tip.node;
    await ctx.click(add(ctx.along(P[1], 0.5), [0, 0.25, 0]));
    app.traceFinish();
    // chromosome 1: synapsed, split, axis in progress; Shift+click chromosome 2's junction
    app.traceDigit(1, false, true);
    for (const f of [0.03, 0.12, 0.22]) await ctx.click(ctx.along(P[0], f));
    await ctx.key('f');
    await ctx.click(add(ctx.along(P[0], 0.3), [0, 0.2, 0]));
    await ctx.clickNode(J2, { shift: true });
    expect(kindsAt(t, J2), 'what meets at chromosome 2\'s split').toMatch(/^1[ab] 2[ab] 2s$/);
    expect(ctx.toast()).toMatch(/now ends on chromosome 2/);
  });

  it('a selected loose axis end joins another chromosome\'s junction on a click, with or without Shift', async (ctx) => {
    const { app } = ctx, P = await setup(ctx), t = app.trace;
    // chromosome 3: synapsed, split, axis a traced loose
    app.traceDigit(3, false, true);
    for (const f of [0.05, 0.15, 0.25]) await ctx.click(ctx.along(P[2], f));
    await ctx.key('f');
    await ctx.click(add(ctx.along(P[2], 0.33), [0, 0.2, 0]));
    const loose = t.tip.node;
    app.traceFinish();
    // chromosome 4 with a junction U whose rail b is free
    app.traceDigit(4, false, true);
    for (const f of [0.05, 0.15, 0.25]) await ctx.click(ctx.along(P[3], f));
    await ctx.key('f');
    const U = t.tip.node;
    await ctx.click(add(ctx.along(P[3], 0.33), [0, 0.2, 0]));
    app.traceFinish();
    for (const shift of [true, false]) {
      await ctx.clickNode(loose);                 // selects the loose axis end
      await ctx.clickNode(U, { shift });
      expect(kindsAt(t, U), (shift ? 'Shift+click' : 'click') + ': what meets at U').toMatch(/3a/);
      app.traceFinish();
      if (shift) { app.traceUndo(); await ctx.sleep(30); expect(kindsAt(t, U)).not.toMatch(/3a/); }
    }
  });

  it('makes the chromosome last clicked in the view the active one, until a row is clicked', async (ctx) => {
    const { app } = ctx, P = await setup(ctx), t = app.trace;
    for (const k of [1, 2, 4]) await ctx.drawChromosome(k, P[k - 1], [0.1, 0.2, 0.3]);
    await ctx.rowClick(1);
    expect(t.active, 'row 1 clicked').toBe(1);
    await ctx.clickNode(ctx.endNear(2, P[1], 0.3));
    expect(t.active, 'near chromosome 2\'s end').toBe(2);
    expect(ctx.activeRow()).toBe('2');
    app.traceFinish();
    expect(t.active, 'after finishing').toBe(2);
    await ctx.rowClick(4);
    expect(t.active, 'row 4 clicked').toBe(4);
    const mid1 = t.edges.find((e, i) => e && t.edgeChrom[i] === 1);
    await ctx.click(mid1.pts[mid1.pts.length >> 1], { shift: true });
    expect(t.active, 'Shift+click along chromosome 1 selects it').toBe(1);
    app.traceFinish();
    const mid2 = t.edges.find((e, i) => e && t.edgeChrom[i] === 2);
    await ctx.click(mid2.pts[mid2.pts.length >> 1]);
    expect(t.active, 'a plain click mid-line starts a new trace; the active one stays').toBe(1);
    app.traceFinish();
  });

  it('asks before an edit closes a homologue into a loop: Undo takes it back, Keep it marks it', async (ctx) => {
    const { app, doc, win } = ctx, P = await setup(ctx), t = app.trace;
    app.traceDigit(3, false, true);
    for (const f of [0.1, 0.3, 0.5]) await ctx.click(ctx.along(P[2], f));
    const start = t.edges.find(Boolean).a;
    await ctx.key('f');
    await ctx.click(add(ctx.along(P[2], 0.3), [0, 0.35, 0]));   // axis a heads back alongside
    const n0 = t.edges.filter(Boolean).length;
    await ctx.clickNode(start, { shift: true });               // ... to the trace's first end: a loop
    const m = await ctx.until(() => ctx.modal(), { what: 'the loop dialog' });
    expect(m.text).toMatch(/loop/i);
    await ctx.modalClick(/^Undo$/);
    await ctx.sleep(100);
    expect(t.edges.filter(Boolean).length, 'Undo took the stretch back').toBe(n0);
    expect(win.traceHomologs(t).some((x) => x.loop), 'no loop after Undo').toBe(false);
    await ctx.clickNode(start);
    await ctx.until(() => ctx.modal(), { what: 'the loop dialog again' });
    await ctx.modalClick(/^Keep it$/);
    await ctx.sleep(100);
    app.traceFinish();
    expect(win.traceHomologs(t).some((x) => x.loop), 'the kept loop is a loop').toBe(true);
    app.ui.refreshTrace();
    const status = doc.querySelector('.trace-table tr[data-label="3"] td.status');
    expect(status && status.textContent, 'status of chromosome 3').toMatch(/⚠/);
  });

  it('Delete removes a highlighted chromosome; those above move down a number with their colours; Ctrl+Z restores', async (ctx) => {
    const { app } = ctx, P = await setup(ctx), t = app.trace;
    for (const k of [1, 2, 3]) await ctx.drawChromosome(k, P[k - 1], [0.1, 0.2, 0.3]);
    app.traceSetColor(3, '#00cc44');
    const len3 = t.edges.reduce((s, e, i) => s + (e && t.edgeChrom[i] === 3 ? ctx.len(e.pts) : 0), 0);
    await ctx.rowClick(2);
    await ctx.key('Delete');
    expect(ctx.chromosomes(), 'after deleting 2').toBe('1,2');
    const len2 = t.edges.reduce((s, e, i) => s + (e && t.edgeChrom[i] === 2 ? ctx.len(e.pts) : 0), 0);
    expect(len2, 'the old chromosome 3 is now 2').toBeCloseTo(len3, 1e-6);
    expect((t.colors || {})[2], 'and keeps its colour').toBe('#00cc44');
    await ctx.key('z', { ctrlKey: true });
    expect(ctx.chromosomes(), 'after Ctrl+Z').toBe('1,2,3');
    expect((app.trace.colors || {})[3], 'colour back on 3').toBe('#00cc44');
  });

  it('switching Edit mode on or off, Esc, and picking a tool leave the view as it is', async (ctx) => {
    const { app } = ctx;
    await ctx.demo('sparse');
    app.ui.showTab('analyze');
    app.setView('3d'); await ctx.frames();
    const cam = app.renderer ? JSON.stringify([app.renderer.camera.dist, app.renderer.camera.target]) : '';
    const proj = app.projectXY;
    ctx.button(/^Trace by hand$/); await ctx.frames();        // the toolbar's ✎, with no trace yet
    expect(app.tool, 'editing on').toBe('trace');
    expect(app.view, 'view after switching editing on').toBe('3d');
    for (let i = 0; i < 3; i++) await ctx.key('Escape');
    expect(app.tool, 'Esc does not leave Edit mode').toBe('trace');
    ctx.button(/^Select$/); await ctx.frames();
    expect(app.trace.clickMode).toBe('select');
    ctx.button(/^Trace$/); await ctx.frames();
    expect(app.view, 'view after picking tools').toBe('3d');
    ctx.button(/^Stop editing$/); await ctx.frames();
    expect(app.tool, 'editing off').toBe(null);
    expect(app.view).toBe('3d');
    expect(app.projectXY, 'max projection unchanged').toBe(proj);
    if (app.renderer) expect(JSON.stringify([app.renderer.camera.dist, app.renderer.camera.target]), 'zoom and pan unchanged').toBe(cam);
  });

  it('Esc never leaves Edit mode, even when there is no trace (found by these tests, 2026-12-18)', async (ctx) => {
    const { app } = ctx;
    await ctx.demo('sparse');
    app.ui.showTab('analyze');
    app.ui.toggleTraceEdit(); await ctx.frames();
    expect(app.trace, 'no trace').toBeFalsy();
    for (let i = 0; i < 2; i++) await ctx.key('Escape');
    expect(app.tool, 'still editing').toBe('trace');
  });
});

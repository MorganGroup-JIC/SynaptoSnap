/* Homologues: following each one through splits and partner switches, its label and colour, and keeping them through
   a save and reopen. The networks are written as .traces files and opened through the app's own path. */
describe('Homologues', () => {
  const open = async (ctx, xml, name = 'case.traces') => {
    await ctx.app.importTraces(new ctx.win.File([xml], name), null, { force: true });
    return ctx.app.trace;
  };
  // paths with v: corner points (made dense), on: the 1-based path they start on, idx: 'last' or a point index
  const build = (ctx, paths) => {
    const P = paths.map((p) => Object.assign({}, p, { pts: ctx.densify(p.v) }));
    return ctx.tracesXml(P.map((p) => ({ name: p.name, pts: p.pts, on: p.on ? p.on - 1 : null, idx: p.on ? (p.idx === 'last' ? P[p.on - 1].pts.length - 1 : p.idx) : null })));
  };
  const S = [
    { name: 'Chromosome 1', v: [[1, 1, 1], [2, 1, 1]] },
    { name: 'Chromosome 1 (part 2)', v: [[3, 1, 1], [4, 1, 1]] },
    { name: 'Chromosome 2', v: [[1, 3, 1], [2, 3, 1]] },
    { name: 'Chromosome 2 (part 2)', v: [[3, 3, 1], [4, 3, 1]] },
    { name: 'Chromosome 1 axis b', on: 1, idx: 'last', v: [[2, 1, 1], [2.5, 0.8, 1], [3, 1, 1]] },
  ];
  const ax1a = (r) => ({ name: 'Chromosome 1 axis a -> Chromosome 2 rail ' + r, on: 1, idx: 'last', v: [[2, 1, 1], [2.5, 1.9, 1], [3, 3, 1]] });
  const ax2b = { name: 'Chromosome 2 axis b', on: 3, idx: 'last', v: [[2, 3, 1], [2.5, 3.2, 1], [3, 3, 1]] };
  const ax2a = { name: 'Chromosome 2 axis a -> Chromosome 1 rail a', on: 3, idx: 'last', v: [[2, 3, 1], [2.5, 2.1, 1], [3, 1, 1]] };
  const ax1aRev = { name: 'Chromosome 1 axis a (part 2) -> Chromosome 2 rail a', on: 2, idx: 0, v: [[3, 1, 1], [2.5, 2.1, 1], [2, 3, 1]] };
  const ax2aRevFirst = { name: 'Chromosome 2 axis a (part 2) -> Chromosome 1 rail a', on: 4, idx: 0, v: [[3, 3, 1], [2.5, 1.9, 1], [2, 1, 1]] };

  // Reported 2026-12-17: two chromosomes swapping partners both ways ended with two light-blue axes, whichever way the
  // last switch was drawn. Every homologue must keep a label (and colour) of its own.
  // full: the swap is complete, so the four homologues can (and must) have four labels. Half-way there are loose pieces,
  // more homologues than labels, and a label may repeat; but never on the two rails of one SC.
  for (const [label, paths, full] of [
    ['one switch (half-way)', [...S, ax1a('b')], false],
    ['a switch and a repair (half-way)', [...S, ax1a('a'), ax2b], false],
    ['a reciprocal swap', [...S, ax1a('a'), ax2b, ax2a], true],
    ['a reciprocal swap, the last switch drawn backwards', [...S, ax1a('a'), ax2b, ax1aRev], true],
    ['a reciprocal swap, both switches drawn backwards', [...S, ax2aRevFirst, ax2b, ax1aRev], true],
  ]) {
    it(`colours the homologues apart: ${label}`, async (ctx) => {
      await ctx.demo('sparse');
      const t = await open(ctx, build(ctx, paths));
      const H = ctx.win.traceHomologPaths(t), names = H.map((x) => x.name);
      for (const x of H) expect(x.parts.length, x.name + ' runs in one line').toBe(1);
      if (full) {
        expect(names.length, 'homologues (' + names.join(' ') + ')').toBe(4);
        expect(names.some((n) => / \(\d+\)$/.test(n)), 'a label used twice (' + names.join(' ') + ')').toBe(false);
      }
      // the lines drawn: each SC's two rails in two different shades (the reported bug: two light-blue axes)
      const lines = ctx.app.traceLines(t), rails = [];
      t.edges.forEach((e) => { const l = lines.find((q) => q.pts === e.pts); if (l && l.colA) { expect(l.colA, 'the two rails of one SC').not.toBe(l.colB); rails.push(l.colA, l.colB); } });
      expect(rails.length, 'SC rails drawn').toBe(8);
      if (full) expect(new Set(rails).size, 'shades on the SC rails').toBe(4);
    });
  }

  it('keeps a homologue in one colour through a single partner switch to another chromosome', async (ctx) => {
    await ctx.demo('sparse');
    const E5 = [4, 2.8, 1];
    const t = await open(ctx, build(ctx, [
      { name: 'Chromosome 3', v: [[1, 2, 1], [3, 2, 1]] },
      { name: 'Chromosome 3 axis a -> Chromosome 5 rail b', on: 1, idx: 'last', v: [[3, 2, 1], [3.5, 2.4, 1], E5] },
      { name: 'Chromosome 3 axis b', on: 1, idx: 'last', v: [[3, 2, 1], [3.5, 1.6, 1], [4, 1.2, 1]] },
      { name: 'Chromosome 5', v: [E5, [6, 2.8, 1]] },
      { name: 'Chromosome 5 axis a', on: 4, idx: 0, v: [E5, [3.6, 3.3, 1]] },
    ]));
    // 3a runs on as chromosome 5's rail b; 3b ends loose; 5a leaves chromosome 5's start (its rail a)
    const H = ctx.win.traceHomologPaths(t), names = H.map((x) => x.name);
    expect(names.slice().sort().join(' ')).toBe('3a 3b 5a');
    const through = H.find((x) => x.name === '3a');
    expect(through.members.slice().sort().join(' '), '3a runs as').toBe('3a 5b');
    expect(through.parts.length, '3a in one line').toBe(1);
  });

  it('finds the right homologues on 60 random partner-switch networks, and keeps them through save and reopen', async (ctx) => {
    const { app, win } = ctx;
    await ctx.demo('sparse');
    let seed = 12345;
    const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
    const ri = (n) => Math.floor(rnd() * n);
    const sec = (k, j) => ({ a: [1 + 2.2 * j, 1 + 1.3 * k, 1], b: [2 + 2.2 * j, 1 + 1.3 * k, 1] });
    // K chromosomes of 1–3 sections; every section end but a chromosome's last sends both axes on, each as a rail of a
    // later section start (one-to-one; within one chromosome only onto the same letter, as the app allows)
    const network = () => {
      const K = 2 + ri(3), Sn = Array.from({ length: K }, () => 1 + ri(3));
      if (Sn.every((s) => s === 1)) Sn[0] = 2;
      const outs = [], ins = [];
      for (let k = 0; k < K; k++) for (let j = 0; j < Sn[k]; j++) for (const r of ['a', 'b']) { if (j < Sn[k] - 1) outs.push({ k, j, r }); if (j > 0) ins.push({ k, j, r }); }
      let pair = null;
      for (let tries = 0; tries < 200 && !pair; tries++) {
        const pool = ins.slice(), got = [];
        let ok = true;
        for (const o of outs) {
          const c = pool.filter((i) => i.k !== o.k || i.r === o.r);
          if (!c.length) { ok = false; break; }
          const pick = c[ri(c.length)];
          pool.splice(pool.indexOf(pick), 1); got.push([o, pick]);
        }
        if (ok) pair = got;
      }
      if (!pair) return null;
      const paths = [], secId = new Map(), ptsOf = new Map();
      for (let k = 0; k < K; k++) for (let j = 0; j < Sn[k]; j++) {
        const g = sec(k, j), pts = ctx.densify([g.a, g.b]);
        paths.push({ name: `Chromosome ${k + 1}` + (j ? ` (part ${j + 1})` : ''), pts });
        secId.set(k + ':' + j, paths.length - 1); ptsOf.set(k + ':' + j, pts);
      }
      const part = new Map();
      for (const [o, i] of pair) {
        const from = sec(o.k, o.j).b, to = sec(i.k, i.j).a;
        const mid = [(from[0] + to[0]) / 2 + (rnd() - 0.5) * 0.3, (from[1] + to[1]) / 2 + (o.r === 'a' ? 0.25 : -0.25) + (rnd() - 0.5) * 0.2, 1.2 + rnd() * 0.4];
        const nm = o.k + o.r, m = (part.get(nm) || 0) + 1; part.set(nm, m);
        paths.push({ name: `Chromosome ${o.k + 1} axis ${o.r} (part ${m})` + (i.k !== o.k ? ` -> Chromosome ${i.k + 1} rail ${i.r}` : ''), on: secId.get(o.k + ':' + o.j), idx: ptsOf.get(o.k + ':' + o.j).length - 1, pts: ctx.densify([from, mid, to]) });
      }
      // truth: follow each rail on from a first section; what is left forms rings
      const next = new Map(pair.map(([o, i]) => [o.k + ':' + o.j + ':' + o.r, i.k + ':' + i.j + ':' + i.r]));
      const chainOf = new Map();
      let id = 0, rings = 0;
      for (let k = 0; k < K; k++) for (const r of ['a', 'b']) { let s = k + ':0:' + r; const c = id++; while (s && !chainOf.has(s)) { chainOf.set(s, c); s = next.get(s); } }
      for (let k = 0; k < K; k++) for (let j = 0; j < Sn[k]; j++) for (const r of ['a', 'b']) { let s = k + ':' + j + ':' + r; if (chainOf.has(s)) continue; rings++; const c = id++; while (s && !chainOf.has(s)) { chainOf.set(s, c); s = next.get(s); } }
      return { K, Sn, paths, chainOf, rings, pairs: pair.map(([o, i]) => `${o.k + 1}${o.r}@${o.j + 1}->${i.k + 1}${i.r}@${i.j + 1}`).join(' ') };
    };
    const grouping = (t, N) => {
      const H = win.traceHomologs(t), out = new Map();
      for (let k = 0; k < N.K; k++) for (let j = 0; j < N.Sn[k]; j++) {
        const x0 = 1 + 2.2 * j, y = 1 + 1.3 * k;
        const i = t.edges.findIndex((e, q) => !e.ax && t.edgeChrom[q] === k + 1 && Math.abs(e.pts[0][1] - y) < 1e-6 && Math.min(e.pts[0][0], e.pts[e.pts.length - 1][0]) > x0 - 0.01 && Math.max(e.pts[0][0], e.pts[e.pts.length - 1][0]) < x0 + 1.01);
        for (const r of ['a', 'b']) { const h = i >= 0 ? H.at(i, k + 1, r) : null; out.set(k + ':' + j + ':' + r, h ? h.name : '?'); }
      }
      return { H, out };
    };
    const samePartition = (A, B) => { for (const p of A.keys()) for (const q of A.keys()) if ((A.get(p) === A.get(q)) !== (B.get(p) === B.get(q))) return false; return true; };
    const fails = [];
    let runs = 0, distinct = 0;
    for (let run = 0; run < 60; run++) {
      const N = network();
      if (!N) continue;
      runs++;
      const t = await open(ctx, ctx.tracesXml(N.paths), 'net.traces');
      const g = grouping(t, N), prob = [];
      if (!samePartition(N.chainOf, g.out)) prob.push('grouping differs');
      const P = win.traceHomologPaths(t);
      if (!N.rings && P.some((x) => x.parts.length !== 1)) prob.push('a homologue broken into pieces');
      const names = g.H.map((x) => x.name);
      if (!N.rings) { if (names.some((x) => / \(\d+\)$/.test(x)) || new Set(names).size !== 2 * N.K) prob.push('labels not distinct: ' + names.join(' ')); else distinct++; }
      // save (as the app writes it) and open again
      const xml = win.SNTTraces.write(app, { unassigned: true }).xml;
      const R2 = win.SNTTraces.toTrace(win.SNTTraces.parse(xml), app);
      await app.importTraces(new win.File(['x'], 'net2.traces'), null, { force: true, parsed: { text: '', gzip: false }, trace: R2, quiet: true });
      const g2 = grouping(app.trace, N);
      if (!samePartition(N.chainOf, g2.out)) prob.push('grouping differs after reopening');
      if ([...g.out].some(([s, nm]) => g2.out.get(s) !== nm)) prob.push('labels differ after reopening');
      if (R2.warnings.length) prob.push('warnings on reopening: ' + R2.warnings.join(' | '));
      if (prob.length) fails.push(`${N.pairs} (sections ${N.Sn.join(',')}): ${prob.join('; ')}`);
    }
    expect(runs, 'networks made').toBeGreaterThan(40);
    expect(distinct, 'networks without rings, all labels distinct').toBeGreaterThan(20);
    expect(fails.length, 'failing networks: ' + fails.slice(0, 3).join(' || ')).toBe(0);
  }, { timeout: 120000 });

  it('assigns labels at the lowest cost (the matching against brute force on 200 random cost tables)', async (ctx) => {
    const hungarian = ctx.win.traceHungarian;
    let seed = 99;
    const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
    const perms = (n) => { const out = []; const go = (a, used) => { if (a.length === n) { out.push(a.slice()); return; } for (let i = 0; i < n; i++) if (!used[i]) { used[i] = 1; a.push(i); go(a, used); a.pop(); used[i] = 0; } }; go([], []); return out; };
    let bad = 0;
    for (let run = 0; run < 200; run++) {
      const n = 1 + Math.floor(rnd() * 6);
      // costs like the app's: 10 − preference for a label the homologue runs as, 1000 otherwise
      const C = Array.from({ length: n }, () => Array.from({ length: n }, () => (rnd() < 0.5 ? 10 - rnd() * 3 : 1000)));
      const a = hungarian(C), cost = (p) => p.reduce((s, j, i) => s + C[i][j], 0);
      expect(new Set(Array.from(a)).size, 'a one-to-one assignment').toBe(n);
      const best = Math.min(...perms(n).map(cost));
      if (Math.abs(cost(Array.from(a)) - best) > 1e-9) bad++;
    }
    expect(bad, 'tables where the matching was not the cheapest').toBe(0);
  });
});
